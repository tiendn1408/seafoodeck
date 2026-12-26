/** Pure rules of a name-matching board: its question, its picks and what the learner may see. */
import { randomUUID } from 'node:crypto';
import type { PrivateQuestion } from './learning';
import { distinctNames, nameKey } from './distinct';
import { shuffled } from './shuffle';

export type MatchKind = 'en' | 'ja' | 'scientific';
/** The legs of a match round, in play order. */
export const LEGS: readonly MatchKind[] = ['en', 'ja', 'scientific'];
export const BOARD_SPECIES = 5;
/** Names on the right of a review or retry board: this many when the deck allows, never below 3. */
const BOARD_OPTIONS = 4;
const MIN_OPTIONS = 3;

export interface BoardSpecies {
  itemId: string;
  /** Shared by the legs, so the web can show names solved in earlier legs under the species. */
  leftId: string;
  vi: string;
  names: Record<MatchKind, string>;
}
export interface Pick {
  left: string;
  right: string;
  correct: boolean;
}
/** Kept in the question's private JSON: every distinct pick in order, the first per left counts. */
export interface PrivateBoard {
  kind: MatchKind;
  picks: Pick[];
}
export interface BoardView {
  /** Language of the right column. */
  kind: MatchKind;
  /** Solved pairs, left id to right id. */
  solved: Record<string, string>;
  picks: { left: string; correct: boolean }[];
}

const PROMPTS: Record<MatchKind, string> = {
  en: 'Ghép tên tiếng Anh',
  ja: 'Ghép tên tiếng Nhật',
  scientific: 'Ghép tên khoa học',
};

/** One leg. `decoys` are names of species outside the board. */
export function boardQuestion(
  kind: MatchKind,
  species: BoardSpecies[],
  decoys: string[],
): PrivateQuestion {
  const rows = species.map((s) => ({ ...s, rightId: randomUUID() }));
  return {
    type: 'match',
    targetId: 'matching',
    skill: `match:${kind}`,
    prompt: PROMPTS[kind],
    left: rows.map((s) => ({ id: s.leftId, label: s.vi })),
    right: shuffled([
      ...rows.map((s) => ({ id: s.rightId, label: s.names[kind] })),
      ...decoys.map((label) => ({ id: randomUUID(), label })),
    ]),
    pairs: Object.fromEntries(rows.map((s) => [s.leftId, s.rightId])),
    targets: Object.fromEntries(rows.map((s) => [s.leftId, s.itemId])),
    explanation: 'Các cặp thuộc cùng một định danh; tên nhóm hàng không thay tên loài.',
    board: { kind, picks: [] },
  };
}

/** Grades one pick of known ids. Solved pairs are locked; a repeated pair is not stored again. */
export function applyPick(
  pairs: Record<string, string>,
  picks: Pick[],
  left: string,
  right: string,
): { status: 'recorded' | 'repeat'; picks: Pick[]; correct: boolean } | { status: 'conflict' } {
  const correct = pairs[left] === right;
  const locked = picks.find((p) => p.correct && (p.left === left || p.right === right));
  if (locked && !(locked.left === left && locked.right === right)) return { status: 'conflict' };
  if (picks.some((p) => p.left === left && p.right === right))
    return { status: 'repeat', picks, correct };
  return { status: 'recorded', picks: [...picks, { left, right, correct }], correct };
}

/** Result of the first pick of each left id; only these count for the log and points. */
export function firstPicks(picks: Pick[]): Map<string, boolean> {
  const first = new Map<string, boolean>();
  for (const p of picks) if (!first.has(p.left)) first.set(p.left, p.correct);
  return first;
}

/** What the learner may see: a wrong pick does not say which name was tried. */
export function boardView({ kind, picks }: PrivateBoard): BoardView {
  return {
    kind,
    solved: Object.fromEntries(picks.filter((p) => p.correct).map((p) => [p.left, p.right])),
    picks: picks.map(({ left, correct }) => ({ left, correct })),
  };
}

export function allSolved(pairs: Record<string, string>, picks: Pick[]): boolean {
  const solved = new Set(picks.filter((p) => p.correct).map((p) => p.left));
  return Object.keys(pairs).every((left) => solved.has(left));
}

/** Names to offer for `rows` species: always one that fits none, so the last pair is a choice. */
const optionsFor = (rows: number) => Math.max(BOARD_OPTIONS, rows + 1);

/** A review board being filled with due species of one language. */
export interface ReviewBoard {
  kind: MatchKind;
  species: BoardSpecies[];
  decoys: string[];
}
/** The board with decoys from `pool`, or undefined when names clash or too few are left. */
function reviewBoard(
  kind: MatchKind,
  species: BoardSpecies[],
  pool: BoardSpecies[],
): ReviewBoard | undefined {
  const seated = distinctNames(species, (s) => [s.vi, s.names[kind]]);
  if (seated.length < species.length) return undefined;
  // Not a namesake of a seated species: its name would be right there. Two decoys may share a
  // Vietnamese name, which is not shown.
  const asked = new Set(species.map((s) => nameKey(s.vi)));
  const others = shuffled(pool).filter((s) => !asked.has(nameKey(s.vi)));
  const decoys = distinctNames(
    [...species, ...others],
    (s) => [s.names[kind]],
    optionsFor(species.length),
  ).slice(species.length);
  if (species.length + decoys.length < MIN_OPTIONS) return undefined;
  return { kind, species, decoys: decoys.map((s) => s.names[kind]) };
}
/**
 * Seats a due species on the first board of its language with room for it, else on a new board at
 * the end of `boards`. Undefined when the deck cannot make a board for it.
 */
export function seatDue(
  boards: ReviewBoard[],
  kind: MatchKind,
  species: BoardSpecies,
  pool: BoardSpecies[],
): 'joined' | 'opened' | undefined {
  for (const board of boards) {
    if (board.kind !== kind || board.species.length >= BOARD_SPECIES) continue;
    const joined = reviewBoard(kind, [...board.species, species], pool);
    if (!joined) continue;
    Object.assign(board, joined);
    return 'joined';
  }
  const own = reviewBoard(kind, [species], pool);
  if (!own) return undefined;
  boards.push(own);
  return 'opened';
}

/** A fresh board with the species whose first pick was wrong, and other names of the old board. */
export function retryBoard(q: PrivateQuestion): PrivateQuestion {
  const first = firstPicks(q.board!.picks);
  const left = q.left!.filter((l) => first.get(l.id) !== true);
  const names = new Set(left.map((l) => q.pairs![l.id]));
  const others = shuffled(q.right!.filter((r) => !names.has(r.id)));
  const only = (by: Record<string, string>) =>
    Object.fromEntries(left.map((l) => [l.id, by[l.id]]));
  return {
    ...q,
    left,
    right: shuffled([
      ...q.right!.filter((r) => names.has(r.id)),
      ...others.slice(0, optionsFor(left.length) - left.length),
    ]),
    pairs: only(q.pairs!),
    targets: only(q.targets!),
    board: { kind: q.board!.kind, picks: [] },
  };
}
