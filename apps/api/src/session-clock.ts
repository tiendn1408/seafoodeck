/**
 * Server clock for timed image sessions. Time is charged only while a question is on screen:
 * from its `shownAt` (reported by the browser once the image is loaded and visible) to its answer,
 * or to `now` while it is still open. Feedback screens and image loading are not charged for a
 * question reported shown. A question answered without `shownAt` (old or modified web that never
 * calls `shown`) is charged from the previous answer (or session creation) to its own answer, so
 * skipping `shown` cannot buy extra time.
 */
export const PER_QUESTION_MS = 15_000;
/** Per question in a quick round (image, lookalike, listening), clocked one question at a time. */
export const QUICK_LIMIT_MS = 10_000;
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

/**
 * Charged time: the union of [shownAt, answeredAt ?? now] intervals, plus, for an answered row with
 * no `shownAt`, [previous answer (by answer time) or `startedAt`, answeredAt]. Overlaps count once.
 */
export function usedMs(rows: ClockRow[], now: number, startedAt: number): number {
  const answers = rows.filter((r) => r.answeredAt).map((r) => r.answeredAt!.getTime());
  const previous = (t: number) => {
    let p = startedAt;
    for (const a of answers) if (a < t) p = Math.max(p, a);
    return p;
  };
  const spans = rows
    .flatMap((r): (readonly [number, number])[] => {
      if (r.shownAt) return [[r.shownAt.getTime(), r.answeredAt ? r.answeredAt.getTime() : now]];
      if (!r.answeredAt) return [];
      const to = r.answeredAt.getTime();
      return [[previous(to), to]];
    })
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

export function clockOf(budgetMs: number, rows: ClockRow[], now: number, startedAt: number): Clock {
  const used = usedMs(rows, now, startedAt);
  return { budgetMs, usedMs: used, remainingMs: Math.max(0, budgetMs - used) };
}

/** One quick question's own clock: from `shownAt` to `now`; never shown = nothing used. */
export function questionClock(limitMs: number, shownAt: Date | null, now: number): Clock {
  const used = shownAt ? Math.max(0, now - shownAt.getTime()) : 0;
  return { budgetMs: limitMs, usedMs: used, remainingMs: Math.max(0, limitMs - used) };
}

/**
 * Points of a quick answer: 10 when correct, plus one per whole second left (0 to 9). No speed
 * points without a clock (untimed) or for a question never reported shown.
 */
export function quickPoints(
  correct: boolean,
  clock: Clock | undefined,
  shown: boolean,
): { base: number; speed: number } {
  if (!correct) return { base: 0, speed: 0 };
  const speed = clock && shown ? Math.min(9, Math.floor(clock.remainingMs / 1000)) : 0;
  return { base: 10, speed };
}

/**
 * What to do with a submission on a timed session. An answer past budget + grace becomes a
 * timeout whatever it carries; a client timeout is refused while more than 3 s remain. The rule is
 * the same for a never-shown question (charged by the fallback in `usedMs`; quick rounds do not ask
 * for a verdict on those), so a lost `shown` or a
 * client clock ending a little early can never leave a session stuck refusing every timeout.
 */
export function verdict(clock: Clock, kind: 'answer' | 'timeout'): Verdict {
  if (kind === 'answer')
    return clock.usedMs > clock.budgetMs + GRACE_MS ? 'forceTimeout' : 'normal';
  return clock.remainingMs > REJECT_TIMEOUT_MS ? 'rejectTimeout' : 'normal';
}

/**
 * Budget of a new session: only image and lookalike modes with `timed` asked for are timed.
 * Null = untimed.
 */
export function budgetFor(mode: string, timed: boolean, types: string[]): number | null {
  const images = types.filter((t) => t === 'image').length;
  return (mode === 'image' || mode === 'lookalike') && timed && images
    ? PER_QUESTION_MS * images
    : null;
}
