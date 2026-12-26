import type { ApiQuestion, Game, MatchKind, RoundSetup, Score } from '../../../pilot/api';

/** How long the sheet of a correct (or skipped) answer stays before the next question. */
export const CORRECT_MS = 1200;
/** The same for a timeout. */
export const TIMEOUT_MS = 2500;
/** Answer taps this soon after a new question are ignored: they were meant for the last one. */
export const TAP_GUARD_MS = 300;

/** Quiet resends of an answer the network lost, before the learner is told. */
export const ANSWER_RETRY_MS = [500, 1500];
/** The same for a pair of a board or the name of a card: one resend. */
export const QUIET_RETRY_MS = ANSWER_RETRY_MS.slice(0, 1);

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
  // A code is worked out: right or wrong, the explanation is there to be read.
  if (questions[index].type === 'code' && !r.skipped) return null;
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

/** The questions the retry phase asks again: wrong or timed out, not skipped or withdrawn. */
export function missedQuestions(questions: ApiQuestion[]): ApiQuestion[] {
  return questions.filter(
    ({ result, unavailable }) => !!result && !result.correct && !result.skipped && !unavailable,
  );
}

/** Grades a retried question from its stored result: no points, and never a timeout. */
export function retryScore({ result }: ApiQuestion, optionId: string): Score | undefined {
  return (
    result && {
      ...result,
      correct: optionId === result.correctOption,
      points: undefined,
      timedOut: undefined,
    }
  );
}

/** The server opens a timeout's explanation with this; the screens say "Hết giờ" themselves. */
const TIMEOUT_LEAD = /^Hết giờ, tính là chưa chính xác\.\s*/;
export const resultNote = (result: Score) => result.explanation.replace(TIMEOUT_LEAD, '');

/**
 * What "Chơi lại" starts the same mode with: the round's own choices. An older API sends none;
 * listening then has its language in the target ids.
 */
export function replaySetup(game: Game): RoundSetup {
  const setup = game.questions.find((q) => q.setup)?.setup;
  if (setup) return setup;
  if (game.mode !== 'listening') return {};
  for (const { result } of game.questions) {
    const kind = result?.targetId.split('/listening/')[1];
    if (kind === 'en' || kind === 'ja' || kind === 'scientific') return { kind };
  }
  return { kind: 'en' };
}

/** The `lang` attribute of a name of this kind. */
export const htmlLang = (kind: 'vi' | MatchKind) => (kind === 'scientific' ? 'la' : kind);
/** `lang` of a question's options; undefined for Vietnamese, the language of the page. */
export function optionLang(q: ApiQuestion): string | undefined {
  const kind = q.answerLang ?? q.voice?.kind;
  return kind && kind !== 'vi' ? htmlLang(kind) : undefined;
}
/** The species in Vietnamese, when an answered quiz question had its options in another language. */
export const speciesBeside = (q: ApiQuestion, result: Score | undefined): string | undefined =>
  q.answerLang && q.answerLang !== 'vi' ? result?.targetLabel : undefined;

export function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * A question from a session reply, with the board of whoever has more picks: they only ever grow,
 * so a reply with fewer was overtaken by a pair graded meanwhile.
 */
export function keepBoard(fresh: ApiQuestion, mine: ApiQuestion | undefined): ApiQuestion {
  const newer = mine?.board && fresh.board && mine.board.picks.length > fresh.board.picks.length;
  return newer ? { ...fresh, board: mine.board } : fresh;
}

/** Fresh signed URLs from the server; answers and picks this tab already holds stay. */
export function mergeFresh(g: Game, fresh: Game): Game {
  if (g.id !== fresh.id) return g;
  return {
    ...fresh,
    questions: fresh.questions.map((q) => {
      const mine = g.questions.find((x) => x.id === q.id);
      const kept = keepBoard(q, mine);
      return mine?.result ? { ...kept, result: mine.result } : kept;
    }),
  };
}

// Half a 390px phone holds about 16 letters a line; two lines are fine, a third is not.
const LINE = 16;
/** Printed width in Latin letters: Japanese characters are about twice as wide. */
export const widthOf = (s: string) =>
  [...s].reduce((n, c) => n + (/[\u3000-\u9fff\uff00-\uff60]/.test(c) ? 2 : 1), 0);

/** Two columns of options, or one when a name does not fit in half a phone's width. */
export function optionColumns(labels: string[]): 1 | 2 {
  const fits = (label: string) =>
    widthOf(label) <= 2 * LINE - 4 && label.split(/[\s/]+/).every((w) => widthOf(w) <= LINE);
  return labels.every(fits) ? 2 : 1;
}
