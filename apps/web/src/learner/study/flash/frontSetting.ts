import { useSyncExternalStore } from 'react';

/** What a flashcard shows first: the Vietnamese name with the photo, the photo, or the asked name. */
export type Front = 'vi' | 'photo' | 'foreign';

const KEY = 'seafoodeck.flash.front.v1';

function loadFront(): Front {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === 'photo' || stored === 'foreign' ? stored : 'vi';
  } catch {
    return 'vi';
  }
}

let current: Front | null = null;
const listeners = new Set<() => void>();

export function getFront(): Front {
  current ??= loadFront();
  return current;
}

export function setFront(front: Front): void {
  if (front === getFront()) return;
  current = front;
  try {
    localStorage.setItem(KEY, front);
  } catch {
    /* storage unavailable: the setting just is not remembered */
  }
  for (const l of [...listeners]) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFront(): Front {
  return useSyncExternalStore(subscribe, getFront, getFront);
}

export function resetFrontForTests(): void {
  current = null;
  listeners.clear();
}
