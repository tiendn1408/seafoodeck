import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { tsImport } from 'tsx/esm/api';
import { planTradeDraft, run } from './apply-trade-draft.mjs';

const { validateItem } = await tsImport('../apps/api/src/catalog.ts', import.meta.url);
const { validateCites, validateHsForms } = await tsImport(
  '../apps/api/src/trade.ts',
  import.meta.url,
);
const file = JSON.parse(
  readFileSync(new URL('../docs/content/trade-draft.json', import.meta.url), 'utf8'),
);

const LOCAL = 'http://localhost:18090';
const ENV = { STUDIO_ORIGIN: LOCAL, ADMIN_USERNAME: 'admin-x', ADMIN_PASSWORD: 'very-secret' };
const forms = [{ form: 'Đông lạnh', hs6: '0303.42', source: 'HS 2022' }];
const cites = { status: 'not_listed', source: 'EU', checkedAt: '2026-12-26' };
const base = (externalId, scientific, more = {}) => ({
  externalId,
  scientific,
  group: 'Cá',
  sku: '',
  vi: `Tên ${externalId}`,
  en: 'E',
  ja: 'J',
  source: 'S',
  aliases: [],
  forms: [],
  identification: '',
  note: '',
  pronunciation: {},
  ...more,
});
const TUNA = {
  scientific: 'Thunnus albacares',
  vi: 'Cá ngừ',
  oldNames: [],
  hsForms: forms,
  cites,
  jaTrade: 'キハダ',
};
const SHRIMP = {
  scientific: 'Penaeus vannamei',
  vi: 'Tôm thẻ',
  oldNames: ['Litopenaeus vannamei'],
  hsForms: forms,
  cites,
};
const EEL = {
  scientific: 'Anguilla anguilla',
  vi: 'Cá chình',
  oldNames: [],
  cites,
  item: base('eel', 'Anguilla anguilla'),
};
const draftOf = (...species) => ({ species });
const rev = (id, version, data) => ({ id, version, data });
/** One item of the store; `open`: its revision in the open release. */
const stored = (externalId, open, ...revisions) => ({ externalId, openId: open, revisions });

test('draft file: 23 species whose codes, CITES and new items the API accepts', () => {
  assert.equal(file.species.length, 23);
  const names = file.species
    .flatMap((s) => [s.scientific, ...s.oldNames])
    .map((n) => n.toLowerCase());
  assert.equal(new Set(names).size, names.length, 'no name stands for two species');
  for (const s of file.species) {
    if (s.hsForms) validateHsForms(s.hsForms);
    validateCites(s.cites, '2026-12-26');
    assert.equal(s.cites.checkedAt, '2026-12-26');
    assert.match(s.cites.source, /2026\/1383/);
    for (const row of s.hsForms ?? []) {
      assert.match(row.hs6, /^03/, 'Chapter 03 only');
      assert.ok(row.source.startsWith(`HS 2022 (WCO), ${row.hs6}: `), row.source);
    }
    if (s.item) {
      assert.equal(s.item.scientific, s.scientific);
      // Learners read the note, also once the species is approved.
      assert.doesNotMatch(s.item.note, /nháp|duyệt/i);
      validateItem({ ...s.item, ...(s.hsForms ? { hsForms: s.hsForms } : {}), cites: s.cites });
    }
  }
  const listed = file.species.filter((s) => s.cites.status === 'listed');
  assert.deepEqual(
    listed.map((s) => [s.scientific, s.cites.appendix, !!s.item]),
    [
      ['Anguilla anguilla', 'II', true],
      ['Acipenser baerii', 'II', true],
    ],
  );
  assert.equal(file.species.filter((s) => s.item).length, 2);
});

test('draft file: the codes are those of the spec', () => {
  const spec = readFileSync(
    new URL('../docs/superpowers/specs/2026-12-26-hs-forms-cites-design.md', import.meta.url),
    'utf8',
  );
  const expected = {};
  for (const line of spec.split('\n').filter((l) => /^\s*\| _/.test(l))) {
    const [names, ...codes] = line
      .split('|')
      .slice(1, -1)
      .map((c) => c.trim());
    for (const [, name] of names.matchAll(/_([^_]+)_/g))
      expected[
        name
          .replace(/^O\./, 'Oncorhynchus')
          .replace(/^S\./, 'Seriola')
          .replace(/^P\. v/, 'Penaeus v')
      ] = codes.filter((c) => /^\d/.test(c));
  }
  assert.equal(Object.keys(expected).length, 21);
  for (const [name, codes] of Object.entries(expected))
    assert.deepEqual(
      file.species.find((s) => s.scientific === name)?.hsForms.map((r) => r.hs6),
      codes,
      name,
    );
});

test('plan: what is missing is added on top of the newest revision, nothing else changes', () => {
  const data = base('tuna', '  thunnus ALBACARES ', { rarity: 'rare', jaTrade: null });
  const plan = planTradeDraft(draftOf(TUNA), [stored('tuna', 'r1', rev('r1', 1, data))]);
  assert.deepEqual([plan.create, plan.skip], [[], []]);
  assert.equal(plan.update.length, 1);
  assert.equal(plan.update[0].fromRevisionId, 'r1');
  assert.deepEqual(plan.update[0].added, ['hsForms', 'cites', 'jaTrade']);
  assert.deepEqual(plan.update[0].item, { ...data, hsForms: forms, cites, jaTrade: 'キハダ' });
  assert.equal(data.hsForms, undefined, 'the input is left alone');
});

test('plan: existing codes, CITES and trade name are never overwritten, each on its own', () => {
  const mine = {
    hsForms: [{ form: 'X', hs6: '0303.99', source: 'Y' }],
    cites: { ...cites, source: 'mine' },
    jaTrade: 'マグロ',
  };
  for (const key of Object.keys(mine)) {
    const data = base('tuna', TUNA.scientific, { [key]: mine[key] });
    const { update } = planTradeDraft(draftOf(TUNA), [stored('tuna', 'r1', rev('r1', 1, data))]);
    assert.deepEqual(update[0].item[key], mine[key]);
    assert.deepEqual(
      update[0].added,
      Object.keys(mine).filter((k) => k !== key),
    );
    assert.deepEqual(update[0].kept, [key]);
  }
  const full = planTradeDraft(draftOf(TUNA), [
    stored('tuna', 'r1', rev('r1', 1, base('tuna', TUNA.scientific, mine))),
  ]);
  assert.deepEqual([full.update, full.create], [[], []]);
  assert.match(full.skip[0].reason, /không còn gì để thêm/);
});

test('plan: every item of one scientific name in the open release is updated', () => {
  const { update } = planTradeDraft(draftOf(TUNA), [
    stored('a', 'a1', rev('a1', 1, base('a', TUNA.scientific))),
    stored(
      'b',
      'b2',
      rev('b1', 1, base('b', TUNA.scientific)),
      rev('b2', 2, base('b', TUNA.scientific)),
    ),
    stored('c', null, rev('c1', 1, base('c', TUNA.scientific))),
  ]);
  assert.deepEqual(
    update.map((u) => u.fromRevisionId),
    ['a1', 'b2'],
  );
});

test('plan: a newer revision outside the release is skipped with a reason', () => {
  const plain = base('tuna', TUNA.scientific);
  const plan = planTradeDraft(draftOf(TUNA), [
    stored('tuna', 'r1', rev('r2', 2, plain), rev('r1', 1, plain)),
  ]);
  assert.deepEqual([plan.update, plan.create], [[], []]);
  assert.equal(plan.skip[0].scientific, TUNA.scientific);
  assert.match(plan.skip[0].reason, /bản mới hơn/);
});

test('plan: old names match, on either side, and a species of its own name wins over an alias', () => {
  const by = (scientific, aliases) =>
    planTradeDraft(draftOf(SHRIMP, TUNA), [
      stored('x', 'r1', rev('r1', 1, base('x', scientific, { aliases }))),
    ]).update.map((u) => u.scientific);
  assert.deepEqual(by('litopenaeus vannamei', []), [SHRIMP.scientific]);
  assert.deepEqual(by('Penaeus (Litopenaeus) vannamei', ['Tôm', ' Penaeus vannamei']), [
    SHRIMP.scientific,
  ]);
  assert.deepEqual(by(TUNA.scientific, ['Penaeus vannamei']), [TUNA.scientific]);
  assert.deepEqual(by('Penaeus', []), []);
  const both = planTradeDraft(draftOf(SHRIMP, TUNA), [
    stored(
      'x',
      'r1',
      rev('r1', 1, base('x', '', { aliases: [SHRIMP.scientific, TUNA.scientific] })),
    ),
  ]);
  assert.deepEqual(both.update, []);
  assert.match(both.skip[0].reason, /nhiều loài/);
});

test('plan: a species is created only when the whole store lacks it', () => {
  const { create } = planTradeDraft(draftOf(EEL), []);
  assert.deepEqual(
    create.map((c) => c.item),
    [{ ...EEL.item, cites }],
  );
  const outside = (data) =>
    planTradeDraft(draftOf(EEL), [stored(data.externalId, null, rev('r1', 1, data))]);
  for (const [data, reason] of [
    [base('other', 'anguilla anguilla'), /chưa nằm trong bộ đang mở/],
    [base('other', 'Anguilla anguilla', { cites }), /đã có đủ/],
    [base('eel', 'Something else'), /Mã loài/],
  ]) {
    const plan = outside(data);
    assert.deepEqual([plan.update, plan.create], [[], []]);
    assert.match(plan.skip[0].reason, reason);
  }
  const gone = planTradeDraft(draftOf(TUNA), []);
  assert.deepEqual(gone.create, []);
  assert.match(gone.skip[0].reason, /Kho chưa có/);
});

/** The parts of the API that the script uses, in memory. `rows` are given oldest first. */
function server({ rows, open, fail = () => null }) {
  const calls = [];
  const all = rows.map((r) => ({ ...r }));
  const text = (d) => [d.externalId, d.vi, ...d.aliases, d.scientific].join(' ').toLowerCase();
  const newest = (id) =>
    all.filter((r) => r.data.externalId === id).sort((a, b) => b.version - a.version)[0];
  const answer = (method, url, body) => {
    const path = url.pathname.replace('/api/v1', '');
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    if (path === '/auth/me' || path === '/auth/login')
      return [method === 'GET' ? 200 : 201, { csrf: 'c' }];
    if (path === '/admin/overview') {
      const found = all.filter((r) => text(r.data).includes(q)).reverse();
      return [
        200,
        {
          revisionTotal: found.length,
          revisions: found.slice(0, 100),
          releases: [
            { id: 'pub', internal: false, current: true, items: [] },
            {
              id: 'old',
              internal: true,
              current: false,
              items: all.map((r) => ({ revisionId: r.id })),
            },
            ...(open
              ? [
                  {
                    id: 'rel',
                    internal: true,
                    current: true,
                    items: open.map((revisionId) => ({ revisionId })),
                  },
                ]
              : []),
          ],
        },
      ];
    }
    if (path === '/catalog/items') {
      const [page, limit] = ['page', 'limit'].map((k) => Number(url.searchParams.get(k)));
      assert.ok(limit <= 50);
      const found = all.filter((r) => open.includes(r.id) && text(r.data).includes(q));
      return [
        200,
        {
          releaseId: 'rel',
          internal: true,
          total: found.length,
          items: found
            .slice((page - 1) * limit, page * limit)
            .map((r) => ({ revisionId: r.id, externalId: r.data.externalId })),
        },
      ];
    }
    if (path.startsWith('/admin/items/by-external/')) {
      const row = newest(decodeURIComponent(path.split('/').at(-1)));
      return row
        ? [200, { latest: { revisionId: row.id, version: row.version } }]
        : [404, { message: 'Không tìm thấy mục.' }];
    }
    if (method === 'POST' && path === '/admin/items') {
      const { item, fromRevisionId } = body;
      const last = newest(item.externalId);
      if (fromRevisionId && last.id !== fromRevisionId)
        return [409, { message: 'Loài này đã có bản mới hơn.' }];
      validateItem(item);
      const row = {
        id: `n${all.length}`,
        itemId: item.externalId,
        version: (last?.version ?? 0) + 1,
        data: item,
      };
      all.push(row);
      return [
        201,
        fromRevisionId
          ? { id: row.id, unchanged: false, dropped: [{ kind: 'audio', nameKind: 'ja' }] }
          : [row.id],
      ];
    }
    throw Error(`unexpected ${method} ${path}`);
  };
  const fetchImpl = async (href, init) => {
    const url = new URL(href);
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method, path: url.pathname.replace('/api/v1', ''), body, init });
    const [status, data] = fail(init.method, url, body) ?? answer(init.method, url, body);
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Set-Cookie': 'seafoodeck_session=token-1; Path=/' },
    });
  };
  return { fetchImpl, calls, all, saves: () => calls.filter((c) => c.path === '/admin/items') };
}
const row = (externalId, scientific, version = 1, more = {}) => ({
  id: `${externalId}-${version}`,
  itemId: externalId,
  version,
  data: base(externalId, scientific, more),
});
async function go(api, draft, { argv = [], env = ENV } = {}) {
  const lines = [];
  const code = await run({ argv, env, draft, fetchImpl: api.fetchImpl, log: (l) => lines.push(l) });
  return { code, out: lines.join('\n') };
}

test('run: saves on the open revision, creates the missing species, and only that; a second run plans nothing', async () => {
  const api = server({
    rows: [row('tuna', TUNA.scientific), row('twin', TUNA.scientific), row('far', TUNA.scientific)],
    open: ['tuna-1', 'twin-1'],
  });
  const first = await go(api, draftOf(TUNA, EEL));
  assert.equal(first.code, 0, first.out);
  assert.deepEqual(
    api.saves().map((c) => [c.body.item.externalId, c.body.fromRevisionId]),
    [
      ['tuna', 'tuna-1'],
      ['twin', 'twin-1'],
      ['eel', undefined],
    ],
  );
  assert.deepEqual(
    [...new Set(api.calls.filter((c) => c.method === 'POST').map((c) => c.path))],
    ['/auth/login', '/admin/items'],
  );
  assert.match(first.out, /1 mã HS, CITES \(không có trong danh mục\), tên thương mại Nhật キハダ/);
  assert.match(first.out, /bản thu/);
  const second = await go(api, draftOf(TUNA, EEL));
  assert.equal(second.code, 0);
  assert.equal(api.saves().length, 3);
  assert.match(second.out, /đã có đủ/);
});

test('run: an item matched by an old name is pointed out', async () => {
  const api = server({ rows: [row('shrimp', 'Litopenaeus vannamei')], open: ['shrimp-1'] });
  const { code, out } = await go(api, draftOf(SHRIMP));
  assert.equal(code, 0);
  assert.equal(api.saves()[0].body.item.scientific, 'Litopenaeus vannamei');
  assert.match(out, /ghi tên khoa học "Litopenaeus vannamei"/);
});

test('run: --dry-run reads only', async () => {
  const api = server({ rows: [row('tuna', TUNA.scientific)], open: ['tuna-1'] });
  const { code, out } = await go(api, draftOf(TUNA, EEL), { argv: ['--dry-run'] });
  assert.equal(code, 0);
  assert.equal(api.saves().length, 0);
  assert.match(out, /Chạy thử/);
  assert.match(out, /Tên tuna/);
  assert.match(out, /Cá chình/);
});

test('run: one failing item is reported, the others go on, exit code 1', async () => {
  const api = server({
    rows: [row('tuna', TUNA.scientific), row('shrimp', SHRIMP.scientific)],
    open: ['tuna-1', 'shrimp-1'],
    fail: (method, url, body) =>
      body?.item?.externalId === 'tuna'
        ? [409, { message: 'Loài này đã có bản mới hơn.' }]
        : url.searchParams.get('q') === EEL.scientific
          ? [500, { message: 'hỏng' }]
          : null,
  });
  const { code, out } = await go(api, draftOf(TUNA, EEL, SHRIMP));
  assert.equal(code, 1);
  assert.deepEqual(
    api.saves().map((c) => c.body.item.externalId),
    ['tuna', 'shrimp'],
    'a species that could not be looked up is not created',
  );
  assert.match(out, /Tên tuna.*Loài này đã có bản mới hơn/);
  assert.match(out, /Cá chình.*hỏng/);
});

test('run: a store larger than one page is still read right', async () => {
  // 130 revisions of twins; the oldest item is in the release and beyond the first 100.
  const rows = [
    row('first', TUNA.scientific),
    ...Array.from({ length: 129 }, (_, i) => row(`qa-${i}-x`, TUNA.scientific)),
  ];
  const api = server({
    rows,
    open: ['first-1', ...Array.from({ length: 60 }, (_, i) => `qa-${i}-x-1`)],
  });
  const { code, out } = await go(api, draftOf(TUNA));
  assert.equal(code, 0, out);
  assert.equal(api.saves().length, 61);
  assert.ok(api.saves().some((c) => c.body.item.externalId === 'first'));
});

test('run: a newest revision that no longer has the name is still seen', async () => {
  const api = server({
    rows: [row('tuna', TUNA.scientific), row('tuna', 'Renamed', 2)],
    open: ['tuna-1'],
  });
  const { code, out } = await go(api, draftOf(TUNA));
  assert.equal(code, 0);
  assert.equal(api.saves().length, 0);
  assert.match(out, /bản mới hơn/);
});

test('run: without an open internal release nothing is planned', async () => {
  const api = server({ rows: [row('tuna', TUNA.scientific)] });
  const { code, out } = await go(api, draftOf(TUNA, EEL));
  assert.equal(code, 1);
  assert.equal(api.saves().length, 0);
  assert.match(out, /bộ nội bộ/);
});

test('run: a server that is not local is refused before any request; --allow-nonlocal lets it through', async () => {
  const remote = { ...ENV, STUDIO_ORIGIN: 'https://studio.example.invalid' };
  const api = server({ rows: [row('tuna', TUNA.scientific)], open: ['tuna-1'] });
  for (const env of [remote, { ...ENV, PILOT_STUDIO_ORIGIN: remote.STUDIO_ORIGIN }]) {
    const { code, out } = await go(api, draftOf(TUNA), { env, argv: ['--dry-run'] });
    assert.equal(code, 2);
    assert.match(out, /không phải máy này/);
  }
  assert.equal(api.calls.length, 0);
  assert.equal(
    (await go(api, draftOf(TUNA), { env: remote, argv: ['--allow-nonlocal', '--dry-run'] })).code,
    0,
  );
});

test('run: credentials come from the environment, are never printed, and never follow a redirect', async () => {
  const api = server({ rows: [row('tuna', TUNA.scientific)], open: ['tuna-1'] });
  const { out } = await go(api, draftOf(TUNA));
  assert.deepEqual(api.calls.find((c) => c.path === '/auth/login').body, {
    username: 'admin-x',
    credential: 'very-secret',
  });
  assert.doesNotMatch(out, /very-secret|token-1/);
  assert.ok(api.calls.every((c) => c.init.redirect === 'error'));
  const before = api.calls.length;
  for (const missing of ['ADMIN_USERNAME', 'ADMIN_PASSWORD']) {
    const { code, out: text } = await go(api, draftOf(TUNA), { env: { ...ENV, [missing]: '' } });
    assert.equal(code, 2);
    assert.match(text, new RegExp(missing));
  }
  assert.equal(
    (await go(api, draftOf(TUNA), { argv: ['--dryrun'] })).code,
    2,
    'a mistyped flag must not start a real run',
  );
  assert.equal(api.calls.length, before);
  const refused = server({
    rows: [],
    open: [],
    fail: (m) => (m === 'POST' ? [401, { message: 'Thông tin đăng nhập không hợp lệ.' }] : null),
  });
  const login = await go(refused, draftOf(TUNA));
  assert.equal(login.code, 1);
  assert.match(login.out, /Không đăng nhập được/);
});

test('plan: an item that the open release holds under a new name is reported as renamed', () => {
  const renamed = stored(
    'x',
    'x2',
    rev('x1', 1, base('x', EEL.scientific)),
    rev('x2', 2, base('x', 'Anguilla japonica')),
  );
  const plan = planTradeDraft(draftOf(EEL), [renamed]);
  assert.deepEqual([plan.update, plan.create], [[], []]);
  assert.match(plan.skip[0].reason, /đang mở.*"Anguilla japonica"/);
  assert.doesNotMatch(plan.skip[0].reason, /chưa nằm trong bộ/);
});

test('run: a species that could not be looked up still keeps its items from another species', async () => {
  const api = server({
    rows: [row('tuna', TUNA.scientific, 1, { aliases: [SHRIMP.scientific] })],
    open: ['tuna-1'],
    fail: (_, url) =>
      url.searchParams.get('q') === TUNA.scientific ? [500, { message: 'hỏng' }] : null,
  });
  const { code, out } = await go(api, draftOf(TUNA, SHRIMP));
  assert.equal(code, 1);
  assert.deepEqual(api.saves(), []);
  assert.match(out, /Cá ngừ.*hỏng/);
});
