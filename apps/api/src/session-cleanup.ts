import type { Db } from './db';

/** How often the API process deletes expired sessions and old logs. */
export const SESSION_CLEANUP_MS = 3600000;
/** Most rows deleted per table in one run; a large backlog drains over several hours. */
export const RETENTION_BATCH = 5000;
export const CLIENT_EVENT_RETENTION_DAYS = 90;
export const SESSION_LOG_RETENTION_DAYS = 180;
const DAY_MS = 86400000;

type CleanupDb = Pick<
  Db,
  'gameSession' | 'authSession' | 'clientEvent' | 'sessionLog' | 'emailCode'
>;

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
 * Deletes email codes past their expiry (used or not): an expired code is refused anyway, and the
 * resend cooldown does not read these rows.
 */
export async function deleteExpiredEmailCodes(db: Pick<Db, 'emailCode'>, now = new Date()) {
  const codes = await db.emailCode.deleteMany({ where: { expiresAt: { lt: now } } });
  return { expiredEmailCodes: codes.count };
}

function days(value: string | undefined, fallback: number) {
  const n = Number(value);
  return value?.trim() && Number.isInteger(n) && n >= 1 ? n : fallback;
}

/**
 * Retention in days from CLIENT_EVENT_RETENTION_DAYS (default 90) and SESSION_LOG_RETENTION_DAYS
 * (default 180). A missing, empty, non-integer or below-1 value falls back to the default.
 */
export function retentionDays(env: NodeJS.ProcessEnv = process.env) {
  return {
    clientEventDays: days(env.CLIENT_EVENT_RETENTION_DAYS, CLIENT_EVENT_RETENTION_DAYS),
    sessionLogDays: days(env.SESSION_LOG_RETENTION_DAYS, SESSION_LOG_RETENTION_DAYS),
  };
}

/**
 * Deletes the oldest ClientEvent rows (by `at`) and SessionLog rows (by `lastActivityAt`) past
 * their retention, at most `batch` rows per table. Only these two tables are touched:
 * LearningAttempt and ReviewProgress (the learning history and schedule) are never deleted here.
 */
export async function deleteOldLogs(
  db: Pick<Db, 'clientEvent' | 'sessionLog'>,
  now = new Date(),
  env: NodeJS.ProcessEnv = process.env,
  batch = RETENTION_BATCH,
) {
  const { clientEventDays, sessionLogDays } = retentionDays(env);
  const eventCutoff = new Date(now.getTime() - clientEventDays * DAY_MS);
  const logCutoff = new Date(now.getTime() - sessionLogDays * DAY_MS);
  const events = await db.clientEvent.findMany({
    where: { at: { lt: eventCutoff } },
    select: { id: true },
    orderBy: { at: 'asc' },
    take: batch,
  });
  const oldEvents = events.length
    ? (
        await db.clientEvent.deleteMany({
          where: { id: { in: events.map((e) => e.id) }, at: { lt: eventCutoff } },
        })
      ).count
    : 0;
  const logs = await db.sessionLog.findMany({
    where: { lastActivityAt: { lt: logCutoff } },
    select: { id: true },
    orderBy: { lastActivityAt: 'asc' },
    take: batch,
  });
  const oldSessionLogs = logs.length
    ? (
        await db.sessionLog.deleteMany({
          where: { id: { in: logs.map((l) => l.id) }, lastActivityAt: { lt: logCutoff } },
        })
      ).count
    : 0;
  return { oldClientEvents: oldEvents, oldSessionLogs };
}

/**
 * One cleanup run: expired sessions, then logs past retention, then expired email codes. Shared by
 * the timer and maintenance.js.
 */
export async function runCleanup(
  db: CleanupDb,
  now = new Date(),
  env: NodeJS.ProcessEnv = process.env,
) {
  const expired = await deleteExpiredSessions(db, now);
  const old = await deleteOldLogs(db, now, env);
  const codes = await deleteExpiredEmailCodes(db, now);
  return { ...expired, ...old, ...codes };
}

/**
 * Hourly cleanup inside the API process (first run one hour after start). The timer never keeps
 * the process alive, one run at a time, and a failed run is logged and retried the next hour.
 * SESSION_CLEANUP=off starts nothing (several API replicas, or cleanup left to maintenance.js).
 * Returns the stop function, or undefined when off.
 */
export function startSessionCleanup(
  db: CleanupDb,
  env: NodeJS.ProcessEnv = process.env,
  out: Pick<Console, 'log' | 'error'> = console,
  clock: () => Date = () => new Date(),
): (() => void) | undefined {
  if (env.SESSION_CLEANUP === 'off') return undefined;
  let running = false;
  const timer = setInterval(() => {
    if (running) return;
    running = true;
    // Promise.resolve().then: a synchronous throw (e.g. from the clock) becomes a logged failure.
    Promise.resolve()
      .then(() => runCleanup(db, clock(), env))
      .then(
        (counts) => out.log(JSON.stringify({ sessionCleanup: counts })),
        () => out.error('Session cleanup failed; retrying in an hour.'),
      )
      .finally(() => (running = false));
  }, SESSION_CLEANUP_MS);
  timer.unref();
  return () => clearInterval(timer);
}
