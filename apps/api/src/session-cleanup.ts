import type { Db } from './db';

/** How often the API process deletes expired sessions. */
export const SESSION_CLEANUP_MS = 3600000;

/**
 * Deletes expired game sessions, then expired auth sessions (their remaining game sessions,
 * questions and attempts go with them by cascade). SessionLog and LearningAttempt rows have no
 * foreign key to either and are kept.
 */
export async function deleteExpiredSessions(
  db: Pick<Db, 'gameSession' | 'authSession'>,
  now = new Date(),
) {
  const games = await db.gameSession.deleteMany({ where: { expiresAt: { lt: now } } });
  const sessions = await db.authSession.deleteMany({ where: { expiresAt: { lt: now } } });
  return { expiredGames: games.count, expiredAuth: sessions.count };
}

/**
 * Hourly cleanup inside the API process (first run one hour after start). The timer never keeps
 * the process alive, one run at a time, and a failed run is logged and retried the next hour.
 * SESSION_CLEANUP=off starts nothing (several API replicas, or cleanup left to maintenance.js).
 * Returns the stop function, or undefined when off.
 */
export function startSessionCleanup(
  db: Pick<Db, 'gameSession' | 'authSession'>,
  env: NodeJS.ProcessEnv = process.env,
  out: Pick<Console, 'log' | 'error'> = console,
): (() => void) | undefined {
  if (env.SESSION_CLEANUP === 'off') return undefined;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    deleteExpiredSessions(db)
      .then(
        (counts) => out.log(JSON.stringify({ sessionCleanup: counts })),
        () => out.error('Session cleanup failed; retrying in an hour.'),
      )
      .finally(() => (running = false));
  }, SESSION_CLEANUP_MS);
  timer.unref();
  return () => clearInterval(timer);
}
