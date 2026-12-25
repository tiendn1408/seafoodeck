import 'reflect-metadata';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { Module, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { AuthSession } from './generated/prisma/client';
import { Db } from './db';
import { DAY, harness, student, type Spec, type StoredLog } from './learning-harness';
import { MeController, MeProgressController } from './me.controller';
import { ProgressService } from './progress.service';
import { Auth, LoginLimiter } from './security';

/** 10:00 in Vietnam on 25/12/2026. */
const T0 = Date.parse('2026-12-25T03:00:00.000Z');
const TODAY = '2026-12-25';
const species = (n: number): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `S${i}`, vi: `Loài S${i}`, image: true }));

/** The real service over the in-memory Db that Learning writes to. */
function setup() {
  const h = harness(species(12));
  const clock = { now: T0 };
  h.learning.now = () => clock.now;
  const svc = new ProgressService(h.db, h.catalog);
  let keys = 0;
  /** Plays the first `n` questions of an untimed image round, one second apart. */
  const play = async (n: number, wrong = 0) => {
    const s = await h.learning.start(
      student,
      'image',
      'en',
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      8,
      false,
    );
    const { qs } = h.last();
    for (let i = 0; i < n; i++) {
      clock.now += 1000;
      const q = qs[i];
      const optionId = i < wrong ? q.options!.find((o) => o.id !== q.correct)!.id : q.correct;
      await h.learning.submit(student, s.id, `${s.id}-q${i}`, `answer-key-${++keys}`, { optionId });
    }
    return s.id;
  };
  let rows = 0;
  /** Adds logged rows directly, for history the round player would take long to build. */
  const add = (over: Record<string, unknown> = {}) =>
    h.logs.push({
      userId: 'u1',
      sessionId: 'old',
      questionId: `old-${++rows}`,
      targetId: 'item-S0',
      skill: 'image',
      mode: 'image',
      isReview: false,
      attemptNumber: 1,
      correct: true,
      skipped: false,
      selfRated: false,
      speedPoints: 0,
      at: new Date(T0 - 3 * DAY),
      ...over,
    } as StoredLog);
  const daily = (session?: string, actor: AuthSession = student) =>
    svc.daily(actor, session, clock.now);
  return { ...h, clock, svc, play, add, daily };
}
const open = (code: string, label: string, target: number, done = 0) => ({
  code,
  label,
  done,
  target,
  points: 30,
  completed: false,
});

test('a brand-new student: zeros, first level, seven empty days, provisional quests', async () => {
  const h = setup();
  const r = await h.daily();
  assert.deepEqual(r, {
    goal: 10,
    answeredToday: 0,
    points: 0,
    level: { name: 'Tập sự', from: 0, next: { name: 'Thuyền viên', from: 500 } },
    days: [19, 20, 21, 22, 23, 24, 25].map((d) => ({ day: `2026-12-${d}`, answered: 0 })),
    quests: [
      open('correct15', 'Trả lời đúng 15 câu', 15),
      open('twoGames', 'Chơi 2 kiểu bài khác nhau', 2),
      open('goodRound', 'Đúng 8 câu trong một lượt', 8),
    ],
  });
  assert.equal('round' in r, false);
  assert.deepEqual(h.marks, []);
});

test('points are every logged row by its rule plus every done mark', async () => {
  const h = setup();
  h.add({ speedPoints: 7 });
  h.add({ selfRated: true, correct: false });
  h.add({ correct: false });
  h.add({ correct: false, skipped: true });
  h.add({ userId: 'u2', speedPoints: 9 });
  const base = { userId: 'u1', sessionId: 'old', doneAt: new Date(T0 - 3 * DAY) };
  h.marks.push(
    { ...base, day: '2026-12-22', code: 'hs3', points: 30 },
    { ...base, day: '2026-12-22', code: 'goal', points: 0 },
    { ...base, day: '2026-12-22', code: 'review5', points: 0, doneAt: null, sessionId: null },
    { ...base, userId: 'u2', day: '2026-12-22', code: 'hs3', points: 30 },
  );
  const r = await h.daily();
  assert.equal(r.points, 17 + 5 + 30);
  assert.equal(r.answeredToday, 0);
  assert.deepEqual(r.days[3], { day: '2026-12-22', answered: 3 });
});

test('stored quests are shown, in a fixed order, instead of a new plan', async () => {
  const h = setup();
  await h.play(4);
  h.svc.questPlan = async () => assert.fail('a planned day is not planned again');
  const want = [
    open('correct15', 'Trả lời đúng 15 câu', 15, 4),
    open('twoGames', 'Chơi 2 kiểu bài khác nhau', 2, 1),
    open('goodRound', 'Đúng 8 câu trong một lượt', 8, 4),
  ];
  assert.deepEqual((await h.daily()).quests, want);
  h.marks.reverse();
  assert.deepEqual((await h.daily()).quests, want);
});

test('a done quest stays done at its target, whatever the log would say now', async () => {
  const h = setup();
  h.marks.push({
    userId: 'u1',
    day: TODAY,
    code: 'goodRound',
    doneAt: new Date(T0),
    sessionId: 's',
    points: 30,
  });
  assert.deepEqual((await h.daily()).quests, [
    { ...open('goodRound', 'Đúng 8 câu trong một lượt', 8, 8), completed: true },
  ]);
});

test('a failing plan leaves the quests out and returns the rest', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  const h = setup();
  h.add();
  h.svc.questPlan = async () => {
    throw new Error('db down');
  };
  const r = await h.daily();
  assert.deepEqual(r.quests, []);
  assert.equal(r.points, 10);
  assert.equal(warned.mock.callCount(), 1);
});

test('round: what the session gave, the day it ran in and the current goal', async () => {
  const h = setup();
  // 390 points before the round: 390 + 90 + 30 crosses 500.
  for (let i = 0; i < 39; i++) h.add();
  await h.play(1, 1);
  const id = await h.play(10, 1);
  const r = await h.daily(id);
  assert.deepEqual(r.round, {
    points: 90,
    goalReached: true,
    goalDay: TODAY,
    goalIsToday: true,
    quests: [{ code: 'goodRound', label: 'Đúng 8 câu trong một lượt', points: 30 }],
    levelUp: 'Thuyền viên',
    day: TODAY,
    isToday: true,
    answered: 11,
    goal: 10,
  });
  assert.equal(r.points, 510);
  assert.equal(r.level.name, 'Thuyền viên');
  h.user.dailyGoal = 20;
  const raised = await h.daily(id);
  assert.equal(raised.goal, 20);
  assert.equal(raised.round!.goal, 20);
  assert.equal(raised.round!.goalReached, true);
});

test('round: null for an unknown session and for another student', async () => {
  const h = setup();
  h.add({ userId: 'u2', sessionId: 'theirs' });
  assert.equal((await h.daily('nope')).round, null);
  const r = await h.daily('theirs');
  assert.equal(r.round, null);
  assert.equal(r.points, 0);
});

test('round: finished just before midnight, read after it, is not today', async () => {
  const h = setup();
  h.clock.now = Date.parse('2026-12-25T16:59:50.000Z');
  const id = await h.play(5);
  assert.equal((await h.daily(id)).round!.isToday, true);
  h.clock.now = Date.parse('2026-12-25T17:00:00.000Z');
  const r = await h.daily(id);
  assert.equal(r.round!.day, TODAY);
  assert.equal(r.round!.isToday, false);
  assert.equal(r.round!.answered, 5);
  assert.equal(r.answeredToday, 0);
  assert.equal(
    r.quests.every((q) => q.done === 0 && !q.completed),
    true,
  );
});

test('round: a goal reached before midnight keeps its own day', async () => {
  const h = setup();
  await h.play(2);
  // The 10th answer of the 25th is at 23:59:59, then two after midnight.
  h.clock.now = Date.parse('2026-12-25T16:59:51.000Z');
  const id = await h.play(10);
  const { round } = await h.daily(id);
  assert.equal(round!.day, '2026-12-26');
  assert.equal(round!.isToday, true);
  assert.equal(round!.answered, 2);
  assert.equal(round!.goalReached, true);
  assert.equal(round!.goalDay, TODAY);
  assert.equal(round!.goalIsToday, false);
});

test('a day holding only the goal mark still shows the provisional quests', async () => {
  const h = setup();
  h.add();
  const before = await h.daily();
  h.marks.push({
    userId: 'u1',
    day: TODAY,
    code: 'goal',
    doneAt: new Date(T0),
    sessionId: 'old',
    points: 0,
  });
  const after = await h.daily();
  assert.equal(after.quests.length, 3);
  assert.deepEqual(after.quests, before.quests);
  assert.equal(after.points, before.points);
});

test('daily only reads, and reads the log with a select', async () => {
  const h = setup();
  const id = await h.play(3);
  const ops: string[] = [];
  let logArgs: { where: unknown; select?: Record<string, boolean> } | undefined;
  const spy = new Proxy(h.db, {
    get: (db, model) => {
      const target = db[model as keyof Db] as unknown;
      if (typeof target !== 'object' || target === null) {
        ops.push(String(model));
        return target;
      }
      return new Proxy(target as Record<string, (a: unknown) => unknown>, {
        get: (m, op) => (args: unknown) => {
          ops.push(String(op));
          if (model === 'learningAttempt') logArgs = args as typeof logArgs;
          return m[String(op)](args);
        },
      });
    },
  });
  const svc = new ProgressService(spy, h.catalog);
  await svc.daily(student, id, h.clock.now);
  h.marks.length = 0;
  await svc.daily(student, undefined, h.clock.now);
  assert.ok(ops.length > 5);
  assert.deepEqual(
    ops.filter((op) => !/^(find(Many|Unique|First)|count)$/.test(op)),
    [],
  );
  assert.deepEqual(h.marks, []);
  assert.deepEqual(logArgs!.where, { userId: 'u1' });
  assert.ok(logArgs!.select);
  for (const unused of ['label', 'targetId', 'contentVersion', 'releaseId'])
    assert.equal(logArgs!.select[unused], undefined);
});

// ---- over HTTP, with the app's own ValidationPipe options ----

async function http(t: TestContext, role: string) {
  const user = {
    id: 'u1',
    username: 'an',
    displayName: 'An' as string | null,
    role,
    mustChangePassword: false,
    disabledAt: null,
    dailyGoal: 10,
  };
  const updates: unknown[] = [];
  const asked: unknown[] = [];
  const db = {
    user: {
      findUnique: async () => ({ ...user }),
      update: async ({ data }: { data: object }) => {
        updates.push(data);
        return { ...Object.assign(user, data) };
      },
    },
  };
  const auth = {
    actor: async () => ({ id: 'a1', role, userId: role === 'learner' ? null : 'u1' }),
    checkWrite: () => undefined,
  };
  @Module({
    controllers: [MeController, MeProgressController],
    providers: [
      { provide: Db, useValue: db },
      { provide: Auth, useValue: auth },
      { provide: LoginLimiter, useValue: {} },
      {
        provide: ProgressService,
        useValue: { daily: async (_a: unknown, session: unknown) => (asked.push(session), {}) },
      },
    ],
  })
  class TestModule {}
  const app = await NestFactory.create(TestModule, { logger: false });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const url = await app.getUrl();
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(url + path, {
      method: body === undefined ? 'GET' : 'PATCH',
      headers: { 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  return { call, user, updates, asked };
}

test('GET /me/daily: session is optional and must be a UUID', async (t) => {
  const { call, asked } = await http(t, 'student');
  const id = '3f2b8c1e-5a4d-4c7b-9e21-0a1b2c3d4e5f';
  assert.equal((await call('/me/daily')).status, 200);
  assert.equal((await call(`/me/daily?session=${id}`)).status, 200);
  for (const bad of ['', 'abc', `${id}x`, `${id}&session=${id}`])
    assert.equal((await call(`/me/daily?session=${bad}`)).status, 400, bad);
  assert.deepEqual(asked, [undefined, id]);
});

test('GET /me/daily refuses trial, manager and admin sessions', async (t) => {
  for (const role of ['learner', 'manager', 'admin']) {
    const { call, asked } = await http(t, role);
    assert.equal((await call('/me/daily')).status, 403, role);
    assert.deepEqual(asked, []);
  }
});

test('PATCH /me: the goal is exactly 10, 20 or 30, as a number', async (t) => {
  const { call, updates } = await http(t, 'student');
  assert.equal((await call('/me')).body.dailyGoal, 10);
  for (const dailyGoal of [20, 30, 10]) {
    const r = await call('/me', { dailyGoal });
    assert.equal(r.status, 200);
    assert.equal(r.body.dailyGoal, dailyGoal);
  }
  assert.deepEqual(updates, [{ dailyGoal: 20 }, { dailyGoal: 30 }, { dailyGoal: 10 }]);
  for (const dailyGoal of [15, 0, -10, 10.5, '20', null, true, [20], {}])
    assert.equal((await call('/me', { dailyGoal })).status, 400, JSON.stringify(dailyGoal));
  assert.equal(updates.length, 3);
});

test('PATCH /me: goal and display name change independently or together', async (t) => {
  const { call, updates } = await http(t, 'student');
  const goal = await call('/me', { dailyGoal: 20 });
  assert.deepEqual([goal.body.displayName, goal.body.dailyGoal], ['An', 20]);
  const name = await call('/me', { displayName: ' Bình ' });
  assert.deepEqual([name.body.displayName, name.body.dailyGoal], ['Bình', 20]);
  const both = await call('/me', { displayName: null, dailyGoal: 30 });
  assert.deepEqual([both.body.displayName, both.body.dailyGoal], [null, 30]);
  assert.deepEqual(updates, [
    { dailyGoal: 20 },
    { displayName: 'Bình' },
    { displayName: null, dailyGoal: 30 },
  ]);
  assert.equal((await call('/me', {})).status, 200);
  assert.equal((await call('/me', { displayName: 'X', dailyGoal: 15 })).status, 400);
  assert.equal(updates.length, 3, 'nothing is written by an empty or refused request');
});

test('/me of other roles has no goal and refuses one', async (t) => {
  for (const role of ['manager', 'admin']) {
    const { call, updates } = await http(t, role);
    assert.equal('dailyGoal' in (await call('/me')).body, false);
    assert.equal((await call('/me', { displayName: 'X', dailyGoal: 20 })).status, 400);
    assert.deepEqual(updates, []);
    const named = await call('/me', { displayName: 'X' });
    assert.equal(named.status, 200);
    assert.equal('dailyGoal' in named.body, false);
  }
});
