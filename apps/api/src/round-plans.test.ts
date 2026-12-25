import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLookalikeIndex } from './lookalike';
import { LEGS } from './match-board';
import {
  hsCount,
  planFlashcards,
  planImages,
  planListening,
  planMatch,
  type PlanRow,
} from './round-plans';
import type { Lang } from './quiz';
import { openSize } from './rounds';

interface Over {
  vi?: string;
  en?: string;
  ja?: string;
  scientific?: string;
  photo?: string;
  audio?: string;
  data?: object;
}
let n = 0;
function sp(over: Over = {}): PlanRow {
  const id = `s${String(n++).padStart(5, '0')}`;
  const asset = (role: string, hash: string) => ({
    asset: { id: `${role} ${id}`, role, hash, status: 'approved', nameKind: 'en', metadata: null },
  });
  return {
    id,
    itemId: `item-${id}`,
    externalId: id,
    data: { ...over.data },
    names: (['vi', 'en', 'ja', 'scientific'] as const).map((kind) => ({
      kind,
      label: over[kind] ?? `${kind} ${id}`,
    })),
    media: [
      ...(over.photo ? [asset('identification', over.photo)] : []),
      ...(over.audio ? [asset('pronunciation', over.audio)] : []),
    ],
  };
}
const many = (count: number, over: (i: number) => Over = () => ({})) =>
  Array.from({ length: count }, (_, i) => sp(over(i)));
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)];
const label = (r: PlanRow, kind: string) => r.names.find((x) => x.kind === kind)!.label;

/** Whether any three rows have pairwise different labels, the slow and obvious way. */
function threeExist(rows: PlanRow[], kinds: string[]) {
  const apart = (a: PlanRow, b: PlanRow) => kinds.every((k) => label(a, k) !== label(b, k));
  return rows.some((a, i) =>
    rows.some(
      (b, j) => j > i && apart(a, b) && rows.some((c, k) => k > j && apart(a, c) && apart(b, c)),
    ),
  );
}

test('matching: over random clashing decks, random is never shorter than fixed, and 0 means none', () => {
  for (let run = 0; run < 3000; run++) {
    const names = 2 + Math.floor(Math.random() * 4);
    const rows = many(3 + Math.floor(Math.random() * 6), () => ({
      vi: `v${Math.floor(Math.random() * names)}`,
      en: `e${Math.floor(Math.random() * names)}`,
      ja: `j${Math.floor(Math.random() * (names + 2))}`,
    }));
    for (const kinds of [LEGS, ['en'] as const]) {
      const input = { candidates: rows, pool: rows, kinds, max: 5 };
      const fixed = openSize(planMatch({ ...input, order: 'fixed' }).species);
      const { species, spare } = planMatch({ ...input, order: 'random' });
      assert.ok(species.length >= fixed);
      assert.equal(fixed > 0, threeExist(rows, ['vi', ...kinds]));
      assert.equal(openSize(species) > 0, fixed > 0);
      for (const k of ['vi', ...kinds]) {
        const labels = [...species, ...spare].map((r) => label(r, k));
        assert.equal(new Set(labels).size, labels.length);
      }
    }
  }
});

test('matching: a chosen species stays first, also in a round that had to be searched for', () => {
  // b clashes with both others: taken early, it ends the round at two species.
  const [a, b] = [sp(), sp({ vi: 'X', en: 'Y' })];
  const rows = [a, b, sp({ vi: 'X' }), sp({ en: 'Y' })];
  for (let i = 0; i < 50; i++) {
    const { species } = planMatch({
      candidates: rows,
      pool: rows,
      kinds: LEGS,
      max: 5,
      order: 'random',
      first: a,
    });
    assert.equal(species.length, 3);
    assert.equal(species[0], a);
  }
});

test('matching: species come from the candidates, spare names from them first, then the deck', () => {
  const inside = many(6);
  const pool = [...many(50), ...inside];
  for (let i = 0; i < 20; i++) {
    const { species, spare } = planMatch({
      candidates: inside,
      pool,
      kinds: LEGS,
      max: 5,
      order: 'random',
    });
    assert.equal(species.length, 5);
    assert.ok(species.every((r) => inside.includes(r)));
    assert.equal(spare.length, 3);
    assert.ok(inside.includes(spare[0]) && !species.includes(spare[0]));
    assert.ok(!inside.includes(spare[1]) && !inside.includes(spare[2]));
  }
});

test('listening: recordings when three differ, else the device; both reach the fixed count', () => {
  const plan = (candidates: PlanRow[], order: 'random' | 'fixed', kind: Lang = 'en') =>
    planListening({ candidates, kind, internal: false, max: 10, order });
  const three = many(5, (i) => (i < 3 ? { audio: `h${i}` } : {}));
  assert.deepEqual(
    [plan(three, 'random').voice, plan(three, 'random').round.length],
    ['recording', 3],
  );
  const same = many(5, () => ({ audio: 'one file' }));
  const device = plan(same, 'random');
  assert.deepEqual([device.voice, device.round.length], ['device', 5]);
  assert.ok(device.round.every((r) => !r.asset));
  // Recordings are of English names only.
  assert.equal(plan(three, 'random', 'ja').voice, 'device');
  for (let run = 0; run < 2000; run++) {
    const rows = many(3 + Math.floor(Math.random() * 6), () => ({
      en: `e${Math.floor(Math.random() * 4)}`,
      audio: pick(['', 'a', 'b', 'c', 'd']),
    }));
    const fixed = plan(rows, 'fixed');
    const random = plan(rows, 'random');
    assert.equal(random.voice, fixed.voice);
    assert.ok(random.round.length >= fixed.round.length);
  }
});

test('photos: the count does not depend on the order, options fit, wrong ones from the group first', () => {
  for (let run = 0; run < 500; run++) {
    const rows = many(3 + Math.floor(Math.random() * 8), () => ({
      vi: `v${Math.floor(Math.random() * 6)}`,
      photo: pick(['', 'a', 'b', 'c', 'd', 'e']),
      data: { family: pick(['f', 'g']) },
    }));
    for (const lookalike of [undefined, buildLookalikeIndex(rows)]) {
      const input = { candidates: rows, pool: rows, internal: false, max: 10, lookalike };
      const fixed = planImages({ ...input, order: 'fixed' });
      const random = planImages({ ...input, order: 'random' });
      assert.equal(random.length, fixed.length);
      if (random.length < 3) continue;
      for (const q of random) {
        assert.ok(q.options.length >= 3 && q.options.includes(q.target));
        const labels = q.options.map((r) => label(r, 'vi'));
        assert.equal(new Set(labels).size, labels.length);
      }
    }
  }
  const inside = many(3, (i) => ({ photo: `p${i}` }));
  const pool = [...many(30, (i) => ({ photo: `q${i}` })), ...inside];
  const round = planImages({ candidates: inside, pool, internal: false, max: 10, order: 'random' });
  assert.equal(round.length, 3);
  for (const q of round) {
    assert.ok(inside.includes(q.target));
    assert.equal(q.options.length, 4);
    assert.ok(inside.every((r) => q.options.includes(r)));
  }
});

test('flashcards: three cards per species', () => {
  assert.equal(planFlashcards(many(2)).length, 6);
  assert.equal(planFlashcards([]).length, 0);
});

test('HS: three cases or none, and none when a start would meet a broken guide step', () => {
  const cases = (count: number, data: object = {}) =>
    Array.from({ length: count }, (_, i) => ({
      id: `c${i}`,
      revisionId: 'r',
      tariffId: null,
      data: { kind: 'code', ...data },
    }));
  assert.deepEqual(
    [0, 2, 3, 9].map((k) => hsCount(cases(k))),
    [0, 0, 3, 3],
  );
  assert.equal(hsCount(cases(3, { guideSteps: [] })), 0);
});

test('1000 species whose names hardly differ are planned quickly', () => {
  const some = (k: number) => Math.floor(Math.random() * k);
  const G = ['a', 'b'];
  const decks: Record<string, (i: number) => Over> = {
    'two Vietnamese names': (i) => ({ vi: G[i % 2] }),
    // Three names, but whoever has the third one shares its English name with all the "a" species.
    'no three go together': (i) => ({ vi: i ? G[i % 2] : 'c', en: i % 2 ? `e${i}` : 'e' }),
    'few names in every language': () => ({
      vi: `v${some(3)}`,
      en: `e${some(3)}`,
      ja: `j${some(3)}`,
      scientific: `s${some(3)}`,
    }),
    'one name': () => ({ vi: 'x', en: 'x', ja: 'x', scientific: 'x' }),
    'one family, two names': (i) => ({ vi: G[i % 2], data: { family: 'f' } }),
    'one family, one photo': () => ({ photo: 'p', data: { family: 'f' } }),
  };
  for (const [title, make] of Object.entries(decks)) {
    const rows = many(1000, (i) => ({ photo: `p${i}`, audio: `a${i % 2}`, ...make(i) }));
    const input = { candidates: rows, pool: rows, internal: false, max: 10 };
    const plans = {
      match: () => planMatch({ ...input, kinds: LEGS, max: 5, order: 'random' }),
      listening: () => planListening({ ...input, kind: 'en', order: 'random' }),
      images: () => planImages({ ...input, order: 'random' }),
      lookalike: () =>
        planImages({ ...input, order: 'random', lookalike: buildLookalikeIndex(rows) }),
    };
    for (const [mode, run] of Object.entries(plans)) {
      const start = performance.now();
      const result = run();
      const ms = performance.now() - start;
      if (ms > 20) console.log(`${mode}, ${title}: ${ms.toFixed(0)} ms`);
      // The target is 300 ms; generous for slow CI.
      assert.ok(ms < 1500, `${mode}, ${title}: ${ms} ms`);
      if (title === 'no three go together' && 'species' in result)
        assert.equal(openSize(result.species), 0);
    }
  }
});

test('recordings of one file: the asset with the smaller id is played, in any database order', () => {
  const asset = (id: string) => ({
    asset: {
      id,
      hash: 'h',
      role: 'pronunciation',
      nameKind: 'en',
      status: 'approved',
      metadata: {},
    },
  });
  const row = (n: number, media: PlanRow['media']): PlanRow => ({
    id: `r${n}`,
    itemId: `i${n}`,
    externalId: `r${n}`,
    data: {},
    names: ['vi', 'en', 'ja', 'scientific'].map((kind) => ({ kind, label: `${kind} ${n}` })),
    media,
  });
  const others = [1, 2].map((n) => {
    const own = asset(`o${n}`);
    own.asset.hash = `h${n}`;
    return row(n, [own]);
  });
  for (const ids of [
    ['a', 'b'],
    ['b', 'a'],
  ]) {
    const { voice, round } = planListening({
      candidates: [row(0, ids.map(asset)), ...others],
      kind: 'en',
      internal: false,
      max: 10,
      order: 'fixed',
    });
    assert.equal(voice, 'recording');
    assert.equal(round[0].asset!.id, 'a');
  }
});
