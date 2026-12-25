import { Injectable } from '@nestjs/common';
import type { AuthSession } from './generated/prisma/client';
import { Db } from './db';
import { Catalog } from './catalog';
import { codeVersion, itemFingerprint, scenarioFingerprint } from './progress-fingerprint';
import {
  activeRows,
  dueTargets,
  itemStatus,
  masteryCounts,
  masteryLevel,
  pickHaul,
  planCast,
  skillProgress,
} from './progress-derive';
import type { OverviewData, VersionOf } from './progress-derive';
import {
  DEFAULT_GOAL,
  GOAL_MARK,
  QUEST_LABELS,
  QUEST_POINTS,
  lastDays,
  levelOf,
  planQuests,
  questProgress,
  roundView,
  rowPoints,
} from './daily';
import type { LevelView, QuestCode } from './daily';
import { quizCount } from './quiz';
import { codeTargets } from './codes';
import { isPlayable, playableCasesWhere, playableWhere } from './quiz-media';
import { codeOf, itemOf } from './targets';
import { showsTrade } from './trade';
import { badges, dayKey, figures, recentSessions, streakDays } from './progress-achievements';
import type { LogRow } from './progress-achievements';
import { learnerMetrics } from './progress-manager';
import type { LearnerMetrics } from './progress-manager';
import { DAY, effectiveDueAt } from './progress-review';
import type { ReviewRow } from './progress-review';

/** Name kinds that make up an item's content fingerprint (same as the submit log). */
export const FINGERPRINT_KINDS = ['vi', 'en', 'ja', 'scientific'];
/** Safety bound on due rows tried when building one server-chosen review session. */
export const REVIEW_CANDIDATES = 100;
/** Progress rows are written only for account students. */
export const studentId = (actor: AuthSession) =>
  actor.role === 'student' && actor.userId ? actor.userId : null;

interface ProgressRecord {
  targetId: string;
  skill: string;
  stage: number;
  dueAt: Date;
  lastAttemptAt: Date;
  lastSessionId: string;
  contentVersion: string;
  selfRated: boolean;
}
const toRow = (p: ProgressRecord): ReviewRow => ({
  targetId: p.targetId,
  skill: p.skill,
  stage: p.stage,
  dueAt: p.dueAt.toISOString(),
  lastSessionId: p.lastSessionId,
  contentVersion: p.contentVersion,
  selfRated: p.selfRated,
  lastAttemptAt: p.lastAttemptAt.toISOString(),
});

export interface ProgressEntry {
  targetId: string;
  skill: string;
  stage: number;
  dueAt: string;
  level: 0 | 1 | 2 | 3 | 4;
}
interface GradedResult {
  targetId?: string;
  targetLabel?: string;
  skill?: string;
  correct?: boolean;
  skipped?: boolean;
  /** Timed image session ran out: graded wrong but logged like a skip (no review schedule). */
  timedOut?: boolean;
  items?: { targetId: string; label?: string; correct?: boolean }[];
}

/** Review rows a graded result touched: none when skipped or timed out, one per pair for matching. */
export function touchedTargets(result: GradedResult): { targetId: string; skill: string }[] {
  if (result.skipped || result.timedOut || !result.skill) return [];
  if (result.items)
    return result.items.map((i) => ({ targetId: i.targetId, skill: result.skill! }));
  return result.targetId ? [{ targetId: result.targetId, skill: result.skill }] : [];
}

/** Whole days until the row's effective due date, rounded up, never negative. */
export function nextReviewInDays(row: ReviewRow, now: number): number {
  return Math.max(0, Math.ceil((Date.parse(effectiveDueAt(row)) - now) / DAY));
}

export interface SessionSummary {
  total: number;
  caught: number;
  entries: {
    targetId: string;
    label: string;
    correct: boolean;
    skipped: boolean;
    nextReviewInDays: number | null;
  }[];
}
/**
 * Summary of a session from its graded results (null = unanswered, left out). A matching question
 * contributes one entry per pair. `caught` counts entries that are correct and not skipped.
 * `rows` are the student's active progress rows, or null for sessions without an account.
 */
export function summarize(
  results: unknown[],
  rows: ReviewRow[] | null,
  now: number,
): SessionSummary {
  const next = (targetId: string, skill: string | undefined, skipped: boolean) => {
    if (!rows || skipped) return null;
    const row = rows.find((r) => r.targetId === targetId && r.skill === skill);
    return row ? nextReviewInDays(row, now) : null;
  };
  const entries = results.flatMap((value) => {
    if (!value || typeof value !== 'object') return [];
    const r = value as GradedResult;
    const skipped = r.skipped === true;
    if (r.items && !skipped)
      return r.items.map((i) => ({
        targetId: i.targetId,
        label: i.label ?? '',
        correct: i.correct === true,
        skipped: false,
        nextReviewInDays: next(i.targetId, r.skill, false),
      }));
    const targetId = r.targetId ?? '';
    return [
      {
        targetId,
        label: r.targetLabel ?? '',
        correct: !skipped && r.correct === true,
        skipped,
        nextReviewInDays: next(targetId, r.skill, skipped || r.timedOut === true),
      },
    ];
  });
  return {
    total: entries.length,
    caught: entries.filter((e) => e.correct && !e.skipped).length,
    entries,
  };
}

@Injectable()
export class ProgressService {
  constructor(
    private db: Db,
    private catalog: Catalog,
  ) {}

  /**
   * Current content fingerprints of the actor's release: items by Item id, HS cases by scenario
   * id, HS codes by code target. `codes` are the code targets a round could ask, worked out
   * when first needed, as many requests need none.
   */
  private async versions(actor: AuthSession) {
    const release = await this.catalog.current(actor);
    const revisions = await this.db.revision.findMany({
      where: { releases: { some: { releaseId: release.id } } },
      include: { names: true },
    });
    const items = new Map<string, string>();
    for (const r of revisions)
      items.set(
        r.itemId,
        itemFingerprint(
          r.names
            .filter((n) => FINGERPRINT_KINDS.includes(n.kind))
            .map((n) => ({ kind: n.kind, label: n.label })),
        ),
      );
    const scenarios = await this.db.tradeScenario.findMany({
      where: {
        revisionId: { in: revisions.map((r) => r.id) },
        ...(!release.internal ? { status: 'approved' } : {}),
      },
    });
    const cases = new Map<string, string>();
    const scenarioRevision = new Map<string, string>();
    for (const s of scenarios) {
      cases.set(s.id, scenarioFingerprint(s.data as Parameters<typeof scenarioFingerprint>[0]));
      scenarioRevision.set(s.id, s.revisionId);
    }
    const byItem = new Map(revisions.map((r) => [r.itemId, r]));
    let askable: ReadonlySet<string> | undefined;
    const codes = () =>
      (askable ??= new Set(
        codeTargets(
          revisions.filter((r) => isPlayable(r.names) && showsTrade(r, release.internal)),
        ),
      ));
    const versionOf: VersionOf = (id) => {
      const code = codeOf(id);
      if (!code) return items.get(itemOf(id)) ?? cases.get(id);
      return codes().has(id) ? codeVersion(byItem.get(code.itemId)!, code.hs6) : undefined;
    };
    return { release, versionOf, scenarioRevision, codes };
  }

  /**
   * The student's ReviewProgress rows scoped to the current release (empty for non-students).
   * `forUser` reads another learner (manager views); the catalog scope still follows `actor`.
   */
  async active(actor: AuthSession, forUser?: string) {
    const { versionOf, ...current } = await this.versions(actor);
    const userId = forUser ?? studentId(actor);
    const all = userId
      ? (await this.db.reviewProgress.findMany({ where: { userId } })).map(toRow)
      : [];
    return { ...current, versionOf, all, rows: activeRows(all, versionOf) };
  }

  async context(
    actor: AuthSession,
    userId?: string,
  ): Promise<{
    overview: OverviewData;
    rows: ReviewRow[];
    versionOf: VersionOf;
    scenarioRevision: Map<string, string>;
    /** Code targets a round could ask. */
    codes: () => ReadonlySet<string>;
    releaseId: string;
    internal: boolean;
  }> {
    const o = await this.catalog.overview(actor);
    const { rows, versionOf, scenarioRevision, codes } = await this.active(actor, userId);
    return {
      overview: {
        items: o.items.map((i) => ({
          revisionId: i.revisionId,
          itemId: i.itemId,
          vi: i.vi,
          scientific: i.scientific,
          taxonomicGroup: i.taxonomicGroup,
          imageId: i.imageId,
        })),
        learnable: o.learnable,
        hsCases: o.hsCases,
      },
      rows,
      versionOf,
      scenarioRevision,
      codes,
      releaseId: o.releaseId,
      internal: o.internal,
    };
  }

  /** Targets due by effective due date, earliest first, at most `limit`. */
  async dueForReview(
    actor: AuthSession,
    limit: number,
    now = Date.now(),
  ): Promise<{ targetId: string; skill: string }[]> {
    if (!studentId(actor)) return [];
    const { rows } = await this.active(actor);
    return dueTargets(rows, now, limit);
  }

  /**
   * Item ids in the order a student should study them: due ones, earliest first, then those not
   * learned yet. Empty for non-students.
   */
  async studyOrder(actor: AuthSession, now = Date.now()): Promise<string[]> {
    if (!studentId(actor)) return [];
    const { overview, rows } = await this.context(actor);
    return pickHaul(overview, rows, now, overview.items.length).map((i) => i.itemId);
  }

  /**
   * Bonus quests for the Vietnam day of `now`, from what is due and what the current release can
   * play at this moment. Reads the whole deck, so an answer calls it only on an unplanned day.
   */
  async questPlan(actor: AuthSession, now: number): Promise<QuestCode[]> {
    const { release, rows } = await this.active(actor);
    const playable = await this.db.revision.findMany({
      where: playableWhere(release.id),
      include: { names: true, media: { include: { asset: true } } },
    });
    const hsCases = await this.db.tradeScenario.count({
      where: playableCasesWhere(
        playable.map((r) => r.id),
        release.internal,
      ),
    });
    return planQuests(dayKey(new Date(now).toISOString()), {
      due: dueTargets(rows, now, rows.length).length,
      hsCases,
      quizQuestions: quizCount(playable, playable, 'mix', release.internal),
    });
  }

  /** Progress of the rows a graded result touched, read after the write (students only). */
  async afterSubmit(actor: AuthSession, result: unknown): Promise<ProgressEntry[]> {
    const touched = touchedTargets((result ?? {}) as GradedResult);
    if (!touched.length || !studentId(actor)) return [];
    const { rows } = await this.active(actor);
    return touched.flatMap((t) => {
      const row = rows.find((r) => r.targetId === t.targetId && r.skill === t.skill);
      if (!row) return [];
      return [
        {
          targetId: row.targetId,
          skill: row.skill,
          stage: row.stage,
          dueAt: effectiveDueAt(row),
          level: masteryLevel(rows, itemOf(row.targetId)),
        },
      ];
    });
  }

  /** Active rows for a session summary; null for sessions without a student account. */
  async summaryRows(actor: AuthSession): Promise<ReviewRow[] | null> {
    if (!studentId(actor)) return null;
    return (await this.active(actor)).rows;
  }

  /**
   * Most recent unexpired game session of this login that still has an unanswered question.
   * Scoped to the session (`actorId`), since only the owning login can resume it.
   */
  private async resumable(
    actor: AuthSession,
    now: number,
    releaseId: string,
  ): Promise<string | null> {
    const s = await this.db.gameSession.findFirst({
      where: {
        actorId: actor.id,
        releaseId,
        expiresAt: { gt: new Date(now) },
        questions: { some: { attempt: { is: null } } },
        ...(!actor.internal ? { release: { internal: false } } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return s?.id ?? null;
  }

  /** `due` counts active rows whose effective due date is at or before now. */
  async home(actor: AuthSession, now = Date.now()) {
    const c = await this.context(actor);
    return {
      releaseId: c.releaseId,
      internal: c.internal,
      learnable: c.overview.learnable,
      haul: pickHaul(c.overview, c.rows, now),
      cast: planCast(c.overview, c.rows, now),
      due: c.rows.filter((r) => Date.parse(effectiveDueAt(r)) <= now).length,
      skills: skillProgress(c.overview, c.rows, c.codes()),
      activeSessionId: await this.resumable(actor, now, c.releaseId),
    };
  }

  /**
   * Active rows split into due (effective due <= now) and scheduled, each earliest first. The label
   * of a HS code tells the code only to a manager reading another learner (`userId`): the learner
   * is about to be asked for it.
   */
  async review(
    actor: AuthSession,
    now = Date.now(),
    userId?: string,
  ): Promise<{
    due: ReviewEntry[];
    scheduled: ReviewEntry[];
  }> {
    const c = await this.context(actor, userId);
    const byItem = new Map(c.overview.items.map((i) => [i.itemId, i]));
    const byRevision = new Map(c.overview.items.map((i) => [i.revisionId, i]));
    const entries = c.rows
      .map((r): ReviewEntry => {
        const code = codeOf(r.targetId);
        const hs = r.skill === 'hs' && !code;
        const item = hs
          ? byRevision.get(c.scenarioRevision.get(r.targetId) ?? '')
          : byItem.get(itemOf(r.targetId));
        const name = item?.vi ?? (hs ? 'Hồ sơ HS' : 'Mục học');
        return {
          targetId: r.targetId,
          itemId: hs ? null : itemOf(r.targetId),
          label: code ? `${name} · ${userId ? code.hs6 : 'mã HS'}` : name,
          skill: r.skill,
          stage: r.stage,
          dueAt: effectiveDueAt(r),
        };
      })
      .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt));
    return {
      due: entries.filter((e) => Date.parse(e.dueAt) <= now),
      scheduled: entries.filter((e) => Date.parse(e.dueAt) > now),
    };
  }

  /** The student's whole attempt log, oldest first. */
  private async log(actor: AuthSession, forUser?: string): Promise<LogRow[]> {
    const userId = forUser ?? studentId(actor);
    if (!userId) return [];
    const rows = await this.db.learningAttempt.findMany({
      where: { userId },
      orderBy: { at: 'asc' },
    });
    return rows.map((r) => ({
      sessionId: r.sessionId,
      targetId: r.targetId,
      skill: r.skill,
      mode: r.mode,
      isReview: r.isReview,
      attemptNumber: r.attemptNumber,
      correct: r.correct,
      skipped: r.skipped,
      selfRated: r.selfRated,
      label: r.label,
      at: r.at.toISOString(),
    }));
  }

  /**
   * Manager table figures for many learners in a fixed number of queries: one ReviewProgress read,
   * one non-skipped attempt read (thin projection), plus the catalog scope, all `userId IN (...)`.
   * Rows are scoped to the actor's current release and computed per learner in memory (no stored
   * aggregates). Read-only, so no transaction.
   */
  async learnerMetricsBatch(
    actor: AuthSession,
    userIds: string[],
    now = Date.now(),
  ): Promise<Map<string, LearnerMetrics>> {
    const out = new Map<string, LearnerMetrics>();
    if (!userIds.length) return out;
    const o = await this.catalog.overview(actor);
    const { versionOf } = await this.versions(actor);
    const overview: OverviewData = {
      items: o.items.map((i) => ({
        revisionId: i.revisionId,
        itemId: i.itemId,
        vi: i.vi,
        scientific: i.scientific,
        taxonomicGroup: i.taxonomicGroup,
        imageId: i.imageId,
      })),
      learnable: o.learnable,
      hsCases: o.hsCases,
    };
    const [progress, attempts] = await Promise.all([
      this.db.reviewProgress.findMany({ where: { userId: { in: userIds } } }),
      this.db.learningAttempt.findMany({
        where: { userId: { in: userIds }, skipped: false },
        select: { userId: true, sessionId: true, skipped: true, at: true },
      }),
    ]);
    const rowsBy = new Map<string, ReviewRow[]>();
    for (const p of progress) {
      const list = rowsBy.get(p.userId) ?? [];
      list.push(toRow(p));
      rowsBy.set(p.userId, list);
    }
    const logBy = new Map<string, { sessionId: string; skipped: boolean; at: string }[]>();
    for (const a of attempts) {
      const list = logBy.get(a.userId) ?? [];
      list.push({ sessionId: a.sessionId, skipped: a.skipped, at: a.at.toISOString() });
      logBy.set(a.userId, list);
    }
    for (const id of userIds)
      out.set(
        id,
        learnerMetrics(
          overview,
          activeRows(rowsBy.get(id) ?? [], versionOf),
          logBy.get(id) ?? [],
          now,
        ),
      );
    return out;
  }

  async progress(actor: AuthSession, now = Date.now(), userId?: string) {
    const c = await this.context(actor, userId);
    const log = await this.log(actor, userId);
    const mastery = masteryCounts(c.overview, c.rows);
    const streak = streakDays(log, now);
    return {
      skills: skillProgress(c.overview, c.rows, c.codes()),
      mastery,
      sessions: recentSessions(log, 5),
      achievements: {
        streak,
        badges: badges({
          ...speciesSeen(log),
          lastAt: lastAnsweredAt(log),
          solid: solidSpecies(c.overview, c.rows),
          reviewSessions: new Set(log.filter((r) => r.isReview).map((r) => r.sessionId)).size,
          streak: streak.longest,
        }),
      },
      figures: figures(log),
    };
  }

  /**
   * Goal, points, level, last seven days and quests; with `sessionId`, also what that round gave.
   * Writes nothing: a day without stored quests shows the plan its first answer would store now.
   */
  async daily(actor: AuthSession, sessionId?: string, now = Date.now()): Promise<Daily> {
    const userId = studentId(actor)!;
    const [user, log, stored] = await Promise.all([
      this.db.user.findUnique({ where: { id: userId }, select: { dailyGoal: true } }),
      this.db.learningAttempt.findMany({
        where: { userId },
        select: {
          sessionId: true,
          questionId: true,
          targetId: true,
          mode: true,
          skill: true,
          isReview: true,
          attemptNumber: true,
          correct: true,
          skipped: true,
          selfRated: true,
          speedPoints: true,
          at: true,
        },
        orderBy: { at: 'asc' },
      }),
      this.db.dailyMark.findMany({
        where: { userId },
        select: { day: true, code: true, doneAt: true, sessionId: true, points: true },
      }),
    ]);
    const goal = user?.dailyGoal ?? DEFAULT_GOAL;
    const rows = log.map((r) => ({ ...r, at: r.at.toISOString() }));
    const marks = stored.map((m) => ({ ...m, doneAt: m.doneAt?.toISOString() ?? null }));
    const points =
      rows.reduce((sum, r) => sum + rowPoints(r), 0) +
      marks.reduce((sum, m) => sum + (m.doneAt ? m.points : 0), 0);
    const today = dayKey(new Date(now).toISOString());
    const days = lastDays(rows, now);

    const kept = new Map(
      marks.filter((m) => m.day === today && m.code !== GOAL_MARK).map((m) => [m.code, m]),
    );
    const plan = kept.size ? [...kept.keys()] : await this.provisionalPlan(actor, now);
    const todayRows = rows.filter((r) => dayKey(r.at) === today);
    // Label order, not plan order: the table keeps none, and the list must not move once stored.
    const quests = (Object.keys(QUEST_LABELS) as QuestCode[])
      .filter((code) => plan.includes(code))
      .map((code) => {
        const mark = kept.get(code);
        const completed = !!mark?.doneAt;
        const { done, target } = questProgress(code, todayRows);
        return {
          code,
          label: QUEST_LABELS[code],
          done: completed ? target : done,
          target,
          points: completed ? mark!.points : QUEST_POINTS,
          completed,
        };
      });

    const view: Daily = {
      goal,
      answeredToday: days.at(-1)!.answered,
      points,
      level: levelOf(points),
      days,
      quests,
    };
    if (sessionId === undefined) return view;
    const round = roundView(sessionId, rows, marks);
    return {
      ...view,
      round: round && {
        ...round,
        quests: round.quests.map((q) => ({ ...q, label: QUEST_LABELS[q.code] })),
        isToday: round.day === today,
        goalIsToday: round.goalDay === today,
        answered: rows.filter((r) => !r.skipped && dayKey(r.at) === round.day).length,
        goal,
      },
    };
  }

  /** The quest plan as of now, or none when it cannot be computed. */
  private async provisionalPlan(actor: AuthSession, now: number): Promise<string[]> {
    try {
      return await this.questPlan(actor, now);
    } catch (e) {
      console.warn(
        `Quest plan failed (${e instanceof Error ? e.name : 'unknown error'}); shown without quests.`,
      );
      return [];
    }
  }

  /** Status and mastery level of every item in the current catalog. */
  async mastery(
    actor: AuthSession,
    now = Date.now(),
    userId?: string,
  ): Promise<Record<string, { status: 'new' | 'due' | 'learning'; level: 0 | 1 | 2 | 3 | 4 }>> {
    const c = await this.context(actor, userId);
    return Object.fromEntries(
      c.overview.items.map((i) => [
        i.itemId,
        { status: itemStatus(i.itemId, c.rows, now), level: masteryLevel(c.rows, i.itemId) },
      ]),
    );
  }
}

export interface Daily {
  goal: number;
  answeredToday: number;
  /** Lifetime total, quests included. */
  points: number;
  level: LevelView;
  /** Seven Vietnam days, oldest first, the last being today. */
  days: { day: string; answered: number }[];
  quests: {
    code: string;
    label: string;
    done: number;
    target: number;
    points: number;
    completed: boolean;
  }[];
  /** Only when a session was asked for; null when it has no rows of this student. */
  round?: {
    points: number;
    goalReached: boolean;
    goalDay: string | null;
    goalIsToday: boolean;
    quests: { code: string; label: string; points: number }[];
    levelUp: string | null;
    day: string;
    isToday: boolean;
    answered: number;
    goal: number;
  } | null;
}

export interface ReviewEntry {
  targetId: string;
  /** Catalog item of the target; null for HS cases. */
  itemId: string | null;
  label: string;
  skill: string;
  stage: number;
  /** Effective due date (ISO). */
  dueAt: string;
}

/**
 * Distinct species answered (not skipped; HS cases and codes excluded, as they ask no name) and,
 * for badge dating, one instant per species: when it was first answered.
 */
export function speciesSeen(log: LogRow[]): { species: number; at: string[] } {
  const first = new Map<string, string>();
  for (const r of log) {
    if (r.skipped || r.skill === 'hs') continue;
    const id = itemOf(r.targetId);
    const seen = first.get(id);
    if (!seen || Date.parse(r.at) < Date.parse(seen)) first.set(id, r.at);
  }
  return { species: first.size, at: [...first.values()] };
}

/** Latest instant of a non-skipped log row (any skill, HS included); undefined when none. */
export function lastAnsweredAt(log: LogRow[]): string | undefined {
  let last: string | undefined;
  for (const r of log) {
    if (r.skipped) continue;
    if (!last || Date.parse(r.at) > Date.parse(last)) last = r.at;
  }
  return last;
}

/**
 * Catalog items remembered for a week or more: some active row at SRS stage >= 2 (7-day interval),
 * i.e. masteryLevel >= 3. Feeds the `solid50` badge ("50 loài lên mốc 7 ngày").
 */
export function solidSpecies(o: OverviewData, rows: ReviewRow[]): number {
  return o.items.filter((i) => masteryLevel(rows, i.itemId) >= 3).length;
}
