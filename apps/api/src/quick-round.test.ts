import { test } from 'node:test';
import assert from 'node:assert/strict';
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
