import { BadRequestException } from '@nestjs/common';

/** Pure validation of an in-app feedback body (POST /feedback). Messages are stored as plain text. */
export const FEEDBACK_KINDS = ['bug', 'content', 'idea'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
/** The only context keys stored; anything else the client sends is dropped. */
export const FEEDBACK_CONTEXT_KEYS = [
  'userAgent',
  'viewport',
  'sessionId',
  'questionId',
  'targetLabel',
] as const;
type ContextKey = (typeof FEEDBACK_CONTEXT_KEYS)[number];
export const FEEDBACK_MESSAGE_MAX = 1000;
export const FEEDBACK_PAGE_MAX = 200;
export const FEEDBACK_CONTEXT_MAX = 200;

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  page: string;
  context: Partial<Record<ContextKey, string>>;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (message: string) => new BadRequestException(message);

export function parseFeedback(body: unknown): FeedbackInput {
  if (!isPlainObject(body)) throw bad('Góp ý không hợp lệ.');
  const { kind, message, page, context } = body;
  if (typeof kind !== 'string' || !(FEEDBACK_KINDS as readonly string[]).includes(kind))
    throw bad('Loại góp ý không hợp lệ.');
  const text = typeof message === 'string' ? message.trim() : '';
  if (!text) throw bad('Vui lòng nhập nội dung góp ý.');
  if (text.length > FEEDBACK_MESSAGE_MAX)
    throw bad(`Nội dung góp ý tối đa ${FEEDBACK_MESSAGE_MAX} ký tự.`);
  if (typeof page !== 'string' || page.length > FEEDBACK_PAGE_MAX)
    throw bad(`Đường dẫn trang không hợp lệ (tối đa ${FEEDBACK_PAGE_MAX} ký tự).`);
  if (context !== undefined && context !== null && !isPlainObject(context))
    throw bad('Ngữ cảnh góp ý không hợp lệ.');
  const kept: Partial<Record<ContextKey, string>> = {};
  for (const key of FEEDBACK_CONTEXT_KEYS) {
    const value = context?.[key];
    if (value === undefined) continue;
    if (typeof value !== 'string' || value.length > FEEDBACK_CONTEXT_MAX)
      throw bad(`Ngữ cảnh góp ý không hợp lệ (${key}, tối đa ${FEEDBACK_CONTEXT_MAX} ký tự).`);
    kept[key] = value;
  }
  return { kind: kind as FeedbackKind, message: text, page, context: kept };
}

/** Context keys only the server sets (derived from the session's own question); clients cannot. */
export const FEEDBACK_SERVER_KEYS = ['targetId', 'itemLabel'] as const;

/** The private question fields itemLabelOf reads (a subset of learning.ts PrivateQuestion). */
export interface LabelledQuestion {
  type: string;
  targetId: string;
  targetName?: string;
  front?: string;
  prompt: string;
  options?: { id: string; label: string }[];
  correct?: string;
}

/**
 * The item a question is about, built like the attempt's targetLabel in learning.ts, except for HS
 * cases and codes: that label holds the answer (a code, or "Chưa đủ thông tin"), so the first line
 * of the prompt is used.
 */
export function itemLabelOf(q: LabelledQuestion): string {
  const firstLine = q.prompt.split('\n')[0];
  if (q.type === 'hs' || q.type === 'code') return firstLine;
  return q.targetName ?? q.front ?? q.options?.find((o) => o.id === q.correct)?.label ?? firstLine;
}
