import type { Ref } from 'react';
import { CircleCheck, Flag } from 'lucide-react';
import type { ApiQuestion, BoardView } from '../../../pilot/api';
import { SheetNext } from '../quick/SheetNext';
import { SheetText } from '../quick/SheetText';
import { firstTries, KINDS, missedPairs } from './board';

/** How the board went: species right at the first pick, then the missed ones with their names. */
function Outcome({ q, board, title }: { q: ApiQuestion; board: BoardView; title: string }) {
  const missed = missedPairs(q);
  const Icon = missed.length ? Flag : CircleCheck;
  return (
    <SheetText>
      <p className="quick-sheet-head">
        <Icon size={24} aria-hidden="true" />
        <strong>
          {title} · {firstTries(board.picks)}/{q.left?.length}
        </strong>
      </p>
      {missed.length > 0 && (
        <ul className="board-missed" aria-label="Các cặp cần nhớ lại">
          {missed.map((m) => (
            <li key={m.left}>
              {m.vi}: <strong lang={KINDS[board.kind].lang}>{m.name}</strong>
            </li>
          ))}
        </ul>
      )}
    </SheetText>
  );
}

const tone = (q: ApiQuestion) => (q.result?.correct ? 'correct' : 'missed');

/**
 * End of a leg, on the sheet of the quick rounds. The live region stays mounted (empty) while the
 * leg is open so the result is announced.
 */
export function LegEnd({
  q,
  onNext,
  ref,
}: {
  q: ApiQuestion;
  /** Present when the round waits for "Tiếp". */
  onNext?: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div className="quick-sheet" role="status" ref={ref}>
      {q.result && q.board && (
        <div className="quick-sheet-card" data-tone={tone(q)}>
          <Outcome q={q} board={q.board} title={`Xong chặng ${KINDS[q.board.kind].short}`} />
          {onNext && <SheetNext onNext={onNext} />}
        </div>
      )}
    </div>
  );
}

/** The same outcome inside a review question, above its "Tiếp tục". */
export function BoardEnd({ q }: { q: ApiQuestion }) {
  return (
    <div role="status">
      {q.result && q.board && (
        <div className="study-feedback board-end" data-tone={tone(q)}>
          <Outcome q={q} board={q.board} title="Ghép xong" />
        </div>
      )}
    </div>
  );
}
