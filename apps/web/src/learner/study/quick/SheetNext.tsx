import { useEffect, useRef } from 'react';
import { ArrowRight } from 'lucide-react';
import { useFeedbackOpen } from '../../feedbackContext';

/** "Tiếp" of a result sheet that waits for the learner: it takes the focus when it appears. */
export function SheetNext({ onNext }: { onNext: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  // Never out of an open "Góp ý". Deferred, so that "Tiếp" comes last when the dialog closes and
  // gives the focus back to its own button.
  const feedbackOpen = useFeedbackOpen();
  useEffect(() => {
    if (feedbackOpen) return;
    const timer = setTimeout(() => button.current?.focus({ preventScroll: true }), 0);
    return () => clearTimeout(timer);
  }, [feedbackOpen]);
  return (
    <button
      type="button"
      className="btn primary quick-sheet-next"
      ref={button}
      // Enter still held down from choosing the option is not a "Tiếp" either.
      onKeyDown={(e) => e.repeat && e.preventDefault()}
      onClick={(e) => {
        // The second tap of a double tap on an option lands here: not a "Tiếp".
        if (e.detail > 1) return;
        onNext();
      }}
    >
      Tiếp
      <ArrowRight size={18} aria-hidden="true" />
    </button>
  );
}
