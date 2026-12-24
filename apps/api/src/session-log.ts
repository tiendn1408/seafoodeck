/**
 * SessionLog helpers (pure). A SessionLog row traces one student game session: written at start,
 * updated in the attempt transaction, and read by managers on the learner detail.
 */
export const MAX_USER_AGENT = 200;
/** An open session with activity within this window is "active", otherwise "abandoned". */
export const ACTIVE_WINDOW_MS = 30 * 60_000;
export const UNKNOWN_DEVICE = 'Không rõ';

export type SessionStatus = 'completed' | 'timeout' | 'active' | 'abandoned';
export type EndReason = 'completed' | 'timeout';

/** The request's User-Agent header, trimmed and cut to 200 characters ('' when absent). */
export function clipUserAgent(header: string | string[] | undefined): string {
  const value = Array.isArray(header) ? header[0] : header;
  return (value ?? '').trim().slice(0, MAX_USER_AGENT);
}

// Order matters: Edge and Chrome-on-iOS carry "Safari"/"Chrome" tokens too.
const BROWSERS: [RegExp, string][] = [
  [/\b(?:Edg|EdgA|EdgiOS)\//, 'Edge'],
  [/\b(?:Firefox|FxiOS)\//, 'Firefox'],
  [/\b(?:Chrome|CriOS)\//, 'Chrome'],
  [/\bVersion\/[\d.]+.*\bSafari\//, 'Safari'],
];
// iPhone/iPad UAs say "like Mac OS X" and Android UAs say "Linux": check those first.
const PLATFORMS: [RegExp, string][] = [
  [/\biPhone\b/, 'iPhone'],
  [/\biPad\b/, 'iPad'],
  [/\bAndroid\b/, 'Android'],
  [/\bWindows\b/, 'Windows'],
  [/\bMacintosh\b|\bMac OS X\b/, 'Mac'],
  [/\bLinux\b/, 'Linux'],
];
const first = (ua: string, table: [RegExp, string][]) => table.find(([re]) => re.test(ua))?.[1];

/** Short label such as "Safari · iPhone"; one side alone when only it is known, else "Không rõ". */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? '';
  const parts = [first(ua, BROWSERS), first(ua, PLATFORMS)].filter(Boolean);
  return parts.length ? parts.join(' · ') : UNKNOWN_DEVICE;
}

/** Ended rows by their reason; open rows are active within 30 min of their last activity. */
export function sessionStatus(
  row: { endedAt: Date | null; endReason: string | null; lastActivityAt: Date },
  now: number,
): SessionStatus {
  if (row.endedAt) return row.endReason === 'timeout' ? 'timeout' : 'completed';
  return now - row.lastActivityAt.getTime() <= ACTIVE_WINDOW_MS ? 'active' : 'abandoned';
}

export interface LogCounts {
  questionCount: number;
  answeredCount: number;
  timedOutCount: number;
  timed: boolean;
  endedAt: Date | null;
}
/**
 * The update for one newly stored attempt. The session ends when this answer is its last
 * unanswered question. The end reason is "timeout" when the session is timed and this closing
 * answer timed out (forced by the server clock or a client timeout the clock accepted): once the
 * clock runs out every remaining question is a timeout, so the last one is. Anything else,
 * including untimed sessions whose old-web client reported timeouts, ends "completed". So does a
 * quick round (one clock per question): its last timeout says nothing about the other questions.
 */
export function afterAnswer(
  log: LogCounts,
  answer: { timedOut: boolean; at: Date; quick?: boolean },
): {
  lastActivityAt: Date;
  answeredCount: number;
  timedOutCount: number;
  endedAt?: Date;
  endReason?: EndReason;
} {
  const answeredCount = log.answeredCount + 1;
  const update = {
    lastActivityAt: answer.at,
    answeredCount,
    timedOutCount: log.timedOutCount + (answer.timedOut ? 1 : 0),
  };
  if (log.endedAt || answeredCount < log.questionCount) return update;
  const endReason: EndReason =
    log.timed && answer.timedOut && !answer.quick ? 'timeout' : 'completed';
  return { ...update, endedAt: answer.at, endReason };
}
