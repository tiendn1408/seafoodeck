import { useSyncExternalStore } from 'react';
import type { CatalogOverview, MatchKind } from '../pilot/api';

/**
 * What the learner picked under "Luyện nghiệp vụ". Kept while the app is open, so a round and back
 * finds it again; never stored, and reset when the session ends (another learner may follow).
 */
export interface PracticeChoice {
  /** '' for the app's choice, `GROUP` and a group, or the revision id of a species. */
  target: string;
  kind: MatchKind;
}
export const GROUP = 'group:';
const START: PracticeChoice = { target: '', kind: 'en' };

let current = START;
const listeners = new Set<() => void>();
const get = () => current;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const set = (next: PracticeChoice) => {
  current = next;
  for (const l of [...listeners]) l();
};

export const usePracticeChoice = () => useSyncExternalStore(subscribe, get, get);
export const setPracticeChoice = (change: Partial<PracticeChoice>) =>
  set({ ...current, ...change });
export const resetPracticeChoice = () => set(START);

/** Forgets a group or species the overview no longer has, so it cannot come back by itself. */
export function dropMissingTarget({ items, practice }: CatalogOverview): void {
  const { target } = current;
  if (!target || items.some((i) => i.revisionId === target)) return;
  if (items.length && practice?.some((s) => s.group !== null && GROUP + s.group === target)) return;
  setPracticeChoice({ target: '' });
}
