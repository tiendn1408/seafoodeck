/**
 * Server clock for timed image sessions. Time is charged only while a question is on screen:
 * from its `shownAt` (reported by the browser once the image is loaded and visible) to its answer,
 * or to `now` while it is still open. Feedback screens and image loading are never charged, and a
 * question that was never reported shown (old web) is never charged.
 */
export const PER_QUESTION_MS = 15_000;
/** A late answer within this margin past the budget is still graded normally. */
export const GRACE_MS = 2_000;
/** A client timeout is refused while the server clock has more than this left. */
export const REJECT_TIMEOUT_MS = 3_000;

export interface ClockRow {
  shownAt: Date | null;
  answeredAt: Date | null;
}
export interface Clock {
  budgetMs: number;
  usedMs: number;
  remainingMs: number;
}
export type Verdict = 'normal' | 'forceTimeout' | 'rejectTimeout';

/** Charged time: the union of [shownAt, answeredAt ?? now] intervals, so overlaps count once. */
export function usedMs(rows: ClockRow[], now: number): number {
  const spans = rows
    .filter((r) => r.shownAt)
    .map((r) => [r.shownAt!.getTime(), r.answeredAt ? r.answeredAt.getTime() : now] as const)
    .filter(([from, to]) => to > from)
    .sort((a, b) => a[0] - b[0]);
  let total = 0,
    end = -Infinity;
  for (const [from, to] of spans) {
    if (to <= end) continue;
    total += to - Math.max(from, end);
    end = to;
  }
  return total;
}

export function clockOf(budgetMs: number, rows: ClockRow[], now: number): Clock {
  const used = usedMs(rows, now);
  return { budgetMs, usedMs: used, remainingMs: Math.max(0, budgetMs - used) };
}

/**
 * What to do with a submission on a timed session. An answer past budget + grace becomes a
 * timeout whatever it carries; a client timeout is refused while more than 3 s remain. The rule is
 * the same for a never-shown question, so a lost `shown` or a client clock ending a little early
 * can never leave a session stuck refusing every remaining timeout.
 */
export function verdict(clock: Clock, kind: 'answer' | 'timeout'): Verdict {
  if (kind === 'answer')
    return clock.usedMs > clock.budgetMs + GRACE_MS ? 'forceTimeout' : 'normal';
  return clock.remainingMs > REJECT_TIMEOUT_MS ? 'rejectTimeout' : 'normal';
}

/** Budget of a new session: only image mode with `timed` asked for is timed. Null = untimed. */
export function budgetFor(mode: string, timed: boolean, types: string[]): number | null {
  const images = types.filter((t) => t === 'image').length;
  return mode === 'image' && timed && images ? PER_QUESTION_MS * images : null;
}
