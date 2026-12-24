import { useEffect, useRef, type Ref } from 'react';
import { ArrowRight, CircleCheck, CircleX, SkipForward, TimerOff } from 'lucide-react';
import type { ApiQuestion, Score } from '../../../pilot/api';
import { useFeedbackOpen } from '../../feedbackContext';
import { buzz } from '../../sound/haptics';
import { playSfx } from '../../sound/sfx';

/** The server opens a timeout's explanation with this; the sheet's own heading says it. */
const TIMEOUT_LEAD = /^Hết giờ, tính là chưa chính xác\.\s*/;

/**
 * The result of a quick question, fixed above the tab bar. The live region stays mounted (empty)
 * while the question is open so the result is announced; colour always comes with an icon and
 * words. With `onNext` the round waits for "Tiếp", which takes the focus.
 */
export function FeedbackSheet({
  q,
  result,
  onNext,
  ref,
}: {
  q: ApiQuestion;
  result: Score | undefined;
  /** Present when the round does not move on by itself. */
  onNext?: () => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const next = useRef<HTMLButtonElement>(null);
  const played = useRef(false);
  const tone = !result
    ? null
    : result.skipped
      ? 'skip'
      : result.timedOut
        ? 'timeout'
        : result.correct
          ? 'correct'
          : 'wrong';
  useEffect(() => {
    // Once per question, also under StrictMode's double-run effects.
    if (!tone || played.current) return;
    played.current = true;
    if (tone === 'skip') return void playSfx('neutral');
    const kind = tone === 'correct' ? 'correct' : 'wrong';
    playSfx(kind);
    buzz(kind);
  }, [tone]);
  const waits = !!result && !!onNext;
  // Never out of an open "Góp ý". Deferred, so that "Tiếp" comes last when the dialog closes and
  // gives the focus back to its own button.
  const feedbackOpen = useFeedbackOpen();
  useEffect(() => {
    if (!waits || feedbackOpen) return;
    const timer = setTimeout(() => next.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(timer);
  }, [waits, feedbackOpen]);

  const answer = q.options?.find((o) => o.id === result?.correctOption)?.label;
  const points = result?.points ? result.points.base + result.points.speed : 0;
  const note = result?.explanation.replace(TIMEOUT_LEAD, '');
  const Icon =
    tone && { skip: SkipForward, timeout: TimerOff, correct: CircleCheck, wrong: CircleX }[tone];
  return (
    <div className="quick-sheet" role="status" ref={ref}>
      {tone && Icon && (
        <div className="quick-sheet-card" data-tone={tone}>
          <div className="quick-sheet-text">
            <p className="quick-sheet-head">
              <Icon size={24} aria-hidden="true" />
              <strong>
                {tone === 'correct'
                  ? 'Chính xác!'
                  : tone === 'skip'
                    ? 'Đã bỏ qua'
                    : tone === 'timeout'
                      ? 'Hết giờ'
                      : `Đáp án: ${answer ?? ''}`}
              </strong>
              {points > 0 && <span className="quick-sheet-points">+{points}</span>}
            </p>
            {tone === 'timeout' && answer && <p className="quick-sheet-answer">Đáp án: {answer}</p>}
            {/* Only when the round waits: 1 to 3 seconds are too short to read it. */}
            {waits && note && <p className="quick-sheet-note">{note}</p>}
          </div>
          {waits && (
            <button
              type="button"
              className="btn primary quick-sheet-next"
              ref={next}
              // Enter still held down from choosing the option is not a "Tiếp" either.
              onKeyDown={(e) => e.repeat && e.preventDefault()}
              onClick={(e) => {
                // The second tap of a double tap on an option lands here: not a "Tiếp".
                if (e.detail > 1) return;
                onNext?.();
              }}
            >
              Tiếp
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
