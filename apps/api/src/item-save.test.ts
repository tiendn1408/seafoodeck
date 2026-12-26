/** Saving a species in Studio from an open revision, cloning one, and approving codes and CITES. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationPipe } from '@nestjs/common';
import { AdminExtraController } from './admin-extra.controller';
import { Catalog, type ItemData } from './catalog';
import { AdminController } from './controllers';
import type { Db } from './db';
import { errorStatus } from './errors';
import type { Media } from './media';
import type { ActorRequest } from './security';

type Row = Record<string, unknown>;
type Args = { where: Row; data: Row; create: Row; orderBy?: Row; include?: Row };
interface Revision {
  id: string;
  itemId: string;
  version: number;
  status: string;
  data: unknown;
  digest: string;
}
interface Name extends Row {
  revisionId: string;
  kind: string;
  label: string;
}
interface Asset {
  id: string;
  role: string;
  nameKind: string | null;
  status: string;
  revokedAt: Date | null;
}
interface Case extends Row {
  id: string;
  revisionId: string;
  status: string;
}

/** Like JSONB: keys come back shortest first, at every level. */
const jsonb = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(jsonb)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.entries(v)
            .sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
            .map(([k, x]) => [k, jsonb(x)]),
        )
      : v;
const fits = (row: object, where: Row = {}) =>
  Object.entries(where).every(([k, v]) => (row as Row)[k] === v);

function memory() {
  let tables = {
    items: [] as { id: string; externalId: string }[],
    revisions: [] as Revision[],
    names: [] as Name[],
    links: [] as { revisionId: string; assetId: string }[],
    cases: [] as Case[],
    species: [] as Row[],
    audits: [] as { action: string; targetId: string; detail: Row; actorId: string }[],
  };
  const assets: Asset[] = [];
  let n = 0;
  const id = (kind: string) => `${kind}-${++n}`;
  /** Thrown at the next commits, after which nothing of the transaction stays. */
  const failures: unknown[] = [];
  const isolation: unknown[] = [];
  const loaded = (r: Revision) => ({
    ...structuredClone(r),
    item: { ...tables.items.find((i) => i.id === r.itemId)! },
    names: tables.names.filter((x) => x.revisionId === r.id).map((x) => ({ ...x })),
    media: tables.links
      .filter((l) => l.revisionId === r.id)
      .map((l) => ({ ...l, asset: { ...assets.find((a) => a.id === l.assetId)! } })),
  });
  const find = ({ where, orderBy }: Args) => {
    const rows = tables.revisions.filter((r) => fits(r, where));
    if (orderBy) rows.sort((a, b) => b.version - a.version);
    return rows[0] ? loaded(rows[0]) : null;
  };
  const must = (args: Args) => {
    const row = find(args);
    if (!row) throw Object.assign(new Error('none'), { code: 'P2025' });
    return row;
  };
  const tx = {
    item: {
      upsert: async ({ where, create }: Args) => {
        const known = tables.items.find((i) => fits(i, where));
        if (known) return { ...known };
        const row = { id: id('item'), externalId: create.externalId as string };
        tables.items.push(row);
        return { ...row };
      },
    },
    revision: {
      findFirst: async (args: Args) => find(args),
      findUnique: async (args: Args) => find(args),
      findFirstOrThrow: async (args: Args) => must(args),
      findUniqueOrThrow: async (args: Args) => must(args),
      create: async ({ data: { names, media, data, ...rest } }: Args) => {
        const row = { status: 'draft', ...rest, id: id('rev'), data: jsonb(data) } as Revision;
        if (tables.revisions.some((r) => r.itemId === row.itemId && r.version === row.version))
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        tables.revisions.push(row);
        for (const name of (names as { create: Name[] }).create)
          tables.names.push({ ...name, revisionId: row.id });
        for (const { assetId } of (media as { create: { assetId: string }[] })?.create ?? [])
          tables.links.push({ revisionId: row.id, assetId });
        return { ...row };
      },
      update: async ({ where, data }: Args) =>
        Object.assign(
          tables.revisions.find((r) => fits(r, where))!,
          data,
        ),
    },
    mediaLink: {
      createMany: async ({ data }: { data: { revisionId: string; assetId: string }[] }) =>
        void tables.links.push(...data),
    },
    tradeScenario: {
      findMany: async ({ where }: Args) => tables.cases.filter((c) => fits(c, where)),
      create: async ({ data }: Args) =>
        void tables.cases.push({ status: 'draft', ...data, id: id('case') } as unknown as Case),
    },
    species: { upsert: async ({ create }: Args) => (tables.species.push(create), create) },
    productSpecies: { upsert: async () => ({}) },
    audit: {
      create: async ({ data }: Args) => void tables.audits.push(data as (typeof tables.audits)[0]),
    },
  };
  const db = {
    ...tx,
    $transaction: async (
      run: (t: typeof tx) => Promise<unknown>,
      options?: { isolationLevel?: string },
    ) => {
      isolation.push(options?.isolationLevel);
      const before = structuredClone(tables);
      try {
        const result = await run(tx);
        if (failures.length) throw failures.shift();
        return result;
      } catch (e) {
        tables = before;
        throw e;
      }
    },
  } as unknown as Db;
  return {
    db,
    assets,
    failures,
    isolation,
    get t() {
      return tables;
    },
  };
}

const item = (over: Partial<ItemData> = {}): ItemData => ({
  externalId: 'cod',
  group: 'Cá',
  sku: 'SKU-1',
  vi: 'Cá tuyết',
  en: 'Cod',
  ja: 'タラ',
  scientific: 'Gadus morhua',
  source: 'FAO',
  aliases: ['tuyết'],
  forms: ['Phi lê'],
  identification: 'Có râu cằm',
  note: '',
  pronunciation: { en: 'kɒd', ja: 'tara' },
  hsForms: [{ form: 'Phi lê đông lạnh', hs6: '0304.71', source: 'HS 2022' }],
  ...over,
});
const CITES = { status: 'not_listed', source: 'EU 2026/1383', checkedAt: '2026-12-01' } as const;
const NEWER = 'Loài này đã có bản mới hơn. Mở bản mới nhất rồi sửa tiếp.';
const CONFIRM = 'Cần xác nhận đã đối chiếu mã HS và CITES với nguồn.';
const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
type Saved = { id: string; unchanged: boolean; dropped: { kind: string; nameKind: unknown }[] };

function setup() {
  const mem = memory();
  const admin = new AdminController(mem.db, new Catalog(mem.db), {} as Media);
  const extra = new AdminExtraController(mem.db);
  const as = (role: string) =>
    ({ actor: { id: 's', userId: `u-${role}`, role } }) as unknown as ActorRequest;
  const send = async (method: 'create' | 'approve', at: number, body: unknown) => {
    const types = Reflect.getMetadata('design:paramtypes', AdminController.prototype, method);
    return pipe.transform(body, { type: 'body', metatype: types[at] });
  };
  const post = async (body: Row, role = 'editor') =>
    admin.create(as(role), await send('create', 1, body)) as Promise<unknown>;
  const save = (from: string, over: Partial<ItemData> = {}) =>
    post({ item: item(over), fromRevisionId: from }) as Promise<Saved>;
  const approve = async (id: string, body?: unknown, role = 'reviewer') =>
    admin.approve(as(role), id, await send('approve', 2, body));
  const clone = (id: string) => extra.clone(as('editor'), id);
  const links = (id: string) =>
    mem.t.links.filter((l) => l.revisionId === id).map((l) => l.assetId);
  const add = (rev: string, asset: Partial<Asset> & { id: string }) => {
    mem.assets.push({
      role: 'identification',
      nameKind: null,
      status: 'approved',
      revokedAt: null,
      ...asset,
    });
    mem.t.links.push({ revisionId: rev, assetId: asset.id });
  };
  const rev = (id: string) => mem.t.revisions.find((r) => r.id === id)!;
  /** A species with two photos, three recordings and two HS cases. */
  const stocked = async (over: Partial<ItemData> = {}) => {
    const [id] = (await post({ item: item(over) })) as string[];
    add(id, { id: 'photo' });
    add(id, { id: 'photo-draft', status: 'draft' });
    for (const nameKind of ['en', 'ja', 'scientific'])
      add(id, { id: `audio-${nameKind}`, role: 'pronunciation', nameKind });
    for (const [i, tariffId] of ['t1', null].entries())
      mem.t.cases.push({
        id: `old-${i}`,
        revisionId: id,
        tariffId,
        status: 'approved',
        reviewedBy: 'r',
        data: { prompt: `Hồ sơ ${i}` },
      });
    return id;
  };
  return { mem, post, save, approve, clone, links, add, rev, stocked };
}
const ALL = ['photo', 'photo-draft', 'audio-en', 'audio-ja', 'audio-scientific'];

test('without fromRevisionId: ids in a list, no media or cases, an older equal revision again', async () => {
  const h = setup();
  const first = await h.stocked();
  const second = (await h.post({ item: item({ note: 'mới' }) })) as string[];
  assert.equal(second.length, 1);
  assert.notEqual(second[0], first);
  assert.deepEqual(h.links(second[0]), []);
  assert.equal(h.mem.t.cases.length, 2);
  assert.deepEqual(h.mem.t.audits.at(-1), {
    actorId: 'u-editor',
    action: 'draft.create',
    targetId: second[0],
    detail: { externalId: 'cod' },
  });
  assert.deepEqual(await h.post({ item: item() }), [first]);
  assert.deepEqual(await h.post({ item: item(), fromRevisionId: null }), [first]);
});

test('a save keeps photos, recordings and HS cases, the cases as drafts', async () => {
  const h = setup();
  const from = await h.stocked();
  const saved = await h.save(from, { note: 'mới' });
  assert.deepEqual(saved, { id: saved.id, unchanged: false, dropped: [] });
  assert.notEqual(saved.id, from);
  const { version, status, data } = h.rev(saved.id);
  assert.deepEqual([version, status, (data as ItemData).note], [2, 'draft', 'mới']);
  assert.deepEqual(h.links(saved.id), ALL);
  assert.deepEqual(h.links(from), ALL);
  const cases = h.mem.t.cases.filter((c) => c.revisionId === saved.id);
  assert.deepEqual(
    cases.map((c) => [c.status, c.tariffId, c.reviewedBy, c.data]),
    [
      ['draft', 't1', undefined, { prompt: 'Hồ sơ 0' }],
      ['draft', null, undefined, { prompt: 'Hồ sơ 1' }],
    ],
  );
  assert.equal(h.mem.t.cases.length, 4);
  assert.deepEqual(
    h.mem.t.names.filter((n) => n.revisionId === saved.id).map((n) => [n.kind, n.label]),
    [
      ['vi', 'Cá tuyết'],
      ['en', 'Cod'],
      ['ja', 'タラ'],
      ['scientific', 'Gadus morhua'],
    ],
  );
  assert.deepEqual(h.mem.t.audits.at(-1), {
    actorId: 'u-editor',
    action: 'draft.create',
    targetId: saved.id,
    detail: { externalId: 'cod', from, dropped: [] },
  });
});

test('a revoked asset is copied like any other, as a clone does', async () => {
  const h = setup();
  const from = await h.stocked();
  h.mem.assets[0].revokedAt = new Date();
  const saved = await h.save(from, { note: 'mới' });
  assert.deepEqual(h.links(saved.id), ALL);
});

test('the revision must be of the same species, and exist', async () => {
  const h = setup();
  const from = await h.stocked();
  await assert.rejects(() => h.save(from, { externalId: 'hake' }), { status: 400 });
  await assert.rejects(() => h.save('gone'), { status: 404 });
  await assert.rejects(() => h.post({ item: item(), fromRevisionId: '' }), { status: 400 });
  await assert.rejects(() => h.post({ item: item({ vi: '' }), fromRevisionId: from }), {
    status: 400,
  });
  await assert.rejects(() => h.post({ item: item(), fromRevisionId: from }, 'reviewer'), {
    status: 403,
  });
  assert.deepEqual([h.mem.t.items.length, h.mem.t.revisions.length], [1, 1]);
});

test('only the newest revision can be saved from, whether or not anything changed', async () => {
  const h = setup();
  const from = await h.stocked();
  const { id } = await h.save(from, { note: 'mới' });
  for (const over of [{}, { note: 'khác' }, { note: 'mới' }])
    await assert.rejects(() => h.save(from, over), { status: 409, message: NEWER });
  assert.equal((await h.save(id, { note: 'khác' })).unchanged, false);
});

test('equal content gives the same revision back, whatever the order of keys', async () => {
  const h = setup();
  const from = await h.stocked({ cites: CITES });
  assert.notEqual(
    JSON.stringify((h.rev(from).data as ItemData).hsForms),
    JSON.stringify(item().hsForms),
  );
  const audits = h.mem.t.audits.length;
  const same = { id: from, unchanged: true, dropped: [] };
  assert.deepEqual(await h.save(from, { cites: CITES }), same);
  assert.equal(h.mem.t.revisions.length, 1);
  assert.equal(h.mem.t.audits.length, audits);
});

test('going back to the text of an older revision is a new revision', async () => {
  const h = setup();
  const from = await h.stocked();
  const { id } = await h.save(from, { note: 'mới' });
  const back = await h.save(id);
  assert.equal(back.unchanged, false);
  assert.ok(![from, id].includes(back.id));
  assert.equal(h.rev(back.id).version, 3);
  assert.deepEqual(h.links(back.id), ALL);
});

test('a changed name drops its recording only', async () => {
  const h = setup();
  const from = await h.stocked();
  const saved = await h.save(from, { en: 'Atlantic cod', vi: 'Cá tuyết Đại Tây Dương' });
  assert.deepEqual(saved.dropped, [{ kind: 'audio', nameKind: 'en' }]);
  assert.deepEqual(
    h.links(saved.id),
    ALL.filter((a) => a !== 'audio-en'),
  );
  assert.deepEqual(h.mem.t.audits.at(-1)!.detail.dropped, saved.dropped);
  const emptied = await h.save(saved.id, { en: 'Atlantic cod', ja: '' });
  assert.deepEqual(emptied.dropped, [{ kind: 'audio', nameKind: 'ja' }]);
});

test('a changed scientific name drops the photos and its recording', async () => {
  const h = setup();
  const from = await h.stocked();
  const saved = await h.save(from, { scientific: 'Gadus chalcogrammus' });
  assert.deepEqual(saved.dropped, [
    { kind: 'photo', nameKind: null },
    { kind: 'photo', nameKind: null },
    { kind: 'audio', nameKind: 'scientific' },
  ]);
  assert.deepEqual(h.links(saved.id), ['audio-en', 'audio-ja']);
  assert.equal(h.mem.assets.length, 5);
});

test('outer spaces and Unicode form keep photos and sources, but not recordings', async () => {
  const h = setup();
  const from = await h.stocked({ scientific: 'Gadus é' });
  for (const n of h.mem.t.names) n.source = `Nguồn ${n.kind}`;
  const saved = await h.save(from, { scientific: ' Gadus é '.normalize('NFD'), ja: 'タラ ' });
  // A recording is approved for the exact label only.
  assert.deepEqual(saved.dropped, [
    { kind: 'audio', nameKind: 'ja' },
    { kind: 'audio', nameKind: 'scientific' },
  ]);
  assert.deepEqual(h.links(saved.id), ['photo', 'photo-draft', 'audio-en']);
  assert.deepEqual(
    h.mem.t.names.filter((n) => n.revisionId === saved.id).map((n) => n.source),
    ['vi', 'en', 'ja', 'scientific'].map((k) => `Nguồn ${k}`),
  );
});

test('a recording not yet approved needs a reading text; an approved one stays', async () => {
  const h = setup();
  const from = await h.stocked();
  const draft = h.mem.assets.find((a) => a.id === 'audio-en')!;
  draft.status = 'draft';
  const reworded = await h.save(from, { pronunciation: { en: 'khác', ja: 'khác' } });
  assert.deepEqual(reworded.dropped, []);
  assert.deepEqual(h.links(reworded.id), ALL);
  const blank = await h.save(reworded.id, { pronunciation: { en: ' ' } });
  assert.deepEqual(blank.dropped, [{ kind: 'audio', nameKind: 'en' }]);
  assert.deepEqual(
    h.links(blank.id),
    ALL.filter((a) => a !== 'audio-en'),
  );
});

test('a revoked asset left behind is not reported', async () => {
  const h = setup();
  const from = await h.stocked();
  for (const a of h.mem.assets)
    if (['photo', 'audio-scientific'].includes(a.id)) a.revokedAt = new Date();
  const saved = await h.save(from, { scientific: 'Gadus chalcogrammus' });
  assert.deepEqual(saved.dropped, [{ kind: 'photo', nameKind: null }]);
  assert.deepEqual(h.links(saved.id), ['audio-en', 'audio-ja']);
});

test('names keep their own source until the name or the source of the item changes', async () => {
  const h = setup();
  const from = await h.stocked();
  for (const n of h.mem.t.names)
    Object.assign(n, { source: `Nguồn ${n.kind}`, acceptedForms: [n.label, `khác ${n.kind}`] });
  const names = (id: string) =>
    Object.fromEntries(
      h.mem.t.names
        .filter((n) => n.revisionId === id)
        .map((n) => [n.kind, [n.source, n.acceptedForms]]),
    );
  const before = names(from);
  const hsForms = [{ form: 'Nguyên con', hs6: '0303.63', source: 'HS 2022' }];
  const edited = await h.save(from, { hsForms, aliases: ['mới'], pronunciation: { en: 'mới' } });
  assert.deepEqual(names(edited.id), before);
  const row = (kind: string) =>
    h.mem.t.names.find((n) => n.revisionId === edited.id && n.kind === kind)!;
  assert.deepEqual([row('vi').aliases, row('vi').searchText], [['mới'], 'Cá tuyết mới']);
  assert.deepEqual([row('en').pronunciation, row('ja').pronunciation], ['mới', null]);
  const renamed = await h.save(edited.id, { en: 'Atlantic cod' });
  assert.deepEqual(names(renamed.id), { ...before, en: ['FAO', ['Atlantic cod']] });
  const sourced = await h.save(renamed.id, { en: 'Atlantic cod', source: 'FishBase' });
  assert.deepEqual(names(sourced.id), {
    vi: ['FishBase', ['Cá tuyết']],
    en: ['FishBase', ['Atlantic cod']],
    ja: ['FishBase', ['タラ']],
    scientific: ['FishBase', ['Gadus morhua']],
  });
});

test('a conflicting commit is tried again; the newer revision then wins', async () => {
  const conflict = () => Object.assign(new Error('conflict'), { code: 'P2034' });
  const h = setup();
  const from = await h.stocked();
  h.mem.failures.push(conflict(), conflict());
  const saved = await h.save(from, { note: 'mới' });
  assert.equal(h.mem.t.revisions.length, 2);
  assert.deepEqual(h.links(saved.id), ALL);
  assert.ok(h.mem.isolation.every((i) => i === 'Serializable'));
  // The version was taken between the read and the write.
  h.mem.failures.push(Object.assign(new Error('unique'), { code: 'P2002' }));
  await assert.rejects(() => h.save(saved.id, { note: 'khác' }), { status: 409, message: NEWER });
  h.mem.failures.push(...Array.from({ length: 7 }, conflict));
  await assert.rejects(
    () => h.save(saved.id, { note: 'khác' }),
    (e) => errorStatus(e) === 409,
  );
  assert.equal(h.mem.t.revisions.length, 2);
});

test('a clone copies everything, renames nothing and drops nothing', async () => {
  const h = setup();
  const from = await h.stocked();
  const made = await h.clone(from);
  assert.deepEqual(made, { id: made.id, status: 'draft' });
  assert.deepEqual(h.links(made.id), ALL);
  assert.deepEqual(
    h.mem.t.cases.filter((c) => c.revisionId === made.id).map((c) => [c.status, c.tariffId]),
    [
      ['draft', 't1'],
      ['draft', null],
    ],
  );
  assert.deepEqual(h.mem.t.audits.at(-1), {
    actorId: 'u-editor',
    action: 'revision.clone',
    targetId: made.id,
    detail: { from },
  });
});

test('codes or CITES are approved only when confirmed', async () => {
  const trade: Partial<ItemData>[] = [
    {},
    { hsForms: undefined, cites: CITES },
    { hsForms: [], cites: CITES },
  ];
  for (const over of trade) {
    const h = setup();
    const id = await h.stocked(JSON.parse(JSON.stringify(over)) as Partial<ItemData>);
    h.rev(id).status = 'review';
    for (const body of [undefined, {}, { tradeConfirmed: false }])
      await assert.rejects(() => h.approve(id, body), { status: 400, message: CONFIRM });
    await assert.rejects(() => h.approve(id, { tradeConfirmed: 'true' }), { status: 400 });
    await assert.rejects(() => h.approve(id, { tradeConfirmed: true }, 'editor'), { status: 403 });
    assert.equal(h.rev(id).status, 'review');
    assert.deepEqual(await h.approve(id, { tradeConfirmed: true }), { id, status: 'approved' });
    assert.deepEqual(h.mem.t.audits.at(-1), {
      actorId: 'u-reviewer',
      action: 'revision.approve',
      targetId: id,
      detail: { tradeConfirmed: true },
    });
  }
});

test('without codes and CITES an approval needs no body', async () => {
  const h = setup();
  const id = await h.stocked({ hsForms: [] });
  await assert.rejects(() => h.approve(id), { status: 409 });
  h.rev(id).status = 'review';
  assert.deepEqual(await h.approve(id), { id, status: 'approved' });
  assert.deepEqual(h.mem.t.audits.at(-1)!.detail, {});
});

test('a clone that conflicts with a save or an upload is tried again', async () => {
  const h = setup();
  const from = await h.stocked();
  h.mem.failures.push(Object.assign(new Error('conflict'), { code: 'P2034' }));
  const made = await h.clone(from);
  assert.equal(h.mem.t.revisions.length, 2);
  assert.deepEqual(h.links(made.id), h.links(from));
});
