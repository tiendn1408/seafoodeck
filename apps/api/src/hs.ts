import { BadRequestException } from '@nestjs/common';
export interface HsData {
  prompt: string;
  explanation: string;
  kind: 'code' | 'insufficient';
  facts: Record<string, boolean | 'unknown'>;
  requiredFact?: string;
  options: { label: string; correct: boolean }[];
  followUps?: { label: string; correct: boolean; fact?: string }[];
  /** Guide steps (key `guideSteps`; the legacy `steps` key of older content is never read). */
  guideSteps?: HsStep[];
}
/** A guide step before the code question: one prompt, 2–6 choices, exactly one right. */
export interface HsStep {
  prompt: string;
  options: { label: string; correct: boolean }[];
  trap?: string;
}
const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;
/** Guide steps of a case: 1 to 3, only on `kind: 'code'`; throws a 400 naming the broken rule. */
export function validateSteps(steps: unknown, kind: string): void {
  const fail = (reason: string) => {
    throw new BadRequestException(`Các bước dẫn không hợp lệ: ${reason}`);
  };
  if (kind !== 'code') fail('chỉ dùng cho hồ sơ chọn mã.');
  if (!Array.isArray(steps)) fail('cần là danh sách bước.');
  const list = steps as unknown[];
  if (list.length < 1 || list.length > 3) fail('cần từ 1 đến 3 bước.');
  list.forEach((raw, i) => {
    const n = i + 1;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(`bước ${n} không đúng dạng.`);
    const step = raw as Record<string, unknown>;
    if (!text(step.prompt, 500)) fail(`bước ${n} cần câu hỏi (1 đến 500 ký tự).`);
    if (!Array.isArray(step.options) || step.options.length < 2 || step.options.length > 6)
      fail(`bước ${n} cần 2 đến 6 lựa chọn.`);
    const options = step.options as unknown[];
    if (
      options.some(
        (o) =>
          !o ||
          typeof o !== 'object' ||
          !text((o as Record<string, unknown>).label, 200) ||
          typeof (o as Record<string, unknown>).correct !== 'boolean',
      )
    )
      fail(`bước ${n} có lựa chọn trống, quá 200 ký tự hoặc thiếu đúng/sai.`);
    if (options.filter((o) => (o as { correct: boolean }).correct).length !== 1)
      fail(`bước ${n} cần đúng một đáp án.`);
    const labels = options.map((o) => (o as { label: string }).label.trim().toLowerCase());
    if (new Set(labels).size !== labels.length) fail(`bước ${n} có hai lựa chọn trùng nhau.`);
    if (step.trap !== undefined && (typeof step.trap !== 'string' || step.trap.length > 400))
      fail(`ghi chú bẫy của bước ${n} tối đa 400 ký tự.`);
  });
}
export function normalizeCode(input: string, level: number) {
  const value = input.replace(/[.\s]/g, '');
  if (![6, 8].includes(level) || !/^\d+$/.test(value) || value.length !== level)
    throw new BadRequestException(`Cần đúng mã ${level} số; không tự nối hoặc cắt mã.`);
  return value;
}
export function validateHs(
  data: HsData,
  tariff: { code: string; level: number; source: string; reviewedBy: string | null } | null,
) {
  if (
    !data ||
    !data.prompt ||
    !data.explanation ||
    !['code', 'insufficient'].includes(data.kind) ||
    !data.facts ||
    Object.values(data.facts).some((v) => typeof v !== 'boolean' && v !== 'unknown') ||
    !Array.isArray(data.options) ||
    data.options.filter((o) => o.correct).length !== 1
  )
    throw new BadRequestException('Hồ sơ HS thiếu đề, dữ kiện hoặc đúng một đáp án.');
  if (data.guideSteps !== undefined) validateSteps(data.guideSteps, data.kind);
  if (data.kind === 'insufficient') {
    if (
      !data.requiredFact ||
      data.facts[data.requiredFact] !== 'unknown' ||
      !data.followUps ||
      data.followUps.filter((o) => o.correct && o.fact === data.requiredFact).length !== 1
    )
      throw new BadRequestException(
        'Case thiếu dữ kiện phải chỉ rõ unknown và đúng câu hỏi cần bổ sung.',
      );
  } else {
    if (!tariff?.source || !tariff.reviewedBy)
      throw new BadRequestException('Nguồn/mã HS chưa được duyệt.');
    if (
      normalizeCode(data.options.find((o) => o.correct)!.label, tariff.level) !==
      normalizeCode(tariff.code, tariff.level)
    )
      throw new BadRequestException('Đáp án không khớp dòng mã đã duyệt.');
  }
}
export function validateTariffScope(market: string, level: number) {
  if (market === 'WCO' && level !== 6)
    throw new BadRequestException('Danh mục WCO chỉ có cấp 6 số.');
}
