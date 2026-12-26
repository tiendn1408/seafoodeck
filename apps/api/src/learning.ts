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
import { Catalog, Kind, seesIdentification } from './catalog';
import { Media } from './media';
import type { VoiceKind } from './contract';
import { hash } from './security';
import { canonical } from './canonical';
import { codeVersion, itemFingerprint, scenarioFingerprint } from './progress-fingerprint';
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
import { byFile, playableCasesWhere, playableWhere, usableAudio, usableImage } from './quiz-media';
import { planCodes, speciesOf, type CodePick } from './codes';
import { buildLookalikeIndex } from './lookalike';
import { GROUPS, inGroup, type Group } from './groups';
import { planQuiz, quizCount, type Ask, type Lang, type QuizForm } from './quiz';
import {
  labelOf,
  planFlashcards,
  planImages,
  planListening,
  planMatch,
  selectHsCases,
} from './round-plans';
import { roundRows, roundSelect, type RoundRow } from './round-rows';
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
import { codeOf, codeTarget, itemOf } from './targets';
import { hsFormsOf, showsTrade } from './trade';
import {
  openSize,
  OPTION_COUNT,
  OPTION_MIN,
  QUICK_ROUND_MAX,
  ROUND_MAX,
  ROUND_MIN,
} from './rounds';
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
export { distinctNames, shuffled, OPTION_COUNT, QUICK_ROUND_MAX, ROUND_MAX, ROUND_MIN };
export { canonical, selectHsCases, usableAudio };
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
type OtherNames = { vi?: string; en?: string; ja?: string; scientific?: string };
export interface RoundSetup {
  ask?: Ask;
  group?: Group;
  /** Language of a listening round. */
  kind?: Lang;
}
/** What a learner may choose besides the mode. */
export interface RoundChoice {
  /** Quiz only. */
  ask?: Ask;
  /** Ask species of this group only. */
  group?: Group;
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
  optionNames?: Record<string, OtherNames>;
  /**
   * Vietnamese name of a mixed round's species, with the code in a code question. Read only when
   * grading; the view never has it.
   */
  targetName?: string;
  /** The foreign name a name question asks about. */
  asked?: { text: string; lang: Lang };
  /** What a code question asks the HS code of. */
  goods?: { vi: string; scientific: string; form: string; reviewed: boolean };
  /** A species and product form for the code of each option; shown only once answered. */
  optionUses?: Record<string, string>;
  /** Credit of a code question's photo; its `source` is that of the code. */
  photoSource?: string;
  /** Language of the options of a mixed round's question. */
  answerLang?: 'vi' | Lang;
  /** What the learner chose for this round, so that it can be played again after a reload. */
  setup?: RoundSetup;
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
const QUICK_MODES = ['image', 'lookalike', 'listening', 'quiz', 'hsform'];
export const ASKS: Ask[] = ['mix', 'photo', 'name'];
const NAME_KINDS = ['vi', ...LEGS] as const;
/** Modes that need no other species than the ones they ask. */
const NO_DISTRACTORS = ['flashcard', 'hs'];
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
    // only quick rounds (listening included) have one, and never a question on a code.
    if (q.type === 'code' || (q.type !== 'image' && !q.quick))
      throw new BadRequestException('Chỉ câu hỏi nhanh mới có thể hết giờ.');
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
 * is about an Item: a code target is fingerprinted from the code rows of that item's revision in
 * the session's release, any other from its names. Unresolvable targets are absent.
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
    const code = codeOf(id);
    if (code) {
      const version = codeVersion(revision, code.hs6);
      if (version) versions.set(id, version);
      continue;
    }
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
/** A match answered with all pairs at once. */
function pairsQuestion(species: NamedRow[], kind: Lang): PrivateQuestion {
  const seats = species.map((r) => ({ r, left: randomUUID(), right: randomUUID() }));
  return {
    type: 'match',
    targetId: 'matching',
    skill: `match:${kind}`,
    prompt: 'Ghép tên thương mại',
    left: seats.map((s) => ({ id: s.left, label: labelOf(s.r, 'vi') })),
    right: shuffled(seats.map((s) => ({ id: s.right, label: labelOf(s.r, kind) }))),
    pairs: Object.fromEntries(seats.map((s) => [s.left, s.right])),
    targets: Object.fromEntries(seats.map((s) => [s.left, s.r.itemId])),
    explanation: 'Các cặp thuộc cùng một định danh; tên nhóm hàng không thay tên loài.',
  };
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
const PHOTO_PROMPTS: Record<'vi' | Lang, string> = {
  vi: 'Nhìn hình, chọn đúng loài',
  en: 'Nhìn hình, chọn tên tiếng Anh',
  ja: 'Nhìn hình, chọn tên tiếng Nhật',
  scientific: 'Nhìn hình, chọn tên khoa học',
};
const ASK_LABELS: Record<Ask, string> = { mix: 'Trộn', photo: 'Nhìn hình', name: 'Nhìn tên' };
const QUIZ_TOO_SMALL: Record<Ask, string> = {
  mix: 'Chưa đủ 3 loài có tên không trùng nhau để chơi Đố nhanh.',
  photo: 'Chưa đủ 3 loài có ảnh nhận diện để chơi kiểu Nhìn hình.',
  name: 'Chưa đủ 3 loài có tên không trùng nhau để chơi kiểu Nhìn tên.',
};
interface NamedRow {
  id: string;
  itemId: string;
  data: unknown;
  names: { kind: string; label: string; source?: string }[];
}
/** Options with random ids; `names` are the secondary names shown after the answer. */
function optionsOf(
  target: { id: string },
  rows: NamedRow[],
  answer: 'vi' | Lang,
  names: readonly (keyof OtherNames)[],
) {
  const opts = rows.map((row) => ({ id: randomUUID(), row }));
  return {
    options: opts.map((o) => ({ id: o.id, label: labelOf(o.row, answer) })),
    correct: opts.find((o) => o.row.id === target.id)!.id,
    optionNames: Object.fromEntries(
      opts.map((o) => [o.id, Object.fromEntries(names.map((k) => [k, labelOf(o.row, k)]))]),
    ),
  };
}
function photoSource(asset: { metadata: unknown }) {
  const { credit, rights, source } = asset.metadata as Record<string, string>;
  return `${credit} · ${rights}\n${source}`;
}
/** A question of a mixed round; `options` include the target. */
function quizQuestion(
  target: NamedRow,
  form: QuizForm,
  options: NamedRow[],
  asset?: { id: string; metadata: unknown },
): PrivateQuestion {
  const common = {
    targetId: target.itemId,
    targetName: labelOf(target, 'vi'),
    answerLang: form.answer,
    ...optionsOf(
      target,
      options,
      form.answer,
      NAME_KINDS.filter((k) => k !== form.answer),
    ),
    explanation: (target.data as { identification: string }).identification,
  };
  if (form.ask === 'photo')
    return {
      ...common,
      type: 'image',
      skill: form.answer === 'vi' ? 'image' : `match:${form.answer}`,
      prompt: PHOTO_PROMPTS[form.answer],
      assetId: asset!.id,
      source: photoSource(asset!),
    };
  const name = target.names.find((n) => n.kind === form.from)!;
  return {
    ...common,
    type: 'name',
    skill: `match:${form.from}`,
    prompt: `“${name.label}” là loài nào?`,
    asked: { text: name.label, lang: form.from },
    source: name.source,
  };
}
const isApproved = (row: { status: string }) => row.status === 'approved';
/** A product form as an answer names it: an unapproved row says so. */
const formLabel = ({ row, form }: { row: { status: string }; form: string }) =>
  isApproved(row) ? form : `${form} (nháp)`;
/** Other product forms an explanation names at most. */
const OTHER_FORMS_MAX = 3;
/**
 * A question on the HS code of one product form. The photo is only an extra, left out for who may
 * not see identification photos: beside the name it would answer a photo question.
 */
function codeQuestion(
  { target, form, hs6, options, others }: CodePick<RoundRow>,
  internal: boolean,
  showPhoto: boolean,
): PrivateQuestion {
  const vi = labelOf(target, 'vi');
  const opts = options.map((o) => ({ ...o, id: randomUUID() }));
  const photo = showPhoto
    ? target.media
        .map((m) => m.asset)
        .filter((a) => usableImage(a, internal))
        .sort(byFile)[0]
    : undefined;
  const named = others.slice(0, OTHER_FORMS_MAX).map((o) => `${formLabel(o)} là ${o.hs6}`);
  return {
    type: 'code',
    targetId: codeTarget(target.itemId, hs6),
    skill: 'hs',
    targetName: `${vi} · ${hs6}`,
    prompt: `${vi} · ${form}`,
    goods: {
      vi,
      scientific: labelOf(target, 'scientific'),
      form,
      reviewed: target.status === 'approved',
    },
    options: opts.map((o) => ({ id: o.id, label: o.hs6 })),
    correct: opts.find((o) => o.hs6 === hs6)!.id,
    optionUses: Object.fromEntries(
      opts.map((o) => [o.id, `${labelOf(o.row, 'vi')} · ${formLabel(o)}`]),
    ),
    explanation: named.length
      ? `Cùng loài này: ${named.join('; ')}.`
      : `Mã ${hs6} dùng cho: ${formLabel({ row: target, form })}.`,
    source: hsFormsOf(target.data).find((f) => f.form === form && f.hs6 === hs6)?.source,
    ...(photo ? { assetId: photo.id, photoSource: photoSource(photo) } : {}),
  };
}
/** Whether a question cannot be answered without its photo or sound. */
const needsMedia = (q: PrivateQuestion) => q.type !== 'code';
/**
 * A stored result as this role may read it. The photo of a code question may have been hidden
 * since the round began, and its credit goes with it.
 */
function resultFor(role: string, result: unknown): unknown {
  if (!result || seesIdentification(role)) return result;
  const shown = { ...(result as Record<string, unknown>) };
  delete shown.photoSource;
  return shown;
}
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
    choice: RoundChoice = {},
  ) {
    if (board && mode !== 'match' && mode !== 'review')
      throw new BadRequestException('Chỉ bài Ghép tên và Ôn tập có bảng ghép từng cặp.');
    if (speciesCount !== undefined) {
      if (mode !== 'flashcard') throw new BadRequestException('Chỉ Flashcard chọn được số loài.');
      if (![1, 2, 3].includes(speciesCount))
        throw new BadRequestException('Số loài phải từ 1 đến 3.');
    }
    const { ask, group } = choice;
    if (ask !== undefined && (mode !== 'quiz' || !ASKS.includes(ask)))
      throw new BadRequestException('Chỉ Đố nhanh chọn được kiểu câu: Trộn, Nhìn hình, Nhìn tên.');
    // A retry copies its questions, so a style would be ignored.
    if (ask !== undefined && reviewOf)
      throw new BadRequestException('Không chọn kiểu câu khi làm lại câu sai.');
    if (group !== undefined) {
      if (!GROUPS.includes(group)) throw new BadRequestException('Nhóm loài không hợp lệ.');
      if (revisionId || reviewOf || reviewTargets || mode === 'review')
        throw new BadRequestException(
          'Không chọn nhóm loài cùng với một loài, làm lại câu sai hoặc Ôn tập.',
        );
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
      choice,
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
    language: Kind,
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
    { ask = 'mix', group }: RoundChoice = {},
  ): Promise<{ id: string; timeBudgetMs: number | null; questionCount: number }> {
    const kind = LEGS.find((k) => k === language);
    if (
      ![...QUICK_MODES, 'flashcard', 'match', 'hs', 'full', 'review'].includes(mode) ||
      kind === undefined
    )
      throw new BadRequestException('Chế độ/hướng học không hợp lệ.');
    // A code is worked out, not recognised at a glance.
    if (mode === 'hsform') timed = false;
    const release = await this.catalog.current(actor);
    const showPhoto = seesIdentification(actor.role);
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
      // The answer to one code names the other codes of the species, so those are asked last.
      const last: typeof slots = [];
      const coded = new Set<string>();
      const pool = board ? await this.reviewPool(release.id, reviewTargets) : [];
      let codeRows: RoundRow[] | undefined;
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
        const code = category === 'hs' ? codeOf(target.targetId) : null;
        if (code) {
          // Planned here over one array of rows, so that many due codes read the deck once.
          codeRows ??= await this.codeRows(release);
          const [pick] = planCodes({
            candidates: codeRows,
            pool: codeRows,
            max: 1,
            order: 'random',
            only: code,
            prefer: isApproved,
          });
          if (!pick && serverChosen) continue;
          if (!pick)
            throw new BadRequestException('Mục ôn không còn đủ dữ liệu trong bộ hiện hành.');
          const species = speciesOf(pick.target);
          (coded.has(species) ? last : slots).push(() =>
            codeQuestion(pick, release.internal, showPhoto),
          );
          coded.add(species);
          taken++;
          continue;
        }
        const revision = await this.db.revision.findFirst({
          where: {
            itemId: itemOf(target.targetId),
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
      questions = [...slots, ...last].map((make) => make());
    } else if (reviewOf) {
      const old = await this.session(actor, reviewOf);
      questions = old.questions
        .filter((q) => q.attempt && !(q.attempt.result as { correct: boolean }).correct)
        .map((q) => q.private as unknown as PrivateQuestion)
        // A retry answers the guide steps again: the old session's picks stay in that session.
        .map((q) =>
          q.steps ? { ...q, steps: q.steps.map((st) => ({ ...st, picked: undefined })) } : q,
        )
        // A retry is not a quick round, nor one to play again: no per-question clock, no setup.
        .map((q) => ({ ...q, quick: undefined, setup: undefined }))
        .map((q) => (q.board ? retryBoard(q) : q));
      if (!questions.length) throw new BadRequestException('Không có câu cần làm lại.');
      if (old.releaseId !== release.id)
        throw new ConflictException('Bộ học đã đổi; lịch sử cũ giữ riêng.');
      retryOf = old.id;
    } else {
      const base = playableWhere(release.id);
      /** Too little data; every such message starts with "Chưa". */
      const tooSmall = (message: string) =>
        new BadRequestException(
          group
            ? message.replace(/^Chưa/, 'Nhóm loài này chưa').replace(' cho bộ này', '')
            : message,
        );
      // The overview counts rounds over the whole deck, so a learner's own round plans over it too.
      // Review builds make one question each and keep a sample of 100.
      const whole = mode === 'lookalike' || (own && !NO_DISTRACTORS.includes(mode));
      let pool: RoundRow[];
      let candidates: RoundRow[];
      let askedIds: string[];
      if (whole) {
        const select = roundSelect(mode, kind, group);
        pool = shuffled(roundRows(await this.db.revision.findMany({ where: base, select })));
        candidates = inGroup(pool, group);
        askedIds = candidates.map((r) => r.id);
      } else {
        const playable = await this.db.revision.findMany({
          where: base,
          select: { id: true, itemId: true, ...(group ? { data: true } : {}) },
        });
        const asked = inGroup(
          playable.map((r) => ({ ...r, data: 'data' in r ? r.data : null })),
          group,
        );
        askedIds = asked.map((r) => r.id);
        // In a sample, media-bearing ids are placed first so large releases cannot drop them;
        // the remaining rows still fill it as distractor names.
        const statusFilter = release.internal ? {} : { status: 'approved' };
        const mediaAsset =
          mode === 'listening'
            ? { role: 'pronunciation', nameKind: kind, revokedAt: null, ...statusFilter }
            : mode === 'image'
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
        // A flashcard round over several species loads exactly those, in playing order; without a
        // count it is one species, and an HS round needs none.
        const poolIds = speciesCount
          ? await this.flashcardIds(actor, asked, revisionId, speciesCount)
          : orderPoolIds(
              askedIds,
              mediaIds,
              revisionId,
              NO_DISTRACTORS.includes(mode) ? 1 : undefined,
            );
        // The group is known by now, so its column is not read again.
        const loaded = new Map(
          roundRows(
            await this.db.revision.findMany({
              where: { id: { in: poolIds } },
              select: roundSelect(mode, kind),
            }),
          ).map((r) => [r.id, r]),
        );
        pool = poolIds.flatMap((id) => loaded.get(id) ?? []);
        candidates = pool;
      }
      const selected = revisionId ? candidates.find((r) => r.id === revisionId) : candidates[0];
      if (!selected) throw tooSmall('Chưa có mục đủ bốn tên để học.');
      const first = focusTarget ? selected : undefined;
      const order = 'random' as const;
      // A refusal advises only what would open over the same species.
      const opens = (style: Ask) => quizCount(candidates, pool, style, release.internal) > 0;
      const otherStyles = () => {
        const styles = ask === 'photo' ? (['mix', 'name'] as const).filter(opens) : [];
        const labels = styles.map((style) => ASK_LABELS[style]);
        return labels.length ? ` Có thể chọn kiểu ${labels.join(' hoặc ')}.` : '';
      };
      const matchOpens = () =>
        openSize(
          planMatch({ candidates, pool, kinds: LEGS, max: BOARD_SPECIES, order: 'fixed' }).species,
        ) > 0;
      if (mode === 'flashcard' || mode === 'full') {
        for (const { species: r, kind: k } of planFlashcards(speciesCount ? pool : [selected])) {
          const n = r.names.find((n) => n.kind === k)!;
          const audio = r.media.find((m) => usableAudio(m.asset, k, release.internal));
          questions.push({
            type: 'flashcard',
            targetId: r.itemId,
            skill: `name:${k}`,
            front: labelOf(r, 'vi'),
            prompt: `Tên ${k === 'en' ? 'tiếng Anh' : k === 'ja' ? 'tiếng Nhật' : 'khoa học'}`,
            reveal: {
              label: n.label,
              pronunciation: n.pronunciation,
              source: n.source,
              audioAssetId: audio?.asset.id ?? null,
            },
            explanation: 'Tự đánh giá, không tính vào tỷ lệ chấm tự động.',
          });
        }
      }
      if (mode === 'match' || mode === 'full') {
        const boards = board && mode === 'match';
        const { species, spare } = planMatch({
          candidates,
          pool,
          kinds: boards ? LEGS : [kind],
          max: boards ? BOARD_SPECIES : mode === 'match' ? ROUND_MAX : FULL_MATCH_PAIRS,
          order,
          first: revisionId || mode === 'full' ? selected : undefined,
        });
        if (species.length < ROUND_MIN) throw tooSmall('Chưa đủ 3 cặp tên không mơ hồ.');
        if (boards) {
          const seats = species.map(boardSpecies);
          LEGS.forEach((k, leg) => {
            const decoys = spare.length ? [labelOf(spare[leg % spare.length], k)] : [];
            questions.push(boardQuestion(k, seats, decoys));
          });
        } else questions.push(pairsQuestion(species, kind));
      }
      // Throwaway builds of a review keep the short round; a learner's own quick round is longer.
      const roundMax = own && QUICK_MODES.includes(mode) ? QUICK_ROUND_MAX : ROUND_MAX;
      if (mode === 'quiz') {
        const round = planQuiz({
          candidates,
          pool,
          ask,
          internal: release.internal,
          max: roundMax,
          order,
        });
        if (round.length < ROUND_MIN) throw tooSmall(QUIZ_TOO_SMALL[ask] + otherStyles());
        for (const { target, form, options, asset } of round)
          questions.push(quizQuestion(target, form, options, asset));
      }
      if (mode === 'hsform') {
        const round = planCodes({
          candidates,
          pool: pool.filter((r) => showsTrade(r, release.internal)),
          max: roundMax,
          order,
          prefer: isApproved,
        });
        if (round.length < ROUND_MIN) throw tooSmall('Chưa đủ mã HS theo dạng hàng để mở lượt.');
        for (const pick of round) questions.push(codeQuestion(pick, release.internal, showPhoto));
      }
      if (mode === 'listening') {
        const { voice, round } = planListening({
          candidates,
          kind,
          internal: release.internal,
          max: roundMax,
          order,
          first,
        });
        if (round.length < ROUND_MIN) throw tooSmall('Chưa đủ 3 tên khác nhau để luyện nghe.');
        for (const { row: r, asset } of round) {
          const others = shuffled(round.filter((o) => o.row.id !== r.id)).slice(
            0,
            OPTION_COUNT - 1,
          );
          questions.push({
            type: 'listening',
            targetId: r.itemId + '/listening/' + kind,
            skill: 'listening',
            ...optionsOf(r, shuffled([r, ...others.map((o) => o.row)]), kind, ['vi']),
            ...(voice === 'recording' && asset
              ? {
                  prompt: 'Nghe bản thu, chọn đúng tên',
                  assetId: asset.id,
                  explanation: 'Đối chiếu bản thu với tên đã được cấp quyền trong bộ học.',
                  source: (asset.metadata as { source: string }).source,
                }
              : {
                  prompt: 'Nghe giọng máy, chọn đúng tên',
                  voice: { kind, text: labelOf(r, kind) },
                  explanation: 'Giọng máy trên thiết bị, chỉ để tham khảo cách đọc.',
                }),
          });
        }
      }
      if (mode === 'image' || mode === 'lookalike') {
        // A review needs only the question of its own species: a mixed quiz may have asked the one
        // photo of a deck.
        const round = planImages({
          candidates: first ? [first] : candidates,
          pool,
          internal: release.internal,
          max: roundMax,
          order,
          lookalike: mode === 'lookalike' ? buildLookalikeIndex(pool) : undefined,
        });
        if (first && !round.some((q) => q.options.length >= OPTION_MIN))
          throw tooSmall('Chưa đủ ảnh hoặc tên khác nhau để ôn loài này.');
        if (!first && round.length < ROUND_MIN)
          throw tooSmall(
            mode === 'lookalike'
              ? 'Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm.' +
                  (opens('mix') ? ' Có thể học Đố nhanh.' : '')
              : 'Chưa đủ 3 ảnh gốc hợp lệ của 3 mục.' +
                  (matchOpens() ? ' Có thể học Ghép tên.' : ''),
          );
        for (const { target: r, asset, options } of round)
          questions.push({
            type: 'image',
            targetId: r.itemId,
            skill: 'image',
            prompt: PHOTO_PROMPTS.vi,
            assetId: asset.id,
            ...optionsOf(r, options, 'vi', ['en', 'ja']),
            explanation: (r.data as { identification: string }).identification,
            source: photoSource(asset),
          });
      }
      if (mode === 'hs' || mode === 'full') {
        const availableScenarios = await this.db.tradeScenario.findMany({
          where: playableCasesWhere(askedIds, release.internal),
          include: { tariff: true },
          orderBy: { id: 'asc' },
        });
        const scenarios = selectHsCases(availableScenarios, focusCaseId);
        if (scenarios.length < ROUND_MIN) throw tooSmall('Chưa đủ 3 hồ sơ HS cho bộ này.');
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
    if (own && (group || mode === 'quiz' || mode === 'listening')) {
      const setup: RoundSetup = {
        ...(mode === 'quiz' ? { ask } : {}),
        ...(group ? { group } : {}),
        ...(mode === 'listening' ? { kind } : {}),
      };
      questions = questions.map((q) => ({ ...q, setup }));
    }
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
  /** The species of a release whose HS codes may be asked, as a round of codes loads them. */
  private async codeRows(release: { id: string; internal: boolean }): Promise<RoundRow[]> {
    const rows = await this.db.revision.findMany({
      where: playableWhere(release.id),
      select: roundSelect('hsform', 'en'),
    });
    return roundRows(rows).filter((r) => showsTrade(r, release.internal));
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
          // A photo hidden since the round began is dropped like a missing one.
          if (q.assetId && (needsMedia(q) || seesIdentification(actor.role))) {
            const a = await this.db.mediaAsset.findUnique({ where: { id: q.assetId } });
            if (!a || a.revokedAt) unavailable = needsMedia(q);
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
            ...(q.setup ? { setup: q.setup } : {}),
            ...(q.asked ? { asked: q.asked } : {}),
            ...(q.answerLang ? { answerLang: q.answerLang } : {}),
            ...(q.goods ? { goods: q.goods } : {}),
            unavailable,
            result: resultFor(actor.role, row.attempt?.result),
            ...(q.steps?.length ? { steps: viewSteps(q.steps, !!row.attempt) } : {}),
            ...(q.board ? { board: boardView(q.board) } : {}),
          };
        }),
      ),
    };
  }
  /**
   * The browser reports a timed question on: its image is visible, its sound has started in a quick
   * listening round, or its name is on screen in a name question. The first call stamps `shownAt`
   * (later calls, and calls for an answered question, change nothing); every call returns the
   * clock: the question's own in a quick round, the pooled one otherwise.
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
    const graded = await this.gradeOnce(actor, sessionId, questionId, key, answer);
    const result = resultFor(actor.role, graded) as typeof graded;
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
    if (q.assetId && needsMedia(q)) {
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
      // The label of a code question holds the answer, which a skip does not give away.
      targetLabel:
        q.type === 'code' && scored.skipped
          ? q.prompt
          : (q.targetName ??
            q.front ??
            q.options?.find((o) => o.id === q.correct)?.label ??
            q.prompt.split('\n')[0]),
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
      ...(q.optionUses && !scored.skipped ? { optionUses: q.optionUses } : {}),
      ...(q.photoSource && !scored.skipped ? { photoSource: q.photoSource } : {}),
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
