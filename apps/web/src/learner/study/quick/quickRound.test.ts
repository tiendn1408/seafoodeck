import { describe, expect, it } from 'vitest';
import type { ApiQuestion, Game, Score } from '../../../pilot/api';
import {
  advanceDelay,
  CORRECT_MS,
  holdAfterTimeout,
  isQuickGame,
  mergeFresh,
  missedQuestions,
  nextOpen,
  optionColumns,
  replaySetup,
  retryScore,
  TIMEOUT_MS,
  totalPoints,
} from './quickRound';

const score = (extra: Partial<Score> = {}): Score => ({
  answered: true,
  skipped: false,
  correct: false,
  selfRated: false,
  questionId: 'q',
  targetId: 't',
  skill: 'image',
  contentVersion: 'r',
  explanation: '',
  ...extra,
});
const q = (id: string, result?: Partial<Score>, quick = true): ApiQuestion => ({
  id,
  type: 'image',
  prompt: 'p',
  unavailable: false,
  ...(quick ? { quick: { limitMs: 10000, remainingMs: 10000 } } : {}),
  ...(result ? { result: score(result) } : {}),
});
const game = (questions: ApiQuestion[]): Game => ({
  id: 'g',
  releaseId: 'r',
  internal: false,
  mode: 'image',
  expiresAt: '',
  questions,
});
const right = { correct: true, points: { base: 10, speed: 7 } };
const late = { timedOut: true, points: { base: 0, speed: 0 } };

describe('quickRound', () => {
  it('a quick game is non-empty and every question carries `quick`', () => {
    expect(isQuickGame(game([]))).toBe(false);
    expect(isQuickGame(game([q('a'), q('b', undefined, false)]))).toBe(false);
    expect(isQuickGame(game([q('a'), q('b')]))).toBe(true);
  });
  it('adds up the stored points', () => {
    expect(totalPoints([q('a', right), q('b', late), q('c', {}), q('d', right), q('e')])).toBe(34);
  });
  it('holds only when this question and the one before both timed out', () => {
    const qs = [q('a', late), q('b', late), q('c', right), q('d', late)];
    expect([0, 1, 2, 3].map((i) => holdAfterTimeout(qs, i))).toEqual([false, true, false, false]);
  });
  it('gives each result its waiting time, null when it waits for "Tiếp"', () => {
    const qs = [q('a', right), q('b', late), q('c', late), q('d', { skipped: true }), q('e', {})];
    expect(qs.map((_, i) => advanceDelay(qs, i))).toEqual([
      CORRECT_MS,
      TIMEOUT_MS,
      null,
      CORRECT_MS,
      null,
    ]);
    expect(advanceDelay([q('a')], 0)).toBeNull();
  });
  it('finds the next open question, or the end', () => {
    expect(nextOpen([q('a', right), q('b'), q('c')], 0)).toBe(1);
    expect(nextOpen([q('a'), q('b', right)], 1)).toBe(0);
    expect(nextOpen([q('a', right), q('b', right)], 1)).toBe(2);
  });
  it('uses one column when a name is too long for half a phone', () => {
    expect(optionColumns(['Cá hồi đỏ', 'Cá hồi coho'])).toBe(2);
    expect(optionColumns(['Tôm sú', 'Mực ống Đại Tây Dương vây ngắn phương bắc'])).toBe(1);
    expect(optionColumns(['Tôm sú', 'Pseudopleuronectes'])).toBe(1);
    expect(optionColumns(['バナメイエビ', 'ミナミマグロ'])).toBe(2);
    expect(optionColumns(['オーストラリアミナミイセエビ', 'ウニ'])).toBe(1);
  });
  it('a refreshed view keeps the results this tab already holds', () => {
    const mine = game([q('a', right), q('b')]);
    const fresh = game([q('a'), q('b', late)]);
    const merged = mergeFresh(mine, fresh);
    expect(merged.questions[0].result?.correct).toBe(true);
    expect(merged.questions[1].result?.timedOut).toBe(true);
    const other = { ...mine, id: 'other' };
    expect(mergeFresh(other, fresh)).toBe(other);
  });
  it('a refreshed view never takes picks back from a board, and brings new ones', () => {
    const board = (picks: number): ApiQuestion['board'] => ({
      kind: 'en',
      solved: {},
      picks: Array.from({ length: picks }, () => ({ left: 'a', correct: false })),
    });
    const view = (...picks: number[]) =>
      game(picks.map((n, i) => ({ ...q('q' + i), board: board(n) })));
    const merged = mergeFresh(view(2, 1, 0), view(1, 1, 3));
    expect(merged.questions.map((x) => x.board!.picks.length)).toEqual([2, 1, 3]);
    // A server that knows no boards any more: neither does this tab.
    expect(mergeFresh(view(2), game([q('q0')])).questions[0].board).toBeUndefined();
  });
  it('retries what was wrong or timed out, not what was skipped or withdrawn', () => {
    const gone = { ...q('e', {}), unavailable: true };
    const qs = [q('a', right), q('b', late), q('c', {}), q('d', { skipped: true }), gone, q('f')];
    expect(missedQuestions(qs).map((x) => x.id)).toEqual(['b', 'c']);
  });
  it('grades a retry from the stored answer, without points or the timeout mark', () => {
    const stored = q('a', { ...late, correctOption: 'o2', explanation: 'x' });
    const good = retryScore(stored, 'o2')!;
    expect(good).toMatchObject({ correct: true, correctOption: 'o2', explanation: 'x' });
    expect(good.points).toBeUndefined();
    expect(good.timedOut).toBeUndefined();
    expect(retryScore(stored, 'o1')!.correct).toBe(false);
    expect(stored.result!.timedOut).toBe(true);
  });
  it('replays with the setup the server sent; without one, listening keeps its language', () => {
    const heard = (targetId: string) => ({
      ...game([q('a'), q('b', { targetId })]),
      mode: 'listening',
    });
    expect(replaySetup(heard('i1/listening/ja'))).toEqual({ kind: 'ja' });
    expect(replaySetup(heard('i1/listening/scientific'))).toEqual({ kind: 'scientific' });
    expect(replaySetup(heard('i1/listening/other'))).toEqual({ kind: 'en' });
    expect(replaySetup(game([q('a', right)]))).toEqual({});
    const sent = { kind: 'scientific', group: 'fish' } as const;
    const g = heard('i1/listening/ja');
    expect(
      replaySetup({ ...g, questions: g.questions.map((x) => ({ ...x, setup: sent })) }),
    ).toEqual(sent);
  });
});
