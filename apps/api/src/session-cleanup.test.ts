/**
 * Hourly in-process cleanup: started from main.ts, off with SESSION_CLEANUP=off, never keeps the
 * process alive, and a failed run never crashes the API. It deletes expired AuthSession and
 * GameSession rows, plus ClientEvent rows older than 90 days and SessionLog rows older than 180
 * days (env overrides, at most 5000 rows per table per run). LearningAttempt and ReviewProgress
 * are never touched.
 */
import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  deleteExpiredSessions,
  deleteOldLogs,
  retentionDays,
  runCleanup,
  startSessionCleanup,
  RETENTION_BATCH,
  SESSION_CLEANUP_MS,
} from './session-cleanup';
import type { Db } from './db';

afterEach(() => mock.timers.reset());

function fakeDb(opts: { fail?: boolean; oldIds?: string[] } = {}) {
  const calls: { op: string; args: unknown }[] = [];
  const record = (op: string) => async (args: { where?: { id?: { in: string[] } } }) => {
    calls.push({ op, args });
    if (opts.fail) throw new Error('db down');
    if (op.endsWith('findMany')) return (opts.oldIds ?? []).map((id) => ({ id }));
    return { count: args.where?.id?.in.length ?? 2 };
  };
  const db = {
    gameSession: { deleteMany: record('gameSession.deleteMany') },
    authSession: { deleteMany: record('authSession.deleteMany') },
    clientEvent: {
      findMany: record('clientEvent.findMany'),
      deleteMany: record('clientEvent.deleteMany'),
    },
    sessionLog: {
      findMany: record('sessionLog.findMany'),
      deleteMany: record('sessionLog.deleteMany'),
    },
    emailCode: { deleteMany: record('emailCode.deleteMany') },
    learningAttempt: { deleteMany: record('learningAttempt.deleteMany') },
    reviewProgress: { deleteMany: record('reviewProgress.deleteMany') },
  } as unknown as Db;
  return { db, calls };
}
const flush = () => new Promise<void>((r) => setImmediate(r));
const quiet = () => ({ log: mock.fn(), error: mock.fn() });

test('deleteExpiredSessions deletes expired game and auth sessions only', async () => {
  const { db, calls } = fakeDb();
  const now = new Date('2026-12-03T10:00:00Z');
  assert.deepEqual(await deleteExpiredSessions(db, now), { expiredGames: 2, expiredAuth: 2 });
  assert.deepEqual(calls, [
    { op: 'gameSession.deleteMany', args: { where: { expiresAt: { lt: now } } } },
    { op: 'authSession.deleteMany', args: { where: { expiresAt: { lt: now } } } },
  ]);
});

test('runs every hour, not at start, and the timer does not keep the process alive', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const { db, calls } = fakeDb();
  const out = quiet();
  const stop = startSessionCleanup(db, {}, out);
  assert.ok(stop);
  assert.equal(SESSION_CLEANUP_MS, 3600000);
  assert.equal(calls.length, 0);
  mock.timers.tick(SESSION_CLEANUP_MS - 1);
  await flush();
  assert.equal(calls.length, 0);
  mock.timers.tick(1);
  await flush();
  assert.equal(calls.length, 5);
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(calls.length, 10);
  assert.equal(out.log.mock.callCount(), 2);
  stop!();
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(calls.length, 10, 'stopped');
});

test('the interval is unref()ed', () => {
  const unref = mock.fn();
  const fakeSetInterval = mock.method(globalThis, 'setInterval', () => ({ unref }) as never);
  try {
    startSessionCleanup(fakeDb().db, {}, quiet());
    assert.equal(unref.mock.callCount(), 1);
  } finally {
    fakeSetInterval.mock.restore();
  }
});

test('SESSION_CLEANUP=off starts nothing', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const { db, calls } = fakeDb();
  assert.equal(startSessionCleanup(db, { SESSION_CLEANUP: 'off' }, quiet()), undefined);
  mock.timers.tick(SESSION_CLEANUP_MS * 3);
  await flush();
  assert.equal(calls.length, 0);
});

test('a failed run is logged, never thrown, and the next hour runs again', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const { db, calls } = fakeDb({ fail: true });
  const out = quiet();
  const stop = startSessionCleanup(db, {}, out);
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(out.error.mock.callCount(), 1);
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(calls.length, 2, 'game delete attempted again in the next hour');
  assert.equal(out.error.mock.callCount(), 2);
  stop!();
});

test('a slow run is not overlapped by the next tick', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  let release!: () => void;
  let started = 0;
  const db = {
    gameSession: {
      deleteMany: () => {
        started++;
        return new Promise((r) => (release = () => r({ count: 0 })));
      },
    },
    authSession: { deleteMany: async () => ({ count: 0 }) },
    clientEvent: { findMany: async () => [] },
    sessionLog: { findMany: async () => [] },
  } as unknown as Db;
  const stop = startSessionCleanup(db, {}, quiet());
  mock.timers.tick(SESSION_CLEANUP_MS);
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(started, 1);
  release();
  await flush();
  await flush();
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(started, 2);
  stop!();
});

const DAY = 86400000;

test('retentionDays: defaults 90 and 180, positive integer overrides, anything else falls back', () => {
  assert.deepEqual(retentionDays({}), { clientEventDays: 90, sessionLogDays: 180 });
  assert.deepEqual(
    retentionDays({ CLIENT_EVENT_RETENTION_DAYS: '30', SESSION_LOG_RETENTION_DAYS: '365' }),
    { clientEventDays: 30, sessionLogDays: 365 },
  );
  for (const bad of ['', ' ', '0', '-5', '1.5', 'abc', 'Infinity'])
    assert.deepEqual(
      retentionDays({ CLIENT_EVENT_RETENTION_DAYS: bad, SESSION_LOG_RETENTION_DAYS: bad }),
      { clientEventDays: 90, sessionLogDays: 180 },
      bad,
    );
});

test('deleteOldLogs deletes at most one batch of old client events and session logs', async () => {
  const { db, calls } = fakeDb({ oldIds: ['a', 'b'] });
  const now = new Date('2026-12-03T10:00:00Z');
  const eventCutoff = new Date(now.getTime() - 90 * DAY);
  const logCutoff = new Date(now.getTime() - 180 * DAY);
  assert.deepEqual(await deleteOldLogs(db, now, {}), { oldClientEvents: 2, oldSessionLogs: 2 });
  assert.equal(RETENTION_BATCH, 5000);
  assert.deepEqual(calls, [
    {
      op: 'clientEvent.findMany',
      args: {
        where: { at: { lt: eventCutoff } },
        select: { id: true },
        orderBy: { at: 'asc' },
        take: 5000,
      },
    },
    {
      op: 'clientEvent.deleteMany',
      args: { where: { id: { in: ['a', 'b'] }, at: { lt: eventCutoff } } },
    },
    {
      op: 'sessionLog.findMany',
      args: {
        where: { lastActivityAt: { lt: logCutoff } },
        select: { id: true },
        orderBy: { lastActivityAt: 'asc' },
        take: 5000,
      },
    },
    {
      op: 'sessionLog.deleteMany',
      args: { where: { id: { in: ['a', 'b'] }, lastActivityAt: { lt: logCutoff } } },
    },
  ]);
});

test('deleteOldLogs honours env retention and batch size, and skips deletes when nothing is old', async () => {
  const { db, calls } = fakeDb();
  const now = new Date('2026-12-03T10:00:00Z');
  const env = { CLIENT_EVENT_RETENTION_DAYS: '7', SESSION_LOG_RETENTION_DAYS: '30' };
  assert.deepEqual(await deleteOldLogs(db, now, env, 10), {
    oldClientEvents: 0,
    oldSessionLogs: 0,
  });
  assert.deepEqual(
    calls.map((c) => c.op),
    ['clientEvent.findMany', 'sessionLog.findMany'],
  );
  const [ev, log] = calls.map((c) => c.args as { where: object; take: number });
  assert.deepEqual(ev.where, { at: { lt: new Date(now.getTime() - 7 * DAY) } });
  assert.deepEqual(log.where, { lastActivityAt: { lt: new Date(now.getTime() - 30 * DAY) } });
  assert.equal(ev.take, 10);
  assert.equal(log.take, 10);
});

test('runCleanup never touches LearningAttempt or ReviewProgress', async () => {
  const { db, calls } = fakeDb({ oldIds: ['x'] });
  const now = new Date('2026-12-03T10:00:00Z');
  assert.deepEqual(await runCleanup(db, now, {}), {
    expiredGames: 2,
    expiredAuth: 2,
    oldClientEvents: 1,
    oldSessionLogs: 1,
    expiredEmailCodes: 2,
  });
  assert.deepEqual(
    calls.map((c) => c.op),
    [
      'gameSession.deleteMany',
      'authSession.deleteMany',
      'clientEvent.findMany',
      'clientEvent.deleteMany',
      'sessionLog.findMany',
      'sessionLog.deleteMany',
      'emailCode.deleteMany',
    ],
  );
  assert.deepEqual(calls.at(-1)!.args, { where: { expiresAt: { lt: now } } });
});

test('the hourly run uses the injected clock and env for retention', async () => {
  mock.timers.enable({ apis: ['setInterval'] });
  const { db, calls } = fakeDb();
  const now = new Date('2027-06-01T00:00:00Z');
  const stop = startSessionCleanup(db, { CLIENT_EVENT_RETENTION_DAYS: '1' }, quiet(), () => now);
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.deepEqual(calls[0].args, { where: { expiresAt: { lt: now } } });
  const ev = calls.find((c) => c.op === 'clientEvent.findMany')!.args as { where: object };
  assert.deepEqual(ev.where, { at: { lt: new Date(now.getTime() - DAY) } });
  const log = calls.find((c) => c.op === 'sessionLog.findMany')!.args as { where: object };
  assert.deepEqual(log.where, { lastActivityAt: { lt: new Date(now.getTime() - 180 * DAY) } });
  stop!();
});
