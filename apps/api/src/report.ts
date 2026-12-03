/**
 * Pure class report over LearningAttempt rows (GET /manager/report). The caller passes rows of
 * eligible students only (role student, not locked); this function still ignores retries, skipped
 * and self-rated rows for every figure except activeLearners7d, which counts any non-skipped row.
 * No learner identity leaves this function: only counts. "7 days" / "30 days" are Vietnam calendar
 * days including today, like the learner table (progress-manager `inLast7Days`).
 */
import { vnDay } from './progress-manager';

export const MIN_ATTEMPTS = 3;
export const MIN_LEARNERS = 2;
export const MAX_WEAK_ROWS = 50;
export const REPORT_DAYS = ['7', '30', 'all'] as const;
export type ReportDays = (typeof REPORT_DAYS)[number];

export interface ReportRow {
  userId: string;
  sessionId: string;
  targetId: string;
  skill: string;
  mode: string;
  attemptNumber: number;
  correct: boolean;
  skipped: boolean;
  selfRated: boolean;
  label: string;
  at: string;
}
export interface WeakRow {
  targetId: string;
  skill: string;
  label: string;
  learners: number;
  attempts: number;
  wrong: number;
  wrongRate: number;
}
export interface Report {
  days: ReportDays;
  generatedAt: string;
  summary: {
    activeLearners7d: number;
    sessions: number;
    accuracyBySkill: { skill: string; attempts: number; correct: number }[];
  };
  weakest: WeakRow[];
}

const DAY = 86_400_000;
const collator = new Intl.Collator('vi', { sensitivity: 'base' });
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const VN_OFFSET_MS = 7 * 3600_000; // Asia/Ho_Chi_Minh, UTC+7, no DST

/**
 * Earliest instant inside the window, or null for `all`: Vietnam midnight starting the last `days`
 * calendar days, today included. Rows exactly at that midnight are inside.
 */
export const windowStart = (now: number, days: ReportDays): number | null =>
  days === 'all' ? null : (vnDay(now) - Number(days) + 1) * DAY - VN_OFFSET_MS;

export function buildReport(rows: ReportRow[], now: number, days: ReportDays): Report {
  const start = windowStart(now, days);
  const weekStart = windowStart(now, '7')!;
  const active = new Set<string>();
  const sessions = new Set<string>();
  const skills = new Map<string, { attempts: number; correct: number }>();
  const groups = new Map<string, { row: WeakRow; users: Set<string>; latest: number }>();
  for (const r of rows) {
    const at = Date.parse(r.at);
    if (!r.skipped && at >= weekStart) active.add(r.userId);
    if (r.skipped || r.selfRated || r.attemptNumber !== 1) continue;
    if (start !== null && at < start) continue;
    sessions.add(r.sessionId);
    const s = skills.get(r.skill) ?? { attempts: 0, correct: 0 };
    s.attempts++;
    if (r.correct) s.correct++;
    skills.set(r.skill, s);
    const key = JSON.stringify([r.targetId, r.skill]);
    let g = groups.get(key);
    if (!g) {
      g = {
        row: {
          targetId: r.targetId,
          skill: r.skill,
          label: r.label,
          learners: 0,
          attempts: 0,
          wrong: 0,
          wrongRate: 0,
        },
        users: new Set(),
        latest: at,
      };
      groups.set(key, g);
    }
    g.users.add(r.userId);
    g.row.attempts++;
    if (!r.correct) g.row.wrong++;
    if (at >= g.latest) {
      g.latest = at;
      g.row.label = r.label; // the latest wording of the item
    }
  }
  const weakest = [...groups.values()]
    .map(({ row, users }) => ({
      ...row,
      learners: users.size,
      wrongRate: Math.round((row.wrong / row.attempts) * 1000) / 1000,
    }))
    .filter((w) => w.attempts >= MIN_ATTEMPTS && w.learners >= MIN_LEARNERS)
    .sort(
      (a, b) =>
        b.wrongRate - a.wrongRate ||
        b.attempts - a.attempts ||
        collator.compare(a.label, b.label) ||
        byText(a.targetId, b.targetId) ||
        byText(a.skill, b.skill),
    )
    .slice(0, MAX_WEAK_ROWS);
  return {
    days,
    generatedAt: new Date(now).toISOString(),
    summary: {
      activeLearners7d: active.size,
      sessions: sessions.size,
      accuracyBySkill: [...skills.entries()]
        .sort(([a], [b]) => byText(a, b))
        .map(([skill, s]) => ({ skill, ...s })),
    },
    weakest,
  };
}
