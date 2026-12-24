import { useEffect } from 'react';
import type { ApiQuestion } from '../../pilot/api';

/** The image of the question after `cursor`, loaded early so it is ready when the learner gets there. */
export function usePrefetch(next: ApiQuestion | undefined) {
  const url = next && !next.unavailable ? next.image?.url : undefined;
  useEffect(() => {
    if (!url) return;
    // Signed URLs live 120 s; only the next one is warmed, so it is still valid when shown.
    new Image().src = url;
  }, [url]);
}
