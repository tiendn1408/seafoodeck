import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasLookalikes, lookalikeSiblings } from './lookalike';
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
  assert.deepEqual(ids(lookalikeSiblings(a2, [a2, b, c, d, e])), [d.id, e.id]);
  assert.equal(hasLookalikes(a2, [a2, b, c, d, e]), true);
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
  assert.deepEqual(ids(lookalikeSiblings(a, [a, d, e, f])), [d.id, e.id]);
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
