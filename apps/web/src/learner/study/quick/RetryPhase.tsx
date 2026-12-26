import { useEffect, useRef, useState } from 'react';
import type { ApiQuestion, Game, Score } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { SoundControl } from '../../sound/SoundControl';
import { QuickQuestion } from './QuickQuestion';
import { advanceDelay, retryScore, shuffled } from './quickRound';
import { useAutoAdvance } from './useAutoAdvance';

const noop = () => {};

/**
 * "Làm lại câu sai", after the last question of a round: what was missed is asked again until it
 * is right. Graded here from the stored results; nothing is sent, timed or scored, and the game's
 * results stay as they are. `first` is read on mount only; the questions come from `game` on every
 * render, so a refreshed photo URL shows at once.
 */
export function RetryPhase({
  game,
  first,
  onRefresh,
  onDone,
}: {
  game: Game;
  /** Ids of the questions to ask again, in order. */
  first: string[];
  onRefresh: (questionId: string) => Promise<ApiQuestion | undefined>;
  onDone: () => void;
}) {
  const optionsOf = (id: string) => game.questions.find((x) => x.id === id)?.options ?? [];
  const ask = (queue: string[], turn: number) => ({
    queue,
    turn,
    order: shuffled(optionsOf(queue[0]).map((o) => o.id)),
    result: undefined as Score | undefined,
  });
  const [state, setState] = useState(() => ask(first, 0));
  const { queue, turn, order, result } = state;
  const stored = game.questions.find((x) => x.id === queue[0]);

  function next() {
    stopAudio();
    const [id, ...rest] = queue;
    const left = result?.correct ? rest : [...rest, id];
    if (left.length) setState(ask(left, turn + 1));
    else onDone();
  }
  const delay = stored ? advanceDelay([{ ...stored, result }], 0) : null;
  useAutoAdvance(delay, next);

  // Every question starts at the top, with the focus on it.
  const stage = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    stage.current
      ?.querySelector<HTMLElement>('[data-focus-target]')
      ?.focus({ preventScroll: true });
  }, [turn]);

  if (!stored) return null;
  const options = order.flatMap((id) => stored.options?.find((o) => o.id === id) ?? []);
  const left = `Còn ${queue.length} câu`;
  return (
    <div className="quick" ref={stage}>
      <div className="quick-head">
        <div className="study-bar">
          <div className="quick-phase">
            <h2>Làm lại câu sai</h2>
            <p>{left}</p>
          </div>
          <div className="study-tools">
            <SoundControl />
            <button type="button" className="btn secondary quick-leave" onClick={onDone}>
              Xem tổng kết
            </button>
          </div>
        </div>
      </div>
      <QuickQuestion
        key={turn}
        game={game}
        q={{ ...stored, options, result }}
        label={`Làm lại câu sai. ${left}`}
        fresh
        expired={false}
        onReady={noop}
        onResync={noop}
        onScore={noop}
        onPick={(optionId) => setState((s) => ({ ...s, result: retryScore(stored, optionId) }))}
        onRefresh={() => onRefresh(stored.id)}
        onNext={result && delay === null ? next : undefined}
      />
    </div>
  );
}
