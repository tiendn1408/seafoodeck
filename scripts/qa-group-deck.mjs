/**
 * A small internal release with species groups, for the smoke script and the e2e suite: the seeded
 * deck has none. The photos and the HS cases are borrowed fixtures and do not show these species, and
 * the CITES records are made up.
 * Internal test content only, local stacks only.
 */
import { readFileSync } from 'node:fs';
import { refuseNonLocal } from './local-origin.mjs';

const SOURCE = 'Synthetic QA data, not customer material';
/**
 * HS codes by product form and CITES records, by species. The other species have neither. Two fish
 * open a code round; the crustaceans have too few codes for one.
 */
const row = (form, hs6) => ({ form, hs6, source: `${SOURCE} (${hs6})` });
const TRADE = {
  pink: {
    hsForms: [
      row('Nguyên con đông lạnh', '0303.12'),
      row('Phi lê tươi, ướp lạnh', '0304.41'),
      row('Phi lê đông lạnh', '0304.81'),
    ],
    cites: { status: 'not_listed', source: SOURCE, checkedAt: '2026-12-26' },
  },
  sockeye: {
    hsForms: [row('Nguyên con đông lạnh', '0303.11'), row('Phi lê đông lạnh', '0304.81')],
    cites: { status: 'listed', appendix: 'II', source: SOURCE, checkedAt: '2026-12-26' },
  },
  tiger: { hsForms: [row('Tươi, ướp lạnh', '0306.36'), row('Đông lạnh', '0306.17')] },
  squid: { hsForms: [row('Đông lạnh', '0307.43')] },
};
const s = (id, group, photo, vi, en, ja, scientific, family) => ({
  id: `qa-group-${id}`,
  group,
  photo,
  vi,
  en,
  ja,
  scientific,
  family,
  hsForms: TRADE[id]?.hsForms ?? [],
  cites: TRADE[id]?.cites ?? null,
});
/** `group` null: not tagged. `photo`: a file of test-fixtures/pilot-media, or null. */
export const SPECIES = [
  s('pink', 'fish', 'r101-v1.jpg', 'Cá hồi hồng', 'Pink salmon', 'カラフトマス', 'Oncorhynchus gorbuscha', 'Salmonidae'),
  s('chum', 'fish', 'r102-v1.jpg', 'Cá hồi chó', 'Chum salmon', 'シロザケ', 'Oncorhynchus keta', 'Salmonidae'),
  s('sockeye', 'fish', 'r103-v1.jpg', 'Cá hồi đỏ', 'Sockeye salmon', 'ベニザケ', 'Oncorhynchus nerka', 'Salmonidae'),
  s('coho', 'fish', null, 'Cá hồi bạc', 'Coho salmon', 'ギンザケ', 'Oncorhynchus kisutch', 'Salmonidae'),
  s('chinook', 'fish', null, 'Cá hồi vua', 'Chinook salmon', 'マスノスケ', 'Oncorhynchus tshawytscha', 'Salmonidae'),
  s('tiger', 'crustacean', null, 'Tôm sú', 'Giant tiger prawn', 'ウシエビ', 'Penaeus monodon', 'Penaeidae'),
  s('whiteleg', 'crustacean', null, 'Tôm thẻ chân trắng', 'Whiteleg shrimp', 'バナメイエビ', 'Penaeus vannamei', 'Penaeidae'),
  s('oyster', 'mollusc', 'r104-v1.jpg', 'Hàu Thái Bình Dương', 'Pacific oyster', 'マガキ', 'Magallana gigas', 'Ostreidae'),
  s('scallop', 'mollusc', null, 'Sò điệp Nhật Bản', 'Yesso scallop', 'ホタテガイ', 'Mizuhopecten yessoensis', 'Pectinidae'),
  s('squid', null, null, 'Mực ống Nhật Bản', 'Japanese flying squid', 'スルメイカ', 'Todarodes pacificus', 'Ommastrephidae'),
];

/**
 * Publishes the deck to internal learners. `api` is a signed-in admin of `origin` (Studio), which
 * must be local unless `argv` holds --allow-nonlocal:
 * `get(path)`, `post(path, body)` and `upload(path, form)` give the JSON of a successful call and
 * throw on any other. `restore` puts back the release learners had; always call it.
 */
export async function publishGroupDeck(api, origin, argv = []) {
  const refusal = refuseNonLocal(origin, argv);
  if (refusal) throw Error(refusal);
  const { releaseId: before } = await api.get('/catalog/items?limit=1');
  const { scenarios } = await api.get('/admin/overview');
  // New revisions each time: one that is in a release takes no photo or case any more.
  const stamp = String(Date.now());
  const revisionIds = [];
  for (const { id, group, photo, family, vi, en, ja, scientific, hsForms, cites } of SPECIES) {
    const [revisionId] = await api.post('/admin/items', {
      item: {
        externalId: id,
        sku: `QA-${stamp}`,
        group: 'QA',
        ...(group ? { taxonomicGroup: group } : {}),
        family,
        vi,
        en,
        ja,
        scientific,
        source: SOURCE,
        identification: `Ghi chú QA cho ${vi}`,
        note: 'Internal pipeline test only',
        aliases: [],
        forms: [],
        pronunciation: {},
        ...(hsForms.length ? { hsForms } : {}),
        ...(cites ? { cites } : {}),
      },
    });
    revisionIds.push(revisionId);
    if (!photo) continue;
    const bytes = readFileSync(new URL(`../test-fixtures/pilot-media/${photo}`, import.meta.url));
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: 'image/jpeg' }), photo);
    for (const [key, value] of Object.entries({
      role: 'identification',
      aiGenerated: 'false',
      originalImageId: photo,
      source: 'Existing licensed fixture, internal pipeline QA only',
      credit: 'QA test; see original fixture NOTICE',
      rights: 'Internal test only; no publication approval',
    }))
      form.append(key, value);
    await api.upload(`/admin/revisions/${revisionId}/media`, form);
  }
  // The three cases a round needs, all on the first fish: no other group can open HS.
  const codes = scenarios.filter((c) => c.data.kind === 'code' && c.tariffId);
  const cases = [
    codes[0],
    codes.find((c) => c.tariffId !== codes[0]?.tariffId),
    scenarios.find((c) => c.data.kind === 'insufficient'),
  ];
  if (cases.some((c) => !c)) throw Error('The seeded HS cases are missing.');
  for (const { tariffId, data } of cases)
    await api.post('/admin/scenarios', {
      revisionId: revisionIds[0],
      data,
      ...(tariffId ? { tariffId } : {}),
    });
  const release = await api.post('/admin/releases', { revisionIds, internal: true });
  return {
    releaseId: release.id,
    restore: () => api.post(`/admin/releases/${before}/rollback`, {}),
  };
}
