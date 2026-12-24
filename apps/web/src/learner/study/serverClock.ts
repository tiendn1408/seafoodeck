import { useEffect, useReducer } from 'react';
import { api, ApiError, type SessionClock } from '../../pilot/api';

/**
 * The display of a timed session's server clock. The server owns the time: it charges a question
 * from the moment the browser reports it shown until its answer. Here the last server value is
 * counted down locally while the question on screen is open, and replaced whenever the server
 * answers again (session view, `shown`, a refused timeout). Kept in memory per session, never in
 * storage: leaving the screen and coming back continues from the same estimate, and a reload
 * starts from the server's view.
 */

const TICK_MS = 250;
/** After a refused timeout the clock runs at least this long before the next close attempt. */
export const RESYNC_FLOOR_MS = 1000;
/** Quiet retries of a failed `shown` report; the last delay repeats. */
export const SHOWN_RETRY_MS = [1000, 2000, 4000, 8000, 15000];

type Anchor = {
  /** Server time left at `at`, less what ran locally since then when `running`. */
  remainingMs: number;
  at: number;
  running: boolean;
  /** The session-view clock last taken over (a view is adopted once, never again on remount). */
  seen: SessionClock | null;
};
const anchors = new Map<string, Anchor>();
const listeners = new Map<string, Set<() => void>>();

function leftOf(a: Anchor, now = Date.now()): number {
  return Math.max(0, a.running ? a.remainingMs - Math.max(0, now - a.at) : a.remainingMs);
}

function notify(gameId: string) {
  for (const l of [...(listeners.get(gameId) ?? [])]) l();
}

/** Takes over the server's time left for a session (a `shown` answer or a refused timeout). */
export function adoptServerTime(gameId: string, remainingMs: number): void {
  const a = anchors.get(gameId);
  anchors.set(gameId, {
    remainingMs: Math.max(0, remainingMs),
    at: Date.now(),
    running: a?.running ?? false,
    seen: a?.seen ?? null,
  });
  notify(gameId);
}

function adoptView(gameId: string, clock: SessionClock) {
  const a = anchors.get(gameId);
  if (a?.seen === clock) return;
  anchors.set(gameId, {
    remainingMs: Math.max(0, clock.remainingMs),
    at: Date.now(),
    running: a?.running ?? false,
    seen: clock,
  });
}

function setRunning(gameId: string, running: boolean) {
  const a = anchors.get(gameId);
  if (!a || a.running === running) return;
  const now = Date.now();
  anchors.set(gameId, { ...a, remainingMs: leftOf(a, now), at: now, running });
}

/** True while the clock under this key counts down, also when no screen shows it. */
export function isClockRunning(gameId: string): boolean {
  return anchors.get(gameId)?.running ?? false;
}

/**
 * The server clock of a timed session, or null when the view carries none (an untimed session,
 * or an API without the clock: the caller falls back to its local timer). `running` is true only
 * while the question on screen is visible and unanswered; hidden or locked pages never stop it.
 */
export function useServerClock(
  gameId: string,
  clock: SessionClock | undefined,
  running: boolean,
): { remainingMs: number; expired: boolean } | null {
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  // Idempotent: a view's clock replaces the estimate only the first time it is seen.
  if (clock) adoptView(gameId, clock);
  const timed = !!clock;
  useEffect(() => {
    const set = listeners.get(gameId) ?? new Set();
    listeners.set(gameId, set);
    set.add(redraw);
    return () => void set.delete(redraw);
  }, [gameId]);
  useEffect(() => {
    if (!timed) return;
    setRunning(gameId, running);
    if (!running) return;
    const id = setInterval(redraw, TICK_MS);
    return () => clearInterval(id);
  }, [gameId, timed, running]);
  const a = timed ? anchors.get(gameId) : undefined;
  if (!a) return null;
  const remainingMs = leftOf(a);
  return { remainingMs, expired: remainingMs <= 0 };
}

type Loop = {
  users: number;
  inFlight: boolean;
  tries: number;
  timer?: ReturnType<typeof setTimeout>;
};
const shownDone = new Set<string>();
const loops = new Map<string, Loop>();

const retryable = (e: unknown) => {
  const status = (e as ApiError).status;
  return !(e instanceof ApiError) || status === 0 || status >= 500;
};

/**
 * Tells the server the question is on screen (its image settled), once per question; a network
 * or server failure is retried quietly while someone still wants it. Answering never waits for
 * it. The answer's clock is adopted under `clockKey`: the session's own clock, or one question's
 * in a quick round. The server measured it some time during the request, so the whole time that
 * attempt took is taken off: the display may run a little ahead of the server (a timeout sent too
 * early is refused and resyncs) but never behind it. Returns the release of this caller's interest.
 */
export function reportShown(
  gameId: string,
  questionId: string,
  clockKey: string = gameId,
): () => void {
  const key = `${gameId}|${questionId}`;
  if (shownDone.has(key)) return () => {};
  let loop = loops.get(key);
  if (!loop) {
    loop = { users: 0, inFlight: false, tries: 0 };
    loops.set(key, loop);
  }
  const l = loop;
  l.users++;
  const send = () => {
    l.timer = undefined;
    l.inFlight = true;
    const sentAt = Date.now();
    api<SessionClock>(`/learning/sessions/${gameId}/questions/${questionId}/shown`, {}).then(
      (c) => {
        l.inFlight = false;
        shownDone.add(key);
        loops.delete(key);
        if (l.users > 0 && typeof c?.remainingMs === 'number')
          adoptServerTime(clockKey, c.remainingMs - Math.max(0, Date.now() - sentAt));
      },
      (e) => {
        l.inFlight = false;
        if (l.users > 0 && retryable(e)) {
          const delay = SHOWN_RETRY_MS[Math.min(l.tries++, SHOWN_RETRY_MS.length - 1)];
          l.timer = setTimeout(send, delay);
        } else loops.delete(key);
      },
    );
  };
  if (!l.inFlight && l.timer === undefined) send();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    l.users--;
    if (l.users > 0) return;
    if (l.timer !== undefined) clearTimeout(l.timer);
    l.timer = undefined;
    if (!l.inFlight) loops.delete(key);
  };
}

export function resetServerClockForTests(): void {
  anchors.clear();
  listeners.clear();
  shownDone.clear();
  for (const l of loops.values()) if (l.timer !== undefined) clearTimeout(l.timer);
  loops.clear();
}
