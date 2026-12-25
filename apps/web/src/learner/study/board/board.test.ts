import { describe, expect, it } from 'vitest';
import type { ApiQuestion, Game } from '../../../pilot/api';
import {
  boardCombo,
  boardPoints,
  firstTries,
  isMatchRound,
  longestLabel,
  longestWord,
  missedPairs,
  roundPicks,
  withBoard,
} from './board';

const right = (left: string) => ({ left, correct: true });
const wrong = (left: string) => ({ left, correct: false });
const leg = (id: string, picks: { left: string; correct: boolean }[]): ApiQuestion => ({
  id,
  type: 'match',
  prompt: 'Ghép tên tiếng Anh',
  left: ['a', 'b', 'c'].map((x) => ({ id: x, label: 'Vi ' + x })),
  right: ['a', 'b', 'c', 'z'].map((x) => ({ id: 'r' + x, label: 'En ' + x })),
  unavailable: false,
  board: {
    kind: 'en',
    solved: Object.fromEntries(picks.filter((p) => p.correct).map((p) => [p.left, 'r' + p.left])),
    picks,
  },
});
const game = (questions: ApiQuestion[], mode = 'match'): Game => ({
  id: 'g1',
  releaseId: 'r1',
  internal: false,
  mode,
  expiresAt: '',
  questions,
});

describe('boardCombo', () => {
  it('drops on a wrong pick and does not count a name found after a miss', () => {
    const picks = [right('b'), right('c'), wrong('a'), right('a'), right('d')];
    expect(boardCombo(picks)).toEqual({ current: 1, best: 2 });
  });
  it('keeps the run when a name missed earlier is found later', () => {
    const picks = [wrong('a'), right('b'), right('c'), right('a')];
    expect(boardCombo(picks)).toEqual({ current: 2, best: 2 });
  });
  it('runs across legs, where the same left ids come back', () => {
    const g = game([
      leg('q1', [wrong('a'), right('a'), right('b'), right('c')]),
      leg('q2', [right('a'), right('b')]),
    ]);
    expect(roundPicks(g)).toHaveLength(6);
    expect(boardCombo(roundPicks(g))).toEqual({ current: 4, best: 4 });
  });
  it('is empty without picks', () => expect(boardCombo([])).toEqual({ current: 0, best: 0 }));
});

describe('boardPoints', () => {
  it('gives 10 for each pair right at the first pick, over all legs', () => {
    const g = game([
      leg('q1', [wrong('a'), wrong('a'), right('b'), right('a'), right('c')]),
      leg('q2', [right('a'), wrong('b')]),
    ]);
    expect(boardPoints(g)).toBe(30);
    expect(firstTries(g.questions[0].board!.picks)).toBe(2);
  });
});

describe('isMatchRound', () => {
  it('needs the match mode and a board in every question', () => {
    const old = { ...leg('q2', []), board: undefined };
    expect(isMatchRound(game([leg('q1', [])]))).toBe(true);
    expect(isMatchRound(game([leg('q1', [])], 'review'))).toBe(false);
    expect(isMatchRound(game([leg('q1', []), old]))).toBe(false);
    expect(isMatchRound(game([]))).toBe(false);
  });
});

it('lists the missed species in row order with their right names', () => {
  const q = leg('q1', [wrong('c'), right('b'), wrong('a'), right('c'), right('a')]);
  expect(missedPairs(q).map((m) => [m.vi, m.name])).toEqual([
    ['Vi a', 'En a'],
    ['Vi c', 'En c'],
  ]);
});

it('never replaces a board by an older one', () => {
  const g = game([leg('q1', [right('a'), right('b')])]);
  const older = leg('q1', [right('a')]).board!;
  expect(withBoard(g, 'g1', 'q1', older).questions[0].board!.picks).toHaveLength(2);
  const newer = leg('q1', [right('a'), right('b'), right('c')]).board!;
  expect(withBoard(g, 'g1', 'q1', newer).questions[0].board).toBe(newer);
  expect(withBoard(g, 'other', 'q1', newer)).toBe(g);
});

it('measures names for the layout, Japanese characters twice as wide', () => {
  expect(longestLabel(['Squid', 'Purpleback flying squid', 'ウシエビ'])).toBe(
    'Purpleback flying squid',
  );
  expect(longestWord(['Sthenoteuthis oualaniensis'])).toBe(13);
  expect(longestWord(['ウシエビ'])).toBe(8);
});
