import { useEffect } from 'react';

/**
 * A screen holding something that would be lost for good (such as a one-time password or unsaved
 * text) registers a question here; the shell asks it before sign-out or navigation discards it.
 * Several parts of a screen may each have one: the newest is asked, once for all of them.
 */
let questions: { message: string }[] = [];

/** Registers a question, or with null clears all. Returns a cleanup that clears only its own. */
export function setLeaveGuard(message: string | null): () => void {
  if (message === null) {
    questions = [];
    return () => {};
  }
  const own = { message };
  questions.push(own);
  return () => {
    questions = questions.filter((q) => q !== own);
  };
}

export const leaveGuarded = () => questions.length > 0;

/** True when nothing is guarded or the person agrees to lose it. */
export function confirmLeave(): boolean {
  const last = questions.at(-1);
  return !last || window.confirm(last.message);
}

/** While `active`: the shell asks `message`, and the browser asks before a reload or closing. */
export function useLeaveGuard(active: boolean, message: string) {
  useEffect(() => {
    if (!active) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    const release = setLeaveGuard(message);
    return () => {
      window.removeEventListener('beforeunload', ask);
      release();
    };
  }, [active, message]);
}
