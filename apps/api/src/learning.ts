import {
  BadRequestException,
  ConflictException,
  GoneException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { AuthSession, Prisma } from './generated/prisma/client';
import { randomUUID } from 'node:crypto';
import { Db } from './db';
import { Catalog, Kind } from './catalog';
import { Media } from './media';
import type { VoiceKind } from './contract';
import { hash } from './security';
import { itemFingerprint, scenarioFingerprint } from './progress-fingerprint';
import {
  buildLogRows,
  recordAttempt,
  serializeByKey,
  updateDailyMarks,
  withSerializableRetry,
} from './progress-record';
import type { SubmitContext } from './progress-record';
import {
  FINGERPRINT_KINDS,
  REVIEW_CANDIDATES,
  ProgressService,
  studentId,
  summarize,
} from './progress.service';
import { dayKey } from './progress-achievements';
import { GOAL_MARK, type QuestCode } from './daily';
import { validateSteps, type HsStep } from './hs';
import { imageQuizChoices, playableCasesWhere, playableWhere } from './quiz-media';
import { buildLookalikeIndex, lookalikeChoices, lookalikeSiblingGroups } from './lookalike';
import {
  budgetFor,
  clockOf,
  questionClock,
  quickPoints,
  QUICK_LIMIT_MS,
  verdict,
  type Clock,
} from './session-clock';
import { afterAnswer, clipUserAgent } from './session-log';
import { shuffled } from './shuffle';
import { distinctNames } from './distinct';
import {
  allSolved,
  applyPick,
  BOARD_SPECIES,
  boardQuestion,
  boardView,
  firstPicks,
  LEGS,
  retryBoard,
  seatDue,
  type BoardSpecies,
  type BoardView,
  type PrivateBoard,
  type ReviewBoard,
} from './match-board';
export { distinctNames, shuffled };
type Option = { id: string; label: string };
/** A guide step in a question's private JSON; `picked` is the learner's first, final pick. */
export interface PrivateStep {
  prompt: string;
  options: Option[];
  correct: string;
  trap?: string;
  picked?: string;
}
/** A guide step as the session view sends it: answers only once the step is committed. */
export interface ViewStep {
  prompt: string;
  options: Option[];
  picked?: string;
  correct?: boolean;
  correctOption?: string;
  trap?: string;
}
export interface StepResult {
  step: number;
  picked: string;
  correct: boolean;
  correctOption: string;
  trap?: string;
  allCommitted: boolean;
}
export interface PairResult {
  left: string;
  right: string;
  correct: boolean;
  board: BoardView;
  allSolved: boolean;
}
export interface PrivateQuestion {
  type: string;
  targetId: string;
  skill: string;
  front?: string;
  prompt: string;
  options?: Option[];
  left?: Option[];
  right?: Option[];
  correct?: string;
  pairs?: Record<string, string>;
  targets?: Record<string, string>;
  reveal?: unknown;
  explanation: string;
  source?: string;
  assetId?: string;
  voice?: { kind: VoiceKind; text: string };
  followUps?: Option[];
  correctFollowUp?: string;
  followUpRequiredFor?: string;
  catalog?: string;
  steps?: PrivateStep[];
  /** A match question graded pair by pair; absent on a match answered with all pairs at once. */
  board?: PrivateBoard;
  /** A learner's own quick round: per-question limit (null = untimed). Absent in review. */
  quick?: { limitMs: number | null };
  /** Secondary names by option id; shown only once the question has a graded result. */
  optionNames?: Record<string, { vi?: string; en?: string; ja?: string }>;
}
export function pickPool(ids: string[], focusId: string | undefined, size = 100): string[] {
  const focus = focusId && ids.includes(focusId) ? focusId : undefined;
  const rest = shuffled(ids.filter((id) => id !== focus));
  return (focus ? [focus, ...rest] : rest).slice(0, size);
}
export function orderPoolIds(
  allIds: string[],
  mediaIds: string[],
  focusId: string | undefined,
  size = 100,
): string[] {
  const all = new Set(allIds);
  const focus = focusId && all.has(focusId) ? focusId : undefined;
  const media = shuffled(mediaIds.filter((id) => all.has(id) && id !== focus));
  const mediaSet = new Set(media);
  const rest = shuffled(allIds.filter((id) => id !== focus && !mediaSet.has(id)));
  return [...(focus ? [focus] : []), ...media, ...rest].slice(0, size);
}
interface AssetLike {
  role: string;
  nameKind?: string | null;
  aiGenerated?: boolean;
  revokedAt?: Date | null;
  status: string;
}
const assetUsable = (a: AssetLike, internal: boolean) =>
  !a.revokedAt && (internal || a.status === 'approved');
export function usableAudio(a: AssetLike, kind: string, internal: boolean): boolean {
  return a.role === 'pronunciation' && a.nameKind === kind && assetUsable(a, internal);
}
export function selectHsCases<
  T extends { id: string; revisionId: string; tariffId: string | null; data: unknown },
>(rows: T[], focusId?: string): T[] {
  if (focusId) {
    const focus = rows.find((row) => row.id === focusId);
    if (!focus) throw new BadRequestException('Hồ sơ HS không còn trong bộ hiện hành.');
    return [focus, ...rows.filter((row) => row.id !== focusId)].slice(0, 3);
  }
  const kind = (row: T) => (row.data as { kind?: string })?.kind;
  const missing = rows.find((row) => kind(row) === 'insufficient');
  const codes = rows.filter((row) => kind(row) === 'code' && row.tariffId);
  for (const first of codes) {
    const second = codes.find(
      (row) =>
        row.id !== first.id &&
        row.revisionId === first.revisionId &&
        row.tariffId !== first.tariffId,
    );
    if (second && missing) return [first, second, missing];
  }
  return rows.slice(0, 3);
}
/** Session copy of a case's guide steps: options shuffled, random ids, nothing picked yet. */
export function buildPrivateSteps(steps: HsStep[]): PrivateStep[] {
  return steps.map((step) => {
    const opts = shuffled(step.options.map((o) => ({ ...o, id: randomUUID() })));
    return {
      prompt: step.prompt,
      options: opts.map((o) => ({ id: o.id, label: o.label })),
      correct: opts.find((o) => o.correct)!.id,
      // A blank (whitespace-only) trap counts as no trap.
      ...(step.trap?.trim() ? { trap: step.trap } : {}),
    };
  });
}
const stepFeedback = (s: PrivateStep) => ({
  picked: s.picked!,
  correct: s.picked === s.correct,
  correctOption: s.correct,
  ...(s.trap ? { trap: s.trap } : {}),
});
/**
 * Committed steps with their feedback, then the first uncommitted step without answers; later
 * steps are not sent. Once the case has an attempt every step is sent (a step left uncommitted by
 * a skip still carries no answer, like a skipped question).
 */
export function viewSteps(steps: PrivateStep[], attempted: boolean): ViewStep[] {
  const out: ViewStep[] = [];
  for (const s of steps) {
    if (s.picked) out.push({ prompt: s.prompt, options: s.options, ...stepFeedback(s) });
    else {
      out.push({ prompt: s.prompt, options: s.options });
      if (!attempted) break;
    }
  }
  return out;
}
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
/** Rounds hold up to ROUND_MAX questions/pairs when data allows, never fewer than ROUND_MIN. */
export const ROUND_MAX = 5;
export const ROUND_MIN = 3;
/** A learner's own image, lookalike or listening round: up to 10 questions of 4 options. */
export const QUICK_ROUND_MAX = 10;
export const OPTION_COUNT = 4;
const QUICK_MODES = ['image', 'lookalike', 'listening'];
/** When a stored attempt was answered (server clock), or null while the question is open. */
const answeredAt = (attempt: { result: unknown; createdAt?: Date } | null): Date | null => {
  if (!attempt) return null;
  const at = (attempt.result as { at?: string } | null)?.at;
  return at ? new Date(at) : (attempt.createdAt ?? null);
};
/** A timed quick question's own clock (stopped once answered); undefined for any other question. */
const quickClock = (
  row: {
    private?: unknown;
    shownAt: Date | null;
    attempt: { result: unknown; createdAt?: Date } | null;
  },
  now: number,
): Clock | undefined => {
  const limitMs = (row.private as PrivateQuestion | undefined)?.quick?.limitMs;
  if (limitMs == null) return undefined;
  return questionClock(limitMs, row.shownAt, answeredAt(row.attempt)?.getTime() ?? now);
};
/** The combined `full` lesson keeps 3 match pairs. */
const FULL_MATCH_PAIRS = 3;

const TIMEOUT_EXPLANATION = 'Hết giờ, tính là chưa chính xác.';
export function grade(q: PrivateQuestion, answer: Record<string, unknown>) {
  // A skip after a wrong pick would keep that pick out of the log.
  if (q.board && answer.skip === true)
    throw new BadRequestException('Bảng ghép từng cặp không bỏ qua được.');
  if (answer.skip === true)
    return { answered: false, skipped: true, correct: false, selfRated: false };
  if (answer.timeout === true) {
    // The clock ran out: graded wrong whatever else the payload carries. Besides image questions
    // only quick rounds (listening included) have one.
    if (q.type !== 'image' && !q.quick)
      throw new BadRequestException('Chỉ câu đoán hình có thể hết giờ.');
    return { answered: true, skipped: false, correct: false, selfRated: false };
  }
  if (answer.board === true && !q.board)
    throw new BadRequestException('Câu này không ghép từng cặp.');
  if (q.board) {
    // A page cached from before the boards shows the old screen and sends all pairs at once.
    if (answer.pairs !== undefined)
      throw new BadRequestException('Trang này là bản cũ. Tải lại trang để chơi tiếp.');
    if (answer.board !== true) throw new BadRequestException('Bảng này ghép từng cặp.');
    if (!allSolved(q.pairs!, q.board.picks)) throw new BadRequestException('Cần ghép đủ các cặp.');
    const correct = [...firstPicks(q.board.picks).values()].every(Boolean);
    return { answered: true, skipped: false, correct, selfRated: false };
  }
  if (q.type === 'flashcard') {
    if (!['known', 'again'].includes(String(answer.rating)))
      throw new BadRequestException('Cần tự đánh giá thẻ.');
    return { answered: true, skipped: false, correct: answer.rating === 'known', selfRated: true };
  }
  let stepsRight = true;
  if (q.steps?.length) {
    if (q.steps.some((s) => !s.picked)) throw new BadRequestException('Cần nộp xong các bước dẫn.');
    stepsRight = q.steps.every((s) => s.picked === s.correct);
  }
  let correct: boolean;
  if (q.type === 'match') {
    const pairs = answer.pairs;
    if (
      !pairs ||
      typeof pairs !== 'object' ||
      Array.isArray(pairs) ||
      Object.keys(pairs).length !== Object.keys(q.pairs!).length ||
      Object.values(pairs).some((v) => typeof v !== 'string') ||
      new Set(Object.values(pairs)).size !== Object.keys(pairs).length
    )
      throw new BadRequestException('Cần ghép đủ các cặp khác nhau.');
    correct = Object.entries(q.pairs!).every(
      ([l, r]) => (pairs as Record<string, string>)[l] === r,
    );
  } else {
    if (!q.options?.some((o) => o.id === answer.optionId))
      throw new BadRequestException('Lựa chọn không thuộc câu hỏi.');
    if (
      q.correctFollowUp &&
      answer.optionId === q.correct &&
      !q.followUps?.some((o) => o.id === answer.followUpId)
    )
      throw new BadRequestException('Cần chọn dữ kiện phải hỏi thêm.');
    if (
      q.followUpRequiredFor === answer.optionId &&
      !q.followUps?.some((o) => o.id === answer.followUpId)
    )
      throw new BadRequestException('Chọn dữ kiện cần hỏi khi trả lời chưa đủ thông tin.');
    correct =
      answer.optionId === q.correct &&
      (!q.correctFollowUp || answer.followUpId === q.correctFollowUp);
  }
  return { answered: true, skipped: false, correct: correct && stepsRight, selfRated: false };
}
/**
 * Content fingerprints for logged targets: HS targets are TradeScenario ids; every other target
 * is an Item id (listening targets carry a `/listening/<kind>` suffix), fingerprinted from the
 * names of that item's revision in the session's release. Unresolvable targets are absent.
 */
async function contentVersions(
  tx: Prisma.TransactionClient,
  releaseId: string,
  hs: boolean,
  targetIds: string[],
): Promise<Map<string, string>> {
  const versions = new Map<string, string>();
  if (hs) {
    const cases = await tx.tradeScenario.findMany({ where: { id: { in: targetIds } } });
    for (const c of cases)
      versions.set(c.id, scenarioFingerprint(c.data as Parameters<typeof scenarioFingerprint>[0]));
    return versions;
  }
  const itemOf = (id: string) => id.split('/listening/')[0];
  const revisions = await tx.revision.findMany({
    where: {
      itemId: { in: [...new Set(targetIds.map(itemOf))] },
      releases: { some: { releaseId } },
    },
    include: { names: true },
  });
  for (const id of targetIds) {
    const revision = revisions.find((r) => r.itemId === itemOf(id));
    if (!revision) continue;
    const names = revision.names.filter((n) => FINGERPRINT_KINDS.includes(n.kind));
    versions.set(id, itemFingerprint(names.map((n) => ({ kind: n.kind, label: n.label }))));
  }
  return versions;
}
/** Pairs of a graded match with their result; a board counts the first pick, in left order. */
function matchItems(q: PrivateQuestion, answer: Record<string, unknown>) {
  if (q.board) {
    const first = firstPicks(q.board.picks);
    return q.left!.map((l) => ({
      targetId: q.targets![l.id],
      label: l.label,
      correct: first.get(l.id) === true,
    }));
  }
  return Object.entries(q.pairs!).map(([left, right]) => ({
    targetId: q.targets![left],
    label: q.left?.find((o) => o.id === left)?.label,
    correct: (answer.pairs as Record<string, string>)[left] === right,
  }));
}
const boardSpecies = (r: {
  itemId: string;
  names: { kind: string; label: string }[];
}): BoardSpecies => {
  const label = (kind: string) => r.names.find((n) => n.kind === kind)!.label;
  return {
    itemId: r.itemId,
    leftId: randomUUID(),
    vi: label('vi'),
    names: { en: label('en'), ja: label('ja'), scientific: label('scientific') },
  };
};
/** Counts a newly stored attempt in the session's log; sessions started before the log have none. */
async function logAnswer(
  tx: Prisma.TransactionClient,
  sessionId: string,
  answer: { timedOut: boolean; at: Date; quick: boolean },
) {
  const log = await tx.sessionLog.findUnique({ where: { id: sessionId } });
  if (!log) return;
  await tx.sessionLog.update({ where: { id: sessionId }, data: afterAnswer(log, answer) });
}
@Injectable()
export class Learning {
  constructor(
    private db: Db,
    private catalog: Catalog,
    private media: Media,
    private progress: ProgressService,
  ) {}
  /** Server clock source (replaced in tests). */
  now = () => Date.now();
  /**
   * The pooled clock of a timed session at `now`, or undefined for an untimed or quick session.
   * `answering` is the question being submitted: it counts as answered at `now`, so one never
   * reported shown is charged from the previous answer (or session creation) up to this submission.
   */
  private clock(
    s: {
      createdAt: Date;
      timeBudgetMs: number | null;
      questions: {
        id: string;
        private?: unknown;
        shownAt: Date | null;
        attempt: { result: unknown; createdAt?: Date } | null;
      }[];
    },
    now: number,
    answering?: string,
  ): Clock | undefined {
    if (s.timeBudgetMs == null) return undefined;
    // Quick rounds run a clock per question, not a pooled one.
    if (s.questions.some((q) => (q.private as PrivateQuestion | undefined)?.quick))
      return undefined;
    return clockOf(
      s.timeBudgetMs,
      s.questions.map((q) => ({
        shownAt: q.shownAt,
        answeredAt: q.attempt ? answeredAt(q.attempt) : q.id === answering ? new Date(now) : null,
      })),
      now,
      s.createdAt.getTime(),
    );
  }
  async start(
    actor: AuthSession,
    mode: string,
    kind: Kind = 'en',
    revisionId?: string,
    reviewOf?: string,
    reviewTargets?: { targetId: string; skill: string }[],
    focusTarget = false,
    focusCaseId?: string,
    limit = 8,
    timed = false,
    userAgent?: string | string[],
    board = false,
    speciesCount?: number,
  ) {
    if (board && mode !== 'match' && mode !== 'review')
      throw new BadRequestException('Chỉ bài Ghép tên và Ôn tập có bảng ghép từng cặp.');
    if (speciesCount !== undefined) {
      if (mode !== 'flashcard') throw new BadRequestException('Chỉ Flashcard chọn được số loài.');
      if (![1, 2, 3].includes(speciesCount))
        throw new BadRequestException('Số loài phải từ 1 đến 3.');
    }
    const built = await this.build(
      actor,
      mode,
      kind,
      revisionId,
      reviewOf,
      reviewTargets,
      focusTarget,
      focusCaseId,
      limit,
      timed,
      mode !== 'review' && !reviewOf,
      board,
      speciesCount,
    );
    const userId = studentId(actor);
    if (userId) {
      const at = new Date(this.now());
      // The trace must never cost the learner the session: a failed write is only a warning.
      await this.db.sessionLog
        .create({
          data: {
            id: built.id,
            userId,
            mode,
            startedAt: at,
            lastActivityAt: at,
            userAgent: clipUserAgent(userAgent),
            timed: built.timeBudgetMs != null,
            budgetMs: built.timeBudgetMs,
            questionCount: built.questionCount,
          },
        })
        .catch((e: unknown) =>
          console.warn(
            `SessionLog create failed at start (${e instanceof Error ? e.name : 'unknown error'}); session continues without a log.`,
          ),
        );
    }
    return this.view(actor, built.id);
  }
  /**
   * Best effort: moves the session log's lastActivityAt (no-op without a row). Never fails the
   * request it rides on.
   */
  private async touchLog(sessionId: string, now: number) {
    try {
      await this.db.sessionLog.updateMany({
        where: { id: sessionId },
        data: { lastActivityAt: new Date(now) },
      });
    } catch (e) {
      console.warn(
        `SessionLog activity update failed (${e instanceof Error ? e.name : 'unknown error'}); ignored.`,
      );
    }
  }
  /** Builds and stores a game session (no SessionLog: review builds throwaway sessions here). */
  private async build(
    actor: AuthSession,
    mode: string,
    kind: Kind,
    revisionId: string | undefined,
    reviewOf: string | undefined,
    reviewTargets: { targetId: string; skill: string }[] | undefined,
    focusTarget: boolean,
    focusCaseId: string | undefined,
    limit: number,
    timed: boolean,
    own: boolean,
    board = false,
    speciesCount?: number,
  ): Promise<{ id: string; timeBudgetMs: number | null; questionCount: number }> {
    if (
      !['flashcard', 'match', 'image', 'lookalike', 'hs', 'full', 'review', 'listening'].includes(
        mode,
      ) ||
      !['en', 'ja', 'scientific'].includes(kind)
    )
      throw new BadRequestException('Chế độ/hướng học không hợp lệ.');
    const release = await this.catalog.current(actor);
    let questions: PrivateQuestion[] = [];
    let retryOf: string | undefined;
    // Account students review what the server schedules; a retry (reviewOf) keeps its own path.
    const serverChosen = mode === 'review' && actor.role === 'student' && !reviewOf;
    if (serverChosen) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 30)
        throw new BadRequestException('Số mục ôn phải từ 1 đến 30.');
      // Ask for more than `limit`: due items that can no longer be built must not starve the rest.
      reviewTargets = await this.progress.dueForReview(actor, REVIEW_CANDIDATES);
      if (!reviewTargets.length) throw new BadRequestException('Chưa có mục nào đến hạn ôn.');
    } else if (actor.role === 'student') reviewTargets = undefined;
    if (reviewTargets?.length) {
      if (mode !== 'review' || (!serverChosen && reviewTargets.length > 30))
        throw new BadRequestException('Tối đa 30 mục ôn mỗi lượt.');
      const boards: ReviewBoard[] = [];
      // Boards keep filling while later targets are read, so questions are made at the end.
      const slots: (() => PrivateQuestion)[] = [];
      const pool = board ? await this.reviewPool(release.id, reviewTargets) : [];
      // Targets, not questions: a board holds several.
      let taken = 0;
      for (const target of reviewTargets) {
        if (serverChosen && taken >= limit) break;
        if (!target || typeof target.targetId !== 'string' || typeof target.skill !== 'string')
          throw new BadRequestException('Mục ôn không hợp lệ.');
        const [category, direction] = target.skill.split(':');
        const nextMode = category === 'name' ? 'flashcard' : category;
        if (!['flashcard', 'match', 'hs', 'image', 'listening'].includes(nextMode))
          throw new BadRequestException('Kỹ năng ôn không hợp lệ.');
        if (board && category === 'match') {
          const leg = LEGS.find((k) => target.skill === `match:${k}`);
          const species = pool.find((s) => s.itemId === target.targetId);
          const seat = leg && species && seatDue(boards, leg, species, pool);
          if (!seat) {
            if (serverChosen) continue;
            throw new BadRequestException('Mục ôn không còn đủ dữ liệu trong bộ hiện hành.');
          }
          if (seat === 'opened') {
            const own = boards.at(-1)!;
            slots.push(() => boardQuestion(own.kind, own.species, own.decoys));
          }
          taken++;
          continue;
        }
        const revision = await this.db.revision.findFirst({
          where: {
            itemId: target.targetId.split('/listening/')[0],
            releases: { some: { releaseId: release.id } },
          },
        });
        let temporary: { id: string };
        try {
          temporary = await this.build(
            actor,
            nextMode,
            (direction ?? target.targetId.split('/listening/')[1] ?? 'en') as Kind,
            revision?.id,
            undefined,
            undefined,
            true,
            category === 'hs' ? target.targetId : undefined,
            8,
            false,
            false,
          );
        } catch (e) {
          // Server-chosen items that no longer have enough data are skipped silently.
          if (serverChosen && e instanceof BadRequestException) continue;
          throw e;
        }
        const built = await this.db.question.findMany({ where: { sessionId: temporary.id } });
        const found = built
          .map((q) => q.private as unknown as PrivateQuestion)
          .find(
            (q) =>
              q.skill === target.skill &&
              (q.targetId === target.targetId ||
                Object.values(q.targets ?? {}).includes(target.targetId)),
          );
        await this.db.gameSession.delete({ where: { id: temporary.id } });
        if (!found && serverChosen) continue;
        if (!found)
          throw new BadRequestException('Mục ôn không còn đủ dữ liệu trong bộ hiện hành.');
        slots.push(() => found);
        taken++;
      }
      questions = slots.map((make) => make());
    } else if (reviewOf) {
      const old = await this.session(actor, reviewOf);
      questions = old.questions
        .filter((q) => q.attempt && !(q.attempt.result as { correct: boolean }).correct)
        .map((q) => q.private as unknown as PrivateQuestion)
        // A retry answers the guide steps again: the old session's picks stay in that session.
        .map((q) =>
          q.steps ? { ...q, steps: q.steps.map((st) => ({ ...st, picked: undefined })) } : q,
        )
        // A retry is not a quick round: no per-question clock.
        .map((q) => ({ ...q, quick: undefined }))
        .map((q) => (q.board ? retryBoard(q) : q));
      if (!questions.length) throw new BadRequestException('Không có câu cần làm lại.');
      if (old.releaseId !== release.id)
        throw new ConflictException('Bộ học đã đổi; lịch sử cũ giữ riêng.');
      retryOf = old.id;
    } else {
      const include = {
        names: true,
        media: { include: { asset: true } },
        item: { select: { externalId: true } },
      } as const;
      const base = playableWhere(release.id);
      const playable = await this.db.revision.findMany({
        where: base,
        select: { id: true, itemId: true },
      });
      const eligibleIds = playable.map((r) => r.id);
      // Media-bearing ids are placed first so large releases cannot drop them from the pool;
      // the remaining rows still fill the pool as distractor names.
      const statusFilter = release.internal ? {} : { status: 'approved' };
      const mediaAsset =
        mode === 'listening'
          ? { role: 'pronunciation', nameKind: kind, revokedAt: null, ...statusFilter }
          : mode === 'image' || mode === 'lookalike'
            ? { role: 'identification', aiGenerated: false, revokedAt: null, ...statusFilter }
            : undefined;
      const mediaIds = mediaAsset
        ? (
            await this.db.revision.findMany({
              where: { ...base, media: { some: { asset: mediaAsset } } },
              select: { id: true },
            })
          ).map((r) => r.id)
        : [];
      // Lookalike siblings are looked up in the whole release, not a random 100-row sample.
      // A flashcard round over several species loads exactly those, in playing order.
      const pool = speciesCount
        ? await this.flashcardIds(actor, playable, revisionId, speciesCount)
        : orderPoolIds(
            eligibleIds,
            mediaIds,
            revisionId,
            mode === 'lookalike' ? eligibleIds.length : 100,
          );
      const loaded = await this.db.revision.findMany({ where: { id: { in: pool } }, include });
      const rows = pool.flatMap((id) =>
        loaded.filter((r) => r.id === id).map((r) => ({ ...r, externalId: r.item.externalId })),
      );
      const selected = revisionId ? rows.find((r) => r.id === revisionId) : rows[0];
      if (!selected) throw new BadRequestException('Chưa có mục đủ bốn tên để học.');
      const label = (r: typeof selected, k: string) => r.names.find((n) => n.kind === k)!.label;
      if (mode === 'flashcard' || mode === 'full') {
        const species = speciesCount ? rows : [selected];
        // Each round asks every species once, each in another language, so that a card does not
        // give away the next one.
        for (let round = 0; round < LEGS.length; round++)
          species.forEach((r, i) => {
            const k = LEGS[(i + round) % LEGS.length];
            const n = r.names.find((n) => n.kind === k)!;
            const audio = r.media.find((m) => usableAudio(m.asset, k, release.internal));
            questions.push({
              type: 'flashcard',
              targetId: r.itemId,
              skill: `name:${k}`,
              front: label(r, 'vi'),
              prompt: `Tên ${k === 'en' ? 'tiếng Anh' : k === 'ja' ? 'tiếng Nhật' : 'khoa học'}`,
              reveal: {
                label: n.label,
                pronunciation: n.pronunciation,
                source: n.source,
                audioAssetId: audio?.assetId ?? null,
              },
              explanation: 'Tự đánh giá, không tính vào tỷ lệ chấm tự động.',
            });
          });
      }
      if (board && mode === 'match') {
        const distinct = distinctNames(
          [selected, ...shuffled(rows.filter((r) => r.id !== selected.id))],
          (r) => ['vi', ...LEGS].map((k) => label(r, k)),
        );
        const chosen = distinct.slice(0, BOARD_SPECIES);
        if (chosen.length < ROUND_MIN)
          throw new BadRequestException('Chưa đủ 3 cặp tên không mơ hồ.');
        const species = chosen.map(boardSpecies);
        const spare = distinct.slice(BOARD_SPECIES);
        LEGS.forEach((k, leg) => {
          const decoys = spare.length ? [label(spare[leg % spare.length], k)] : [];
          questions.push(boardQuestion(k, species, decoys));
        });
      } else if (mode === 'match' || mode === 'full') {
        const chosen = distinctNames(
          [selected, ...shuffled(rows.filter((r) => r.id !== selected.id))],
          (r) => [label(r, 'vi'), label(r, kind)],
        ).slice(0, mode === 'match' ? ROUND_MAX : FULL_MATCH_PAIRS);
        if (chosen.length < ROUND_MIN)
          throw new BadRequestException('Chưa đủ 3 cặp tên không mơ hồ.');
        const pairs: Record<string, string> = {};
        const targets: Record<string, string> = {};
        const left: Option[] = [],
          right: Option[] = [];
        for (const r of chosen) {
          const l = randomUUID(),
            rr = randomUUID();
          pairs[l] = rr;
          targets[l] = r.itemId;
          left.push({ id: l, label: label(r, 'vi') });
          right.push({ id: rr, label: label(r, kind) });
        }
        questions.push({
          type: 'match',
          targetId: 'matching',
          skill: `match:${kind}`,
          prompt: 'Ghép tên thương mại',
          left,
          right: shuffled(right),
          pairs,
          targets,
          explanation: 'Các cặp thuộc cùng một định danh; tên nhóm hàng không thay tên loài.',
        });
      }
      // Throwaway builds of a review keep the short round; a learner's own quick round is longer.
      const roundMax = own && QUICK_MODES.includes(mode) ? QUICK_ROUND_MAX : ROUND_MAX;
      if (mode === 'listening') {
        /** Vietnamese names of listening options (secondary names shown after the answer). */
        const viNames = (opts: { id: string; revisionId: string }[], from: (typeof selected)[]) =>
          Object.fromEntries(
            opts.map((o) => [
              o.id,
              {
                vi: label(
                  from.find((r) => r.id === o.revisionId)!,
                  'vi',
                ),
              },
            ]),
          );
        const hashes = new Set<string>();
        const eligible = distinctNames(
          (focusTarget
            ? [selected, ...shuffled(rows.filter((r) => r.id !== selected.id))]
            : shuffled(rows)
          ).flatMap((r) => {
            const asset = r.media.find((m) => usableAudio(m.asset, kind, release.internal))?.asset;
            if (!asset || hashes.has(asset.hash)) return [];
            hashes.add(asset.hash);
            return [{ r, asset }];
          }),
          ({ r }) => [label(r, kind)],
        ).slice(0, roundMax);
        if (eligible.length < ROUND_MIN) {
          // Not enough approved recordings: fall back to the on-device machine voice.
          const named = distinctNames(
            focusTarget
              ? [selected, ...shuffled(rows.filter((r) => r.id !== selected.id))]
              : shuffled(rows),
            (r) => [label(r, kind)],
          ).slice(0, roundMax);
          if (named.length < ROUND_MIN)
            throw new BadRequestException('Chưa đủ 3 tên khác nhau để luyện nghe.');
          for (const r of named) {
            const others = shuffled(named.filter((s) => s.id !== r.id)).slice(0, OPTION_COUNT - 1);
            const opts = shuffled([r, ...others]).map((s) => ({
              id: randomUUID(),
              label: label(s, kind),
              revisionId: s.id,
            }));
            questions.push({
              type: 'listening',
              targetId: r.itemId + '/listening/' + kind,
              skill: 'listening',
              prompt: 'Nghe giọng máy, chọn đúng tên',
              voice: { kind: kind as VoiceKind, text: label(r, kind) },
              options: opts.map((o) => ({ id: o.id, label: o.label })),
              correct: opts.find((o) => o.revisionId === r.id)!.id,
              optionNames: viNames(opts, named),
              explanation: 'Giọng máy trên thiết bị, chỉ để tham khảo cách đọc.',
            });
          }
        } else {
          for (const { r, asset } of eligible) {
            const others = shuffled(eligible.filter((s) => s.r.id !== r.id)).slice(
              0,
              OPTION_COUNT - 1,
            );
            const opts = shuffled([{ r, asset }, ...others]).map((s) => ({
              id: randomUUID(),
              label: label(s.r, kind),
              revisionId: s.r.id,
            }));
            questions.push({
              type: 'listening',
              targetId: r.itemId + '/listening/' + kind,
              skill: 'listening',
              prompt: 'Nghe bản thu, chọn đúng tên',
              assetId: asset.id,
              options: opts.map((o) => ({ id: o.id, label: o.label })),
              correct: opts.find((o) => o.revisionId === r.id)!.id,
              optionNames: viNames(
                opts,
                eligible.map((e) => e.r),
              ),
              explanation: 'Đối chiếu bản thu với tên đã được cấp quyền trong bộ học.',
              source: (asset.metadata as { source: string }).source,
            });
          }
        }
      }
      if (mode === 'image' || mode === 'lookalike') {
        // Lookalike: only species with two named family-mates are targets, and those
        // family-mates are the only distractors (never padded with random names).
        const lookalike = mode === 'lookalike';
        const ordered = focusTarget
          ? [selected, ...shuffled(rows.filter((r) => r.id !== selected.id))]
          : shuffled(rows);
        const lookalikeIndex = lookalike ? buildLookalikeIndex(rows) : undefined;
        const choices = lookalike
          ? lookalikeChoices(ordered, rows, release.internal, lookalikeIndex, roundMax)
          : imageQuizChoices(ordered, release.internal, roundMax);
        if (choices.length < ROUND_MIN)
          throw new BadRequestException(
            lookalike
              ? 'Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm. Có thể học Đoán hình.'
              : 'Chưa đủ 3 ảnh gốc hợp lệ của 3 mục. Có thể học Ghép tên.',
          );
        for (const { r, asset } of choices) {
          // Lookalike: curated siblings first, then the other family-mates.
          const groups = lookalike ? lookalikeSiblingGroups(r, rows, lookalikeIndex) : undefined;
          const distractors = groups
            ? [...shuffled(groups.curated), ...shuffled(groups.mates)]
            : shuffled(rows.filter((s) => s.id !== r.id));
          const namedOptions = distinctNames([r, ...distractors], (s) => [label(s, 'vi')]).slice(
            0,
            OPTION_COUNT,
          );
          if (namedOptions.length < 3)
            throw new BadRequestException('Chưa đủ 3 tên Việt không mơ hồ. Có thể học Flashcard.');
          const opts = shuffled(namedOptions).map((s) => ({
            id: randomUUID(),
            label: label(s, 'vi'),
            revision: s.id,
          }));
          questions.push({
            type: 'image',
            targetId: r.itemId,
            skill: 'image',
            prompt: 'Nhìn hình, chọn đúng loài',
            assetId: asset.id,
            options: opts.map((o) => ({ id: o.id, label: o.label })),
            correct: opts.find((o) => o.revision === r.id)!.id,
            optionNames: Object.fromEntries(
              opts.map((o) => {
                const s = namedOptions.find((n) => n.id === o.revision)!;
                return [o.id, { en: label(s, 'en'), ja: label(s, 'ja') }];
              }),
            ),
            explanation: (r.data as { identification: string }).identification,
            source: `${(asset.metadata as { credit: string }).credit} · ${(asset.metadata as { rights: string }).rights}\n${(asset.metadata as { source: string }).source}`,
          });
        }
      }
      if (mode === 'hs' || mode === 'full') {
        const availableScenarios = await this.db.tradeScenario.findMany({
          where: playableCasesWhere(eligibleIds, release.internal),
          include: { tariff: true },
          orderBy: { id: 'asc' },
        });
        const scenarios = selectHsCases(availableScenarios, focusCaseId);
        if (scenarios.length < 3) throw new BadRequestException('Chưa đủ 3 hồ sơ HS cho bộ này.');
        for (const s of scenarios) {
          const data = s.data as unknown as {
            prompt: string;
            kind?: string;
            options: { label: string; correct: boolean }[];
            followUps?: { label: string; correct: boolean }[];
            explanation: string;
            // Legacy content may carry an older `steps` key of another shape; it is not read.
            guideSteps?: HsStep[];
          };
          // A stored case with broken steps (or steps on a non-code case) is a 400 like any
          // other unusable case; server-chosen review skips it.
          if (data.guideSteps !== undefined) validateSteps(data.guideSteps, String(data.kind));
          const opts = data.options.map((o) => ({ ...o, id: randomUUID() })),
            fups = (
              data.followUps ?? [
                { label: 'Hàng nguyên con hay phi lê?', correct: false },
                { label: 'Thùng hàng có màu gì?', correct: false },
                { label: 'Bên bán ở tỉnh nào?', correct: false },
              ]
            ).map((o) => ({ ...o, id: randomUUID() }));
          questions.push({
            type: 'hs',
            targetId: s.id,
            skill: 'hs',
            prompt: data.prompt,
            options: opts.map((o) => ({ id: o.id, label: o.label })),
            correct: opts.find((o) => o.correct)!.id,
            followUps: fups?.map((o) => ({ id: o.id, label: o.label })),
            correctFollowUp: fups?.find((o) => o.correct)?.id,
            followUpRequiredFor: opts.find((o) => o.label === 'Chưa đủ thông tin')?.id,
            explanation: data.explanation,
            source: s.tariff?.source,
            catalog: s.tariff
              ? `${s.tariff.market} · ${s.tariff.version} · Cấp ${s.tariff.level} số`
              : 'VN · Cần đối chiếu nguồn',
            ...(data.guideSteps?.length ? { steps: buildPrivateSteps(data.guideSteps) } : {}),
          });
        }
      }
    }
    if (!questions.length && serverChosen)
      throw new BadRequestException('Chưa có mục nào đến hạn ôn.');
    if (!questions.length) throw new BadRequestException('Không có câu hỏi hợp lệ.');
    const quickRound = own && QUICK_MODES.includes(mode);
    if (quickRound)
      questions = questions.map((q) => ({
        ...q,
        quick: { limitMs: timed ? QUICK_LIMIT_MS : null },
      }));
    const timeBudgetMs = quickRound
      ? timed
        ? QUICK_LIMIT_MS * questions.length
        : null
      : budgetFor(
          mode,
          timed,
          questions.map((q) => q.type),
        );
    const session = await this.db.gameSession.create({
      data: {
        actorId: actor.id,
        releaseId: release.id,
        mode,
        ...(retryOf ? { reviewOfId: retryOf } : {}),
        timeBudgetMs,
        expiresAt: new Date(Date.now() + Number(process.env.GAME_TTL_MINUTES ?? 120) * 60000),
        questions: {
          create: questions.map((q, position) => ({
            position,
            private: JSON.parse(JSON.stringify(q)) as Prisma.InputJsonValue,
          })),
        },
      },
    });
    return { id: session.id, timeBudgetMs, questionCount: questions.length };
  }
  /**
   * Species for review boards: every playable one among the match targets, then a random sample of
   * the deck for decoys.
   */
  private async reviewPool(
    releaseId: string,
    targets: { targetId: string; skill: string }[],
  ): Promise<BoardSpecies[]> {
    const wanted = new Set(
      targets.flatMap((t) =>
        typeof t?.skill === 'string' && t.skill.startsWith('match:') ? [t.targetId] : [],
      ),
    );
    if (!wanted.size) return [];
    const playable = await this.db.revision.findMany({
      where: playableWhere(releaseId),
      select: { id: true, itemId: true },
    });
    const sample = shuffled(playable.filter((r) => !wanted.has(r.itemId))).slice(0, 100);
    const ids = [...playable.filter((r) => wanted.has(r.itemId)), ...sample].map((r) => r.id);
    const rows = await this.db.revision.findMany({
      where: { id: { in: ids } },
      include: { names: true },
    });
    return rows.map(boardSpecies);
  }
  /**
   * Revisions of a flashcard round: the chosen species, then the student's study order, then
   * random ones; fewer than `count` when the deck is small.
   */
  private async flashcardIds(
    actor: AuthSession,
    playable: { id: string; itemId: string }[],
    revisionId: string | undefined,
    count: number,
  ): Promise<string[]> {
    const byItem = new Map(playable.map((r) => [r.itemId, r.id]));
    const order = studentId(actor) ? await this.progress.studyOrder(actor) : [];
    const ids = [
      ...playable.filter((r) => r.id === revisionId).map((r) => r.id),
      ...order.flatMap((itemId) => byItem.get(itemId) ?? []),
      ...shuffled(playable.map((r) => r.id)),
    ];
    return [...new Set(ids)].slice(0, count);
  }
  async session(actor: AuthSession, id: string) {
    const session = await this.db.gameSession.findFirst({
      where: { id, actorId: actor.id },
      include: {
        questions: { include: { attempt: true }, orderBy: { position: 'asc' } },
        release: true,
      },
    });
    if (!session || (session.release.internal && !actor.internal)) throw new NotFoundException();
    if (session.expiresAt.getTime() < Date.now())
      throw new GoneException('Lượt học đã hết hạn; bắt đầu lượt mới, không cộng lại điểm.');
    return session;
  }
  async view(actor: AuthSession, id: string) {
    const s = await this.session(actor, id);
    const now = this.now();
    const clock = this.clock(s, now);
    return {
      id: s.id,
      releaseId: s.releaseId,
      mode: s.mode,
      internal: s.release.internal,
      expiresAt: s.expiresAt,
      ...(clock ? { clock } : {}),
      questions: await Promise.all(
        s.questions.map(async (row) => {
          const q = row.private as unknown as PrivateQuestion;
          let image: { url: string; expiresIn: number } | undefined,
            unavailable = false;
          if (q.assetId) {
            const a = await this.db.mediaAsset.findUnique({ where: { id: q.assetId } });
            if (!a || a.revokedAt) unavailable = true;
            else image = await this.media.url(a);
          }
          // The code options wait until every guide step is committed (or the case is answered).
          const showOptions = !q.steps?.length || q.steps.every((st) => st.picked) || !!row.attempt;
          return {
            id: row.id,
            type: q.type,
            prompt: q.prompt,
            front: q.front,
            options: showOptions ? q.options : undefined,
            left: q.left,
            right: q.right,
            followUps: q.followUps,
            catalog: q.catalog,
            image: q.type === 'listening' ? undefined : image,
            audio: q.type === 'listening' ? image : undefined,
            ...(q.voice ? { voice: q.voice } : {}),
            ...(q.quick
              ? {
                  quick: {
                    limitMs: q.quick.limitMs,
                    remainingMs: quickClock(row, now)?.remainingMs ?? null,
                  },
                }
              : {}),
            unavailable,
            result: row.attempt?.result,
            ...(q.steps?.length ? { steps: viewSteps(q.steps, !!row.attempt) } : {}),
            ...(q.board ? { board: boardView(q.board) } : {}),
          };
        }),
      ),
    };
  }
  /**
   * The browser reports a timed question on: its image is visible, or in a quick listening round
   * its sound has started. The first call stamps `shownAt` (later calls, and calls for an answered
   * question, change nothing); every call returns the clock: the question's own in a quick round,
   * the pooled one otherwise.
   */
  async shown(actor: AuthSession, sessionId: string, questionId: string): Promise<Clock> {
    const s = await this.session(actor, sessionId);
    const row = s.questions.find((q) => q.id === questionId);
    if (!row) throw new NotFoundException();
    if (s.timeBudgetMs == null) throw new BadRequestException('Lượt học này không tính giờ.');
    const now = this.now();
    if (!row.shownAt && !row.attempt) {
      const { count } = await this.db.question.updateMany({
        where: { id: questionId, sessionId: s.id, shownAt: null },
        data: { shownAt: new Date(now) },
      });
      if (count) row.shownAt = new Date(now);
      else
        row.shownAt =
          (await this.db.question.findUnique({ where: { id: questionId } }))?.shownAt ?? null;
    }
    await this.touchLog(s.id, now);
    return quickClock(row, now) ?? this.clock(s, now)!;
  }
  async reveal(actor: AuthSession, sessionId: string, questionId: string) {
    const s = await this.session(actor, sessionId),
      row = s.questions.find((q) => q.id === questionId),
      q = row?.private as unknown as PrivateQuestion;
    if (!row || q.type !== 'flashcard') throw new BadRequestException('Chỉ lật thẻ flashcard.');
    const detail = q.reveal as {
      label: string;
      pronunciation: string | null;
      source: string;
      audioAssetId: string | null;
    };
    const asset = detail.audioAssetId
      ? await this.db.mediaAsset.findUnique({ where: { id: detail.audioAssetId } })
      : null;
    return { ...detail, audio: asset && !asset.revokedAt ? await this.media.url(asset) : null };
  }
  /**
   * Commits guide step `n` of an HS case. The first stored pick is final: a later call (any option
   * of that step) returns the stored result. Steps go in order and close once the case has an
   * attempt.
   */
  async commitStep(
    actor: AuthSession,
    sessionId: string,
    questionId: string,
    n: number,
    optionId: string,
  ): Promise<StepResult> {
    const s = await this.session(actor, sessionId);
    if (!s.questions.some((q) => q.id === questionId)) throw new NotFoundException();
    const result = await withSerializableRetry(() =>
      this.db.$transaction(
        async (tx) => {
          const row = await tx.question.findFirst({
            where: { id: questionId, sessionId: s.id },
            include: { attempt: true },
          });
          if (!row) throw new NotFoundException();
          const q = row.private as unknown as PrivateQuestion;
          if (!q.steps?.length) throw new BadRequestException('Câu này không có bước dẫn.');
          if (row.attempt) throw new BadRequestException('Câu đã nộp; không nộp thêm bước.');
          if (!Number.isInteger(n) || n < 0 || n >= q.steps.length)
            throw new BadRequestException('Bước không hợp lệ.');
          const step = q.steps[n];
          if (typeof optionId !== 'string' || !step.options.some((o) => o.id === optionId))
            throw new BadRequestException('Lựa chọn không thuộc bước này.');
          if (!step.picked) {
            if (n > 0 && !q.steps[n - 1].picked)
              throw new BadRequestException('Cần nộp bước trước.');
            step.picked = optionId;
            await tx.question.update({
              where: { id: questionId },
              data: { private: JSON.parse(JSON.stringify(q)) as Prisma.InputJsonValue },
            });
          }
          return {
            step: n,
            ...stepFeedback(step),
            allCommitted: q.steps.every((st) => st.picked),
          };
        },
        { isolationLevel: 'Serializable' },
      ),
    );
    await this.touchLog(s.id, this.now());
    return result;
  }
  /**
   * Grades one pair of a board. Every new pick is kept in order and never changed, so the first
   * pick of a species stays its result; a resent pair answers the same. A pair that clashes with a
   * solved one is a 409, and so is any pair once the leg has its attempt.
   */
  async pickPair(
    actor: AuthSession,
    sessionId: string,
    questionId: string,
    left: string,
    right: string,
  ): Promise<PairResult> {
    const s = await this.session(actor, sessionId);
    if (!s.questions.some((q) => q.id === questionId)) throw new NotFoundException();
    const result = await withSerializableRetry(() =>
      this.db.$transaction(
        async (tx) => {
          const row = await tx.question.findFirst({
            where: { id: questionId, sessionId: s.id },
            include: { attempt: true },
          });
          if (!row) throw new NotFoundException();
          const q = row.private as unknown as PrivateQuestion;
          if (!q.board) throw new BadRequestException('Câu này không ghép từng cặp.');
          if (row.attempt) throw new ConflictException('Câu đã nộp; không ghép thêm.');
          if (!q.left!.some((o) => o.id === left) || !q.right!.some((o) => o.id === right))
            throw new BadRequestException('Lựa chọn không thuộc câu hỏi.');
          const pick = applyPick(q.pairs!, q.board.picks, left, right);
          if (pick.status === 'conflict') throw new ConflictException('Tên này đã được ghép.');
          if (pick.status === 'recorded') {
            q.board.picks = pick.picks;
            await tx.question.update({
              where: { id: questionId },
              data: { private: JSON.parse(JSON.stringify(q)) as Prisma.InputJsonValue },
            });
          }
          return {
            left,
            right,
            correct: pick.correct,
            board: boardView({ ...q.board, picks: pick.picks }),
            allSolved: allSolved(q.pairs!, pick.picks),
          };
        },
        { isolationLevel: 'Serializable' },
      ),
    );
    await this.touchLog(s.id, this.now());
    return result;
  }
  /** Graded entries of the actor's own session with the student's next review in days. */
  async summary(actor: AuthSession, sessionId: string) {
    const s = await this.session(actor, sessionId);
    return summarize(
      s.questions.map((q) => q.attempt?.result ?? null),
      await this.progress.summaryRows(actor),
      Date.now(),
    );
  }
  /**
   * Grades an answer. For account students the response also carries `progress` for the review
   * rows the answer touched (also on an idempotent replay); the stored Attempt.result and the
   * response for every other role are unchanged.
   */
  async submit(
    actor: AuthSession,
    sessionId: string,
    questionId: string,
    key: string,
    answer: Record<string, unknown>,
  ) {
    const result = await this.gradeOnce(actor, sessionId, questionId, key, answer);
    if (!studentId(actor)) return result;
    // The answer is already committed; a failing progress read must not turn it into an error.
    let progress: Awaited<ReturnType<ProgressService['afterSubmit']>> = [];
    try {
      progress = await this.progress.afterSubmit(actor, result);
    } catch (e) {
      console.error(
        `afterSubmit failed after a committed answer (${e instanceof Error ? e.name : 'unknown error'}); returning empty progress.`,
      );
    }
    return { ...(result as Record<string, unknown>), progress };
  }
  /**
   * Bonus quests to store with this answer, or null when the day already has them. Best effort: on
   * a failure the answer is saved without a plan, and the day's next answer tries again.
   */
  private async planDay(
    actor: AuthSession,
    userId: string,
    now: number,
  ): Promise<QuestCode[] | null> {
    try {
      const day = dayKey(new Date(now).toISOString());
      const planned = await this.db.dailyMark.findFirst({
        where: { userId, day, code: { not: GOAL_MARK } },
      });
      return planned ? null : await this.progress.questPlan(actor, now);
    } catch (e) {
      console.warn(
        `Quest plan failed (${e instanceof Error ? e.name : 'unknown error'}); the answer is saved without one.`,
      );
      return null;
    }
  }
  private async gradeOnce(
    actor: AuthSession,
    sessionId: string,
    questionId: string,
    key: string,
    answer: Record<string, unknown>,
  ) {
    if (
      !/^[a-zA-Z0-9_-]{8,100}$/.test(key) ||
      !answer ||
      typeof answer !== 'object' ||
      Array.isArray(answer) ||
      Buffer.byteLength(canonical(answer)) > 12000
    )
      throw new BadRequestException('Payload/idempotency key không hợp lệ.');
    const s = await this.session(actor, sessionId),
      row = s.questions.find((q) => q.id === questionId);
    if (!row) throw new NotFoundException();
    const payloadHash = hash(canonical({ sessionId, questionId, answer }));
    const existing = await this.db.attempt.findUnique({
      where: { actorId_idempotencyKey: { actorId: actor.id, idempotencyKey: key } },
    });
    if (existing) {
      if (existing.payloadHash !== payloadHash)
        throw new ConflictException('Cùng key nhưng khác payload.');
      return existing.result;
    }
    if (row.attempt) {
      if (row.attempt.payloadHash !== payloadHash)
        throw new ConflictException('Câu đã nộp; dùng lượt ôn riêng.');
      return row.attempt.result;
    }
    const q = row.private as unknown as PrivateQuestion;
    let unavailable = false;
    if (q.assetId) {
      const asset = await this.db.mediaAsset.findUnique({ where: { id: q.assetId } });
      unavailable = !asset || !!asset.revokedAt;
    }
    const now = this.now();
    // Timed sessions: the server clock decides. A late answer (any content) becomes a timeout; a
    // client timeout while time remains is refused with the remaining time to resync. A quick
    // question never reported shown (photo or sound not ready) was never on the clock: no verdict.
    // Neither for an explicit skip of a quick question: it scores nothing either way, so a late
    // one stays a skip.
    let forced = false;
    const clock = unavailable
      ? undefined
      : (quickClock(row, now) ?? this.clock(s, now, questionId));
    if (clock && (!q.quick || (row.shownAt && answer.skip !== true))) {
      const kind = answer.timeout === true && answer.skip !== true ? 'timeout' : 'answer';
      const v = verdict(clock, kind);
      if (v === 'rejectTimeout')
        throw new ConflictException({
          message: 'Đồng hồ vẫn còn giờ; đồng bộ lại.',
          remainingMs: clock.remainingMs,
        });
      forced = v === 'forceTimeout';
    }
    const scored = grade(q, unavailable ? { skip: true } : forced ? { timeout: true } : answer);
    const timedOut = !scored.skipped && (forced || answer.timeout === true);
    if (unavailable) answer = { skip: true };
    const result = {
      ...scored,
      ...(timedOut ? { timedOut: true } : {}),
      at: new Date(now).toISOString(),
      questionId,
      row: row.position,
      targetId: q.targetId,
      targetLabel:
        q.front ?? q.options?.find((o) => o.id === q.correct)?.label ?? q.prompt.split('\n')[0],
      skill: q.skill,
      contentVersion: s.releaseId,
      explanation: scored.skipped
        ? 'Câu bỏ qua không tính đúng/sai hoặc tạo lịch ôn.'
        : timedOut
          ? `${TIMEOUT_EXPLANATION} ${q.explanation}`.trim()
          : q.explanation,
      ...(q.type === 'match' && !scored.skipped ? { items: matchItems(q, answer) } : {}),
      ...(!scored.skipped
        ? { source: q.source, correctOption: q.correct, correctPairs: q.pairs, reveal: q.reveal }
        : {}),
      ...(q.quick
        ? {
            points: quickPoints(scored.correct, clock, !!row.shownAt),
            ...(scored.skipped ? {} : { optionNames: q.optionNames }),
          }
        : {}),
      ...(q.steps?.length && !scored.skipped
        ? { steps: q.steps.map((st) => ({ prompt: st.prompt, ...stepFeedback(st) })) }
        : {}),
    };
    const userId = actor.role === 'student' ? actor.userId : null;
    // Log-only per-pair targets: a skipped match has no public `items` but still logs each pair.
    const logItems =
      result.items ??
      (q.type === 'match'
        ? Object.entries(q.targets ?? {}).map(([left, targetId]) => ({
            targetId,
            correct: false,
            label: q.left?.find((o) => o.id === left)?.label,
          }))
        : undefined);
    // Read before the write, so the plan sees the items due before this answer moves any of them.
    const plan =
      userId && !scored.skipped && !timedOut ? await this.planDay(actor, userId, now) : null;
    const write = () =>
      withSerializableRetry(() =>
        this.db.$transaction(
          async (tx) => {
            const created = await tx.attempt.create({
              data: {
                questionId,
                actorId: actor.id,
                idempotencyKey: key,
                payloadHash,
                answer: answer as Prisma.InputJsonValue,
                result: JSON.parse(JSON.stringify(result)),
              },
            });
            if (userId) {
              const ctx: SubmitContext = {
                userId,
                sessionId: s.id,
                questionId,
                mode: s.mode,
                releaseId: s.releaseId,
                reviewOfId: s.reviewOfId,
                at: result.at,
              };
              const versions = await contentVersions(
                tx,
                s.releaseId,
                q.type === 'hs',
                logItems?.map((i) => i.targetId) ?? [q.targetId],
              );
              const counted = await recordAttempt(
                tx,
                ctx,
                buildLogRows(ctx, { ...result, items: logItems }, (id) => versions.get(id)),
              );
              if (counted.length)
                await updateDailyMarks(tx, { userId, sessionId: s.id, at: ctx.at, plan });
              await logAnswer(tx, s.id, { timedOut, at: new Date(now), quick: !!q.quick });
            }
            return created;
          },
          { isolationLevel: 'Serializable' },
        ),
      );
    try {
      // Students' writes are queued per user (see serializeByKey); other roles are not.
      return (userId ? await serializeByKey(userId, write) : await write()).result;
    } catch (e) {
      if ((e as { code: string }).code !== 'P2002') throw e;
      const old = await this.db.attempt.findFirst({
        where: { OR: [{ questionId }, { actorId: actor.id, idempotencyKey: key }] },
      });
      if (!old || old.payloadHash !== payloadHash)
        throw new ConflictException('Lần nộp đồng thời có payload khác.');
      return old.result;
    }
  }
}
