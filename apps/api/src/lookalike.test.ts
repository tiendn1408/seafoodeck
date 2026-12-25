import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildLookalikeIndex,
  hasLookalikes,
  lookalikeChoices,
  lookalikeSiblings,
} from './lookalike';
import { Catalog } from './catalog';
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';
import type { LookalikeRow } from './lookalike';

let seq = 0;
function row(
  vi: string,
  data: Record<string, unknown> = {},
  scientific?: string,
  externalId = `ext-${vi}-${seq}`,
): LookalikeRow {
  seq += 1;
  const names = [{ kind: 'vi', label: vi }];
  if (scientific !== undefined) names.push({ kind: 'scientific', label: scientific });
  return { id: `row-${seq}`, itemId: `item-${seq}`, externalId, data, names };
}
const ids = (rows: LookalikeRow[]) => rows.map((r) => r.id);

test('curated confusableWith wins over family', () => {
  const d = row('Tôm D');
  const e = row('Tôm E');
  const b = row('Tôm B', { family: 'X' });
  const c = row('Tôm C', { family: 'X' });
  const a = row('Tôm A', { family: 'X', confusableWith: [d.externalId] });
  const pool = [a, b, c, d, e];
  // one curated sibling is topped up with family mates (curated first)
  assert.deepEqual(ids(lookalikeSiblings(a, pool)), [d.id, b.id, c.id]);
  assert.equal(hasLookalikes(a, pool), true);
  const a2 = { ...a, data: { family: 'X', confusableWith: [d.externalId, e.externalId] } };
  // two curated siblings are still topped up to three, curated first
  assert.deepEqual(ids(lookalikeSiblings(a2, [a2, b, c, d, e])), [d.id, e.id, b.id, c.id]);
  assert.equal(hasLookalikes(a2, [a2, b, c, d, e]), true);
  const a5 = {
    ...a,
    data: { family: 'X', confusableWith: [d.externalId, e.externalId, b.externalId] },
  };
  assert.deepEqual(ids(lookalikeSiblings(a5, [a5, b, c, d, e])), [b.id, d.id, e.id]);
});

test('one curated sibling is topped up with family mates, then genus mates', () => {
  const d = row('Tôm D');
  const b = row('Tôm B', { family: 'X' });
  const a = row('Tôm A', { family: 'X', confusableWith: [d.externalId] });
  assert.deepEqual(ids(lookalikeSiblings(a, [b, a, d])), [d.id, b.id]);
  // no duplicates when a curated sibling is also a family mate; random species never added
  const c = row('Tôm C', { family: 'X' });
  const a3 = row('Tôm A3', { family: 'X', confusableWith: [c.externalId] });
  const z = row('Tôm Z', { family: 'Y' });
  assert.deepEqual(ids(lookalikeSiblings(a3, [a3, b, c, z])), [c.id, b.id]);
  // blank family tops up from genus
  const g1 = row('Tôm G1', {}, 'Penaeus a');
  const g2 = row('Tôm G2', {}, 'Penaeus b');
  const a4 = row('Tôm A4', { confusableWith: [d.externalId] }, 'Penaeus c');
  assert.deepEqual(ids(lookalikeSiblings(a4, [a4, d, g1, g2])), [d.id, g1.id, g2.id]);
});

test('a one-pair curated entry makes both species qualify via top-up', () => {
  const f1 = row('Tôm F1', { family: 'X' });
  const b = row('Tôm B', { family: 'X' });
  const a = row('Tôm A', { family: 'X', confusableWith: [b.externalId] });
  const pool = [a, b, f1];
  assert.equal(hasLookalikes(a, pool), true);
  assert.equal(hasLookalikes(b, pool), true);
});

test('curated relation is symmetric', () => {
  const b = row('Tôm B');
  const a = row('Tôm A', { confusableWith: [b.externalId] });
  assert.deepEqual(ids(lookalikeSiblings(b, [a, b])), [a.id]);
});

test('curated ids missing from the pool are ignored', () => {
  const b = row('Tôm B');
  const a = row('Tôm A', { confusableWith: ['nope', b.externalId] });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, b])), [b.id]);
  const f1 = row('Tôm F1', { family: 'X' });
  const f2 = row('Tôm F2', { family: 'X' });
  const g = row('Tôm G', { family: 'X', confusableWith: ['nope'] });
  assert.deepEqual(ids(lookalikeSiblings(g, [g, f1, f2])), [f1.id, f2.id]);
});

test('empty or blank confusableWith falls back to family', () => {
  const b = row('Tôm B', { family: 'X' });
  const c = row('Tôm C', { family: 'X' });
  const a1 = row('Tôm A1', { family: 'X', confusableWith: [] });
  const a2 = row('Tôm A2', { family: 'X', confusableWith: ['', '  '] });
  assert.deepEqual(ids(lookalikeSiblings(a1, [a1, b, c])), [b.id, c.id]);
  assert.deepEqual(ids(lookalikeSiblings(a2, [a2, b, c])), [b.id, c.id]);
});

test('family match ignores case and surrounding spaces', () => {
  const a = row('Tôm A', { family: 'Penaeidae' });
  const b = row('Tôm B', { family: ' penaeidae ' });
  const c = row('Tôm C', { family: 'Other' });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, b, c])), [b.id]);
});

test('blank family falls back to genus', () => {
  const a = row('Tôm A', { family: '  ' }, 'Penaeus monodon');
  const b = row('Tôm B', {}, 'penaeus vannamei');
  const c = row('Tôm C', { family: '' }, 'Penaeus spp.');
  const d = row('Tôm D', {}, 'Litopenaeus vannamei');
  assert.deepEqual(ids(lookalikeSiblings(a, [a, b, c, d])), [b.id, c.id]);
});

test('no family and no scientific name gives no siblings', () => {
  const a = row('Tôm A');
  const b = row('Tôm B');
  assert.deepEqual(lookalikeSiblings(a, [a, b]), []);
  assert.equal(hasLookalikes(a, [a, b]), false);
});

test('siblings with the same Vietnamese name are dropped, and a sibling named like the target is dropped', () => {
  const a = row('Tôm Sú', { family: 'X' });
  const same = row(' tôm sú ', { family: 'X' });
  const b1 = row('Tôm Thẻ', { family: 'X' });
  const b2 = row('TÔM THẺ', { family: 'X' });
  const c = row('Tôm Hùm', { family: 'X' });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, same, b1, b2, c])), [b1.id, c.id]);
});

test('target and rows of the same item are never siblings', () => {
  const a = row('Tôm A', { family: 'X' });
  const twin = { ...row('Tôm A2', { family: 'X' }), itemId: a.itemId };
  const b = row('Tôm B', { family: 'X' });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, twin, b])), [b.id]);
});

test('wrong-typed data never throws and counts as absent', () => {
  const b = row('Tôm B', { family: 'X' });
  const c = row('Tôm C', { family: 'X' });
  const bad: unknown[] = [
    { family: 5 },
    { family: 'X', confusableWith: 'abc' },
    { family: 'X', confusableWith: [1, null, 'x'] },
    null,
    'str',
    [],
  ];
  for (const data of bad) {
    const a = { ...row('Tôm A'), data };
    assert.doesNotThrow(() => lookalikeSiblings(a, [a, b, c]));
    assert.doesNotThrow(() => lookalikeSiblings(b, [a, b, c]));
  }
  const fam = { ...row('Tôm A'), data: { family: 'X', confusableWith: [1, null, 'x'] } };
  assert.deepEqual(ids(lookalikeSiblings(fam, [fam, b, c])), [b.id, c.id]);
  const none = { ...row('Tôm A'), data: { family: 5 } };
  assert.deepEqual(lookalikeSiblings(none, [none, b, c]), []);
});

test('genus fallback excludes rows with a non-blank family', () => {
  const a = row('Tôm A', {}, 'Penaeus monodon');
  const b = row('Tôm B', {}, 'Penaeus vannamei');
  const withFamily = row('Tôm C', { family: 'Penaeidae' }, 'Penaeus japonicus');
  assert.deepEqual(ids(lookalikeSiblings(a, [a, withFamily, b])), [b.id]);
});

test('pool order wins over curated list order', () => {
  const d = row('Tôm D');
  const e = row('Tôm E');
  const f = row('Tôm F');
  const a = row('Tôm A', { confusableWith: [f.externalId, e.externalId, d.externalId] });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, d, e, f])), [d.id, e.id, f.id]);
  assert.deepEqual(ids(lookalikeSiblings(a, [f, a, d, e])), [f.id, d.id, e.id]);
});

test('curated list with some missing ids keeps the rest', () => {
  const d = row('Tôm D');
  const e = row('Tôm E');
  const f = row('Tôm F', { family: 'X' });
  const a = row('Tôm A', {
    family: 'X',
    confusableWith: ['nope', d.externalId, 'gone', e.externalId],
  });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, d, e, f])), [d.id, e.id, f.id]);
});

test('genus fallback when all curated ids are missing', () => {
  const a = row('Tôm A', { confusableWith: ['nope'] }, 'Penaeus monodon');
  const b = row('Tôm B', {}, 'Penaeus vannamei');
  assert.deepEqual(ids(lookalikeSiblings(a, [a, b])), [b.id]);
});

test('a target without a vi name still gets siblings that have one', () => {
  const a = { ...row('x', { family: 'X' }), names: [] };
  const b = row('Tôm B', { family: 'X' });
  const c = row('Tôm C', { family: 'X' });
  assert.deepEqual(ids(lookalikeSiblings(a, [a, b, c])), [b.id, c.id]);
});

// --- lookalikeChoices -------------------------------------------------------------------
interface TestAsset {
  id: string;
  role: string;
  status: string;
  aiGenerated: boolean;
  revokedAt: Date | null;
  metadata: unknown;
  hash: string;
}
type PRow = LookalikeRow & { media: { asset: TestAsset }[] };
let aseq = 0;
function photo(over: Partial<TestAsset> = {}): { asset: TestAsset } {
  aseq += 1;
  return {
    asset: {
      id: `a${aseq}`,
      role: 'identification',
      status: 'approved',
      aiGenerated: false,
      revokedAt: null,
      metadata: null,
      hash: `h${aseq}`,
      ...over,
    },
  };
}
function prow(vi: string, fam: string, media: { asset: TestAsset }[] | 'photo' = 'photo'): PRow {
  return { ...row(vi, { family: fam }), media: media === 'photo' ? [photo()] : media };
}
const family3 = (fam: string) => [prow(`${fam}1`, fam), prow(`${fam}2`, fam), prow(`${fam}3`, fam)];

test('lookalikeChoices: three photographed family-mates give three choices', () => {
  const rows = family3('F');
  assert.equal(lookalikeChoices(rows, rows, false).length, 3);
});

test('lookalikeChoices: limit 5 on six photographed family-mates gives five', () => {
  const rows = [...family3('F'), ...family3('G').map((r) => ({ ...r, data: { family: 'F' } }))];
  assert.equal(lookalikeChoices(rows, rows, false).length, 3);
  assert.equal(lookalikeChoices(rows, rows, false, undefined, 5).length, 5);
});

test('lookalikeChoices: photos but no family-mates give none', () => {
  const rows = [prow('A', 'X'), prow('B', 'Y'), prow('C', 'Z')];
  assert.equal(lookalikeChoices(rows, rows, false).length, 0);
});

test('a species whose Vietnamese name is blank is no relative', () => {
  const rows = [prow('A', 'X'), prow('B', 'X'), prow('  ', 'X')];
  assert.deepEqual(
    lookalikeSiblings(rows[0], rows).map((r) => r.id),
    [rows[1].id],
  );
  assert.equal(lookalikeChoices(rows, rows, false).length, 0);
});

test('lookalikeChoices: an unphotographed mate still counts as a distractor', () => {
  const [a, b, c] = family3('F');
  const d = prow('F4', 'F', []);
  const all = [a, b, c, d];
  assert.equal(lookalikeChoices(all, all, false).length, 3);
  const [e, f] = [prow('G1', 'G'), prow('G2', 'G')];
  const g = [e, f, prow('G3', 'G', []), prow('G4', 'G', [])];
  assert.equal(lookalikeChoices(g, g, false).length, 2);
});

test('lookalikeChoices: AI, revoked and same-original images do not count', () => {
  const mk = (over: Partial<TestAsset>[]) => {
    const rows = over.map((o, i) => prow(`M${i}`, 'M', [photo(o)]));
    return lookalikeChoices(rows, rows, false).length;
  };
  assert.equal(mk([{ aiGenerated: true }, {}, {}]), 2);
  assert.equal(mk([{ revokedAt: new Date() }, {}, {}]), 2);
  assert.equal(
    mk([{ metadata: { originalImageId: 'o' } }, { metadata: { originalImageId: 'o' } }, {}]),
    2,
  );
});

test('lookalikeChoices: public counts only approved images', () => {
  const rows = [prow('P0', 'P', [photo({ status: 'pending' })]), prow('P1', 'P'), prow('P2', 'P')];
  assert.equal(lookalikeChoices(rows, rows, false).length, 2);
  assert.equal(lookalikeChoices(rows, rows, true).length, 3);
});

test('lookalikeChoices: duplicate Vietnamese names and confusableWith keep sibling rules', () => {
  // curated pair across families, topped up by family mates
  const d = prow('D', 'Y');
  const b = prow('B', 'X');
  const a: PRow = { ...prow('A', 'X'), data: { family: 'X', confusableWith: [d.externalId] } };
  const rows = [a, b, d];
  // A: curated D + family mate B => 2 siblings (target). B: only A; D: only A (symmetric).
  const got = lookalikeChoices(rows, rows, false);
  assert.deepEqual(
    got.map((c) => c.r.id),
    [a.id],
  );
  // a duplicate Vietnamese name collapses to one sibling, so nobody qualifies
  const dup = [prow('Same', 'Z'), prow('Same', 'Z'), prow('Other', 'Z')];
  assert.equal(lookalikeChoices(dup, dup, false).length, 0);
});

// --- Catalog.overview -------------------------------------------------------------------
function overviewDb(rows: PRow[]) {
  const withItem = rows.map((r) => ({ ...r, item: { externalId: r.externalId } }));
  return {
    setting: { findUnique: async () => ({ value: 'rel' }) },
    contentRelease: { findUniqueOrThrow: async () => ({ id: 'rel', internal: false }) },
    revision: { findMany: async () => withItem },
    tradeScenario: { count: async () => 0 },
  } as unknown as Db;
}
const learner = { internal: false, role: 'learner' } as unknown as AuthSession;

test('overview: photographed rows in different families give imageQuizAvailable only', async () => {
  const rows = [prow('A', 'X'), prow('B', 'Y'), prow('C', 'Z')];
  const res = await new Catalog(overviewDb(rows)).overview(learner);
  assert.equal(res.imageQuizAvailable, true);
  assert.equal(res.lookalikeAvailable, false);
});

test('overview: three photographed family-mates make both quizzes available', async () => {
  const res = await new Catalog(overviewDb(family3('F'))).overview(learner);
  assert.equal(res.imageQuizAvailable, true);
  assert.equal(res.lookalikeAvailable, true);
});

test('indexed siblings match a straightforward reference on a 1,000-row pool', () => {
  const fam = (r: LookalikeRow) =>
    String((r.data as { family?: string }).family ?? '').toLowerCase();
  const cur = (r: LookalikeRow) =>
    ((r.data as { confusableWith?: string[] }).confusableWith ?? []) as string[];
  const reference = (target: LookalikeRow, pool: LookalikeRow[]) => {
    const others = pool.filter((r) => r.id !== target.id && r.itemId !== target.itemId);
    const seen = new Set([target.names[0].label.toLowerCase()]);
    const out: LookalikeRow[] = [];
    const add = (rows: LookalikeRow[]) => {
      for (const r of rows) {
        const n = r.names[0].label.toLowerCase();
        if (seen.has(n)) continue;
        seen.add(n);
        out.push(r);
      }
    };
    add(
      others.filter(
        (r) => cur(target).includes(r.externalId) || cur(r).includes(target.externalId),
      ),
    );
    if (out.length < 3 && fam(target) !== '') add(others.filter((r) => fam(r) === fam(target)));
    return out;
  };
  const pool: LookalikeRow[] = [];
  for (let f = 0; f < 200; f++) {
    for (let k = 0; k < 5; k++) {
      const data: Record<string, unknown> = { family: `Fam${f}` };
      // every 7th row cites a row in another family; every 11th also cites one more
      if ((f * 5 + k) % 7 === 0) data.confusableWith = [`x-${(f * 5 + k + 13) % 1000}`];
      if ((f * 5 + k) % 11 === 0) data.confusableWith = [`x-${(f * 5 + k + 400) % 1000}`];
      const r = row(`Loài ${f}-${k}`, data, undefined, `x-${f * 5 + k}`);
      pool.push(r);
    }
  }
  for (let i = 0; i < pool.length; i += 7) {
    assert.deepEqual(
      ids(lookalikeSiblings(pool[i], pool)),
      ids(reference(pool[i], pool)),
      `row ${i}`,
    );
  }
  const photoPool = pool.map((r) => ({ ...r, media: [photo()] }));
  assert.equal(lookalikeChoices(photoPool, photoPool, false).length, 3);
});

test('indexed siblings match a reference on randomized pools with NFKC, spacing and genus', () => {
  const normR = (s: string) => s.normalize('NFKC').trim().toLocaleLowerCase();
  const famR = (r: LookalikeRow) => {
    const v = (r.data as { family?: unknown }).family;
    return typeof v === 'string' ? normR(v) : '';
  };
  const curR = (r: LookalikeRow) => {
    const v = (r.data as { confusableWith?: unknown }).confusableWith;
    return new Set(
      Array.isArray(v)
        ? v
            .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
            .map((x) => x.trim())
        : [],
    );
  };
  const genR = (r: LookalikeRow) =>
    normR(r.names.find((n) => n.kind === 'scientific')?.label ?? '').split(/\s+/)[0] ?? '';
  const viR = (r: LookalikeRow) => normR(r.names.find((n) => n.kind === 'vi')?.label ?? '');
  const reference = (target: LookalikeRow, pool: LookalikeRow[]) => {
    const others = pool.filter((r) => r.id !== target.id && r.itemId !== target.itemId);
    const seen = new Set([viR(target)]);
    const out: LookalikeRow[] = [];
    const add = (rows: LookalikeRow[]) => {
      for (const r of rows) {
        if (seen.has(viR(r))) continue;
        seen.add(viR(r));
        out.push(r);
      }
    };
    const mine = curR(target);
    add(others.filter((r) => mine.has(r.externalId) || curR(r).has(target.externalId)));
    if (out.length < 3) {
      if (famR(target) !== '') add(others.filter((r) => famR(r) === famR(target)));
      else if (genR(target) !== '')
        add(others.filter((r) => famR(r) === '' && genR(r) === genR(target)));
    }
    return out;
  };
  let state = 12345;
  const rnd = (n: number) => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state % n;
  };
  const famVariants = [
    '',
    'Fam A',
    ' fam a ',
    'ＦＡＭ Ａ',
    'Fam B',
    'fam b',
    5 as unknown as string,
  ];
  const genera = ['Penaeus', ' penaeus semi', 'Loligo', 'ＬＯＬＩＧＯ x', ''];
  for (let round = 0; round < 20; round++) {
    const pool: LookalikeRow[] = [];
    for (let i = 0; i < 60; i++) {
      const data: Record<string, unknown> = { family: famVariants[rnd(famVariants.length)] };
      if (rnd(4) === 0)
        data.confusableWith = [`e${rnd(60)}`, ` e${rnd(60)} `, 7 as unknown as string, ''];
      const g = genera[rnd(genera.length)];
      const vi = ['Tôm ', ' tôm ', 'TÔM '][rnd(3)] + rnd(40);
      pool.push(row(vi, data, g === '' ? undefined : `${g} sp`, `e${i}`));
    }
    for (const target of pool) {
      assert.deepEqual(ids(lookalikeSiblings(target, pool)), ids(reference(target, pool)));
    }
  }
});

test('an index built from a different pool is ignored', () => {
  const a = row('Tôm A', { family: 'X' });
  const b = row('Tôm B', { family: 'X' });
  const c = row('Tôm C', { family: 'X' });
  const pool = [a, b, c];
  const other = [a, row('Cá Z', { family: 'X' })];
  assert.deepEqual(
    ids(lookalikeSiblings(a, pool, buildLookalikeIndex(other))),
    ids(lookalikeSiblings(a, pool)),
  );
});
