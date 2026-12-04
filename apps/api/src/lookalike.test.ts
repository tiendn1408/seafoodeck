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
  assert.deepEqual(ids(lookalikeSiblings(a, pool)), [d.id]);
  assert.equal(hasLookalikes(a, pool), false);
  const a2 = { ...a, data: { family: 'X', confusableWith: [d.externalId, e.externalId] } };
  assert.deepEqual(ids(lookalikeSiblings(a2, [a2, b, c, d, e])), [d.id, e.id]);
  assert.equal(hasLookalikes(a2, [a2, b, c, d, e]), true);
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
