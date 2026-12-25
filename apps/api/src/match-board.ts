/** Pure rules of a name-matching board: its question, its picks and what the learner may see. */
import { randomUUID } from 'node:crypto';
import type { PrivateQuestion } from './learning';
import { shuffled } from './shuffle';

export type MatchKind = 'en' | 'ja' | 'scientific';
/** The legs of a match round, in play order. */
export const LEGS: readonly MatchKind[] = ['en', 'ja', 'scientific'];
export const BOARD_SPECIES = 5;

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
  picks: Pick[];
}
export interface BoardView {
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
    board: { picks: [] },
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
export function boardView(picks: Pick[]): BoardView {
  return {
    solved: Object.fromEntries(picks.filter((p) => p.correct).map((p) => [p.left, p.right])),
    picks: picks.map(({ left, correct }) => ({ left, correct })),
  };
}

export function allSolved(pairs: Record<string, string>, picks: Pick[]): boolean {
  const solved = new Set(picks.filter((p) => p.correct).map((p) => p.left));
  return Object.keys(pairs).every((left) => solved.has(left));
}
