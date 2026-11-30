import { useSyncExternalStore } from 'react';

/**
 * What the "Góp ý" dialog attaches about the screen the learner is on. The study screen sets it
 * for the question on screen and clears it when it leaves; it only ever holds ids and the first
 * line of the prompt, never options or answers.
 */
export interface FeedbackContext {
  sessionId?: string;
  questionId?: string;
  targetLabel?: string;
}

/** The server keeps 200 characters per field; a label is a hint, 100 is plenty. */
const LABEL_MAX = 100;

let current: FeedbackContext = {};

export function setFeedbackContext(ctx: FeedbackContext | null): void {
  const next: FeedbackContext = {};
  if (ctx?.sessionId) next.sessionId = ctx.sessionId;
  if (ctx?.questionId) next.questionId = ctx.questionId;
  if (ctx?.targetLabel) next.targetLabel = ctx.targetLabel.slice(0, LABEL_MAX);
  current = next;
}

export function getFeedbackContext(): FeedbackContext {
  return { ...current };
}

let feedbackOpen = false;
const listeners = new Set<() => void>();

export function setFeedbackOpen(open: boolean): void {
  if (feedbackOpen === open) return;
  feedbackOpen = open;
  listeners.forEach((listener) => listener());
}

function subscribeFeedbackOpen(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFeedbackOpen(): boolean {
  return useSyncExternalStore(
    subscribeFeedbackOpen,
    () => feedbackOpen,
    () => false,
  );
}
