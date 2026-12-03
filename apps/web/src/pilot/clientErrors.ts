import { csrfToken, setApiFailureReporter } from './api';
import { getFeedbackContext } from '../learner/feedbackContext';

/**
 * Browser error log for account students (`POST /client-events`): uncaught errors, unhandled
 * promise rejections and failed session start/answer requests. What is sent is limited on
 * purpose: an error name and message (URLs without query or hash, at most 200 characters), the
 * page path with the screen name (no query, hash or ids) and the current game session id. Never
 * answers, option text, usernames or anything the learner typed; a rejection that is not an
 * Error sends only its type.
 *
 * Reporting is best effort and must never disturb the app: every step is guarded, a report is
 * never built while another is being built, identical events within DEDUPE_MS are sent once,
 * nothing is sent offline, and after a 429 the reporter stays quiet for PAUSE_AFTER_429_MS.
 */
export type ClientEventKind = 'error' | 'unhandledrejection' | 'api';

export const MESSAGE_MAX = 200;
export const PAGE_MAX = 200;
export const DEDUPE_MS = 60_000;
export const PAUSE_AFTER_429_MS = 15 * 60_000;
/** Bound on the dedupe memory; older keys are dropped first. */
const RECENT_MAX = 50;
const ENDPOINT = '/api/v1/client-events';

let enabled = false;
let installed = 0;
let building = false;
let pausedUntil = 0;
const recent = new Map<string, number>();

/**
 * Only account students may send (the API refuses everyone else); off until set. Turning it off
 * (sign-out, another kind of session) forgets the dedupe memory and any 429 pause.
 */
export function setClientErrorsEnabled(on: boolean): void {
  enabled = on;
  if (!on) {
    recent.clear();
    pausedUntil = 0;
  }
}

// A URL (scheme://...) or an absolute path, followed by a query and/or hash: keep the part before.
const URL_PARTS = /((?:\b[a-z][a-z0-9+.-]*:\/\/|\/)[^\s?#'"()<>]*)[?#][^\s'"()<>]*/gi;

/** Drops the query and hash of every URL or path in a text (they may carry tokens or names). */
export function stripUrlParts(text: string): string {
  return text.replace(URL_PARTS, '$1');
}

/** The page path plus the screen of the hash route ('/study', '/profile'): no query, hash or ids. */
export function pagePath(loc: { pathname: string; hash: string }): string {
  const screen = loc.hash.replace(/^#/, '').split(/[/?#]/)[0] || 'home';
  return (loc.pathname.replace(/\/+$/, '') + '/' + screen).slice(0, PAGE_MAX);
}

/** Path of a learning request with every id replaced, e.g. /learning/sessions/:id/questions/:id. */
function templatePath(path: string): string {
  return path
    .split(/[?#]/)[0]
    .replace(/\/(sessions|questions)\/[^/]+/g, '/$1/:id')
    .replace(/\/steps\/[^/]+/, '/steps/:n');
}

/** Requests whose failure is worth a report: starting a session, answering, an HS guide step. */
const WATCHED = [
  /^\/learning\/sessions$/,
  /^\/learning\/sessions\/[^/]+\/questions\/[^/]+\/attempts$/,
  /^\/learning\/sessions\/[^/]+\/questions\/[^/]+\/steps\/[^/]+$/,
];
/** 401: the sign-in ended (handled elsewhere); 409: replays and clock conflicts, expected. */
const EXPECTED_STATUS = new Set([401, 409]);

function online(): boolean {
  try {
    return typeof navigator === 'undefined' || navigator.onLine !== false;
  } catch {
    return true;
  }
}

function remember(key: string, now: number): boolean {
  for (const [k, at] of recent) if (now - at >= DEDUPE_MS) recent.delete(k);
  const last = recent.get(key);
  if (last !== undefined && now - last < DEDUPE_MS) return false;
  recent.delete(key);
  recent.set(key, now);
  while (recent.size > RECENT_MAX) recent.delete(recent.keys().next().value as string);
  return true;
}

/** Sends one event, quietly; returns without effect when disabled, offline, paused or a repeat. */
export function reportClientEvent(kind: ClientEventKind, message: string): void {
  if (building) return;
  building = true;
  try {
    if (!enabled || typeof message !== 'string' || !message.trim()) return;
    const now = Date.now();
    if (now < pausedUntil || !online()) return;
    const text = stripUrlParts(message.trim()).slice(0, MESSAGE_MAX);
    const page = pagePath(window.location);
    if (!remember(`${kind}|${text}|${page}`, now)) return;
    const sessionId = getFeedbackContext().sessionId;
    const body = JSON.stringify({ kind, message: text, page, ...(sessionId ? { sessionId } : {}) });
    void fetch(ENDPOINT, {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
      body,
    }).then(
      (res) => {
        if (res.status === 429) pausedUntil = Date.now() + PAUSE_AFTER_429_MS;
      },
      () => {},
    );
  } catch {
    // Reporting must never break the page or report itself.
  } finally {
    building = false;
  }
}

function describeError(error: unknown, fallback: string): string | null {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  return fallback || null;
}

function onError(e: ErrorEvent): void {
  try {
    let message = describeError(e.error, e.message);
    if (!message) return;
    if (e.filename) {
      const file = stripUrlParts(e.filename).replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '');
      message += ` @ ${file}:${e.lineno}:${e.colno}`;
    }
    reportClientEvent('error', message);
  } catch {
    // ignore
  }
}

function onRejection(e: PromiseRejectionEvent): void {
  try {
    const reason: unknown = e.reason;
    if (reason instanceof Error || reason instanceof DOMException) {
      if (reason.name === 'AbortError') return;
      reportClientEvent('unhandledrejection', `${reason.name}: ${reason.message}`);
    } else {
      const type = reason === null ? 'null' : typeof reason;
      reportClientEvent('unhandledrejection', `Lời từ chối không phải Error (${type})`);
    }
  } catch {
    // ignore
  }
}

function onApiFailure(method: string, path: string, status: number): void {
  try {
    if (method !== 'POST' || EXPECTED_STATUS.has(status)) return;
    const bare = path.split(/[?#]/)[0];
    if (!WATCHED.some((re) => re.test(bare))) return;
    reportClientEvent('api', `${method} ${templatePath(bare)} ${status}`);
  } catch {
    // ignore
  }
}

/** Starts listening (idempotent while installed); returns the uninstall function. */
export function installClientErrors(target: Window = window): () => void {
  installed++;
  target.addEventListener('error', onError);
  target.addEventListener('unhandledrejection', onRejection);
  const unhook = setApiFailureReporter(onApiFailure);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    installed--;
    if (installed === 0) {
      unhook();
      target.removeEventListener('error', onError);
      target.removeEventListener('unhandledrejection', onRejection);
    }
  };
}
