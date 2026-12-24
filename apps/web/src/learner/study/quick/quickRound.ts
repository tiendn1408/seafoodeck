import type { ApiQuestion, Game } from '../../../pilot/api';

/** How long the sheet of a correct (or skipped) answer stays before the next question. */
export const CORRECT_MS = 1200;
/** The same for a timeout. */
export const TIMEOUT_MS = 2500;
/** Answer taps this soon after a new question are ignored: they were meant for the last one. */
export const TAP_GUARD_MS = 300;

/** A quick round: every question carries its own `quick` marker (older sessions have none). */
export function isQuickGame(game: Game): boolean {
  return game.questions.length > 0 && game.questions.every((q) => !!q.quick);
}

/** The round's score: the sum of the points the server stored with each answer. */
export function totalPoints(questions: ApiQuestion[]): number {
  return questions.reduce((n, { result }) => {
    const p = result?.points;
    return n + (p ? p.base + p.speed : 0);
  }, 0);
}

/** Two timeouts in a row: the learner may have put the phone down, so the round waits. */
export function holdAfterTimeout(questions: ApiQuestion[], index: number): boolean {
  return !!questions[index]?.result?.timedOut && !!questions[index - 1]?.result?.timedOut;
}

/** Time until the round moves on by itself; null when it waits for "Tiếp" (or an answer). */
export function advanceDelay(questions: ApiQuestion[], index: number): number | null {
  const r = questions[index]?.result;
  if (!r) return null;
  if (r.timedOut) return holdAfterTimeout(questions, index) ? null : TIMEOUT_MS;
  return r.correct || r.skipped ? CORRECT_MS : null;
}

/** The next question without a result: after `from`, else an earlier one, else the end. */
export function nextOpen(questions: ApiQuestion[], from: number): number {
  const after = questions.findIndex((q, i) => i > from && !q.result);
  if (after >= 0) return after;
  const any = questions.findIndex((q) => !q.result);
  return any >= 0 ? any : questions.length;
}

/** Fresh signed URLs from the server; answers this tab already holds stay. */
export function mergeFresh(g: Game, fresh: Game): Game {
  if (g.id !== fresh.id) return g;
  return {
    ...fresh,
    questions: fresh.questions.map((q) => {
      const mine = g.questions.find((x) => x.id === q.id)?.result;
      return mine ? { ...q, result: mine } : q;
    }),
  };
}

// Half a 390px phone holds about 16 letters a line; two lines are fine, a third is not.
const LINE = 16;
/** Printed width in Latin letters: Japanese characters are about twice as wide. */
const widthOf = (s: string) =>
  [...s].reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uff60]/.test(c) ? 2 : 1), 0);

/** Two columns of options, or one when a name does not fit in half a phone's width. */
export function optionColumns(labels: string[]): 1 | 2 {
  const fits = (label: string) =>
    widthOf(label) <= 2 * LINE - 4 && label.split(/[\s/]+/).every((w) => widthOf(w) <= LINE);
  return labels.every(fits) ? 2 : 1;
}
