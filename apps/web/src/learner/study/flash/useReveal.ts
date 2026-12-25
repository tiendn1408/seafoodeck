import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Reveal } from '../../../pilot/api';
import { QUIET_RETRY_MS } from '../quick/quickRound';
import { apiInTime, resendLost, sleep } from '../submitQueues';

/** The names of the cards of one session, kept so a card loaded ahead shows its name at once. */
let session = '';
const known = new Map<string, Reveal>();
const pending = new Map<string, Promise<Reveal>>();
const listeners = new Set<() => void>();

/** Asks the server for a card's hidden side; one request at a time per card. */
export function loadReveal(gameId: string, questionId: string): Promise<Reveal> {
  if (session !== gameId) {
    session = gameId;
    known.clear();
    pending.clear();
  }
  const running = pending.get(questionId);
  if (running) return running;
  const path = `/learning/sessions/${gameId}/questions/${questionId}/reveal`;
  const request: Promise<Reveal> = resendLost(
    () => apiInTime<Reveal>(path, {}),
    QUIET_RETRY_MS,
    // Not once another session has started.
    (ms) => sleep(ms).then(() => pending.get(questionId) === request),
  )
    .then((reveal) => {
      if (pending.get(questionId) === request) {
        known.set(questionId, reveal);
        for (const l of [...listeners]) l();
      }
      return reveal;
    })
    .finally(() => {
      if (pending.get(questionId) === request) pending.delete(questionId);
    });
  pending.set(questionId, request);
  return request;
}

const peek = (gameId: string, questionId: string) =>
  session === gameId ? (known.get(questionId) ?? null) : null;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * The hidden side of a card, once loaded. `wanted` loads it without a tap (a front that shows it,
 * a card flipped before a reload). `load` is a tap or a retry: true once the name is there.
 * `drop` gives up on that tap: its `load` answers false and leaves no error.
 */
export function useReveal(gameId: string, questionId: string, wanted: boolean) {
  const reveal = useSyncExternalStore(
    subscribe,
    () => peek(gameId, questionId),
    () => null,
  );
  const [error, setError] = useState('');
  const missing = wanted && !reveal;
  // Counts the drops: a name still wanted after one is asked for again.
  const [drops, setDrops] = useState(0);
  useEffect(() => {
    if (!missing) return;
    let alive = true;
    loadReveal(gameId, questionId).catch((e: Error) => {
      if (alive) setError(e.message);
    });
    // Also when another front no longer needs the name: its error goes with it.
    return () => {
      alive = false;
      setError('');
    };
  }, [missing, gameId, questionId, drops]);
  const asked = useRef(0);
  const load = useCallback(async () => {
    const mine = ++asked.current;
    setError('');
    if (peek(gameId, questionId)) return true;
    try {
      await loadReveal(gameId, questionId);
      return mine === asked.current;
    } catch (e) {
      if (mine === asked.current) setError((e as Error).message);
      return false;
    }
  }, [gameId, questionId]);
  const drop = useCallback(() => {
    asked.current++;
    setError('');
    setDrops((n) => n + 1);
  }, []);
  return { reveal, error, load, drop };
}

/** Loads a coming card's name early. A failure stays quiet: the card asks again itself. */
export function usePrefetchReveal(gameId: string, questionId: string | undefined) {
  useEffect(() => {
    if (questionId && !peek(gameId, questionId)) loadReveal(gameId, questionId).catch(() => {});
  }, [gameId, questionId]);
}

export function resetRevealsForTests(): void {
  session = '';
  known.clear();
  pending.clear();
  listeners.clear();
}
