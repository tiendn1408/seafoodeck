import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readCsv, validateItem, csvHeader, Catalog, publicRowProblem } from './catalog';
import {
  canonical,
  grade,
  distinctNames,
  selectHsCases,
  orderPoolIds,
  usableAudio,
  type PrivateQuestion,
} from './learning';
import { normalizeCode, validateHs, validateTariffScope } from './hs';
import { imageQuizChoices, usableImage } from './quiz-media';
import { summarizeImportState } from './import-state';
import {
  summarizeOverview,
  likePattern,
  toOverviewRow,
  groupTotals,
  type OverviewRow,
} from './overview';
import { passwordHash, passwordMatches } from './security';
const item = {
  externalId: 'cod-test',
  sku: 'SKU-1',
  group: 'Cá',
  vi: 'Cá mẫu nội bộ',
  en: 'Test fish',
  ja: 'テスト',
  scientific: 'Gadus morhua',
  source: 'Internal test source',
  aliases: [],
  forms: [],
  identification: 'Test only',
  note: 'Not customer material',
  pronunciation: {},
};
test('catalog accepts shrimp and keeps unknown species as a draft', () => {
  assert.equal(validateItem({ ...item, scientific: '' }).scientific, '');
  assert.equal(validateItem({ ...item, vi: 'Tôm sú', en: 'Black tiger shrimp' }).vi, 'Tôm sú');
});
const extended = {
  taxonomicGroup: 'crustacean',
  family: 'Penaeidae',
  familyVi: 'Họ Tôm he',
  enAliases: ['Giant tiger prawn'],
  jaKanji: '牛海老',
  jaTrade: 'ブラックタイガー',
  rarity: 'common',
  tradeRestriction: null,
  marketPrice: {
    rangeUsd: '8.50 - 13.50 USD/kg',
    rangeVnd: '180.000 - 320.000 đ/kg',
    specRef: 'HOSO',
    note: 'n',
    sourced: false,
  },
  hsHints: [{ state: 'frozen', labelVi: 'Đông lạnh', hs6: '0306.17' }],
  provenance: {
    origin: 'prototype:seafood-master-2',
    prototypeId: 'black_tiger_shrimp',
    digest: 'abc',
    verified: false,
  },
};
test('extended prototype fields survive validation round-trip', () => {
  assert.deepEqual(validateItem({ ...item, ...extended }), { ...item, ...extended });
  assert.deepEqual(Object.keys(validateItem(item)).sort(), Object.keys(item).sort());
});
test('extended fields are type-checked', () => {
  assert.throws(() => validateItem({ ...item, rarity: 'mythic' }));
  assert.throws(() => validateItem({ ...item, taxonomicGroup: 'bird' }));
  assert.throws(() => validateItem({ ...item, enAliases: [1] }));
  assert.throws(() =>
    validateItem({ ...item, marketPrice: { ...extended.marketPrice, sourced: true } }),
  );
  assert.throws(() =>
    validateItem({ ...item, hsHints: [{ state: 'x', labelVi: 'y', hs6: '306' }] }),
  );
  assert.throws(() =>
    validateItem({ ...item, provenance: { ...extended.provenance, verified: true } }),
  );
});
test('confusableWith is accepted and kept in the saved item data', () => {
  const ok = validateItem({ ...item, confusableWith: ['EXT-1', ' EXT-2 '] });
  assert.deepEqual(ok.confusableWith, ['EXT-1', ' EXT-2 ']);
  assert.deepEqual(validateItem({ ...item, confusableWith: [] }).confusableWith, []);
  assert.equal(
    validateItem({ ...item, confusableWith: Array.from({ length: 10 }, (_, i) => `E${i}`) })
      .confusableWith?.length,
    10,
  );
  assert.equal(
    validateItem({ ...item, confusableWith: ['x'.repeat(80)] }).confusableWith?.length,
    1,
  );
  assert.equal('confusableWith' in validateItem(item), false);
});
test('confusableWith rejects bad shapes with Sai confusableWith', () => {
  const bad = (v: unknown) =>
    assert.throws(
      () => validateItem({ ...item, confusableWith: v }),
      (e: Error) => e.message === 'Sai confusableWith.',
    );
  bad('EXT-1');
  bad(null);
  bad({ 0: 'EXT-1' });
  bad(Array.from({ length: 11 }, (_, i) => `E${i}`));
  bad(['']);
  bad(['   ']);
  bad([1]);
  bad(['x'.repeat(81)]);
  bad(['A', 'A']);
  bad(['A', ' A ']);
  bad([item.externalId]);
  bad([` ${item.externalId} `]);
});
test('CSV detects every invalid/duplicate row without accepting a partial import', () => {
  const line =
    'sample,S-1,Cá,Cá mẫu,Sample,テスト,Gadus morhua,Test source,,,Test only,Internal fixture,,,\n';
  const result = readCsv(csvHeader + '\n' + line + line);
  assert.equal(result.count, 2);
  assert.equal(result.errors.length, 1);
  assert.equal(result.errors[0].row, 3);
});
test('CSV supports UTF-8 BOM and rejects excessive rows/bytes', () => {
  const line =
    'sample,S-1,Cá,Cá mẫu,Sample,テスト,Gadus morhua,Test source,,,Test only,Internal fixture,,,\n';
  assert.equal(readCsv('\ufeff' + csvHeader + '\n' + line).errors.length, 0);
  assert.throws(() => readCsv('a'.repeat(2097153)));
});
test('HS preserves leading zeroes and refuses cross-level codes', () => {
  assert.equal(normalizeCode('0303.42', 6), '030342');
  assert.throws(() => normalizeCode('030342', 8));
  assert.throws(() => normalizeCode('03034211', 6));
});
test('HS unknown is distinct from false and a case must name its actual missing fact', () => {
  const data = {
    prompt: 'Test',
    explanation: 'Internal fixture',
    kind: 'insufficient' as const,
    facts: { filleted: 'unknown' as const },
    requiredFact: 'filleted',
    options: [{ label: 'Chưa đủ thông tin', correct: true }],
    followUps: [{ label: 'Nguyên con hay phi lê?', correct: true, fact: 'filleted' }],
  };
  validateHs(data, null);
  assert.throws(() => validateHs({ ...data, facts: { filleted: false } }, null));
});
test('server grades opaque options, follow-up and skip without exposing a key', () => {
  const q: PrivateQuestion = {
    type: 'hs',
    targetId: 'case',
    skill: 'hs',
    prompt: 'Question',
    options: [
      { id: 'opaque-1', label: 'Code' },
      { id: 'opaque-2', label: 'Unknown' },
    ],
    correct: 'opaque-2',
    followUps: [{ id: 'opaque-f', label: 'Ask form' }],
    correctFollowUp: 'opaque-f',
    explanation: 'After submit only',
  };
  assert.throws(() => grade(q, { optionId: 'Code' }));
  assert.throws(() => grade(q, { optionId: 'opaque-2' }));
  assert.equal(grade(q, { optionId: 'opaque-2', followUpId: 'opaque-f' }).correct, true);
  assert.deepEqual(grade(q, { skip: true }), {
    answered: false,
    skipped: true,
    correct: false,
    selfRated: false,
  });
});
test('match refuses duplicate right options and checks every pair', () => {
  const q: PrivateQuestion = {
    type: 'match',
    targetId: 'board',
    skill: 'match:en',
    prompt: 'Match',
    pairs: { a: 'x', b: 'y', c: 'z' },
    explanation: '',
  };
  assert.throws(() => grade(q, { pairs: { a: 'x', b: 'x', c: 'z' } }));
  assert.equal(grade(q, { pairs: { a: 'x', b: 'y', c: 'z' } }).correct, true);
  assert.equal(grade(q, { pairs: { a: 'y', b: 'x', c: 'z' } }).correct, false);
});
test('idempotency canonical form ignores property order and includes actual payload', () => {
  assert.equal(canonical({ a: 1, b: { c: 2 } }), canonical({ b: { c: 2 }, a: 1 }));
  assert.notEqual(canonical({ a: 1 }), canonical({ a: 2 }));
});
test('administrator credentials are salted and compared with a memory-hard hash', () => {
  const a = passwordHash('long-test-password'),
    b = passwordHash('long-test-password');
  assert.notEqual(a, b);
  assert.equal(passwordMatches('long-test-password', a), true);
  assert.equal(passwordMatches('wrong', a), false);
});

test('matching excludes case and Unicode variants in both name directions', () => {
  const rows = [
    { vi: 'Cá tuyết', en: 'Cod' },
    { vi: 'Cá khác', en: 'ＣＯＤ' },
    { vi: ' cá tuyết ', en: 'Other fish' },
    { vi: 'Cá ngừ', en: 'Tuna' },
    { vi: 'Vẹm xanh', en: 'Mussel' },
  ];
  assert.deepEqual(
    distinctNames(rows, (r) => [r.vi, r.en]),
    [rows[0], rows[3], rows[4]],
  );
});
test('HS round includes its paired forms and missing facts; due review can target a later case', () => {
  const rows = [
    { id: '1', revisionId: 'other', tariffId: 'ref-other', data: { kind: 'code' } },
    { id: '2', revisionId: 'tuna', tariffId: 'whole', data: { kind: 'code' } },
    { id: '3', revisionId: 'tuna', tariffId: 'fillet', data: { kind: 'code' } },
    { id: '4', revisionId: 'tuna', tariffId: null, data: { kind: 'insufficient' } },
    { id: '5', revisionId: 'later-item', tariffId: 'late', data: { kind: 'code' } },
  ];
  assert.deepEqual(
    selectHsCases(rows).map((r) => r.id),
    ['2', '3', '4'],
  );
  assert.equal(selectHsCases(rows, '5')[0].id, '5');
  assert.throws(() => selectHsCases(rows, 'missing'));
});
test('learner DTO exposes names/taxonomy but never unsourced fields', () => {
  const dto = new Catalog(null as never).dto({
    id: 'r1',
    status: 'approved',
    data: { ...item, ...extended },
    names: [],
    media: [],
  });
  assert.equal(dto.family, 'Penaeidae');
  assert.equal(dto.jaTrade, 'ブラックタイガー');
  assert.deepEqual(dto.enAliases, ['Giant tiger prawn']);
  for (const k of ['rarity', 'marketPrice', 'hsHints', 'provenance', 'tradeRestriction'])
    assert.ok(!(k in dto), k);
  assert.ok(!/USD|đ\/kg|0306\.17/.test(JSON.stringify(dto)));
});
test('legacy item DTO has empty extended fields', () => {
  const dto = new Catalog(null as never).dto({
    id: 'r1',
    status: 'approved',
    data: item,
    names: [],
    media: [],
  });
  assert.equal(dto.family, null);
  assert.deepEqual(dto.enAliases, []);
  assert.deepEqual([dto.hsForms, dto.cites, dto.tradeReviewed], [[], null, true]);
});
test('DTO: valid codes and CITES only, hidden while unapproved outside an internal release', () => {
  const good = { form: 'Phi lê đông lạnh', hs6: '0304.87', source: 'HS 2022' };
  const other = { ...good, hs6: '0304.89' };
  const cites = { status: 'listed', appendix: 'II', source: 'EU', checkedAt: '2026-12-26' };
  const dto = (status: string, internal: boolean, data: object) =>
    new Catalog(null as never).dto(
      { id: 'r1', status, data: { ...item, ...data } as never, names: [], media: [] },
      false,
      internal,
    );
  const stored = { hsForms: [good, { ...good, hs6: '030487' }, null, other], cites };
  for (const [status, internal, reviewed] of [
    ['approved', false, true],
    ['approved', true, true],
    ['draft', true, false],
    ['review', true, false],
  ] as const) {
    const shown = dto(status, internal, stored);
    // Rows that contradict each other are both shown.
    assert.deepEqual(shown.hsForms, [good, other]);
    assert.deepEqual(shown.cites, cites);
    assert.equal(shown.tradeReviewed, reviewed);
  }
  for (const status of ['draft', 'review']) {
    const hidden = dto(status, false, stored);
    assert.deepEqual([hidden.hsForms, hidden.cites, hidden.tradeReviewed], [[], null, false]);
  }
  const broken = dto('approved', false, { hsForms: 'x', cites: { ...cites, appendix: 'IV' } });
  assert.deepEqual([broken.hsForms, broken.cites], [[], null]);
});

const publicNames = ['vi', 'en', 'ja', 'scientific'].map((kind) => ({ kind, source: 'src' }));
test('public publish no longer requires approved audio', () => {
  assert.equal(
    publicRowProblem({ status: 'approved', reviewedBy: 'u1', names: publicNames }),
    null,
  );
  assert.match(
    publicRowProblem({ status: 'draft', reviewedBy: null, names: publicNames })!,
    /duyệt/,
  );
  assert.match(
    publicRowProblem({ status: 'approved', reviewedBy: 'u1', names: publicNames.slice(1) })!,
    /tên/,
  );
});

test('orderPoolIds keeps every media-bearing id plus distractors', () => {
  const ids = Array.from({ length: 250 }, (_, i) => `r${i}`);
  const media = ['r200', 'r221', 'r249'];
  for (let n = 0; n < 20; n += 1) {
    const pool = orderPoolIds(ids, media, undefined);
    assert.equal(pool.length, 100);
    assert.equal(new Set(pool).size, 100);
    assert.ok(media.every((id) => pool.includes(id)));
  }
  assert.equal(orderPoolIds(ids, media, 'r5')[0], 'r5');
  assert.ok(media.every((id) => orderPoolIds(ids, media, 'r5').includes(id)));
  assert.equal(orderPoolIds(ids, [], undefined).length, 100);
});

test('usableAudio requires approved (or internal), unrevoked, matching nameKind', () => {
  const a = (o: Record<string, unknown> = {}) => ({
    role: 'pronunciation',
    nameKind: 'en',
    status: 'approved',
    revokedAt: null,
    ...o,
  });
  for (const internal of [false, true]) {
    assert.equal(usableAudio(a(), 'en', internal), true);
    assert.equal(usableAudio(a({ revokedAt: new Date() }), 'en', internal), false);
    assert.equal(usableAudio(a({ nameKind: 'ja' }), 'en', internal), false);
    assert.equal(usableAudio(a({ role: 'profile' }), 'en', internal), false);
  }
  assert.equal(usableAudio(a({ status: 'draft' }), 'en', false), false);
  assert.equal(usableAudio(a({ status: 'draft' }), 'en', true), true);
  assert.equal(usableImage({ role: 'identification', status: 'draft' }, false), false);
  assert.equal(usableImage({ role: 'identification', status: 'draft' }, true), true);
  assert.equal(
    usableImage({ role: 'identification', status: 'approved', aiGenerated: true }, true),
    false,
  );
  assert.equal(usableImage({ role: 'profile', status: 'approved' }, true), false);
});

test('WCO tariffs are 6-digit only', () => {
  assert.throws(() => validateTariffScope('WCO', 8), /WCO chỉ có cấp 6 số/);
  assert.doesNotThrow(() => validateTariffScope('WCO', 6));
  assert.doesNotThrow(() => validateTariffScope('VN', 8));
});
const rev = (over: Record<string, unknown>) => ({
  id: 'r',
  version: 1,
  status: 'draft',
  data: {},
  releases: [] as unknown[],
  media: [] as { asset: { role: string; revokedAt: Date | null } }[],
  scenarios: [] as { data: unknown }[],
  ...over,
});
test('summarizeImportState uses the latest revision', () => {
  const state = summarizeImportState({
    externalId: 'x',
    revisions: [
      rev({ id: 'a', version: 1, releases: [{}] }),
      rev({
        id: 'b',
        version: 2,
        status: 'approved',
        data: { provenance: { origin: 'prototype:seafood-master-2' } },
        media: [
          { asset: { role: 'profile', revokedAt: new Date() } },
          { asset: { role: 'reference', revokedAt: null } },
        ],
        scenarios: [{ data: { provenance: { prototypeCaseId: 'c1' } } }, { data: {} }],
      }),
    ],
  });
  assert.deepEqual(state, {
    externalId: 'x',
    latest: {
      revisionId: 'b',
      version: 2,
      status: 'approved',
      released: false,
      fromImporter: true,
      hasProfileImage: false,
      scenarioCaseIds: ['c1'],
    },
  });
});
test('summarizeImportState flags released, live profile image, no provenance', () => {
  const { latest } = summarizeImportState({
    externalId: 'x',
    revisions: [
      rev({
        releases: [{}],
        media: [{ asset: { role: 'profile', revokedAt: null } }],
      }),
    ],
  });
  assert.equal(latest.released, true);
  assert.equal(latest.hasProfileImage, true);
  assert.equal(latest.fromImporter, false);
});

const ovRow = (
  id: string,
  group: OverviewRow['taxonomicGroup'],
  media: OverviewRow['media'] = [],
) => ({
  revisionId: 'rev-' + id,
  itemId: id,
  vi: 'Tên ' + id,
  scientific: 'Sci ' + id,
  taxonomicGroup: group,
  media,
});
const asset = (id: string, role: string, status = 'approved', revokedAt: Date | null = null) => ({
  id,
  role,
  status,
  revokedAt,
});
test('overview counts groups including none and exposes only six keys', () => {
  const o = summarizeOverview(
    [ovRow('a', 'fish'), ovRow('b', 'fish'), ovRow('c', 'mollusc'), ovRow('d', null)],
    7,
    { id: 'rel', internal: false },
  );
  assert.deepEqual(o.groups, { fish: 2, crustacean: 0, mollusc: 1, other: 0, none: 1 });
  assert.equal(o.learnable, 4);
  assert.equal(o.hsCases, 7);
  assert.equal(o.releaseId, 'rel');
  for (const i of o.items)
    assert.deepEqual(Object.keys(i).sort(), [
      'imageId',
      'itemId',
      'revisionId',
      'scientific',
      'taxonomicGroup',
      'vi',
    ]);
});
test('overview image: profile first, unapproved dropped for public, kept for internal', () => {
  const rows = [
    ovRow('a', 'fish', [asset('idn', 'identification'), asset('pro', 'profile')]),
    ovRow('b', 'fish', [asset('x', 'identification', 'draft')]),
    ovRow('c', 'fish', [asset('y', 'profile', 'approved', new Date())]),
  ];
  const pub = summarizeOverview(rows, 0, { id: 'r', internal: false });
  assert.deepEqual(
    pub.items.map((i) => i.imageId),
    ['pro', null, null],
  );
  const int = summarizeOverview(rows, 0, { id: 'r', internal: true }, true);
  assert.deepEqual(
    int.items.map((i) => i.imageId),
    ['pro', 'x', null],
  );
  // Learners never get an identification asset as the thumbnail, even in an internal release.
  const learnerInt = summarizeOverview(rows, 0, { id: 'r', internal: true });
  assert.deepEqual(
    learnerInt.items.map((i) => i.imageId),
    ['pro', null, null],
  );
});
test('likePattern escapes wildcards', () => {
  assert.equal(likePattern('50%_a'), '%50\\%\\_a%');
  assert.equal(likePattern('a\\b'), '%a\\\\b%');
});

test('toOverviewRow uses the Item id (ledger targetId), not the externalId', () => {
  const row = toOverviewRow({
    id: 'rev-1',
    itemId: 'uuid-1',
    data: { externalId: 'ext-1', taxonomicGroup: 'fish' },
    names: [
      { kind: 'vi', label: 'Cá' },
      { kind: 'scientific', label: 'Piscis' },
    ],
    media: [{ asset: asset('a1', 'profile') }],
  });
  assert.equal(row.itemId, 'uuid-1');
  assert.equal(row.revisionId, 'rev-1');
  assert.equal(row.vi, 'Cá');
  assert.equal(row.scientific, 'Piscis');
  assert.equal(row.taxonomicGroup, 'fish');
  assert.deepEqual(
    row.media.map((m) => m.id),
    ['a1'],
  );
  assert.equal(summarizeOverview([row], 0, { id: 'r', internal: true }).items[0].itemId, 'uuid-1');
});
test('groupTotals: four named groups as counted, none is the remainder of the untaxed total', () => {
  assert.deepEqual(groupTotals(31, { fish: 10, crustacean: 6, mollusc: 4, other: 1 }), {
    fish: 10,
    crustacean: 6,
    mollusc: 4,
    other: 1,
    none: 10,
  });
  const g = groupTotals(1000, { fish: 0, crustacean: 0, mollusc: 0, other: 0 });
  assert.equal(g.none, 1000);
  assert.equal(g.fish + g.crustacean + g.mollusc + g.other + g.none, 1000);
  // Never negative, even if counts raced a publish.
  assert.equal(groupTotals(3, { fish: 2, crustacean: 2, mollusc: 0, other: 0 }).none, 0);
});

test('imageQuizChoices honours limit: 5 of 6, 4 when originals overlap, default 3', () => {
  const row = (label: string, photo: string) => ({
    names: [{ kind: 'vi', label }],
    media: [{ asset: { role: 'identification', status: 'approved', hash: photo, metadata: {} } }],
  });
  const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((p, i) => row(`N${i}`, p));
  const five = imageQuizChoices(six, false, 5);
  assert.equal(five.length, 5);
  assert.equal(new Set(five.map((c) => c.asset.hash)).size, 5);
  assert.equal(imageQuizChoices(six, false).length, 3);
  const shared = [row('N0', 'a'), row('N1', 'a'), row('N2', 'b'), row('N3', 'c'), row('N4', 'd')];
  assert.equal(imageQuizChoices(shared, false, 5).length, 4);
});

test('image quiz counts distinct names and originals, and never uses profile or AI media', () => {
  const row = (label: string, photo: string, extra = {}) => ({
    names: [{ kind: 'vi', label }],
    media: [
      {
        asset: { role: 'identification', status: 'approved', hash: photo, metadata: {}, ...extra },
      },
    ],
  });
  const overlapping = [row('Mực', 'a'), row('Nghêu', 'a'), row(' mực ', 'b'), row('Vẹm', 'c')];
  assert.equal(imageQuizChoices(overlapping, false).length, 3);
  assert.equal(
    imageQuizChoices(
      [
        row('Mực', 'a'),
        row('Nghêu', 'b', { role: 'profile' }),
        row('Vẹm', 'c', { aiGenerated: true }),
        row('Cá', 'd', { status: 'draft' }),
        row('Sò', 'e', { metadata: { originalImageId: 'a' } }),
      ],
      false,
    ).length,
    1,
  );
});
