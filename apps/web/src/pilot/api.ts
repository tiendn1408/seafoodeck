export interface AuthView {
  role: string;
  internal: boolean;
  csrf: string;
  expiresAt: string;
  userId?: string;
  displayName?: string | null;
  mustChangePassword?: boolean;
  /** `GET /auth/me`: self-service signup and password reset by email are open. */
  signupEnabled?: boolean;
}
/** An HS code of a species in one product form, like 0304.87. */
export interface HsForm {
  form: string;
  hs6: string;
  source: string;
}
export interface Cites {
  status: 'listed' | 'not_listed';
  /** Only when listed. */
  appendix?: 'I' | 'II' | 'III';
  source: string;
  /** A plain day, YYYY-MM-DD. */
  checkedAt: string;
  note?: string;
}
export interface CatalogItem {
  revisionId: string;
  externalId: string;
  sku: string;
  group: string;
  names: { kind: string; label: string; source: string; pronunciation: string | null }[];
  forms: string[];
  identification: string;
  note: string;
  media: { id: string; role: string; nameKind: string | null; approved: boolean }[];
  taxonomicGroup?: 'fish' | 'crustacean' | 'mollusc' | 'other' | null;
  family?: string | null;
  familyVi?: string | null;
  enAliases?: string[];
  jaKanji?: string | null;
  jaTrade?: string | null;
  /** Here and below: absent from an older API. */
  hsForms?: HsForm[];
  /** Null: nobody has checked this species, which is not the same as not listed. */
  cites?: Cites | null;
  /** False: the codes and the CITES record come from an unapproved revision. */
  tradeReviewed?: boolean;
}
/** What each game would hold now, counted by the server; 0 means a start is refused. */
export interface Scope {
  /** Null for the whole deck. A newer API may name a group this version does not know. */
  group: string | null;
  /** Species that can be studied, not the size of a round. */
  species: number;
  /** Cards. */
  flashcard: number;
  /** Species on the board. */
  match: number;
  /** Here and below: questions (HS: cases). */
  quiz: Record<Ask, number> & {
    /** Photo questions among those of `mix`: some even when `photo` is closed. */
    mixPhotos: number;
  };
  lookalike: number;
  hs: number;
  /** Questions on HS codes by product form; absent from an older API. */
  codes?: number;
  /** `device`: without recordings, this device needs a voice for the language. */
  listening: Record<MatchKind, { count: number; voice: 'recording' | 'device' }>;
}
export interface CatalogOverview {
  releaseId: string;
  internal: boolean;
  learnable: number;
  groups: { fish: number; crustacean: number; mollusc: number; other: number; none: number };
  hsCases: number;
  imageQuizAvailable?: boolean;
  lookalikeAvailable?: boolean;
  /** The whole deck, then each group with species; absent from an older API. */
  practice?: Scope[];
  items: {
    revisionId: string;
    /** Item row id (uuid): same as the learning targetId. */
    itemId: string;
    vi: string;
    scientific: string;
    taxonomicGroup: 'fish' | 'crustacean' | 'mollusc' | 'other' | null;
    imageId: string | null;
  }[];
}
export interface CatalogPage {
  releaseId: string;
  internal: boolean;
  page: number;
  limit: number;
  total: number;
  items: CatalogItem[];
  /** Items per taxonomic group for the current search, ignoring the taxon filter. */
  groups?: { fish: number; crustacean: number; mollusc: number; other: number; none: number };
}
export interface Score {
  targetLabel?: string;
  at?: string;
  items?: { targetId: string; correct: boolean; label?: string }[];
  answered: boolean;
  skipped: boolean;
  correct: boolean;
  selfRated: boolean;
  questionId: string;
  targetId: string;
  skill: string;
  contentVersion: string;
  explanation: string;
  source?: string;
  correctOption?: string;
  correctPairs?: Record<string, string>;
  /** HS cases with guide steps, not skipped: every step with its feedback (option ids). */
  steps?: ScoreStep[];
  /** Present for account students: review rows this answer touched. */
  progress?: ProgressEntry[];
  /** Client-only: a self-rating shown before the server confirmed it (see submitQueue). */
  provisional?: boolean;
  /** The answer was graded as a timeout (sent as one, or forced by the server clock). */
  timedOut?: boolean;
  /** Quick rounds: points earned (0/0 unless correct). */
  points?: { base: number; speed: number };
  /** Quick rounds: secondary names of the options, present once the question has a result. */
  optionNames?: Record<string, OtherNames>;
  /** Code questions, not skipped: a species and product form of each option, by option id. */
  optionUses?: Record<string, string>;
  /** Code questions with a photo, not skipped: its credit; `source` is that of the code. */
  photoSource?: string;
}
/** A species' names by language; the language already on screen is left out. */
export type OtherNames = { vi?: string; en?: string; ja?: string; scientific?: string };
export type MasteryLevel = 0 | 1 | 2 | 3 | 4;
export interface ProgressEntry {
  targetId: string;
  skill: string;
  stage: number;
  dueAt: string;
  level: MasteryLevel;
}
export interface OverviewItem {
  revisionId: string;
  itemId: string;
  vi: string;
  scientific: string;
  taxonomicGroup: string | null;
  imageId: string | null;
}
export type CastPlan =
  | { kind: 'review'; targets: { targetId: string; skill: string }[] }
  | { kind: 'flashcard'; revisionId: string }
  | { kind: 'done' };
export interface SkillProgress {
  key: 'en' | 'ja' | 'scientific' | 'hs';
  label: string;
  done: number;
  total: number;
}
export interface MeHome {
  releaseId: string;
  internal: boolean;
  learnable: number;
  haul: OverviewItem[];
  cast: CastPlan;
  due: number;
  skills: SkillProgress[];
  activeSessionId: string | null;
}
export interface MeReviewEntry {
  targetId: string;
  /** Catalog item of an item target; null for HS cases. */
  itemId: string | null;
  label: string;
  skill: string;
  stage: number;
  /** Effective due date (ISO). */
  dueAt: string;
}
export interface MeReview {
  due: MeReviewEntry[];
  scheduled: MeReviewEntry[];
}
export interface MeBadge {
  id: string;
  label: string;
  earnedAt: string | null;
}
export interface MeSessionRow {
  sessionId: string;
  at: string;
  mode: string;
  answered: number;
  firstTry: number;
  selfRated: number;
  percent: number | null;
}
export interface MeProgress {
  skills: SkillProgress[];
  /** Species count per mastery level. */
  mastery: { unlearned: number; level1: number; level2: number; level3: number; level4: number };
  sessions: MeSessionRow[];
  achievements: {
    streak: { current: number; longest: number; studiedToday: boolean };
    badges: MeBadge[];
  };
  figures: { answered: number; firstTryPercent: number | null; selfRated: number };
}
export type DailyGoal = 10 | 20 | 30;
/** `GET /me/daily`: today's goal and quests, lifetime points and the last 7 days. */
export interface MeDaily {
  goal: DailyGoal;
  answeredToday: number;
  /** Lifetime total, quests included. */
  points: number;
  level: { name: string; from: number; next: { name: string; from: number } | null };
  /** 7 days, oldest first; the last one is today. */
  days: { day: string; answered: number }[];
  quests: {
    code: string;
    label: string;
    done: number;
    target: number;
    points: number;
    /** The only sign that a quest is done; the numbers alone do not say so. */
    completed: boolean;
  }[];
  /** Only with `?session=`: what that round earned; null when unknown or not the caller's. */
  round?: null | {
    points: number;
    goalReached: boolean;
    /** The day that goal belongs to; a round across midnight can end on a later `day`. */
    goalDay: string | null;
    goalIsToday: boolean;
    quests: { code: string; label: string; points: number }[];
    levelUp: string | null;
    day: string;
    isToday: boolean;
    answered: number;
    goal: number;
  };
}
export type MeMastery = Record<string, { status: 'new' | 'due' | 'learning'; level: MasteryLevel }>;
export interface SessionSummaryResponse {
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
export interface Option {
  id: string;
  label: string;
}
export interface ScoreStep {
  prompt: string;
  picked: string;
  correct: boolean;
  correctOption: string;
  trap?: string;
}
/**
 * An HS guide step in the session view. `picked`, `correct`, `correctOption` and `trap` are
 * present on committed steps only; the current step has its prompt and options alone.
 */
export interface ApiStep {
  prompt: string;
  options: Option[];
  picked?: string;
  correct?: boolean;
  correctOption?: string;
  trap?: string;
}
/** Answer of `POST /learning/sessions/:id/questions/:qid/steps/:n`. */
export interface StepResult {
  step: number;
  picked: string;
  correct: boolean;
  correctOption: string;
  trap?: string;
  allCommitted: boolean;
}
export type MatchKind = 'en' | 'ja' | 'scientific';
/** "Đố nhanh": photo and name questions mixed, or one of the two. */
export type Ask = 'mix' | 'photo' | 'name';
/** What a round was started with, on each of its questions; "Chơi lại" sends it again. */
export interface RoundSetup {
  ask?: Ask;
  group?: string;
  /** Listening: the language read aloud. */
  kind?: MatchKind;
}
/** What a code question asks about. `reviewed`: its codes were approved. */
export interface Goods {
  vi: string;
  scientific: string;
  form: string;
  reviewed: boolean;
}
export interface AskedName {
  text: string;
  lang: MatchKind;
}
/** Options of a new session; what is left out is the app's choice. */
export interface StartOptions extends RoundSetup {
  /** One species; the API refuses it together with `group`. */
  revisionId?: string;
  reviewOf?: string;
  reviewTargets?: { targetId: string; skill: string }[];
  limit?: number;
  /** Flashcards: species in the round, three cards each. */
  speciesCount?: number;
  /** Not sent: the round follows "Chơi lại", so its first question takes the focus. */
  replay?: boolean;
}
/** `refused`: a 400, the data does not allow this round (any more). `failed`: anything else. */
export type StartOutcome = 'opened' | 'refused' | 'failed';
/** The error note is shown by the app itself; nothing comes back from a kind that may not study. */
export type StartSession = (mode: string, options?: StartOptions) => Promise<StartOutcome | void>;
/** A match question graded pair by pair. A wrong pick does not say which name was tried. */
export interface BoardView {
  /** Language of the right column. */
  kind: MatchKind;
  /** Solved pairs, left id to right id. */
  solved: Record<string, string>;
  /** Every pick in order; the first one per left is the one that counts. */
  picks: { left: string; correct: boolean }[];
}
/** Answer of `POST /learning/sessions/:id/questions/:qid/pairs`. */
export interface PairResult {
  left: string;
  right: string;
  correct: boolean;
  board: BoardView;
  allSolved: boolean;
}
export interface ApiQuestion {
  id: string;
  type: string;
  prompt: string;
  front?: string;
  /** HS cases with guide steps: absent until every step is committed. */
  options?: Option[];
  /** HS guide steps: committed steps with feedback, then the current step without answers. */
  steps?: ApiStep[];
  left?: Option[];
  right?: Option[];
  /** Match questions graded pair by pair; absent on those answered with all pairs at once. */
  board?: BoardView;
  followUps?: Option[];
  catalog?: string;
  image?: { url: string; expiresIn: number };
  audio?: { url: string; expiresIn: number };
  /** Listening without a recording: read `text` aloud with the device voice. */
  voice?: { kind: 'en' | 'ja' | 'scientific'; text: string };
  /** Quick rounds: per-question clock; `null` means untimed. */
  quick?: { limitMs: number | null; remainingMs: number | null };
  /** `quiz`, listening, and any round limited to a group; absent from an older API. */
  setup?: RoundSetup;
  /** Name questions: the name asked about, which the prompt repeats. */
  asked?: AskedName;
  /** Code questions only. */
  goods?: Goods;
  /** `quiz`: the language of the options. */
  answerLang?: 'vi' | MatchKind;
  unavailable: boolean;
  result?: Score;
}
export interface Game {
  id: string;
  releaseId: string;
  internal: boolean;
  mode: string;
  expiresAt: string;
  questions: ApiQuestion[];
  /** Present for a timed session: the server's clock when this view was read. */
  clock?: SessionClock;
}
/** The server clock of a timed session (session view, and `POST .../questions/:qid/shown`). */
export interface SessionClock {
  budgetMs: number;
  usedMs: number;
  remainingMs: number;
}
export interface Reveal {
  audio?: { url: string; expiresIn: number } | null;
  label: string;
  pronunciation: string | null;
  source: string;
  audioAssetId: string | null;
}
export type FeedbackKind = 'bug' | 'content' | 'idea';
/** Body of `POST /feedback`. Context keys the server keeps; each value ≤ 200 characters. */
export interface FeedbackRequest {
  kind: FeedbackKind;
  message: string;
  page: string;
  context?: {
    userAgent?: string;
    viewport?: string;
    sessionId?: string;
    questionId?: string;
    targetLabel?: string;
  };
}
/** Answer of `POST /feedback` (201). */
export interface FeedbackCreated {
  id: string;
  createdAt: string;
}
export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    /** A timeout refused while the server clock still runs (409): the server's time left. */
    public remainingMs?: number,
  ) {
    super(message);
  }
}
let csrf = '';
export function setCsrf(value: string) {
  csrf = value;
}
/** The current CSRF token (for requests sent outside `api`, such as the error reporter). */
export function csrfToken(): string {
  return csrf;
}
type ApiFailureReporter = (method: string, path: string, status: number) => void;
let failureReporter: ApiFailureReporter | null = null;
/**
 * Called for every failed request (status 0 when the server could not be reached; never for an
 * abort). Only the method, the path and the status are passed: never the body or the answer.
 */
export function setApiFailureReporter(fn: ApiFailureReporter | null): () => void {
  failureReporter = fn;
  return () => {
    if (fn && failureReporter === fn) failureReporter = null;
  };
}
function failed(method: string, path: string, status: number) {
  try {
    failureReporter?.(method, path, status);
  } catch {
    // A reporter must never change how a request fails.
  }
}
type AuthRequiredHandler = (code: string) => void;
let authRequired: AuthRequiredHandler | null = null;
/** Called for any API response carrying code MUST_CHANGE_PASSWORD. */
export function setAuthRequiredHandler(fn: AuthRequiredHandler | null): () => void {
  authRequired = fn;
  return () => {
    if (fn && authRequired === fn) authRequired = null;
  };
}
let unauthorized: (() => void) | null = null;
/**
 * Called for a 401 on any route behind the sign-in (the session is gone: expired, revoked or the
 * account was locked). Login and logout answer 401 for their own reasons and never call it.
 */
export function setUnauthorizedHandler(fn: (() => void) | null): () => void {
  unauthorized = fn;
  return () => {
    if (fn && unauthorized === fn) unauthorized = null;
  };
}
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
  method?: 'POST' | 'PATCH' | 'DELETE',
): Promise<T> {
  let response: Response;
  const verb = body === undefined ? 'GET' : (method ?? 'POST');
  try {
    response = await fetch('/api/v1' + path, {
      method: verb,
      credentials: 'same-origin',
      headers:
        body === undefined
          ? {}
          : {
              ...(body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
              'X-CSRF-Token': csrf,
            },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    failed(verb, path, 0);
    throw new ApiError('Không kết nối được máy chủ. Kiểm tra mạng và thử lại.', 0);
  }
  // 204 (for example `POST /auth/reset/confirm`) has no body to read.
  if (response.status === 204) return undefined as T;
  let data;
  try {
    data = await response.json();
  } catch {
    failed(verb, path, response.status);
    throw new ApiError(
      'API trả phản hồi không hợp lệ; kiểm tra proxy và máy chủ.',
      response.status,
    );
  }
  if (!response.ok) {
    failed(verb, path, response.status);
    const code = typeof data?.code === 'string' ? data.code : undefined;
    if (code === 'MUST_CHANGE_PASSWORD') authRequired?.(code);
    if (response.status === 401 && !path.startsWith('/auth/')) unauthorized?.();
    throw new ApiError(
      Array.isArray(data.message)
        ? data.message.join('; ')
        : (data.message ?? 'Không thực hiện được yêu cầu.'),
      response.status,
      code,
      typeof data?.remainingMs === 'number' ? data.remainingMs : undefined,
    );
  }
  return data;
}
export const vi = (item: CatalogItem) => item.names.find((n) => n.kind === 'vi')?.label ?? item.sku;
export function readLocal<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
}
export function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Answer of the two code requests (always 202 with this body, whether or not a mail went out). */
export interface CodeRequested {
  ok: true;
}
/** `POST /auth/signup/request`: sends a 6-digit code to the email (202). Name and password go with the code. */
export function requestSignup(body: { email: string }) {
  return api<CodeRequested>('/auth/signup/request', body);
}
/** `POST /auth/signup/verify`: creates the student and signs in (the session is rotated). */
export function verifySignup(body: {
  email: string;
  code: string;
  displayName: string;
  password: string;
}) {
  return api<AuthView>('/auth/signup/verify', body);
}
/** `POST /auth/reset/request`: sends a reset code if a student account has this email (202). */
export function requestReset(body: { email: string }) {
  return api<CodeRequested>('/auth/reset/request', body);
}
/** `POST /auth/reset/confirm` (204): sets the new password and ends every session; no sign-in. */
export function confirmReset(body: { email: string; code: string; newPassword: string }) {
  return api<void>('/auth/reset/confirm', body);
}
