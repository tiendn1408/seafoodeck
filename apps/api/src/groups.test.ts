import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, GROUPS, inGroup } from './groups';

test('groupOf reads the taxonomic group and nothing else', () => {
  for (const g of GROUPS) assert.equal(groupOf({ taxonomicGroup: g }), g);
  for (const data of [
    null,
    undefined,
    'fish',
    [],
    {},
    { group: 'fish' },
    { taxonomicGroup: null },
    { taxonomicGroup: 'bird' },
  ])
    assert.equal(groupOf(data), null);
});

test('inGroup keeps the rows of one group, or every row without a group', () => {
  const rows = [
    { id: 1, data: { taxonomicGroup: 'fish' } },
    { id: 2, data: {} },
    { id: 3, data: { taxonomicGroup: 'mollusc' } },
    { id: 4, data: { taxonomicGroup: 'fish' } },
  ];
  assert.deepEqual(
    inGroup(rows, 'fish').map((r) => r.id),
    [1, 4],
  );
  assert.deepEqual(inGroup(rows, 'crustacean'), []);
  assert.deepEqual(inGroup(rows), rows);
});
