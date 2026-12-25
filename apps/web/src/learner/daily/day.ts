/** Today in Vietnam (UTC+7, no summer time) as "YYYY-MM-DD", like the server's days. */
export const vnToday = () => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10);

const WEEKDAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** "25/12" from the server's Vietnam day "2026-12-25": text only, so no time zone can shift it. */
export function dayMonth(day: string): string {
  const [, m, d] = day.split('-');
  return `${d}/${m}`;
}

/** Short Vietnamese weekday of a "YYYY-MM-DD" day; a bare date is read and asked in UTC. */
export const weekday = (day: string) => WEEKDAYS[new Date(day).getUTCDay()];
