/**
 * Hourly in-process cleanup of expired auth and game sessions: started from main.ts, off with
 * SESSION_CLEANUP=off, never keeps the process alive, and a failed run never crashes the API.
 * It deletes only AuthSession and GameSession rows (SessionLog and LearningAttempt have no
 * foreign key to them and are never touched).
 */
import { test, mock, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { deleteExpiredSessions, startSessionCleanup, SESSION_CLEANUP_MS } from './session-cleanup';
import type { Db } from './db';

afterEach(() => mock.timers.reset());

function fakeDb(opts: { fail?: boolean } = {}) {
  const calls: { op: string; args: unknown }[] = [];
  const record = (op: string) => async (args: unknown) => {
    calls.push({ op, args });
    if (opts.fail) throw new Error('db down');
    return { count: 2 };
  };
  const db = {
    gameSession: { deleteMany: record('gameSession.deleteMany') },
    authSession: { deleteMany: record('authSession.deleteMany') },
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
  assert.equal(calls.length, 2);
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(calls.length, 4);
  assert.equal(out.log.mock.callCount(), 2);
  stop!();
  mock.timers.tick(SESSION_CLEANUP_MS);
  await flush();
  assert.equal(calls.length, 4, 'stopped');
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
