import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { harness, staff, student, type Spec } from './learning-harness';
import { OPTION_COUNT, QUICK_ROUND_MAX } from './learning';
import { QUICK_LIMIT_MS } from './session-clock';

const species = (n: number, over: Partial<Spec> = {}): Spec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `S${i}`,
    vi: `Loài S${i}`,
    family: 'Fam',
    image: true,
    audio: true,
    ...over,
  }));
const start = (h: ReturnType<typeof harness>, mode: string, timed = false) =>
  h.learning.start(
    student,
    mode,
    'en',
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    8,
    timed,
  );

test('constants', () => {
  assert.equal(QUICK_ROUND_MAX, 10);
  assert.equal(OPTION_COUNT, 4);
  assert.equal(QUICK_LIMIT_MS, 10_000);
});

test('image: 12 photo species give 10 distinct questions of 4 options, each with quick', async () => {
  const h = harness(species(12));
  await start(h, 'image');
  const { qs } = h.last();
  assert.equal(qs.length, 10);
  assert.equal(new Set(qs.map((q) => q.targetId)).size, 10);
  for (const q of qs) {
    assert.equal(q.options!.length, 4);
    assert.ok(q.quick);
  }
});

test('image: 3 usable species give 3 questions of 3 options', async () => {
  const h = harness(species(3));
  await start(h, 'image');
  const { qs } = h.last();
  assert.equal(qs.length, 3);
  for (const q of qs) assert.equal(q.options!.length, 3);
});

/** X has 2 curated siblings and 4 family mates; the A family has 3 photos and no more mates. */
const lookalikeSpecs: Spec[] = [
  { id: 'X', vi: 'Cua X', family: 'Portunidae', image: true, confusableWith: ['P', 'Q'] },
  ...['1', '2', '3', '4'].map((n) => ({ id: `M${n}`, vi: `Cua M${n}`, family: 'Portunidae' })),
  { id: 'P', vi: 'Ghẹ P', family: 'Other' },
  { id: 'Q', vi: 'Ghẹ Q', family: 'Another' },
  { id: 'A1', vi: 'Tôm A1', family: 'Penaeidae', image: true },
  { id: 'A2', vi: 'Tôm A2', family: 'Penaeidae', image: true },
  { id: 'A3', vi: 'Tôm A3', family: 'Penaeidae', image: true },
  { id: 'B1', vi: 'Cá B1', family: 'Scombridae', image: true },
  { id: 'B2', vi: 'Cá B2', family: 'Scombridae', image: true },
];

test('lookalike: curated siblings are kept, a family of 3 gives 3 options, a family of 2 is no target', async () => {
  for (let run = 0; run < 20; run++) {
    const h = harness(lookalikeSpecs);
    await start(h, 'lookalike');
    const { qs } = h.last();
    const x = qs.find((q) => q.targetId === 'item-X')!;
    assert.equal(x.options!.length, 4);
    const labels = x.options!.map((o) => o.label);
    assert.ok(labels.includes('Cua X') && labels.includes('Ghẹ P') && labels.includes('Ghẹ Q'));
    for (const q of qs.filter((q) => q.targetId.startsWith('item-A')))
      assert.equal(q.options!.length, 3);
    assert.ok(qs.every((q) => !q.targetId.startsWith('item-B')));
  }
});

for (const audio of [true, false]) {
  test(`listening (${audio ? 'recordings' : 'voice'}): up to 10 questions of 4 options`, async () => {
    const h = harness(species(12, { audio }));
    await start(h, 'listening');
    const { qs } = h.last();
    assert.equal(qs.length, 10);
    assert.equal(
      qs.every((q) => !!q.assetId),
      audio,
    );
    for (const q of qs) assert.equal(q.options!.length, 4);
  });
}

for (const mode of ['image', 'lookalike', 'listening']) {
  test(`${mode}: timed gives 10 s per question and no pooled clock; untimed gives none`, async () => {
    const h = harness(species(5));
    const view = (await start(h, mode, true)) as { clock?: unknown };
    const { qs, data } = h.last();
    for (const q of qs) assert.equal(q.quick?.limitMs, 10_000);
    assert.equal(data.timeBudgetMs, 10_000 * qs.length);
    assert.equal(view.clock, undefined);
    await start(h, mode);
    for (const q of h.last().qs) assert.equal(q.quick?.limitMs, null);
    assert.equal(h.last().data.timeBudgetMs, null);
  });
}

test('review sessions carry no quick, also when copied from a quick session', async () => {
  const h = harness(species(5), true);
  await start(h, 'image', true);
  assert.ok(h.last().qs.every((q) => q.quick));
  await h.learning.start(student, 'review', 'en', undefined, 'sess-1');
  assert.equal(h.last().data.mode, 'review');
  assert.ok(h.last().qs.length > 0);
  assert.ok(h.last().qs.every((q) => q.quick === undefined));
  await h.learning.start(staff, 'review', 'en', undefined, undefined, [
    { targetId: 'item-S0', skill: 'image' },
  ]);
  assert.equal(h.last().qs.length, 1);
  assert.equal(h.last().qs[0].quick, undefined);
});

test("a student's server-chosen review carries no quick", async () => {
  const h = harness(species(5));
  h.due.push(
    { targetId: 'item-S0', skill: 'image' },
    { targetId: 'item-S1/listening/en', skill: 'listening' },
  );
  await start(h, 'review');
  const { qs, data } = h.last();
  assert.equal(data.mode, 'review');
  assert.deepEqual(
    qs.map((q) => q.type),
    ['image', 'listening'],
  );
  assert.ok(qs.every((q) => q.quick === undefined));
});

test('the view hides secondary names before the answer', async () => {
  for (const mode of ['image', 'lookalike']) {
    const h = harness(species(5));
    const json = JSON.stringify(await start(h, mode));
    assert.ok(!json.includes('optionNames'));
    assert.ok(!/\b(en|ja) S\d/.test(json), `${mode} leaks an English or Japanese name`);
  }
  for (const audio of [true, false]) {
    const h = harness(species(5, { audio }));
    const json = JSON.stringify(await start(h, 'listening'));
    assert.ok(!json.includes('optionNames'));
    assert.ok(!json.includes('Loài S'), 'listening leaks a Vietnamese name');
  }
});

test('stored optionNames cover every option: en+ja for images, vi for listening', async () => {
  const h = harness(species(5));
  await start(h, 'image');
  for (const q of h.last().qs) {
    assert.deepEqual(Object.keys(q.optionNames!).sort(), q.options!.map((o) => o.id).sort());
    for (const v of Object.values(q.optionNames!)) assert.deepEqual(Object.keys(v), ['en', 'ja']);
  }
  await start(h, 'listening');
  for (const q of h.last().qs)
    for (const v of Object.values(q.optionNames!)) assert.deepEqual(Object.keys(v), ['vi']);
});

test('quick remainingMs: null untimed, the limit until shown, then what the clock leaves; /shown works', async () => {
  const h = harness(species(5));
  let t = 1_000_000;
  h.learning.now = () => t;
  type V = {
    id: string;
    questions: { id: string; quick: { limitMs: number | null; remainingMs: number | null } }[];
  };
  const untimed = (await start(h, 'image')) as unknown as V;
  assert.deepEqual(untimed.questions[0].quick, { limitMs: null, remainingMs: null });
  const timed = (await start(h, 'image', true)) as unknown as V;
  const [a, b] = timed.questions;
  assert.deepEqual(a.quick, { limitMs: 10_000, remainingMs: 10_000 });
  const id = timed.id;
  const clock = await h.learning.shown(student, id, a.id);
  assert.deepEqual(clock, { budgetMs: 10_000, usedMs: 0, remainingMs: 10_000 });
  t += 4_000;
  let view = (await h.learning.view(student, id)) as unknown as V;
  assert.equal(view.questions[0].quick.remainingMs, 6_000);
  assert.equal(view.questions[1].quick.remainingMs, 10_000);
  t += 20_000;
  view = (await h.learning.view(student, id)) as unknown as V;
  assert.equal(view.questions[0].quick.remainingMs, 0);
  assert.equal(b.id, view.questions[1].id);
});

// ---- answering a quick round: per-question clock and points ----

type Result = Record<string, unknown>;
/** A started round of `count` questions with a controllable server clock. */
async function round(mode = 'image', timed = true, over: Partial<Spec> = {}, count = 3) {
  const h = harness(species(count, over));
  const time = { now: Date.parse('2026-12-24T03:00:00.000Z') };
  h.learning.now = () => time.now;
  const view = (await start(h, mode, timed)) as unknown as {
    id: string;
    questions: { id: string }[];
  };
  const ids = view.questions.map((q) => q.id);
  const { qs } = h.last();
  const right = (i: number) => ({ optionId: qs[i].correct! });
  const wrong = (i: number) => ({
    optionId: qs[i].options!.find((o) => o.id !== qs[i].correct)!.id,
  });
  const shown = (i: number) => h.learning.shown(student, view.id, ids[i]);
  const submit = (i: number, answer: Record<string, unknown>, key = `answer-key-${i}`) =>
    h.learning.submit(student, view.id, ids[i], key, answer) as Promise<Result>;
  const reload = async () =>
    (await h.learning.view(student, view.id)) as unknown as {
      clock?: unknown;
      questions: { result?: Result; quick?: { remainingMs: number | null } }[];
    };
  return { h, time, id: view.id, qs, right, wrong, shown, submit, reload };
}

for (const mode of ['image', 'lookalike', 'listening'])
  test(`${mode}: points follow the question's own clock, with grace, then a forced timeout`, async () => {
    for (const [after, speed] of [
      [1, 9],
      [2_400, 7],
      [11_000, 0],
      [12_000, 0],
    ]) {
      const r = await round(mode);
      await r.shown(0);
      r.time.now += after;
      const result = await r.submit(0, r.right(0));
      assert.equal(result.correct, true);
      assert.equal(result.timedOut, undefined);
      assert.deepEqual(result.points, { base: 10, speed }, `after ${after} ms`);
    }
    const r = await round(mode);
    await r.shown(0);
    r.time.now += 12_001;
    const late = await r.submit(0, r.right(0));
    assert.equal(late.correct, false);
    assert.equal(late.timedOut, true);
    assert.equal(late.correctOption, r.qs[0].correct);
    assert.deepEqual(late.points, { base: 0, speed: 0 });
    assert.deepEqual(late.optionNames, r.qs[0].optionNames);
  });

test('wrong and skip earn nothing; a skip reveals no names; untimed correct has no speed', async () => {
  const r = await round();
  await r.shown(0);
  const wrong = await r.submit(0, r.wrong(0));
  assert.deepEqual(wrong.points, { base: 0, speed: 0 });
  assert.deepEqual(wrong.optionNames, r.qs[0].optionNames);
  await r.shown(1);
  const skip = await r.submit(1, { skip: true });
  assert.equal(skip.skipped, true);
  assert.deepEqual(skip.points, { base: 0, speed: 0 });
  assert.ok(!('optionNames' in skip));
  const untimed = await round('image', false);
  untimed.time.now += 60_000;
  assert.deepEqual((await untimed.submit(0, untimed.right(0))).points, { base: 10, speed: 0 });
  await assert.rejects(untimed.shown(1), BadRequestException);
});

for (const mode of ['image', 'listening'])
  test(`${mode}: a skip stays a skip however late, never a timeout`, async () => {
    const r = await round(mode);
    await r.shown(0);
    r.time.now += 60_000;
    const skip = await r.submit(0, { skip: true });
    assert.equal(skip.skipped, true);
    assert.equal(skip.timedOut, undefined);
    assert.deepEqual(skip.points, { base: 0, speed: 0 });
    assert.ok(!('optionNames' in skip) && !('correctOption' in skip));
    assert.equal(r.h.progress.length, 0);
    assert.equal(r.h.sessionLogs.get(r.id)!.timedOutCount, 0);
  });

test('never shown: a late answer is graded normally without speed; a timeout is accepted', async () => {
  const r = await round();
  r.time.now += 300_000;
  const ok = await r.submit(0, r.right(0));
  assert.equal(ok.correct, true);
  assert.deepEqual(ok.points, { base: 10, speed: 0 });
  const timeout = await r.submit(1, { timeout: true });
  assert.equal(timeout.timedOut, true);
  assert.deepEqual(timeout.points, { base: 0, speed: 0 });
});

for (const [mode, audio] of [
  ['image', true],
  ['listening', true],
  ['listening', false],
] as const)
  test(`${mode} (audio ${audio}): a client timeout is refused with 5 s left, accepted with 2.5 s`, async () => {
    const r = await round(mode, true, { audio });
    await r.shown(0);
    r.time.now += 5_000;
    await assert.rejects(r.submit(0, { timeout: true }), (e: unknown) => {
      assert.ok(e instanceof ConflictException);
      assert.equal((e.getResponse() as { remainingMs: number }).remainingMs, 5_000);
      return true;
    });
    r.time.now += 2_500;
    const result = await r.submit(0, { timeout: true });
    assert.equal(result.timedOut, true);
    assert.deepEqual(result.points, { base: 0, speed: 0 });
  });

test('a listening timeout outside a quick round is still refused', async () => {
  const h = harness(species(5));
  h.due.push({ targetId: 'item-S1/listening/en', skill: 'listening' });
  const view = (await start(h, 'review')) as unknown as {
    id: string;
    questions: { id: string }[];
  };
  await assert.rejects(
    h.learning.submit(student, view.id, view.questions[0].id, 'review-key-1', { timeout: true }),
    BadRequestException,
  );
});

test('a minute on the feedback of one question costs the next one nothing', async () => {
  const r = await round();
  await r.shown(0);
  r.time.now += 9_000;
  await r.submit(0, r.wrong(0));
  r.time.now += 60_000;
  assert.deepEqual(await r.shown(1), { budgetMs: 10_000, usedMs: 0, remainingMs: 10_000 });
  r.time.now += 2_400;
  assert.deepEqual((await r.submit(1, r.right(1))).points, { base: 10, speed: 7 });
  // The answered question's clock stopped at its answer.
  assert.deepEqual(await r.shown(0), { budgetMs: 10_000, usedMs: 9_000, remainingMs: 1_000 });
  assert.equal((await r.reload()).questions[0].quick!.remainingMs, 1_000);
});

test('a replay and a reload return the stored result with its points and names', async () => {
  const r = await round();
  await r.shown(0);
  r.time.now += 2_400;
  const first = await r.submit(0, r.right(0));
  assert.deepEqual(first.points, { base: 10, speed: 7 });
  assert.deepEqual(first.optionNames, r.qs[0].optionNames);
  r.time.now += 60_000;
  assert.deepEqual(await r.submit(0, r.right(0)), first);
  const view = await r.reload();
  // `progress` is response-only, never stored.
  assert.deepEqual({ ...view.questions[0].result, progress: [] }, first);
  assert.equal(view.questions[1].result, undefined);
});

test('a round whose last answer times out ends "completed" and counts the timeout', async () => {
  const r = await round();
  await r.submit(0, r.right(0));
  await r.submit(1, r.right(1));
  await r.shown(2);
  r.time.now += 12_001;
  await r.submit(2, r.right(2));
  const log = r.h.sessionLogs.get(r.id)!;
  assert.equal(log.timed, true);
  assert.equal(log.endReason, 'completed');
  assert.equal(log.timedOutCount, 1);
});

for (const mode of ['image', 'listening'])
  test(`${mode}: a timed-out answer schedules no review, a wrong one does`, async () => {
    const r = await round(mode);
    await r.shown(0);
    r.time.now += 10_000;
    await r.submit(0, { timeout: true });
    assert.equal(r.h.progress.length, 0);
    await r.submit(1, r.wrong(1));
    assert.deepEqual(
      r.h.progress.map((p) => p.targetId),
      [r.qs[1].targetId],
    );
  });

test('a session stored before quick rounds keeps the pooled clock and has no points', async () => {
  const r = await round();
  const { qs, data } = r.h.last();
  for (const q of qs) delete q.quick;
  data.timeBudgetMs = 45_000;
  assert.deepEqual(await r.shown(0), { budgetMs: 45_000, usedMs: 0, remainingMs: 45_000 });
  r.time.now += 20_000;
  const ok = await r.submit(0, r.right(0));
  assert.equal(ok.correct, true);
  assert.ok(!('points' in ok) && !('optionNames' in ok));
  assert.deepEqual((await r.reload()).clock, {
    budgetMs: 45_000,
    usedMs: 20_000,
    remainingMs: 25_000,
  });
  await r.shown(1);
  r.time.now += 27_001;
  assert.equal((await r.submit(1, r.right(1))).timedOut, true);
  // The pool is spent: the last question times out too, and so does the session.
  await r.submit(2, { timeout: true });
  assert.equal(r.h.sessionLogs.get(r.id)!.endReason, 'timeout');
});
