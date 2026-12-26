/** The codes, the CITES record and the trade name of a species, as the form edits and saves them. */
export type Data = Record<string, unknown>;

export const isRecord = (v: unknown): v is Data =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
/** A stored value as an input can show it; stored data may be malformed. */
export const shown = (v: unknown): string =>
  typeof v === 'string' || typeof v === 'number' ? String(v) : '';
export const codeRows = (data: unknown): unknown[] =>
  isRecord(data) && Array.isArray(data.hsForms) ? data.hsForms : [];
export const rowOf = (row: unknown): Data => (isRecord(row) ? row : {});

/** Same test as the API: there is something to confirm, valid or not. */
export const hasTrade = ({ hsForms, cites }: Data): boolean =>
  [hsForms, cites].some((v) => !!v && Object.keys(v).length > 0);

const trimmed = (data: Data): Data =>
  Object.fromEntries(
    Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]),
  );

function settleRows(value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const rows = value
    .map((row: unknown) => (isRecord(row) ? trimmed(row) : row))
    .filter((row) => ['form', 'hs6', 'source'].some((k) => shown(rowOf(row)[k])));
  return rows.length ? rows : undefined;
}
function settleCites(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const { note, ...rest } = trimmed(value);
  return note ? { ...rest, note } : rest;
}

/**
 * What to send for `edited`: no blank rows, notes or names. What is half filled in stays, for the
 * API to name what it lacks. What equals the stored `base` is sent as stored, so that saving
 * without a change makes no new revision.
 */
export function settleTrade(edited: Data, base: Data): Data {
  const item = { ...edited };
  const settle = (key: string, value: unknown) => {
    if (JSON.stringify(edited[key]) === JSON.stringify(base[key])) return;
    if (value === undefined) delete item[key];
    else item[key] = value;
  };
  settle('hsForms', settleRows(edited.hsForms));
  settle('cites', settleCites(edited.cites));
  const name = shown(edited.jaTrade).trim();
  // Old data holds null here.
  settle('jaTrade', name || (shown(base.jaTrade).trim() ? undefined : base.jaTrade));
  return item;
}

/** Product forms used in these revisions, each once: those with a code first. */
export function tradeForms(all: unknown[]): string[] {
  const rows = all.flatMap(codeRows).map((row) => rowOf(row).form);
  const plain = all.flatMap((d) => (isRecord(d) && Array.isArray(d.forms) ? d.forms : []));
  const forms = new Map<string, string>();
  for (const form of [...rows, ...plain]) {
    const label = typeof form === 'string' ? form.trim() : '';
    const key = label.normalize('NFC').replace(/\s+/g, ' ').toLocaleLowerCase('vi');
    if (key && !forms.has(key)) forms.set(key, label);
  }
  return [...forms.values()];
}

/** Equal content; the database does not keep the order of keys. */
export function sameData(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => sameData(v, b[i]));
  if (!isRecord(a) || !isRecord(b)) return a === b;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && sameData(a[k], b[k]))
  );
}

/** Answer of `POST /admin/items` with `fromRevisionId`. */
export interface SavedItem {
  id: string;
  unchanged?: boolean;
  dropped?: { kind: 'audio' | 'photo'; nameKind: string | null }[];
}
const LANGUAGES: Record<string, string> = {
  vi: ' tiếng Việt',
  en: ' tiếng Anh',
  ja: ' tiếng Nhật',
  scientific: ' tên khoa học',
};
/** What a save did, a line each: the outcome, then what to know about it. `hasCases`: the revision edited has HS cases. */
export function saveReport(saved: SavedItem, item: Data, base: Data, hasCases: boolean): string[] {
  if (saved.unchanged) return ['Không có gì thay đổi.'];
  const lines = (saved.dropped ?? []).map(({ kind, nameKind }) => {
    if (kind === 'photo') return 'Đã bỏ ảnh nhận diện vì tên khoa học đổi. Tải ảnh mới nếu cần.';
    const recording = `Đã bỏ bản thu${LANGUAGES[nameKind ?? ''] ?? ''}`;
    // The API drops a recording for a new name, or for want of a reading text.
    return nameKind && shown(item[nameKind]) !== shown(base[nameKind])
      ? `${recording} vì tên đổi. Tải bản thu mới nếu cần.`
      : `${recording} vì ô hướng dẫn đọc đang trống. Điền ô đó rồi tải bản thu mới nếu cần.`;
  });
  return [
    'Đã lưu.',
    ...new Set(lines),
    ...(hasCases ? ['Hồ sơ HS của loài này cần duyệt lại.'] : []),
  ];
}
