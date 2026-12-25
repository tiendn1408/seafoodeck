/** Pure rules for points, levels, the daily goal and bonus quests over the learning attempt log. */
import { DAY_MS, dayKey } from './progress-achievements';
import { codeOf } from './targets';

export const GOALS = [10, 20, 30] as const;
export const DEFAULT_GOAL = 10;
export const QUEST_POINTS = 30;
/** DailyMark code of the goal; every other code is a quest. */
export const GOAL_MARK = 'goal';

export type QuestCode = 'review5' | 'correct15' | 'twoGames' | 'goodRound' | 'hs3';

export const QUEST_LABELS: Record<QuestCode, string> = {
  review5: 'Ôn tập 5 câu',
  correct15: 'Trả lời đúng 15 câu',
  twoGames: 'Chơi 2 kiểu bài khác nhau',
  goodRound: 'Đúng 8 câu trong một lượt',
  hs3: 'Làm 3 hồ sơ HS',
};

const TARGETS: Record<QuestCode, number> = {
  review5: 5,
  correct15: 15,
  twoGames: 2,
  goodRound: 8,
  hs3: 3,
};

export interface DailyRow {
  sessionId: string;
  questionId: string;
  targetId: string;
  mode: string;
  /** 'hs' for HS cases and for HS codes by product form, in rounds and in reviews. */
  skill: string;
  isReview: boolean;
  attemptNumber: number;
  correct: boolean;
  skipped: boolean;
  selfRated: boolean;
  speedPoints: number;
  at: string;
}

export interface MarkRow {
  day: string;
  code: string;
  doneAt: string | null;
  sessionId: string | null;
  points: number;
}

/** Points of one logged row: skipped 0, self-rated 5, correct 10 + speed, wrong 0. */
export function rowPoints(
  r: Pick<DailyRow, 'correct' | 'skipped' | 'selfRated' | 'speedPoints'>,
): number {
  if (r.skipped) return 0;
  if (r.selfRated) return 5;
  return r.correct ? 10 + r.speedPoints : 0;
}

const LEVELS = [
  { name: 'Tập sự', from: 0 },
  { name: 'Thuyền viên', from: 500 },
  { name: 'Thủy thủ trưởng', from: 2000 },
  { name: 'Thuyền phó', from: 6000 },
  { name: 'Thuyền trưởng', from: 15000 },
];

export interface LevelView {
  name: string;
  from: number;
  next: { name: string; from: number } | null;
}

export function levelOf(points: number): LevelView {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1]!.from) i++;
  const next = LEVELS[i + 1];
  return {
    name: LEVELS[i]!.name,
    from: LEVELS[i]!.from,
    next: next ? { name: next.name, from: next.from } : null,
  };
}

const dayNumber = (key: string) => Math.floor(Date.parse(key + 'T00:00:00Z') / DAY_MS);

/** Three quests at most: slot 1 by due items, slots 2-3 rotate by day over what the deck supports. */
export function planQuests(
  day: string,
  has: { due: number; hsCases: number; quizQuestions: number },
): QuestCode[] {
  const plan: QuestCode[] = [has.due >= 5 ? 'review5' : 'correct15'];
  const pool = (['twoGames', 'goodRound', 'hs3'] as const).filter(
    (c) =>
      !(c === 'hs3' && has.hsCases < 3) &&
      !(c === 'goodRound' && has.quizQuestions < TARGETS.goodRound),
  );
  const start = ((dayNumber(day) % pool.length) + pool.length) % pool.length;
  for (let k = 0; k < Math.min(2, pool.length); k++) plan.push(pool[(start + k) % pool.length]!);
  return plan;
}

/** Progress of a quest over the rows of one day; `done` is capped at the target. */
export function questProgress(
  code: QuestCode,
  today: DailyRow[],
): { done: number; target: number } {
  const target = TARGETS[code];
  const rows = today.filter((r) => !r.skipped);
  let done = 0;
  if (code === 'review5') {
    // Per logged row: every pair of a match is one item reviewed.
    done = rows.filter((r) => r.isReview && r.attemptNumber === 1).length;
  } else if (code === 'correct15') {
    done = rows.filter((r) => r.correct && !r.selfRated).length;
  } else if (code === 'twoGames') {
    const perMode = new Map<string, number>();
    for (const r of rows) if (!r.isReview) perMode.set(r.mode, (perMode.get(r.mode) ?? 0) + 1);
    done = [...perMode.values()].filter((n) => n >= 3).length;
  } else if (code === 'goodRound') {
    const perSession = new Map<string, number>();
    for (const r of rows.filter((x) => x.correct && !x.selfRated))
      perSession.set(r.sessionId, (perSession.get(r.sessionId) ?? 0) + 1);
    done = Math.max(0, ...perSession.values());
  } else {
    const cases = rows.filter((r) => r.skill === 'hs' && !codeOf(r.targetId));
    done = new Set(cases.map((r) => r.questionId)).size;
  }
  return { done: Math.min(done, target), target };
}

const isQuestMark = (m: MarkRow) => m.code !== GOAL_MARK && m.doneAt !== null;

/** What one session gave, and the level it crossed; null when the session has no rows. */
export function roundView(
  sessionId: string,
  rows: DailyRow[],
  marks: MarkRow[],
): {
  points: number;
  goalReached: boolean;
  /** Day of that goal, the latest when the round reached two; not always `day`. */
  goalDay: string | null;
  quests: { code: QuestCode; points: number }[];
  levelUp: string | null;
  day: string;
} | null {
  const own = rows.filter((r) => r.sessionId === sessionId);
  if (!own.length) return null;
  const t = (iso: string) => Date.parse(iso);
  const last = Math.max(...own.map((r) => t(r.at)));
  const lastRow = own.filter((r) => t(r.at) === last).at(-1)!;
  const counted = own.filter((r) => !r.skipped);
  const dayRow = counted.length ? counted.reduce((a, b) => (t(b.at) >= t(a.at) ? b : a)) : lastRow;

  const ownMarks = marks.filter((m) => m.sessionId === sessionId && isQuestMark(m));

  // Points of every round in time order (an answer before the quest it completes): the round whose
  // answer or quest crosses a threshold gets the level, also when rounds interleave.
  const events = [
    ...rows.map((r) => ({ at: t(r.at), sessionId: r.sessionId, points: rowPoints(r) })),
    ...marks.filter(isQuestMark).map((m) => ({
      at: t(m.doneAt!),
      sessionId: m.sessionId,
      points: m.points,
    })),
  ].sort((a, b) => a.at - b.at);
  let total = 0;
  let levelUp: string | null = null;
  for (const e of events) {
    const was = levelOf(total).name;
    const now = levelOf((total += e.points)).name;
    if (now !== was && e.sessionId === sessionId) levelUp = now;
  }

  const goalDays = marks
    .filter((m) => m.code === GOAL_MARK && m.doneAt !== null && m.sessionId === sessionId)
    .map((m) => m.day)
    .sort();

  return {
    points: own.reduce((s, r) => s + rowPoints(r), 0),
    goalReached: goalDays.length > 0,
    goalDay: goalDays.at(-1) ?? null,
    quests: ownMarks.map((m) => ({ code: m.code as QuestCode, points: m.points })),
    levelUp,
    day: dayKey(dayRow.at),
  };
}

/** Answered (non-skipped) rows per Vietnam day, oldest first, the last entry being today. */
export function lastDays(
  rows: DailyRow[],
  now: number,
  n = 7,
): { day: string; answered: number }[] {
  const today = dayNumber(dayKey(new Date(now).toISOString()));
  const counts = new Map<string, number>();
  for (const r of rows)
    if (!r.skipped && isFinite(Date.parse(r.at)))
      counts.set(dayKey(r.at), (counts.get(dayKey(r.at)) ?? 0) + 1);
  return Array.from({ length: n }, (_, i) => {
    const day = new Date((today - (n - 1 - i)) * DAY_MS).toISOString().slice(0, 10);
    return { day, answered: counts.get(day) ?? 0 };
  });
}
