import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { validateItem } from './catalog';
import {
  citesOf,
  HS_FORMS_MAX,
  hasTrade,
  hsFormsOf,
  validateCites,
  validateHsForms,
} from './trade';

const TODAY = '2026-12-26';
const row = (given: Record<string, unknown> = {}) => ({
  form: 'Phi lê đông lạnh',
  hs6: '0304.87',
  source: 'HS 2022, 0304.87: phi lê cá ngừ đông lạnh',
  ...given,
});
const listed = (given: Record<string, unknown> = {}) => ({
  status: 'listed',
  appendix: 'II',
  source: 'Phụ lục CITES',
  checkedAt: TODAY,
  ...given,
});
const unlisted = (given: Record<string, unknown> = {}) => ({
  status: 'not_listed',
  source: 'Phụ lục CITES',
  checkedAt: TODAY,
  ...given,
});
const refuses = (run: () => void, message: RegExp) =>
  assert.throws(run, (e) => e instanceof BadRequestException && message.test(e.message));

test('HS rows of the agreed shape are accepted, up to the limit', () => {
  assert.equal(HS_FORMS_MAX, 12);
  const rows = Array.from({ length: 12 }, (_, i) => row({ form: `Dạng ${i}` }));
  validateHsForms(rows);
  validateHsForms([]);
  validateHsForms([row({ form: 'x'.repeat(120), source: 'x'.repeat(500) })]);
  refuses(() => validateHsForms([...rows, row({ form: 'Dạng 12' })]), /12/);
});

test('a broken HS row is refused with its row number', () => {
  for (const bad of [
    { form: '  ' },
    { form: 'x'.repeat(121) },
    { form: 5 },
    { hs6: '0304.8' },
    { hs6: '030487' },
    { hs6: '0304.87\n' },
    { hs6: 304.87 },
    { source: ' ' },
    { source: 'x'.repeat(501) },
    { source: undefined },
  ])
    refuses(() => validateHsForms([row({ form: 'Tươi' }), row(bad)]), /dòng 2/);
  for (const bad of [null, 'x', []]) refuses(() => validateHsForms([bad]), /dòng 1/);
  for (const bad of [null, 'x', {}]) refuses(() => validateHsForms(bad), /danh sách/);
});

test('two rows of one form are refused, whatever the spaces and case', () => {
  refuses(
    () =>
      validateHsForms([
        row(),
        row({ form: 'Tươi' }),
        row({ form: ' phi LÊ đông lạnh ', hs6: '0303.42' }),
      ]),
    /dòng 3.*dòng 1/,
  );
});

test('CITES of the agreed shape is accepted', () => {
  for (const appendix of ['I', 'II', 'III']) validateCites(listed({ appendix }), TODAY);
  validateCites(unlisted({ note: 'x'.repeat(300) }), TODAY);
  validateCites(unlisted({ checkedAt: '2024-02-29' }), TODAY);
});

test('a broken CITES record is refused', () => {
  for (const bad of [
    listed({ appendix: undefined }),
    listed({ appendix: 'IV' }),
    unlisted({ appendix: 'II' }),
    unlisted({ status: 'unknown' }),
    unlisted({ checkedAt: '2026-02-30' }),
    unlisted({ checkedAt: '2026-12-27' }),
    unlisted({ checkedAt: '26/12/2026' }),
    unlisted({ checkedAt: undefined }),
    unlisted({ source: ' ' }),
    unlisted({ note: 'x'.repeat(301) }),
    unlisted({ note: 5 }),
    null,
    [],
    'listed',
  ])
    refuses(() => validateCites(bad, TODAY), /CITES/);
});

test('without a given day, today is the day in Vietnam', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-26T18:00:00Z') });
  validateCites(unlisted({ checkedAt: '2026-12-27' }));
  refuses(() => validateCites(unlisted({ checkedAt: '2026-12-28' })), /CITES/);
});

test('stored HS rows are read without the broken ones', () => {
  const extra = row({ form: 'Tươi', note: 'nội bộ' });
  assert.deepEqual(
    hsFormsOf({ hsForms: [null, row(), 'x', row({ hs6: '030487' }), extra, row({ source: '' })] }),
    [row(), row({ form: 'Tươi' })],
  );
  // Both stay, so that the planner sees the contradiction.
  const twice = [row(), row({ hs6: '0303.42' })];
  assert.deepEqual(hsFormsOf({ hsForms: twice }), twice);
  for (const data of [
    null,
    undefined,
    'x',
    {},
    { hsForms: null },
    { hsForms: 'x' },
    { hsForms: {} },
  ])
    assert.deepEqual(hsFormsOf(data), []);
});

test('a stored CITES record is read only when valid', () => {
  assert.deepEqual(citesOf({ cites: listed({ checkedAt: '2026-01-02', by: 'x' }) }), {
    ...listed({ checkedAt: '2026-01-02' }),
  });
  const noted = unlisted({ checkedAt: '2026-01-02', note: 'Kiểm lại' });
  assert.deepEqual(citesOf({ cites: noted }), noted);
  for (const data of [
    null,
    undefined,
    'x',
    {},
    { cites: null },
    { cites: listed({ appendix: 'IV' }) },
  ])
    assert.equal(citesOf(data), null);
});

test('trade data is there when either key holds something', () => {
  assert.equal(hasTrade({ hsForms: [row()] }), true);
  assert.equal(hasTrade({ cites: unlisted() }), true);
  for (const data of [
    null,
    'x',
    {},
    { hsForms: [] },
    { hsForms: [], cites: null },
    { hsHints: [1] },
  ])
    assert.equal(hasTrade(data), false);
});

test('an item keeps both keys, and is refused when one is broken', () => {
  const item = {
    externalId: 'TEST-1',
    group: 'fish',
    sku: '1',
    vi: 'Cá ngừ vây vàng',
    en: 'Yellowfin tuna',
    ja: 'キハダ',
    scientific: 'Thunnus albacares',
    source: 'test',
    identification: '',
    note: '',
    aliases: [],
    forms: [],
    pronunciation: {},
  };
  const hsForms = [row()];
  const cites = unlisted({ checkedAt: '2026-01-02' });
  const saved = validateItem({ ...item, hsForms, cites });
  assert.deepEqual(saved.hsForms, hsForms);
  assert.deepEqual(saved.cites, cites);
  assert.equal('hsForms' in validateItem(item), false);
  refuses(() => validateItem({ ...item, hsForms: [row({ hs6: '1' })] }), /dòng 1/);
  refuses(() => validateItem({ ...item, cites: {} }), /CITES/);
});
