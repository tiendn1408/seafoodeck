/**
 * Applies docs/content/trade-draft.json (HS codes by form, CITES, Japanese trade names) through the
 * API, as new drafts. It never approves, publishes or changes a release, and never overwrites what a
 * species already has, so it can be run again.
 *
 *   node --env-file=.local/pilot.env scripts/apply-trade-draft.mjs --dry-run
 *
 * Environment: ADMIN_USERNAME, ADMIN_PASSWORD, and PILOT_STUDIO_ORIGIN or STUDIO_ORIGIN.
 * Exit code: 0 done, 1 something failed, 2 not started.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { refuseNonLocal } from './local-origin.mjs';
import { ApiClient, withRetry } from './prototype/client.mjs';

const DRAFT = new URL('../docs/content/trade-draft.json', import.meta.url);
const DEFAULT_ORIGIN = 'http://localhost:18090';
const FLAGS = ['--dry-run', '--allow-nonlocal'];
const KEYS = ['hsForms', 'cites', 'jaTrade'];
/** Most rows the API gives in one page of the catalog. */
const PAGE = 50;

const nameKey = (name) =>
  String(name ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase();
const filled = (value) =>
  typeof value === 'string' ? !!value.trim() : !!value && Object.keys(value).length > 0;
const newestOf = (item) => item.revisions.reduce((a, b) => (b.version > a.version ? b : a));

/** The species of the draft that this data is about; its scientific name counts before its aliases. */
function speciesOf(data, species) {
  const named = (names) => {
    const keys = new Set(names.map(nameKey));
    return species.filter((s) => [s.scientific, ...s.oldNames].some((n) => keys.has(nameKey(n))));
  };
  const own = named([data.scientific]);
  return own.length ? own : named(data.aliases ?? []);
}

/**
 * What to save. `items`: the items of the store, each `{ externalId, openId, revisions }` with
 * `openId` its revision in the open release (null: not in it) and `revisions` `{ id, version, data }`,
 * the newest always among them. Only species in `only` are planned, but names are matched against the
 * whole draft, so that no species takes the item of one that could not be looked up.
 */
export function planTradeDraft(draft, items, only = draft.species) {
  const update = [],
    create = [],
    skip = [];
  for (const species of only) {
    const { scientific, vi } = species;
    const pass = (reason, item) =>
      skip.push({
        scientific,
        vi: item ? newestOf(item).data.vi : vi,
        ...(item ? { externalId: item.externalId } : {}),
        reason,
      });
    const isAbout = (r) => speciesOf(r.data, draft.species).includes(species);
    const missing = (data) => KEYS.filter((k) => filled(species[k]) && !filled(data[k]));
    // An old revision may have had another name: only the open and the newest one tell what is learned.
    const open = items.filter(
      (i) =>
        i.openId && i.revisions.some((r) => (r.id === i.openId || r === newestOf(i)) && isAbout(r)),
    );
    for (const item of open) {
      const newest = newestOf(item);
      const added = missing(newest.data);
      const isOpen = newest.id === item.openId;
      if (speciesOf(newest.data, draft.species).length > 1)
        pass(
          'Tên khác của mục này trùng với nhiều loài trong bản nháp. Sửa tên trong Studio rồi chạy lại.',
          item,
        );
      else if (!added.length)
        pass(
          isOpen
            ? 'Đã có đủ, không còn gì để thêm.'
            : 'Bản mới nhất đã có đủ, không còn gì để thêm; đang chờ duyệt và đưa vào bộ.',
          item,
        );
      else if (!isOpen)
        pass(
          `Đã có bản mới hơn (bản ${newest.version}) chưa nằm trong bộ đang mở. Đưa bản đó vào bộ hoặc sửa tay trong Studio.`,
          item,
        );
      else
        update.push({
          scientific,
          vi: newest.data.vi,
          externalId: item.externalId,
          fromRevisionId: newest.id,
          added,
          kept: KEYS.filter((k) => filled(species[k]) && !added.includes(k)),
          item: { ...newest.data, ...Object.fromEntries(added.map((k) => [k, species[k]])) },
        });
    }
    if (open.length) continue;
    const others = items.filter((i) => i.revisions.some(isAbout));
    const outside = others.find((i) => !i.openId);
    if (!outside && others.length) {
      const [item] = others;
      const { data } = item.revisions.find((r) => r.id === item.openId) ?? newestOf(item);
      pass(
        `Mục này nằm trong bộ đang mở nhưng đã đổi tên khoa học thành "${data.scientific}", nên không sửa và không tạo thêm.`,
        item,
      );
    } else if (outside)
      pass(
        missing(newestOf(outside).data).length
          ? 'Kho đã có loài này nhưng chưa nằm trong bộ đang mở, nên không sửa và không tạo thêm.'
          : 'Kho đã có loài này và đã có đủ; đang chờ duyệt và đưa vào bộ.',
        outside,
      );
    else if (!species.item) pass('Kho chưa có loài này và bản nháp không có thông tin để tạo.');
    else if (items.some((i) => i.externalId === species.item.externalId))
      pass(`Mã loài ${species.item.externalId} đã dùng cho loài khác.`);
    else {
      const added = missing({});
      create.push({
        scientific,
        vi,
        externalId: species.item.externalId,
        added,
        item: { ...species.item, ...Object.fromEntries(added.map((k) => [k, species[k]])) },
      });
    }
  }
  return { update, create, skip };
}

/** The items a species may be about. Throws when the store cannot be searched to the end. */
async function findItems(get, species, open) {
  const inRelease = new Set(open.items.map((i) => i.revisionId));
  const items = new Map();
  const itemOf = (externalId) => {
    if (!items.has(externalId)) items.set(externalId, { externalId, openId: null, revisions: [] });
    return items.get(externalId);
  };
  /** Adds the revisions a search finds, 100 at most; returns whether that was all. */
  const search = async (q) => {
    const page = await get(`/admin/overview?q=${encodeURIComponent(q)}`);
    for (const { id, version, data } of page.revisions) {
      const item = itemOf(data.externalId);
      if (!item.revisions.some((r) => r.id === id)) item.revisions.push({ id, version, data });
      if (inRelease.has(id)) item.openId = id;
    }
    return page.revisionTotal <= page.revisions.length;
  };
  const about = (item) => item.revisions.some((r) => speciesOf(r.data, [species]).length);

  let complete = true;
  for (const name of [species.scientific, ...species.oldNames]) {
    if (await search(name)) continue;
    complete = false;
    // The search shows only the newest 100; the open release can be read page by page.
    for (let page = 1, seen = 0; ; page++) {
      const list = await get(
        `/catalog/items?q=${encodeURIComponent(name)}&limit=${PAGE}&page=${page}`,
      );
      if (list.releaseId !== open.id) throw Error('Bộ đang mở vừa đổi. Chạy lại.');
      for (const row of list.items) itemOf(row.externalId).openId = row.revisionId;
      seen += list.items.length;
      if (!list.items.length || seen >= list.total) break;
    }
  }
  for (const item of [...items.values()]) {
    if (item.revisions.length && !about(item)) continue;
    const { latest } = await get(`/admin/items/by-external/${encodeURIComponent(item.externalId)}`);
    const known = (id) => item.revisions.some((r) => r.id === id);
    // A newer revision under another name, or an open one, is not among the results for this name.
    if (!known(latest.revisionId) || !item.openId) await search(item.externalId);
    if (!known(latest.revisionId))
      throw Error(`Mục ${item.externalId} có quá nhiều bản, không đọc hết được.`);
  }
  const found = [...items.values()].filter((i) => i.revisions.length && about(i));
  if (!found.length && !complete)
    throw Error('Kho có quá nhiều kết quả, không chắc đã có loài này hay chưa.');
  if (!found.length && species.item) {
    const { externalId } = species.item;
    const taken = await get(`/admin/items/by-external/${encodeURIComponent(externalId)}`, true);
    if (taken) {
      await search(externalId);
      if (!itemOf(externalId).revisions.length)
        throw Error(`Mã loài ${externalId} đã dùng nhưng không đọc được.`);
      found.push(itemOf(externalId));
    }
  }
  return found;
}

const LABELS = {
  hsForms: (item) => `${item.hsForms.length} mã HS`,
  cites: ({ cites }) =>
    cites.status === 'listed'
      ? `CITES Phụ lục ${cites.appendix}`
      : 'CITES (không có trong danh mục)',
  jaTrade: (item) => `tên thương mại Nhật ${item.jaTrade}`,
};
const KEPT = { hsForms: 'mã HS', cites: 'CITES', jaTrade: 'tên thương mại Nhật' };
const nameOf = ({ vi, scientific, externalId }) =>
  `${vi} (${scientific})${externalId ? ` [${externalId}]` : ''}`;
const changesOf = ({ added, kept = [], item }) =>
  added.map((k) => LABELS[k](item)).join(', ') +
  (kept.length ? `; giữ nguyên ${kept.map((k) => KEPT[k]).join(', ')} đã có` : '');
/** Tells when the item was matched by an old or other name, so that a wrong match is seen. */
const aliasNote = ({ scientific, item }) =>
  nameKey(item.scientific) === nameKey(scientific)
    ? ''
    : `. Mục này ghi tên khoa học "${item.scientific}", kiểm lại xem có đúng loài không`;
/** The API explains itself in Vietnamese; its message comes without the request it belongs to. */
const reasonOf = (error) => {
  const message = error?.data?.message ?? error?.message;
  return [message].flat().filter(Boolean).join(' ') || `lỗi ${error?.status ?? 'không rõ'}`;
};
function lossOf(dropped = []) {
  const count = (kind) => dropped.filter((d) => d.kind === kind).length;
  const parts = [
    [count('audio'), 'bản thu'],
    [count('photo'), 'ảnh'],
  ].filter(([n]) => n);
  return parts.length
    ? `. Bản mới không mang theo được ${parts.map((p) => p.join(' ')).join(', ')}, cần thêm lại`
    : '';
}

/** Returns the exit code. `draft` and `fetchImpl` are for tests. */
export async function run({ argv, env, draft, fetchImpl = fetch, log = console.log }) {
  const stop = (message) => {
    log(message);
    return 2;
  };
  const unknown = argv.find((a) => !FLAGS.includes(a));
  if (unknown) return stop(`Không hiểu "${unknown}". Chỉ dùng được: ${FLAGS.join(', ')}.`);
  const dryRun = argv.includes('--dry-run');
  const origin = (env.PILOT_STUDIO_ORIGIN || env.STUDIO_ORIGIN || DEFAULT_ORIGIN).replace(
    /\/+$/,
    '',
  );
  if (refuseNonLocal(origin, argv))
    return stop(
      `Từ chối chạy: ${origin} không phải máy này. Chỉ thêm --allow-nonlocal khi chủ dự án đã quyết định đưa nội dung lên máy chủ đó.`,
    );
  const absent = ['ADMIN_USERNAME', 'ADMIN_PASSWORD'].filter((k) => !env[k]);
  if (absent.length) return stop(`Thiếu ${absent.join(', ')} trong biến môi trường.`);
  draft ??= JSON.parse(readFileSync(DRAFT, 'utf8'));

  // A redirect could carry the session to another server.
  const client = new ApiClient(origin, (url, init) =>
    fetchImpl(url, { ...init, redirect: 'error' }),
  );
  const get = (path, optional = false) =>
    withRetry(() => (optional ? client.getOptional(path) : client.get(path)));
  const post = (path, body) => withRetry(() => client.post(path, body), { method: 'POST' });

  log(`Bản nháp mã HS và CITES: ${draft.species.length} loài. Máy chủ: ${origin}.`);
  if (dryRun) log('Chạy thử: chỉ đọc, không ghi gì.');
  let open;
  try {
    await get('/auth/me');
    await post('/auth/login', { username: env.ADMIN_USERNAME, credential: env.ADMIN_PASSWORD });
  } catch (error) {
    log(`Không đăng nhập được: ${reasonOf(error)}`);
    return 1;
  }
  try {
    open = (await get('/admin/overview')).releases.find((r) => r.internal && r.current);
    if (!open) throw Error('Chưa có bộ nội bộ nào đang mở.');
  } catch (error) {
    log(`Không đọc được bộ đang mở: ${reasonOf(error)}`);
    return 1;
  }

  const failed = [];
  const fail = (what, error) => failed.push(`${nameOf(what)}: ${reasonOf(error)}`);
  const readable = [];
  const items = new Map();
  for (const species of draft.species) {
    try {
      for (const item of await findItems(get, species, open)) items.set(item.externalId, item);
      readable.push(species);
    } catch (error) {
      fail(species, error);
    }
  }
  const sorted = [...items.values()].sort((a, b) => (a.externalId < b.externalId ? -1 : 1));
  const plan = planTradeDraft(draft, sorted, readable);

  const lines = { update: [], create: [] };
  for (const kind of ['update', 'create'])
    for (const job of plan[kind]) {
      try {
        const saved = dryRun
          ? null
          : await post('/admin/items', {
              item: job.item,
              ...(job.fromRevisionId ? { fromRevisionId: job.fromRevisionId } : {}),
            });
        lines[kind].push(
          `${nameOf(job)}: ${changesOf(job)}${aliasNote(job)}${lossOf(saved?.dropped)}`,
        );
      } catch (error) {
        fail(job, error);
      }
    }

  const section = (title, rows) => {
    if (!rows.length) return;
    log(`\n${title} (${rows.length}):`);
    for (const line of rows) log(`  - ${line}`);
  };
  section(
    dryRun ? 'Sẽ thêm vào loài đang có' : 'Đã thêm vào loài đang có, thành bản nháp mới',
    lines.update,
  );
  section(dryRun ? 'Sẽ tạo loài mới' : 'Đã tạo loài mới, là bản nháp', lines.create);
  section(
    'Bỏ qua',
    plan.skip.map((s) => `${nameOf(s)}: ${s.reason}`),
  );
  section('Bị lỗi, chưa làm được', failed);

  const count = lines.update.length + lines.create.length;
  log('\nViệc tiếp theo:');
  if (failed.length)
    log(
      '  - Xem các dòng bị lỗi ở trên rồi chạy lại. Loài đã làm xong sẽ không bị ghi thêm lần nữa.',
    );
  if (dryRun && count) log('  - Nếu danh sách trên đúng ý, chạy lại lệnh này và bỏ --dry-run.');
  if (!dryRun && count)
    log(
      '  - Người học chưa thấy gì. Mở Studio, đối chiếu từng loài với nguồn, gửi duyệt, duyệt, rồi xuất bản một bộ mới.',
    );
  if (!count && !failed.length) log('  - Không có gì để ghi.');
  return failed.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  run({ argv: process.argv.slice(2), env: process.env }).then(
    (code) => process.exit(code),
    (error) => {
      console.error(`Lỗi: ${reasonOf(error)}`);
      process.exit(1);
    },
  );
