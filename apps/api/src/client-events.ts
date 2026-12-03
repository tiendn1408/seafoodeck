import { BadRequestException } from '@nestjs/common';

/**
 * Pure validation of a browser error event (POST /client-events). The server cuts and strips
 * rather than refusing long texts: an error report must not fail because the error was long.
 * Only these four keys are read; anything else the client sends is dropped.
 */
export const CLIENT_EVENT_KINDS = ['error', 'unhandledrejection', 'api'] as const;
export type ClientEventKind = (typeof CLIENT_EVENT_KINDS)[number];
export const CLIENT_EVENT_MESSAGE_MAX = 200;
export const CLIENT_EVENT_PAGE_MAX = 200;
/** Game session ids are uuids; anything longer is not one. */
export const CLIENT_EVENT_SESSION_ID_MAX = 64;
/** Per AuthSession, counted in the database over the last hour. */
export const CLIENT_EVENTS_PER_HOUR = 20;

export interface ClientEventInput {
  kind: ClientEventKind;
  message: string;
  page: string | null;
  sessionId: string | null;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (message: string) => new BadRequestException(message);

// A URL (scheme://...) or an absolute path, followed by a query and/or hash: keep the part before.
const URL_PARTS = /((?:\b[a-z][a-z0-9+.-]*:\/\/|\/)[^\s?#'"()<>]*)[?#][^\s'"()<>]*/gi;

/** Drops the query and hash of every URL or path in a text (they may carry tokens or names). */
export function stripUrlParts(text: string): string {
  return text.replace(URL_PARTS, '$1');
}

/** The path of a page (no origin, query or hash), at most 200 characters; null when empty. */
export function cleanPage(page: string | undefined | null): string | null {
  if (!page) return null;
  let path = page.trim();
  const scheme = /^[a-z][a-z0-9+.-]*:\/\/[^/?#]*/i.exec(path);
  if (scheme) path = path.slice(scheme[0].length) || '/';
  path = path.split(/[?#]/)[0].slice(0, CLIENT_EVENT_PAGE_MAX);
  return path || null;
}

export function parseClientEvent(body: unknown): ClientEventInput {
  if (!isPlainObject(body)) throw bad('Sự kiện không hợp lệ.');
  const { kind, message, page, sessionId } = body;
  if (typeof kind !== 'string' || !(CLIENT_EVENT_KINDS as readonly string[]).includes(kind))
    throw bad('Loại sự kiện không hợp lệ.');
  if (typeof message !== 'string' || !message.trim()) throw bad('Thiếu nội dung sự kiện.');
  if (page !== undefined && page !== null && typeof page !== 'string')
    throw bad('Đường dẫn trang không hợp lệ.');
  if (
    sessionId !== undefined &&
    sessionId !== null &&
    (typeof sessionId !== 'string' || sessionId.length > CLIENT_EVENT_SESSION_ID_MAX)
  )
    throw bad('Mã phiên không hợp lệ.');
  return {
    kind: kind as ClientEventKind,
    message: stripUrlParts(message.trim()).slice(0, CLIENT_EVENT_MESSAGE_MAX),
    page: cleanPage(page),
    sessionId: sessionId || null,
  };
}
