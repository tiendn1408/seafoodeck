import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthSession } from './generated/prisma/client';
import { DAY, harness, student, type Spec } from './learning-harness';
import type { QuestCode } from './daily';
import { itemFingerprint } from './progress-fingerprint';
import { ProgressService } from './progress.service';

/** 10:00 in Vietnam on 25/12/2026. */
const T0 = Date.parse('2026-12-25T03:00:00.000Z');
const TODAY = '2026-12-25';
const species = (n: number, over: Partial<Spec> = {}): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `S${i}`, vi: `Loài S${i}`, image: true, ...over }));

type Answer = Record<string, unknown>;
/** A harness with a settable clock and short ways to start rounds and answer them. */
function setup(specs = species(12)) {
  const h = harness(specs);
  const clock = { now: T0 };
  h.learning.now = () => clock.now;
  let keys = 0;
  const start = async (mode: string, timed = false, actor: AuthSession = student) => {
    const none = undefined;
    const s = await h.learning.start(
      actor,
      mode,
      'en',
      none,
      none,
      none,
      false,
      none,
      8,
      timed && mode !== 'match',
    );
    const { qs } = h.last();
    const right = (i: number): Answer =>
      qs[i].type === 'match'
        ? { pairs: qs[i].pairs }
        : qs[i].type === 'flashcard'
          ? { rating: 'known' }
          : { optionId: qs[i].correct };
    const wrong = (i: number): Answer => ({
      optionId: qs[i].options!.find((o) => o.id !== qs[i].correct)!.id,
    });
    const send = (i: number, answer: Answer, key = `answer-key-${++keys}`) => {
      clock.now += 1000;
      return h.learning.submit(actor, s.id, `${s.id}-q${i}`, key, answer);
    };
    return { id: s.id, qs, right, wrong, send, ok: (i: number) => send(i, right(i)) };
  };
  const mark = (code: string, day = TODAY) => h.marks.find((m) => m.code === code && m.day === day);
  return { ...h, clock, start, mark };
}
const iso = (d: Date | null | undefined) => d?.toISOString();

test('speed points are stored for a quick correct answer, 0 for wrong, timeout and match', async () => {
  const h = setup();
  const s = await h.start('image', true);
  for (const i of [0, 1, 2]) await h.learning.shown(student, s.id, `${s.id}-q${i}`);
  await s.send(0, s.right(0));
  await s.send(1, s.wrong(1));
  h.clock.now += 20_000;
  await s.send(2, { timeout: true });
  await (await h.start('match')).ok(0);
  assert.deepEqual(
    h.logs.slice(0, 3).map((l) => [l.correct, l.skipped, l.speedPoints]),
    [
      [true, false, 9],
      [false, false, 0],
      [false, true, 0],
    ],
  );
  assert.equal(h.logs.length, 8);
  assert.ok(h.logs.slice(3).every((l) => l.correct && l.speedPoints === 0));
});

test('the plan is stored at the first answer that counts and kept for the day', async () => {
  const h = setup();
  const asked: number[] = [];
  let plan: QuestCode[] = ['review5', 'hs3'];
  h.service.questPlan = async (...args: unknown[]) => (asked.push(args[1] as number), plan);
  const s = await h.start('image');
  await s.send(0, { skip: true });
  assert.deepEqual([h.marks, asked], [[], []], 'a skip neither plans nor stores');
  await s.ok(1);
  const stored = { userId: 'u1', day: TODAY, doneAt: null, sessionId: null, points: 0 };
  assert.deepEqual(h.marks, [
    { ...stored, code: 'review5' },
    { ...stored, code: 'hs3' },
  ]);
  assert.deepEqual(asked, [h.clock.now], 'planned at the instant of the answer');
  plan = ['correct15', 'twoGames'];
  await s.ok(2);
  assert.equal(asked.length, 1, 'a planned day is not planned again');
  assert.deepEqual(
    h.marks.map((m) => m.code),
    ['review5', 'hs3'],
  );
  h.clock.now = T0 + DAY;
  await s.ok(3);
  assert.deepEqual(
    h.marks.filter((m) => m.day === '2026-12-26').map((m) => m.code),
    ['correct15', 'twoGames'],
  );
});

test('a timed-out answer stores no plan', async () => {
  const h = setup();
  const s = await h.start('image', true);
  await h.learning.shown(student, s.id, `${s.id}-q0`);
  h.clock.now += 20_000;
  await s.send(0, { timeout: true });
  assert.equal(h.logs.length, 1);
  assert.deepEqual(h.marks, []);
});

test('the plan counts items due before the answer, not after it', async () => {
  const h = setup();
  const real = new ProgressService(h.db, h.catalog);
  h.service.questPlan = (...args: unknown[]) =>
    real.questPlan(args[0] as AuthSession, args[1] as number);
  const s = await h.start('image');
  // Exactly five due items, the first being the one about to be answered.
  const ids = [
    s.qs[0].targetId,
    ...species(12)
      .map((x) => `item-${x.id}`)
      .filter((id) => id !== s.qs[0].targetId),
  ].slice(0, 5);
  for (const targetId of ids) {
    const id = targetId.replace('item-', '');
    h.progress.push({
      userId: 'u1',
      targetId,
      skill: 'image',
      stage: 0,
      dueAt: new Date(T0 - DAY),
      lastAttemptAt: new Date(T0 - 2 * DAY),
      lastSessionId: 'old',
      contentVersion: itemFingerprint([
        { kind: 'vi', label: `Loài ${id}` },
        { kind: 'en', label: `en ${id}` },
        { kind: 'ja', label: `ja ${id}` },
        { kind: 'scientific', label: `Genus${id} species` },
      ]),
      selfRated: false,
    });
  }
  await s.ok(0);
  assert.equal(h.marks[0].code, 'review5');
  assert.equal(
    (await real.questPlan(student, h.clock.now))[0],
    'correct15',
    'four are left due once the answer is in',
  );
});

test('a failing plan keeps the answer, stores no plan, and the next answer tries again', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {});
  const h = setup();
  const plan = h.service.questPlan;
  h.service.questPlan = async () => {
    throw new Error('db down');
  };
  const s = await h.start('image');
  const r = (await s.ok(0)) as Record<string, unknown>;
  assert.equal(r.correct, true);
  assert.equal(h.logs.length, 1);
  assert.deepEqual(h.marks, []);
  assert.equal(warned.mock.callCount(), 1);
  h.service.questPlan = plan;
  await s.ok(1);
  assert.equal(h.marks.length, 3);
});

test('a quest is done once, at the instant and in the session of the answer that did it', async () => {
  const h = setup();
  h.user.dailyGoal = 30;
  const s = await h.start('image');
  for (let i = 0; i < 7; i++) await s.ok(i);
  assert.equal(h.mark('goodRound')!.doneAt, null);
  assert.equal(h.mark('goodRound')!.points, 0);
  await s.ok(7);
  const done = { ...h.mark('goodRound')! };
  assert.equal(iso(done.doneAt), iso(h.logs.at(-1)!.at));
  assert.equal(done.sessionId, s.id);
  assert.equal(done.points, 30);
  const again = await h.start('image');
  for (let i = 0; i < 8; i++) await again.ok(i);
  assert.deepEqual(h.mark('goodRound'), done);
  assert.equal(h.mark('correct15')!.sessionId, again.id);
});

test('the same key twice, and two tabs answering at once, award once', async () => {
  const h = setup();
  const s = await h.start('image');
  for (let i = 0; i < 9; i++) await s.ok(i);
  const before = h.marks.map((m) => ({ ...m }));
  assert.equal(h.mark('goal'), undefined);
  // Both requests read the question as open; the second write fails with P2002.
  const [a, b] = await Promise.all([
    s.send(9, s.right(9), 'same-key-1'),
    s.send(9, s.right(9), 'same-key-2'),
  ]);
  assert.deepEqual(a, b);
  const after = h.marks.map((m) => ({ ...m }));
  assert.equal(h.logs.length, 10);
  assert.equal(after.filter((m) => m.code === 'goal').length, 1);
  assert.equal(after.length, before.length + 1);
  await s.send(9, s.right(9), 'same-key-1');
  assert.deepEqual(h.marks, after);
  assert.equal(h.logs.length, 10);
});

test('the goal is marked at the 10th answered row and not again after it is raised', async () => {
  const h = setup();
  const s = await h.start('image');
  await s.send(0, { skip: true });
  await s.send(1, s.wrong(1));
  for (let i = 2; i < 10; i++) await s.ok(i);
  assert.equal(h.mark('goal'), undefined, 'nine answered, one skipped');
  const next = await h.start('image');
  await next.ok(0);
  const goal = { ...h.mark('goal')! };
  assert.deepEqual(goal, {
    userId: 'u1',
    day: TODAY,
    code: 'goal',
    doneAt: h.logs.at(-1)!.at,
    sessionId: next.id,
    points: 0,
  });
  h.user.dailyGoal = 20;
  for (let i = 1; i < 10; i++) await next.ok(i);
  await (await h.start('image')).ok(0);
  assert.equal(h.logs.filter((l) => !l.skipped).length, 20);
  assert.equal(h.marks.filter((m) => m.code === 'goal').length, 1);
  assert.deepEqual(h.mark('goal'), goal);
});

test('a goal lowered below the count is marked by the next answer', async () => {
  const h = setup();
  h.user.dailyGoal = 20;
  const s = await h.start('image');
  for (let i = 0; i < 10; i++) await s.ok(i);
  const next = await h.start('image');
  await next.ok(0);
  assert.equal(h.mark('goal'), undefined);
  h.user.dailyGoal = 10;
  await next.ok(1);
  assert.equal(h.mark('goal')!.sessionId, next.id);
});

test('a match question counts each pair and evaluates marks once', async () => {
  const h = setup();
  await (await h.start('match')).ok(0);
  assert.equal(h.logs.length, 5);
  assert.equal(h.reads.log, 1);
  assert.equal(h.mark('goal'), undefined);
  const second = await h.start('match');
  await second.ok(0);
  assert.equal(h.mark('goal')!.sessionId, second.id);
});

test('a round across midnight counts each answer in its own Vietnam day', async () => {
  const h = setup();
  h.user.dailyGoal = 5;
  h.clock.now = Date.parse('2026-12-25T16:59:55.500Z');
  const s = await h.start('image');
  // Four answers up to 23:59:59.500, the rest in the next day.
  for (let i = 0; i < 8; i++) await s.ok(i);
  assert.equal(h.mark('goal'), undefined);
  assert.equal(h.mark('goal', '2026-12-26'), undefined);
  await s.ok(8);
  assert.equal(h.mark('goal'), undefined);
  assert.equal(iso(h.mark('goal', '2026-12-26')!.doneAt), '2026-12-25T17:00:04.500Z');
  assert.equal(h.marks.filter((m) => m.day === TODAY).length, 3);
});

test('a trial learner writes nothing', async () => {
  const h = setup();
  let asked = 0;
  h.service.questPlan = async () => (asked++, ['correct15']);
  const trial = { ...student, role: 'learner', userId: null } as AuthSession;
  const s = await h.start('image', false, trial);
  for (let i = 0; i < 10; i++) await s.ok(i);
  assert.deepEqual([h.logs.length, h.marks.length, asked], [0, 0, 0]);
});

test('the review schedule and the response are the same with and without marks', async () => {
  const run = async (plan: QuestCode[]) => {
    const h = setup(species(3));
    h.user.dailyGoal = plan.length ? 1 : 30;
    h.service.questPlan = async () => plan;
    const s = await h.start('image');
    const byTarget = s.qs
      .map((q, i) => ({ q, i }))
      .sort((a, b) => a.q.targetId.localeCompare(b.q.targetId));
    const keys: string[] = [];
    for (const { i } of byTarget) keys.push(Object.keys((await s.ok(i)) as object).join());
    return { progress: h.progress, keys, marks: h.marks.length };
  };
  const [none, some] = [await run([]), await run(['twoGames', 'hs3'])];
  assert.deepEqual([none.marks, some.marks], [0, 3]);
  assert.deepEqual(some.progress, none.progress);
  assert.deepEqual(some.keys, none.keys);
});

test('questPlan offers goodRound and hs3 only for what the release can play', async () => {
  const seen = async (h: ReturnType<typeof setup>) => {
    const svc = new ProgressService(h.db, h.catalog);
    const codes = new Set<string>();
    for (let d = 0; d < 3; d++)
      for (const c of await svc.questPlan(student, T0 + d * DAY)) codes.add(c);
    return [...codes].sort();
  };
  assert.deepEqual(await seen(setup(species(8))), ['correct15', 'goodRound', 'twoGames']);
  assert.deepEqual(await seen(setup(species(7))), ['correct15', 'twoGames']);
  // A mixed round asks by name as well, so photos are not needed for eight questions.
  assert.deepEqual(await seen(setup(species(8, { image: false }))), [
    'correct15',
    'goodRound',
    'twoGames',
  ]);
  // Draft cases count in an internal release only, as in the rounds themselves.
  const h = setup(species(8));
  h.cases.push(...['S0', 'S1', 'S2'].map((id) => ({ revisionId: `rev-${id}`, status: 'draft' })));
  assert.deepEqual(await seen(h), ['correct15', 'goodRound', 'twoGames']);
  h.release.internal = true;
  assert.deepEqual(await seen(h), ['correct15', 'goodRound', 'hs3', 'twoGames']);
  // The eighth species has one name in every language: only its photo can ask it. As a draft it
  // counts in an internal release only.
  const same = { vi: 'Surimi', en: 'Surimi', ja: 'Surimi', scientific: 'Surimi' };
  const drafts = setup([...species(7), { id: 'X', ...same, image: true, imageStatus: 'draft' }]);
  assert.deepEqual(await seen(drafts), ['correct15', 'twoGames']);
  drafts.release.internal = true;
  assert.deepEqual(await seen(drafts), ['correct15', 'goodRound', 'twoGames']);
});
