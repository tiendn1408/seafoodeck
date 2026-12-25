/** HS codes by product form and the CITES record, as kept in a revision's data. */
import { BadRequestException } from '@nestjs/common';
import { nameKey } from './distinct';
import { dayKey } from './progress-achievements';

export interface HsForm {
  form: string;
  /** Like 0304.87. */
  hs6: string;
  /** Edition of the nomenclature and the wording of the code. */
  source: string;
}
/** A species without this record has not been checked. */
export interface Cites {
  status: 'listed' | 'not_listed';
  /** Only when listed. */
  appendix?: 'I' | 'II' | 'III';
  source: string;
  /** YYYY-MM-DD */
  checkedAt: string;
  note?: string;
}

export const HS_FORMS_MAX = 12;
const APPENDICES: readonly unknown[] = ['I', 'II', 'III'];

const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const filled = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isDay = (v: unknown): v is string => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const at = new Date(`${v}T00:00:00Z`);
  // Some impossible days parse as a day of the next month.
  return !isNaN(at.getTime()) && at.toISOString().startsWith(v);
};

function formProblem(row: unknown): string | null {
  if (!isObject(row)) return 'không đúng dạng.';
  if (!filled(row.form, 120)) return 'cần dạng hàng (1 đến 120 ký tự).';
  if (typeof row.hs6 !== 'string' || !/^\d{4}\.\d{2}$/.test(row.hs6))
    return 'cần mã 6 số viết như 0304.87.';
  if (!filled(row.source, 500)) return 'cần nguồn (1 đến 500 ký tự).';
  return null;
}
function citesProblem(value: unknown, today: string): string | null {
  if (!isObject(value)) return 'không đúng dạng.';
  const { status, appendix, source, checkedAt, note } = value;
  if (status !== 'listed' && status !== 'not_listed')
    return 'cần chọn có hoặc không có trong danh mục.';
  if (status === 'listed' && !APPENDICES.includes(appendix)) return 'cần Phụ lục I, II hoặc III.';
  if (status === 'not_listed' && appendix !== undefined)
    return 'loài không có trong danh mục thì không ghi phụ lục.';
  if (!filled(source, 500)) return 'cần nguồn (1 đến 500 ký tự).';
  if (!isDay(checkedAt)) return 'cần ngày đối chiếu có thật, viết như 2026-12-26.';
  if (checkedAt > today) return 'ngày đối chiếu không được ở tương lai.';
  if (note !== undefined && (typeof note !== 'string' || note.length > 300))
    return 'ghi chú tối đa 300 ký tự.';
  return null;
}
const todayInVietnam = () => dayKey(new Date().toISOString());

/** Throws a 400 naming the broken row. */
export function validateHsForms(value: unknown): void {
  const fail = (reason: string): never => {
    throw new BadRequestException(`Mã HS theo dạng hàng không hợp lệ: ${reason}`);
  };
  if (!Array.isArray(value)) return fail('cần là danh sách dòng.');
  if (value.length > HS_FORMS_MAX) fail(`tối đa ${HS_FORMS_MAX} dòng.`);
  const seen = new Map<string, number>();
  value.forEach((row: unknown, i) => {
    const n = i + 1;
    const problem = formProblem(row);
    if (problem) fail(`dòng ${n} ${problem}`);
    const key = nameKey((row as HsForm).form);
    if (seen.has(key)) fail(`dòng ${n} trùng dạng hàng với dòng ${seen.get(key)}.`);
    seen.set(key, n);
  });
}
/** Throws a 400 naming the broken rule. */
export function validateCites(value: unknown, today = todayInVietnam()): void {
  const problem = citesProblem(value, today);
  if (problem) throw new BadRequestException(`CITES không hợp lệ: ${problem}`);
}

const stored = (data: unknown) => (isObject(data) ? data : {});

/**
 * The stored rows that are valid; never throws. Two rows of one form both stay: the round planner
 * must see that they contradict each other.
 */
export function hsFormsOf(data: unknown): HsForm[] {
  const { hsForms } = stored(data);
  if (!Array.isArray(hsForms)) return [];
  return (hsForms as HsForm[])
    .filter((row) => !formProblem(row))
    .map(({ form, hs6, source }) => ({ form, hs6, source }));
}
/** The stored record when valid, null otherwise; never throws. */
export function citesOf(data: unknown): Cites | null {
  const { cites } = stored(data);
  if (citesProblem(cites, todayInVietnam())) return null;
  const { status, appendix, source, checkedAt, note } = cites as Cites;
  return {
    status,
    ...(appendix ? { appendix } : {}),
    source,
    checkedAt,
    ...(note ? { note } : {}),
  };
}
/** Codes and CITES of an unapproved revision are for internal releases only. */
export const showsTrade = (row: { status: string }, internal: boolean): boolean =>
  internal || row.status === 'approved';
/** Whether there is anything to confirm, valid or not. */
export const hasTrade = (data: unknown): boolean => {
  const { hsForms, cites } = stored(data);
  return [hsForms, cites].some((v) => !!v && Object.keys(v).length > 0);
};
