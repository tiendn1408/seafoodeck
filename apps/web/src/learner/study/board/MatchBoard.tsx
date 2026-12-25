import { useEffect, useRef, type CSSProperties } from 'react';
import { Check, X } from 'lucide-react';
import type { ApiQuestion, Game, MatchKind, Option, Score } from '../../../pilot/api';
import { ErrorNote } from '../../ErrorNote';
import { useFeedbackOpen } from '../../feedbackContext';
import { TAP_GUARD_MS } from '../quick/quickRound';
import type { GameUpdate } from '../submitQueues';
import { KINDS, longestLabel, longestWord, PAIR_POINTS, solvedName } from './board';
import { useBoard, type Side } from './useBoard';
import './board.css';

type CellState = 'solved' | 'pending' | 'wrong' | 'chosen';
const STATE_TEXT: Record<CellState, string> = {
  solved: 'đã ghép',
  pending: 'đang chấm',
  wrong: 'chưa đúng',
  chosen: '',
};

/** Long Japanese names may break anywhere, so they stop shrinking earlier than the others. */
const JA_WORD = 14;
const fit = (kind: MatchKind, label: string) => {
  const word = longestWord([label]);
  return { '--word': kind === 'ja' ? Math.min(word, JA_WORD) : word } as CSSProperties;
};

/**
 * A foreign name that shrinks before it would break inside a word (see board.css). `room` is the
 * longest name this place may get: it is kept free until then.
 */
function Name({ kind, label, room }: { kind: MatchKind; label: string; room?: string }) {
  return (
    <span className="board-name">
      {room && (
        <span className="board-room" aria-hidden="true" data-name={room} style={fit(kind, room)} />
      )}
      {label && (
        <span lang={KINDS[kind].lang} style={fit(kind, label)}>
          {label}
        </span>
      )}
    </span>
  );
}

/**
 * One board: Vietnamese names on the left, names of one language on the right. A tap on each side
 * makes a pair, which is graded at once. Must be keyed per question.
 */
export function MatchBoard({
  game,
  q,
  legs,
  combo = 0,
  fresh = false,
  onGame,
  onScore,
}: {
  game: Game;
  q: ApiQuestion;
  /** A match round: every leg, for the names solved earlier and the four-name table. */
  legs?: ApiQuestion[];
  /** Read out with a right answer, from 2. */
  combo?: number;
  /** Reached by moving on inside this screen: the first taps are ignored. */
  fresh?: boolean;
  onGame: GameUpdate;
  onScore: (s: Score) => void;
}) {
  const board = useBoard(game, q, onGame, onScore);
  const { kind, solved } = q.board!;
  const { chosen, queue, flashes, last } = board;
  const root = useRef<HTMLDivElement>(null);

  const tapped = useRef('');
  const guarded = useRef(false);
  useEffect(() => {
    if (!fresh) return;
    guarded.current = true;
    const timer = setTimeout(() => (guarded.current = false), TAP_GUARD_MS);
    return () => clearTimeout(timer);
  }, [fresh]);

  const note = useRef<HTMLDivElement>(null);
  const feedbackOpen = useFeedbackOpen();
  const { error } = board;
  useEffect(() => {
    if (error && !feedbackOpen) note.current?.focus();
  }, [error, feedbackOpen]);
  function resend() {
    // The note goes away: back to the pair being sent, or to the board that is being closed.
    const at = queue[0]?.left;
    (at ? root.current?.querySelector<HTMLElement>(`[data-cell="${at}"]`) : root.current)?.focus();
    board.resend();
  }

  const names = q.right?.map((o) => o.label) ?? [];
  const room = longestLabel(names);
  const right = Object.values(solved);
  const label = (options: Option[] | undefined, id: string) =>
    options?.find((o) => o.id === id)?.label;

  function cell(side: Side, o: Option) {
    const flash = flashes.filter((v) => v[side] === o.id).at(-1);
    let shown: CellState | undefined;
    if (side === 'left' ? solved[o.id] : right.includes(o.id)) shown = 'solved';
    else if (queue.some((p) => p[side] === o.id)) shown = 'pending';
    else if (flash && !flash.correct) shown = 'wrong';
    else if (chosen[side] === o.id) shown = 'chosen';
    // Locked cells stay focusable, or the keyboard would lose its place with every pair.
    const locked = board.over || shown === 'solved' || shown === 'pending';
    return (
      <button
        key={o.id}
        type="button"
        className="pilot-option board-cell"
        data-cell={o.id}
        data-state={shown}
        data-just={flash?.correct ? '' : undefined}
        aria-pressed={shown === 'solved' ? undefined : chosen[side] === o.id}
        aria-disabled={locked}
        tabIndex={shown === 'solved' ? -1 : undefined}
        onKeyDown={(e) => e.repeat && e.preventDefault()}
        onClick={(e) => {
          // The second tap of a double tap is not a choice of its own.
          const again = e.detail > 1 && tapped.current === o.id;
          tapped.current = o.id;
          if (locked || guarded.current || again) return;
          board.tap(side, o.id);
        }}
      >
        {side === 'right' ? (
          <Name kind={kind} label={o.label} />
        ) : (
          <>
            <span className="board-vi">{o.label}</span>{' '}
            {(legs ?? [q]).map((leg) => (
              <Name
                key={leg.id}
                kind={leg.board!.kind}
                label={solvedName(leg, o.id)}
                room={leg.id === q.id ? room : undefined}
              />
            ))}
          </>
        )}
        {shown && STATE_TEXT[shown] && (
          <span className="study-visually-hidden">, {STATE_TEXT[shown]}</span>
        )}
        {(shown === 'solved' || shown === 'wrong') && (
          <span className="board-mark" aria-hidden="true">
            {shown === 'solved' ? <Check size={14} /> : <X size={14} />}
          </span>
        )}
        {legs && side === 'left' && flash?.first && (
          <span className="board-gain" aria-hidden="true">
            +{PAIR_POINTS}
          </span>
        )}
      </button>
    );
  }

  const vi = last && label(q.left, last.left);
  const name = last && <span lang={KINDS[kind].lang}>{label(q.right, last.right)}</span>;
  return (
    <div className="board" data-table={legs ? '' : undefined} ref={root} tabIndex={-1}>
      {(!legs || legs[0].id === q.id) && (
        <p className="study-hint board-hint">
          Chọn tên Việt và tên khớp bên phải.
          {names.length > (q.left?.length ?? 0) && ' Có tên thừa.'}
        </p>
      )}
      <div className="board-cols">
        <div role="group" aria-label="Tên tiếng Việt" className="board-col">
          {legs && (
            <div className="board-head" aria-hidden="true">
              <span>Tên Việt</span>
              {legs.map((leg) => (
                <span key={leg.id} data-current={leg.id === q.id ? '' : undefined}>
                  {KINDS[leg.board!.kind].name}
                </span>
              ))}
            </div>
          )}
          {q.left?.map((o) => cell('left', o))}
        </div>
        <div role="group" aria-label={KINDS[kind].name} className="board-col">
          {legs && (
            <div className="board-head" aria-hidden="true">
              <span>{KINDS[kind].pick}</span>
            </div>
          )}
          {q.right?.map((o) => cell('right', o))}
        </div>
      </div>
      {error && <ErrorNote message={error} retry={resend} retryLabel="Gửi lại" noteRef={note} />}
      <p className="study-visually-hidden board-said" role="status">
        {last && (
          <span key={last.n}>
            {last.correct ? (
              <>
                Đúng. {vi}: {name}.{last.first && combo >= 2 && ` Combo ${combo}.`}
              </>
            ) : (
              <>
                Chưa đúng. {vi} không phải {name}.
              </>
            )}
          </span>
        )}
      </p>
    </div>
  );
}
