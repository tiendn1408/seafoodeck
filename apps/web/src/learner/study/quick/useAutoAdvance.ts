import { useEffect, useRef } from 'react';
import { useFeedbackOpen } from '../../feedbackContext';

/**
 * Moves on by itself `delay` ms after it is set; null waits. "Góp ý" stops the wait; closing it
 * gives the full wait again, so the learner sees the result before it goes.
 */
export function useAutoAdvance(delay: number | null, advance: () => void) {
  const latest = useRef(advance);
  useEffect(() => {
    latest.current = advance;
  });
  const feedbackOpen = useFeedbackOpen();
  useEffect(() => {
    if (delay === null || feedbackOpen) return;
    const timer = setTimeout(() => latest.current(), delay);
    return () => clearTimeout(timer);
  }, [delay, feedbackOpen]);
}
