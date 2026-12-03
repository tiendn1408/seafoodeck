import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HTTP_CODE_METADATA } from '@nestjs/common/constants';
import type { HttpException } from '@nestjs/common';
import type { Db } from './db';
import type { ActorRequest } from './security';
import type { ProgressService } from './progress.service';
import {
  CLIENT_EVENT_MESSAGE_MAX,
  CLIENT_EVENT_PAGE_MAX,
  CLIENT_EVENTS_PER_HOUR,
  cleanPage,
  parseClientEvent,
  stripUrlParts,
} from './client-events';
import { ClientEventsController } from './client-events.controller';
import { CLIENT_EVENT_LOG_LIMIT, ManagerController } from './manager.controller';

const NOW = Date.parse('2026-12-04T03:00:00.000Z');
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';

const status = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return (e as HttpException).getStatus();
  }
  return 200;
};
const message = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return (e as HttpException).getStatus();
  }
  return 'ok';
};

// ---- pure parsing ----

test('stripUrlParts drops the query and hash of every URL or path in a text', () => {
  assert.equal(
    stripUrlParts('Failed to load https://x.test/a/b.js?token=SECRET#frag at line 3'),
    'Failed to load https://x.test/a/b.js at line 3',
  );
  assert.equal(stripUrlParts('GET /learning/sessions?q=tôm 500'), 'GET /learning/sessions 500');
  assert.equal(stripUrlParts('/study#hash'), '/study');
  assert.equal(stripUrlParts('TypeError: x is undefined'), 'TypeError: x is undefined');
});

test('cleanPage keeps the path only, at most 200 characters', () => {
  assert.equal(cleanPage('https://hoc.example/app/?u=owner#study'), '/app/');
  assert.equal(cleanPage('/study?x=1#y'), '/study');
  assert.equal(cleanPage('#study'), null);
  assert.equal(cleanPage('/' + 'a'.repeat(500))?.length, CLIENT_EVENT_PAGE_MAX);
  assert.equal(cleanPage(undefined), null);
  assert.equal(cleanPage(''), null);
});

test('parseClientEvent validates kind and message, cuts and strips, drops unknown keys', () => {
  assert.equal(
    message(() => parseClientEvent(null)),
    400,
  );
  assert.equal(
    message(() => parseClientEvent([])),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'warn', message: 'x' })),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'error' })),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'error', message: '   ' })),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'error', message: 5 })),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'api', message: 'x', page: 3 })),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'api', message: 'x', sessionId: 3 })),
    400,
  );
  assert.equal(
    message(() => parseClientEvent({ kind: 'api', message: 'x', sessionId: 'a'.repeat(65) })),
    400,
  );
  const long = 'Boom https://x.test/path?secret=' + 'z'.repeat(400) + ' tail ' + 'y'.repeat(300);
  const got = parseClientEvent({
    kind: 'unhandledrejection',
    message: long,
    page: 'https://hoc.example/?token=t#study',
    sessionId: 'gs-1',
    answer: 'Cá ngừ',
    username: 'owner',
  });
  assert.equal(got.kind, 'unhandledrejection');
  assert.equal(got.message.length, CLIENT_EVENT_MESSAGE_MAX);
  assert.ok(got.message.startsWith('Boom https://x.test/path tail '));
  assert.ok(!got.message.includes('secret'));
  assert.equal(got.page, '/');
  assert.equal(got.sessionId, 'gs-1');
  assert.deepEqual(Object.keys(got).sort(), ['kind', 'message', 'page', 'sessionId']);
  assert.deepEqual(parseClientEvent({ kind: 'api', message: ' POST /x 500 ' }), {
    kind: 'api',
    message: 'POST /x 500',
    page: null,
    sessionId: null,
  });
});

// ---- POST /client-events ----

interface EventRow {
  id: string;
  userId: string;
  actorId: string;
  sessionId: string | null;
  kind: string;
  message: string;
  page: string | null;
  userAgent: string;
  at: Date;
}
type Where = Record<string, unknown>;
let events: EventRow[] = [];
let nextId = 0;
const sessionLogs = [
  { id: 'gs-own', userId: 's1' },
  { id: 'gs-other', userId: 's2' },
];
const matchEvent = (w: Where) => (e: EventRow) => {
  if (w.actorId !== undefined && e.actorId !== w.actorId) return false;
  if (w.userId !== undefined && e.userId !== w.userId) return false;
  const at = w.at as { gte?: Date } | undefined;
  if (at?.gte && e.at < at.gte) return false;
  return true;
};
const eventQueries: Record<string, unknown>[] = [];
const users = [
  { id: 's1', role: 'student', disabledAt: null },
  { id: 's2', role: 'student', disabledAt: null },
  { id: 's3', role: 'student', disabledAt: new Date(NOW - DAY) },
  { id: 'm1', role: 'manager', disabledAt: null },
  { id: 'a1', role: 'admin', disabledAt: null },
];
const db = {
  clientEvent: {
    count: async (arg: { where: Where }) => events.filter(matchEvent(arg.where)).length,
    create: async (arg: { data: Omit<EventRow, 'id'> }) => {
      const row = { id: 'ev-' + String(nextId++).padStart(3, '0'), ...arg.data };
      events.push(row);
      return row;
    },
    findMany: async (arg: { where: Where; orderBy: Record<string, 'desc'>[]; take: number }) => {
      eventQueries.push(arg);
      return events
        .filter(matchEvent(arg.where))
        .sort((a, b) => b.at.getTime() - a.at.getTime() || (a.id < b.id ? 1 : -1))
        .slice(0, arg.take);
    },
  },
  sessionLog: {
    findFirst: async (arg: { where: { id: string; userId: string } }) =>
      sessionLogs.find((s) => s.id === arg.where.id && s.userId === arg.where.userId) ?? null,
  },
  user: {
    findUnique: async (arg: { where: { id: string } }) =>
      users.find((u) => u.id === arg.where.id) ?? null,
  },
} as unknown as Db;

const req = (
  role: string,
  userId: string | null,
  actorId = 'auth-' + (userId ?? role),
  ua = IPHONE,
) =>
  ({
    actor: {
      id: actorId,
      role,
      userId,
      internal: false,
      csrf: 'c',
      expiresAt: new Date(NOW + DAY),
    },
    headers: { 'user-agent': ua },
  }) as unknown as ActorRequest;
const post = new ClientEventsController(db);
let clock = NOW;
post.now = () => clock;
const reset = () => {
  events = [];
  nextId = 0;
  clock = NOW;
};

test('POST /client-events answers 204 with no body', async () => {
  reset();
  assert.equal(
    Reflect.getMetadata(HTTP_CODE_METADATA, ClientEventsController.prototype.create),
    204,
  );
  assert.equal(await post.create(req('student', 's1'), { kind: 'error', message: 'x' }), undefined);
});

test('POST /client-events: student only', async () => {
  reset();
  for (const [role, userId] of [
    ['learner', null],
    ['guest', null],
    ['manager', 'm1'],
    ['admin', 'a1'],
    ['editor', 'e1'],
    ['reviewer', 'x'],
    ['publisher', 'x'],
  ] as const)
    assert.equal(
      await status(() => post.create(req(role, userId), { kind: 'error', message: 'x' })),
      403,
      role,
    );
  assert.equal(events.length, 0);
});

test('POST /client-events stores the cleaned event with the server-side UA and actor', async () => {
  reset();
  await post.create(req('student', 's1', 'auth-1', 'U'.repeat(300)), {
    kind: 'api',
    message: 'POST /learning/sessions?mode=image 503',
    page: '/?u=1#study',
    sessionId: 'gs-own',
    userAgent: 'client says something else',
    userId: 's2',
  });
  assert.equal(events.length, 1);
  const { id, ...row } = events[0];
  assert.ok(id);
  assert.deepEqual(row, {
    userId: 's1',
    actorId: 'auth-1',
    sessionId: 'gs-own',
    kind: 'api',
    message: 'POST /learning/sessions 503',
    page: '/',
    userAgent: 'U'.repeat(200),
    at: new Date(NOW),
  });
});

test("POST /client-events keeps a sessionId only when it is the student's own session", async () => {
  reset();
  await post.create(req('student', 's1'), { kind: 'error', message: 'a', sessionId: 'gs-other' });
  await post.create(req('student', 's1'), { kind: 'error', message: 'b', sessionId: 'gs-gone' });
  await post.create(req('student', 's1'), { kind: 'error', message: 'c', sessionId: 'gs-own' });
  assert.deepEqual(
    events.map((e) => e.sessionId),
    [null, null, 'gs-own'],
  );
});

test('POST /client-events: 20 per hour per auth session, then 429; the window slides', async () => {
  reset();
  const body = { kind: 'error', message: 'x' };
  for (let i = 0; i < CLIENT_EVENTS_PER_HOUR; i++) {
    clock = NOW + i * MIN;
    assert.equal(await status(() => post.create(req('student', 's1', 'auth-A'), body)), 200);
  }
  assert.equal(CLIENT_EVENTS_PER_HOUR, 20);
  assert.equal(await status(() => post.create(req('student', 's1', 'auth-A'), body)), 429);
  assert.equal(events.length, 20);
  // Another sign-in of the same student has its own allowance.
  assert.equal(await status(() => post.create(req('student', 's1', 'auth-B'), body)), 200);
  // An hour after the first event, one slot is free again.
  clock = NOW + HOUR + 1;
  assert.equal(await status(() => post.create(req('student', 's1', 'auth-A'), body)), 200);
  assert.equal(await status(() => post.create(req('student', 's1', 'auth-A'), body)), 429);
});

test('POST /client-events: invalid bodies are 400 and store nothing', async () => {
  reset();
  assert.equal(
    await status(() => post.create(req('student', 's1'), { kind: 'x', message: 'y' })),
    400,
  );
  assert.equal(await status(() => post.create(req('student', 's1'), 'text')), 400);
  assert.equal(events.length, 0);
});

// ---- GET /manager/learners/:id/client-events ----

const manager = new ManagerController(db, {} as ProgressService);
manager.now = () => NOW;
const seed = () => {
  reset();
  for (let i = 0; i < 25; i++)
    events.push({
      id: 'e-' + String(i).padStart(2, '0'),
      userId: 's1',
      actorId: 'auth-s1',
      sessionId: i === 0 ? 'gs-own' : null,
      kind: i % 2 ? 'error' : 'api',
      message: 'm' + i,
      page: i === 0 ? '/' : null,
      userAgent: IPHONE,
      at: new Date(NOW - i * MIN),
    });
  events.push({
    id: 'e-other',
    userId: 's2',
    actorId: 'auth-s2',
    sessionId: null,
    kind: 'error',
    message: 'other',
    page: null,
    userAgent: '',
    at: new Date(NOW),
  });
  events.push({
    id: 'e-locked',
    userId: 's3',
    actorId: 'auth-s3',
    sessionId: null,
    kind: 'error',
    message: 'locked',
    page: null,
    userAgent: '',
    at: new Date(NOW),
  });
};

test('manager client events: only manager and admin; non-student ids are 404', async () => {
  seed();
  for (const r of [
    req('student', 's1'),
    req('learner', null),
    req('guest', null),
    req('editor', 'e1'),
    req('reviewer', 'x'),
    req('publisher', 'x'),
  ])
    assert.equal(await status(() => manager.clientEvents(r, 's1')), 403, r.actor.role);
  for (const r of [req('manager', 'm1'), req('admin', 'a1')])
    assert.equal(await status(() => manager.clientEvents(r, 's1')), 200, r.actor.role);
  for (const id of ['m1', 'a1', 'missing'])
    assert.equal(await status(() => manager.clientEvents(req('manager', 'm1'), id)), 404, id);
});

test('manager client events: 20 newest of that learner only, with device label', async () => {
  seed();
  const { events: got } = await manager.clientEvents(req('manager', 'm1'), 's1');
  assert.equal(CLIENT_EVENT_LOG_LIMIT, 20);
  assert.equal(got.length, 20);
  assert.deepEqual(eventQueries.at(-1), {
    where: { userId: 's1' },
    orderBy: [{ at: 'desc' }, { id: 'desc' }],
    take: 20,
  });
  assert.deepEqual(got[0], {
    id: 'e-00',
    kind: 'api',
    message: 'm0',
    page: '/',
    at: new Date(NOW).toISOString(),
    sessionId: 'gs-own',
    device: 'Safari · iPhone',
  });
  assert.equal(got[1].page, null);
  assert.ok(got.every((e) => e.id.startsWith('e-') && e.id !== 'e-other'));
  assert.ok(!/userAgent|actorId|userId/.test(JSON.stringify(got)));
  // A locked learner's events stay viewable; a learner with none gets an empty list.
  assert.equal((await manager.clientEvents(req('manager', 'm1'), 's3')).events.length, 1);
  events = events.filter((e) => e.userId !== 's2');
  assert.deepEqual(await manager.clientEvents(req('manager', 'm1'), 's2'), { events: [] });
});
