import { useEffect, useReducer, useRef, useState } from 'react';
import { randomUuid } from '../../../domain/uuid';
import type { ApiError, ApiQuestion, Game, PairResult, Score } from '../../../pilot/api';
import { buzz } from '../../sound/haptics';
import { playSfx } from '../../sound/sfx';
import { mergeFresh, QUIET_RETRY_MS } from '../quick/quickRound';
import { apiInTime, resendLost, sendAnswer, sleep, type GameUpdate } from '../submitQueues';
import { allSolved, withBoard } from './board';

/** How long a verdict stays on its two cells. */
const FLASH_MS = 900;

export type Side = 'left' | 'right';
export type Pair = { left: string; right: string; n: number };
export type Verdict = Pair & {
  correct: boolean;
  /** Right at the first pick of this species: it earns points. */
  first: boolean;
};
/** A verdict on its two cells; a side tapped meanwhile shows that tap instead. */
type Flash = Omit<Verdict, Side> & { [S in Side]?: string };
type State = {
  chosen: { left?: string; right?: string };
  /** Pairs to grade, oldest first; the head is the one on its way. */
  queue: Pair[];
  /** Number of the last pair made. */
  made: number;
  /** Verdicts still showing on their cells. */
  flashes: Flash[];
  /** The last verdict, for the live region. */
  last: Verdict | null;
  /** Why the head of the queue could not be sent; it waits for "Gửi lại". */
  failed: string;
};
type Action =
  | { type: 'tap'; side: Side; id: string }
  | { type: 'graded'; verdict: Verdict }
  | { type: 'settled'; n: number }
  | { type: 'failed'; message: string }
  | { type: 'resend' }
  | { type: 'synced'; solved: Record<string, string> };

const START: State = { chosen: {}, queue: [], made: 0, flashes: [], last: null, failed: '' };

// A reducer, so taps faster than a render still build on each other.
function reduce(s: State, a: Action): State {
  switch (a.type) {
    case 'tap': {
      if (s.queue.some((p) => p[a.side] === a.id)) return s;
      // The red of a miss hides that its species is still chosen: a tap there keeps it.
      const red = (v: Flash) => !v.correct && v[a.side] === a.id;
      const off = s.chosen[a.side] === a.id && !s.flashes.some(red);
      const flashes = s.flashes.map((v) => (red(v) ? { ...v, [a.side]: undefined } : v));
      const chosen = { ...s.chosen, [a.side]: off ? undefined : a.id };
      const { left, right } = chosen;
      if (!left || !right) return { ...s, chosen, flashes };
      const pair = { left, right, n: s.made + 1 };
      return { ...s, chosen: {}, flashes, queue: [...s.queue, pair], made: pair.n };
    }
    case 'graded': {
      const v = a.verdict;
      // After a miss the species stays chosen, unless the learner has gone on meanwhile.
      const idle = v.n === s.made && !s.chosen.left && !s.chosen.right;
      return {
        ...s,
        queue: s.queue.filter((p) => p.n !== v.n),
        chosen: !v.correct && idle ? { left: v.left } : s.chosen,
        flashes: [...s.flashes, v],
        last: v,
      };
    }
    case 'settled':
      return { ...s, flashes: s.flashes.filter((v) => v.n !== a.n) };
    case 'failed':
      return { ...s, failed: a.message };
    case 'resend':
      return { ...s, failed: '' };
    case 'synced': {
      // The server refused the head; what it has solved meanwhile leaves the queue as well.
      const names = Object.values(a.solved);
      const free = (p: { left?: string; right?: string }) =>
        !(p.left && a.solved[p.left]) && !(p.right && names.includes(p.right));
      return {
        ...s,
        queue: s.queue.slice(1).filter(free),
        chosen: free(s.chosen) ? s.chosen : {},
      };
    }
  }
}

/**
 * Plays one board: pairs go to the server one at a time in the order they were made, and once
 * every species is solved the question is closed. The board itself lives in the parent's game, so
 * replies land there even when this screen is gone. Must be keyed per question.
 */
export function useBoard(
  game: Game,
  q: ApiQuestion,
  onGame: GameUpdate,
  onScore: (s: Score) => void,
) {
  const [state, dispatch] = useReducer(reduce, START);
  const [closeError, setCloseError] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);

  /** The server knows more than this tab (another tab, a lost reply): take its state. */
  async function resync(): Promise<ApiQuestion | undefined> {
    const fresh = await apiInTime<Game>('/learning/sessions/' + game.id);
    onGame((g) => mergeFresh(g, fresh));
    return fresh.questions.find((x) => x.id === q.id);
  }

  async function grade(pair: Pair) {
    try {
      const { left, right } = pair;
      // Safe to send twice: the server treats the same pair as a repeat.
      const r = await resendLost(
        () =>
          apiInTime<PairResult>(`/learning/sessions/${game.id}/questions/${q.id}/pairs`, {
            left,
            right,
          }),
        QUIET_RETRY_MS,
        (ms) => sleep(ms).then(() => alive.current),
      );
      const first = r.correct && r.board.picks.filter((p) => p.left === left).length === 1;
      onGame((g) => withBoard(g, game.id, q.id, r.board));
      dispatch({ type: 'graded', verdict: { ...pair, correct: r.correct, first } });
      setTimeout(() => dispatch({ type: 'settled', n: pair.n }), FLASH_MS);
      if (!alive.current) return;
      playSfx(r.correct ? 'correct' : 'wrong');
      buzz(r.correct ? 'correct' : 'wrong');
    } catch (e) {
      let error = e as ApiError;
      if (error.status === 409)
        try {
          const fresh = await resync();
          return dispatch({ type: 'synced', solved: fresh?.board?.solved ?? {} });
        } catch (again) {
          error = again as ApiError;
        }
      dispatch({ type: 'failed', message: error.message });
    }
  }

  // Not stored: after a reload a second close is refused with a 409, which reads the result back.
  const [token] = useState(randomUuid);
  async function close() {
    try {
      onScore(
        await sendAnswer({
          gameId: game.id,
          questionId: q.id,
          key: token,
          answer: { board: true },
        }),
      );
    } catch (e) {
      const { status, message } = e as ApiError;
      const stored = status === 409 && (await resync().catch(() => undefined))?.result;
      if (!stored) setCloseError(message);
    }
  }

  const latest = useRef({ grade, close });
  useEffect(() => {
    latest.current = { grade, close };
  });
  const head = state.queue[0];
  const { failed } = state;
  useEffect(() => {
    if (head && !failed) void latest.current.grade(head);
  }, [head, failed]);

  const solved = allSolved(q);
  const toClose = solved && !q.result && !closeError;
  // StrictMode runs the effect twice on a reload that finds the board solved.
  const closing = useRef(false);
  useEffect(() => {
    if (!toClose || closing.current) return;
    closing.current = true;
    void latest.current.close().finally(() => (closing.current = false));
  }, [toClose]);

  return {
    ...state,
    /** Every species is solved, or the result is in: nothing left to tap. */
    over: solved || !!q.result,
    tap: (side: Side, id: string) => dispatch({ type: 'tap', side, id }),
    error: q.result ? '' : failed || closeError,
    resend: () => {
      setCloseError('');
      dispatch({ type: 'resend' });
    },
  };
}
