import type { ApiQuestion, BoardView, Game, MatchKind } from '../../../pilot/api';
import type { ComboState } from '../combo';
import { widthOf } from '../quick/quickRound';

type Picks = BoardView['picks'];

export const KINDS: Record<MatchKind, { name: string; short: string; pick: string; lang: string }> =
  {
    en: { name: 'Tiếng Anh', short: 'Anh', pick: 'Chọn tên tiếng Anh', lang: 'en' },
    ja: { name: 'Tiếng Nhật', short: 'Nhật', pick: 'Chọn tên tiếng Nhật', lang: 'ja' },
    scientific: { name: 'Tên khoa học', short: 'Khoa học', pick: 'Chọn tên khoa học', lang: 'la' },
  };

export const PAIR_POINTS = 10;

/** A name-matching round of the new kind: one board per language, played pair by pair. */
export function isMatchRound(game: Game): boolean {
  return game.mode === 'match' && game.questions.length > 0 && game.questions.every((q) => q.board);
}

/** The picks of every leg in the order they were made (legs are played in question order). */
export function roundPicks(game: Game): Picks {
  return game.questions.flatMap((q) => q.board?.picks ?? []);
}

/**
 * Whether each pick is a species matched at the first try. The legs share their left ids: a match
 * closes the species for its leg, so the next pick of the same id is a first try again.
 */
function firstTryPicks(picks: Picks): boolean[] {
  const missed = new Set<string>();
  return picks.map(({ left, correct }) => {
    if (!correct) {
      missed.add(left);
      return false;
    }
    return !missed.delete(left);
  });
}

/** Species matched at the first try: the ones that count for points and review. */
export const firstTries = (picks: Picks): number => firstTryPicks(picks).filter(Boolean).length;

/**
 * Display only: a miss ends the run, a name found after a miss leaves it as it is. `current` is
 * the run the first pick goes on with.
 */
export function boardCombo(picks: Picks, current = 0): ComboState {
  const first = firstTryPicks(picks);
  let best = current;
  picks.forEach(({ correct }, i) => {
    if (!correct) current = 0;
    else if (first[i]) current++;
    best = Math.max(best, current);
  });
  return { current, best };
}

export const boardPoints = (game: Game): number => PAIR_POINTS * firstTries(roundPicks(game));

const labelOf = (options: ApiQuestion['right'], id: string) =>
  options?.find((o) => o.id === id)?.label ?? '';

/** The name matched to a species on this board, once it is solved. */
export const solvedName = (q: ApiQuestion, left: string): string =>
  labelOf(q.right, q.board?.solved[left] ?? '');

export const allSolved = (q: ApiQuestion): boolean =>
  !!q.board && !!q.left?.every((o) => q.board!.solved[o.id]);

/** Species whose first pick was wrong, in row order, with the right name. */
export function missedPairs(q: ApiQuestion): { left: string; vi: string; name: string }[] {
  const missed = new Set(q.board?.picks.filter((p) => !p.correct).map((p) => p.left));
  return (q.left ?? [])
    .filter((o) => missed.has(o.id))
    .map((o) => ({ left: o.id, vi: o.label, name: solvedName(q, o.id) }));
}

/** The game with one board replaced; picks only ever grow, so a late older view is dropped. */
export function withBoard(g: Game, gameId: string, questionId: string, board: BoardView): Game {
  if (g.id !== gameId) return g;
  return {
    ...g,
    questions: g.questions.map((q) =>
      q.id === questionId && (q.board?.picks.length ?? 0) <= board.picks.length
        ? { ...q, board }
        : q,
    ),
  };
}

export const longestLabel = (labels: string[]): string =>
  labels.reduce((a, b) => (widthOf(b) > widthOf(a) ? b : a), '');

/** Printed width, in Latin letters, of the longest word: names never break inside a word. */
export const longestWord = (labels: string[]): number =>
  Math.max(1, ...labels.flatMap((l) => l.split(/\s+/)).map(widthOf));
