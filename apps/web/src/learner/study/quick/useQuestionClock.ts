import { useEffect, useState } from 'react';
import type { ApiQuestion, SessionClock } from '../../../pilot/api';
import { isClockRunning, reportShown, useServerClock } from '../serverClock';

/** Where one question's clock lives in the `serverClock` store. */
export const questionClockKey = (gameId: string, questionId: string) => `${gameId}|${questionId}`;

// The store takes a view's clock over once, by identity: one object per `quick` marker, so
// leaving the screen and coming back does not start the question again.
const clocks = new WeakMap<object, SessionClock>();
function clockOf(quick: ApiQuestion['quick']): SessionClock | undefined {
  if (!quick || quick.limitMs === null) return undefined;
  let c = clocks.get(quick);
  if (!c) {
    const remainingMs = quick.remainingMs ?? quick.limitMs;
    c = { budgetMs: quick.limitMs, usedMs: quick.limitMs - remainingMs, remainingMs };
    clocks.set(quick, c);
  }
  return c;
}

/**
 * The clock of one quick question. `ready` turns true once its photo or its name is on
 * screen or its voice has started: only then is the question reported shown and charged. A question the server
 * already charges (a reload, or coming back to the screen) keeps running without `ready`; an
 * image then still waits for its photo before it expires, a listening question does not.
 *
 * `hold(true)` stops the displayed time once the question's answer is on its way; it stays, also
 * under the result, until `hold(false)` (a refused timeout). Only the display: the clock itself
 * runs on, as the server's does.
 */
export function useQuestionClock(
  gameId: string,
  question: ApiQuestion | undefined,
  ready: boolean,
): { remainingMs: number | null; expired: boolean; hold: (on: boolean) => void } {
  const questionId = question?.id ?? '';
  const key = questionClockKey(gameId, questionId);
  const clock = clockOf(question?.quick);
  const open = !!clock && !question?.result;
  const started = open && (clock.remainingMs < clock.budgetMs || isClockRunning(key));
  const live = open && (ready || (started && question?.type !== 'image'));
  const timer = useServerClock(key, clock, live || started);
  useEffect(
    () => (live ? reportShown(gameId, questionId, key) : undefined),
    [live, gameId, questionId, key],
  );
  const remainingMs = timer?.remainingMs ?? null;
  const [held, setHeld] = useState<{ key: string; remainingMs: number | null } | null>(null);
  // Sending a failed answer again keeps the time of the first tap.
  const hold = (on: boolean) =>
    setHeld((h) => (!on ? null : h?.key === key ? h : { key, remainingMs }));
  return {
    remainingMs: held?.key === key ? held.remainingMs : remainingMs,
    expired: live && !!timer?.expired,
    hold,
  };
}
