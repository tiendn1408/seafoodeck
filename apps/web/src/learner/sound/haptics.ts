import { getSoundSettings } from './soundSettings';

/** A short vibration for an answer result; follows the sound setting and never throws. */
export function buzz(kind: 'correct' | 'wrong'): void {
  if (!getSoundSettings().on) return;
  try {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    navigator.vibrate(kind === 'correct' ? 20 : [40, 40, 40]);
  } catch {
    /* vibration is best effort */
  }
}
