import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeOf, codeTarget, itemOf } from './targets';

const ID = '3f2b8c1e-0000-4000-8000-000000000001';

test('the item of a plain, listening and code target', () => {
  assert.equal(itemOf(ID), ID);
  assert.equal(itemOf(`${ID}/listening/ja`), ID);
  assert.equal(itemOf(`${ID}/hs/0304.87`), ID);
});

test('a code target reads back; nothing else is one', () => {
  assert.equal(codeTarget(ID, '0304.87'), `${ID}/hs/0304.87`);
  assert.deepEqual(codeOf(codeTarget(ID, '0304.87')), { itemId: ID, hs6: '0304.87' });
  for (const other of [
    'uuid',
    ID,
    `${ID}/listening/ja`,
    `${ID}/hs/`,
    `${ID}/hs/030487`,
    '/hs/0304.87',
  ])
    assert.equal(codeOf(other), null);
});
