import { ApiProperty } from '@nestjs/swagger';
import { GOALS } from './daily';
import { GROUPS, type Group } from './groups';
import type { Ask, Lang } from './quiz';
export class NameResponse {
  @ApiProperty() kind!: string;
  @ApiProperty() label!: string;
  @ApiProperty() source!: string;
  @ApiProperty({ nullable: true }) pronunciation!: string | null;
}
export class MediaResponse {
  @ApiProperty() id!: string;
  @ApiProperty() role!: string;
  @ApiProperty({ nullable: true }) nameKind!: string | null;
  @ApiProperty() approved!: boolean;
}
export class HsFormResponse {
  @ApiProperty({ description: 'Product form.' }) form!: string;
  @ApiProperty({ example: '0304.87' }) hs6!: string;
  @ApiProperty() source!: string;
}
export class CitesResponse {
  @ApiProperty({ enum: ['listed', 'not_listed'] }) status!: 'listed' | 'not_listed';
  @ApiProperty({ required: false, enum: ['I', 'II', 'III'], description: 'Only when listed.' })
  appendix?: 'I' | 'II' | 'III';
  @ApiProperty() source!: string;
  @ApiProperty({ description: 'YYYY-MM-DD' }) checkedAt!: string;
  @ApiProperty({ required: false }) note?: string;
}
export class DroppedMediaResponse {
  @ApiProperty({ enum: ['audio', 'photo'] }) kind!: 'audio' | 'photo';
  @ApiProperty({ nullable: true, type: String, description: 'Whose name the recording says.' })
  nameKind!: string | null;
}
export class SavedItemResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Nothing differs from `fromRevisionId`: `id` is that revision.' })
  unchanged!: boolean;
  @ApiProperty({
    type: [DroppedMediaResponse],
    description:
      'Not copied: recordings whose name changed, or not yet approved and now without a reading text; identification photos when the scientific name changed. Revoked ones are not listed.',
  })
  dropped!: DroppedMediaResponse[];
}
export class CatalogItemResponse {
  @ApiProperty() revisionId!: string;
  @ApiProperty() externalId!: string;
  @ApiProperty() sku!: string;
  @ApiProperty() group!: string;
  @ApiProperty({ type: [NameResponse] }) names!: NameResponse[];
  @ApiProperty({ type: [String] }) forms!: string[];
  @ApiProperty() identification!: string;
  @ApiProperty() note!: string;
  @ApiProperty({ required: false, nullable: true, type: String }) taxonomicGroup!: string | null;
  @ApiProperty({ required: false, nullable: true, type: String }) family!: string | null;
  @ApiProperty({ required: false, nullable: true, type: String }) familyVi!: string | null;
  @ApiProperty({ required: false, type: [String] }) enAliases!: string[];
  @ApiProperty({ required: false, nullable: true, type: String }) jaKanji!: string | null;
  @ApiProperty({ required: false, nullable: true, type: String }) jaTrade!: string | null;
  @ApiProperty({
    type: [HsFormResponse],
    description: 'HS codes by product form; empty while unapproved outside an internal release.',
  })
  hsForms!: HsFormResponse[];
  @ApiProperty({
    type: CitesResponse,
    nullable: true,
    description: 'Null when not checked, or unapproved outside an internal release.',
  })
  cites!: CitesResponse | null;
  @ApiProperty({
    description: 'The revision is approved; otherwise its codes and CITES are drafts.',
  })
  tradeReviewed!: boolean;
  @ApiProperty({ type: [MediaResponse] }) media!: MediaResponse[];
}
export class OverviewGroupsResponse {
  @ApiProperty() fish!: number;
  @ApiProperty() crustacean!: number;
  @ApiProperty() mollusc!: number;
  @ApiProperty() other!: number;
  @ApiProperty() none!: number;
}
export class CatalogPageResponse {
  @ApiProperty() releaseId!: string;
  @ApiProperty() internal!: boolean;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() total!: number;
  @ApiProperty({ type: [CatalogItemResponse] }) items!: CatalogItemResponse[];
  @ApiProperty({
    type: OverviewGroupsResponse,
    description:
      'Items per taxonomic group for the current q/learnable/group filters, ignoring taxon.',
  })
  groups!: OverviewGroupsResponse;
}
export class OverviewItemResponse {
  @ApiProperty() revisionId!: string;
  @ApiProperty() itemId!: string;
  @ApiProperty() vi!: string;
  @ApiProperty() scientific!: string;
  @ApiProperty({ nullable: true, type: String }) taxonomicGroup!: string | null;
  @ApiProperty({ nullable: true, type: String }) imageId!: string | null;
}
const Count = (description?: string) => ApiProperty({ type: 'integer', minimum: 0, description });
export class QuizCountsResponse {
  @Count() mix!: number;
  @Count() photo!: number;
  @Count() name!: number;
  @Count('Photo questions among those of `mix`; they need fewer photos than a `photo` round.')
  mixPhotos!: number;
}
export class ListeningCountResponse {
  @Count() count!: number;
  @ApiProperty({
    enum: ['recording', 'device'],
    description: 'What the round plays; `device` needs a voice of that language on the device.',
  })
  voice!: 'recording' | 'device';
}
export class ListeningCountsResponse {
  @ApiProperty({ type: ListeningCountResponse }) en!: ListeningCountResponse;
  @ApiProperty({ type: ListeningCountResponse }) ja!: ListeningCountResponse;
  @ApiProperty({ type: ListeningCountResponse }) scientific!: ListeningCountResponse;
}
export class PracticeScopeResponse {
  @ApiProperty({ enum: GROUPS, nullable: true, description: 'Null for the whole deck.' })
  group!: Group | null;
  @Count('Playable species in the scope, not the size of a round.') species!: number;
  @Count('Cards of a round of up to three species, without a chosen one.') flashcard!: number;
  @Count('Species on the board of a matching round, not its questions.') match!: number;
  @ApiProperty({ type: QuizCountsResponse }) quiz!: QuizCountsResponse;
  @Count() lookalike!: number;
  @Count() hs!: number;
  @Count('Questions of an `hsform` round.') codes!: number;
  @ApiProperty({ type: ListeningCountsResponse }) listening!: ListeningCountsResponse;
}
export class CatalogOverviewResponse {
  @ApiProperty() releaseId!: string;
  @ApiProperty() internal!: boolean;
  @ApiProperty() learnable!: number;
  @ApiProperty({ type: OverviewGroupsResponse }) groups!: OverviewGroupsResponse;
  @ApiProperty() hsCases!: number;
  @ApiProperty() imageQuizAvailable!: boolean;
  @ApiProperty() lookalikeAvailable!: boolean;
  @ApiProperty({ type: [OverviewItemResponse] }) items!: OverviewItemResponse[];
  @ApiProperty({
    type: [PracticeScopeResponse],
    description:
      'What each game would hold now, in questions unless a field says otherwise: the whole deck, then each group with species. 0 means a start is a 400; otherwise it holds at least this many while the content is unchanged.',
  })
  practice!: PracticeScopeResponse[];
}
export class SignedUrlResponse {
  @ApiProperty() url!: string;
  @ApiProperty() expiresIn!: number;
}
export type VoiceKind = 'en' | 'ja' | 'scientific';
export class VoiceResponse {
  @ApiProperty({ enum: ['en', 'ja', 'scientific'] }) kind!: VoiceKind;
  @ApiProperty() text!: string;
}
export class OptionResponse {
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
}
export class ScoreStepResponse {
  @ApiProperty() prompt!: string;
  @ApiProperty() picked!: string;
  @ApiProperty() correct!: boolean;
  @ApiProperty() correctOption!: string;
  @ApiProperty({ required: false }) trap?: string;
}
export class StepResponse {
  @ApiProperty() prompt!: string;
  @ApiProperty({ type: [OptionResponse] }) options!: OptionResponse[];
  @ApiProperty({ required: false, description: 'Committed steps only.' }) picked?: string;
  @ApiProperty({ required: false, description: 'Committed steps only.' }) correct?: boolean;
  @ApiProperty({ required: false, description: 'Committed steps only.' }) correctOption?: string;
  @ApiProperty({ required: false, description: 'Committed steps only, when the step has one.' })
  trap?: string;
}
export class StepResultResponse {
  @ApiProperty({ description: 'Zero-based step index.' }) step!: number;
  @ApiProperty({ description: 'The stored first pick (final).' }) picked!: string;
  @ApiProperty() correct!: boolean;
  @ApiProperty() correctOption!: string;
  @ApiProperty({ required: false }) trap?: string;
  @ApiProperty({ description: 'Every guide step of the case is committed.' })
  allCommitted!: boolean;
}
export class BoardPickResponse {
  @ApiProperty() left!: string;
  @ApiProperty() correct!: boolean;
}
export class BoardResponse {
  @ApiProperty({ enum: ['en', 'ja', 'scientific'], description: 'Language of the right column.' })
  kind!: string;
  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    description: 'Solved pairs only: left id to right id.',
  })
  solved!: Record<string, string>;
  @ApiProperty({
    type: [BoardPickResponse],
    description: 'Every pick in order; the first pick of a left id is the one that counts.',
  })
  picks!: BoardPickResponse[];
}
export class PairResultResponse {
  @ApiProperty() left!: string;
  @ApiProperty() right!: string;
  @ApiProperty() correct!: boolean;
  @ApiProperty({ type: BoardResponse }) board!: BoardResponse;
  @ApiProperty({ description: 'Every left is solved: submit `{ board: true }` to close the leg.' })
  allSolved!: boolean;
}
export class PointsResponse {
  @ApiProperty({ description: '10 for a correct answer, else 0.' }) base!: number;
  @ApiProperty({
    description:
      'One per whole second left on the server clock, 0 to 9; 0 when untimed or never shown.',
  })
  speed!: number;
}
export class ScoreResponse {
  @ApiProperty() answered!: boolean;
  @ApiProperty() skipped!: boolean;
  @ApiProperty() correct!: boolean;
  @ApiProperty() selfRated!: boolean;
  @ApiProperty({
    required: false,
    description:
      'The clock ran out (client or server): graded wrong, logged like a skip (no review schedule).',
  })
  timedOut?: boolean;
  @ApiProperty({
    type: PointsResponse,
    required: false,
    description: 'Quick rounds only: 0/0 when wrong, timed out or skipped.',
  })
  points?: PointsResponse;
  @ApiProperty({
    selfRequired: false,
    type: 'object',
    additionalProperties: {
      type: 'object',
      properties: {
        vi: { type: 'string' },
        en: { type: 'string' },
        ja: { type: 'string' },
        scientific: { type: 'string' },
      },
    },
    description:
      'Quick rounds only, not skipped: secondary names by option id (en and ja; vi for listening; in a quiz every language but the one of the options).',
  })
  optionNames?: Record<string, { vi?: string; en?: string; ja?: string; scientific?: string }>;
  @ApiProperty({
    selfRequired: false,
    type: 'object',
    additionalProperties: { type: 'string' },
    description:
      'Questions of type `code` only, not skipped: by option id, a species and product form the code is for, ending in "(nháp)" when it was not approved.',
  })
  optionUses?: Record<string, string>;
  @ApiProperty() questionId!: string;
  @ApiProperty() targetId!: string;
  @ApiProperty({
    description:
      'The Vietnamese name in a quiz, with the code after it in a question of type `code` (its prompt when skipped); else the front, the right option or the prompt.',
  })
  targetLabel!: string;
  @ApiProperty() skill!: string;
  @ApiProperty() contentVersion!: string;
  @ApiProperty() at!: string;
  @ApiProperty() explanation!: string;
  @ApiProperty({ required: false }) source?: string;
  @ApiProperty({
    required: false,
    description:
      'Questions of type `code` with a photo, not skipped: credit of the photo (`source` is that of the code).',
  })
  photoSource?: string;
  @ApiProperty({ required: false }) correctOption?: string;
  @ApiProperty({ required: false, type: Object }) correctPairs?: Record<string, string>;
  @ApiProperty({
    required: false,
    type: [ScoreStepResponse],
    description: 'HS cases with guide steps, not skipped: every step with its feedback.',
  })
  steps?: ScoreStepResponse[];
  @ApiProperty({
    required: false,
    type: () => [ReviewProgressResponse],
    description: 'Account students only: review rows this answer touched, read after the write.',
  })
  progress?: ReviewProgressResponse[];
}
export class ReviewProgressResponse {
  @ApiProperty() targetId!: string;
  @ApiProperty() skill!: string;
  @ApiProperty() stage!: number;
  @ApiProperty({ description: 'Effective next due date (ISO).' }) dueAt!: string;
  @ApiProperty({ enum: [0, 1, 2, 3, 4] }) level!: 0 | 1 | 2 | 3 | 4;
}
export class SessionSummaryEntryResponse {
  @ApiProperty() targetId!: string;
  @ApiProperty() label!: string;
  @ApiProperty() correct!: boolean;
  @ApiProperty() skipped!: boolean;
  @ApiProperty({
    nullable: true,
    type: Number,
    description: 'Null for invite-code sessions, skipped entries and items without a schedule.',
  })
  nextReviewInDays!: number | null;
}
export class SessionSummaryResponse {
  @ApiProperty({ description: 'Graded entries (a matching question counts once per pair).' })
  total!: number;
  @ApiProperty({ description: 'Entries answered correctly (not skipped).' }) caught!: number;
  @ApiProperty({ type: [SessionSummaryEntryResponse] }) entries!: SessionSummaryEntryResponse[];
}
export class QuickResponse {
  @ApiProperty({ nullable: true, type: Number, description: 'Null for an untimed round.' })
  limitMs!: number | null;
  @ApiProperty({
    nullable: true,
    type: Number,
    description:
      'Null when untimed; the whole limit until shown, then what the server clock leaves.',
  })
  remainingMs!: number | null;
}
export class RoundSetupResponse {
  @ApiProperty({ required: false, enum: ['mix', 'photo', 'name'], description: 'Quiz only.' })
  ask?: Ask;
  @ApiProperty({
    required: false,
    enum: GROUPS,
    description: 'The group the round was limited to.',
  })
  group?: Group;
  @ApiProperty({
    required: false,
    enum: ['en', 'ja', 'scientific'],
    description: 'Listening only.',
  })
  kind?: Lang;
}
export class AskedNameResponse {
  @ApiProperty() text!: string;
  @ApiProperty({ enum: ['en', 'ja', 'scientific'] }) lang!: Lang;
}
export class GoodsResponse {
  @ApiProperty() vi!: string;
  @ApiProperty() scientific!: string;
  @ApiProperty({ description: 'Product form.' }) form!: string;
  @ApiProperty({ description: 'The code comes from an approved revision.' }) reviewed!: boolean;
}
export class QuestionResponse {
  @ApiProperty() id!: string;
  @ApiProperty() type!: string;
  @ApiProperty() prompt!: string;
  @ApiProperty({ required: false }) front?: string;
  @ApiProperty({
    type: [OptionResponse],
    required: false,
    description: 'HS cases with guide steps: absent until every step is committed.',
  })
  options?: OptionResponse[];
  @ApiProperty({ type: [OptionResponse], required: false }) left?: OptionResponse[];
  @ApiProperty({ type: [OptionResponse], required: false }) right?: OptionResponse[];
  @ApiProperty({ type: [OptionResponse], required: false }) followUps?: OptionResponse[];
  @ApiProperty({ required: false }) catalog?: string;
  @ApiProperty({ type: SignedUrlResponse, required: false }) image?: SignedUrlResponse;
  @ApiProperty({ type: SignedUrlResponse, required: false }) audio?: SignedUrlResponse;
  @ApiProperty({
    type: VoiceResponse,
    required: false,
    description: 'Listening without a recording: the app reads `text` aloud with the device voice.',
  })
  voice?: VoiceResponse;
  @ApiProperty({
    type: QuickResponse,
    required: false,
    description:
      "Quick rounds only (image, lookalike, listening, quiz, hsform): this question's own clock.",
  })
  quick?: QuickResponse;
  @ApiProperty({
    type: RoundSetupResponse,
    required: false,
    description:
      'What to send to play such a round again, the same on every question. Quiz, listening and rounds of one group only; not on retries and reviews.',
  })
  setup?: RoundSetupResponse;
  @ApiProperty({
    type: AskedNameResponse,
    required: false,
    description: 'Questions of type `name` only: the name to find the species of.',
  })
  asked?: AskedNameResponse;
  @ApiProperty({
    required: false,
    enum: ['vi', 'en', 'ja', 'scientific'],
    description: 'Quiz questions only: language of the options.',
  })
  answerLang?: 'vi' | Lang;
  @ApiProperty({
    type: GoodsResponse,
    required: false,
    description: 'Questions of type `code` only: the goods to find the HS code of.',
  })
  goods?: GoodsResponse;
  @ApiProperty({
    description: 'The photo or sound is gone; never for type `code`, whose photo is an extra.',
  })
  unavailable!: boolean;
  @ApiProperty({
    type: ScoreResponse,
    required: false,
    description: 'Present only after this question was submitted.',
  })
  result?: ScoreResponse;
  @ApiProperty({
    type: [StepResponse],
    required: false,
    description:
      'HS guide steps: committed steps with feedback, then the current step without answers.',
  })
  steps?: StepResponse[];
  @ApiProperty({
    type: BoardResponse,
    required: false,
    description:
      'Match questions graded pair by pair. Legs of one round share left ids; a right option may belong to no left.',
  })
  board?: BoardResponse;
}
export class SessionClockResponse {
  @ApiProperty({
    description:
      '10 s for a quick question (its own clock); 15 s per image question for a pooled clock.',
  })
  budgetMs!: number;
  @ApiProperty({ description: 'Time on screen so far (shown to answer, or to now).' })
  usedMs!: number;
  @ApiProperty({ description: 'Budget minus used, never negative.' }) remainingMs!: number;
}
export class GameResponse {
  @ApiProperty() id!: string;
  @ApiProperty() releaseId!: string;
  @ApiProperty() mode!: string;
  @ApiProperty() internal!: boolean;
  @ApiProperty() expiresAt!: string;
  @ApiProperty({
    type: SessionClockResponse,
    required: false,
    description: 'Timed sessions started before quick rounds only: the pooled server clock.',
  })
  clock?: SessionClockResponse;
  @ApiProperty({ type: [QuestionResponse] }) questions!: QuestionResponse[];
}
export class RevealResponse {
  @ApiProperty({ type: SignedUrlResponse, required: false, nullable: true })
  audio?: SignedUrlResponse | null;
  @ApiProperty() label!: string;
  @ApiProperty({ nullable: true }) pronunciation!: string | null;
  @ApiProperty() source!: string;
  @ApiProperty({ nullable: true }) audioAssetId!: string | null;
}
export class AuthMeResponse {
  @ApiProperty() role!: string;
  @ApiProperty() internal!: boolean;
  @ApiProperty() csrf!: string;
  @ApiProperty() expiresAt!: string;
  @ApiProperty({ required: false, description: 'Account sessions only.' }) userId?: string;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    description: 'Account sessions only.',
  })
  displayName?: string | null;
  @ApiProperty({ required: false, description: 'Account sessions only.' })
  mustChangePassword?: boolean;
  @ApiProperty({ description: 'Self-signup and email password reset are open (SELF_SIGNUP).' })
  signupEnabled!: boolean;
}
/** 202 of the email-code requests: identical whether or not the email has an account. */
export class EmailCodeRequestedResponse {
  @ApiProperty({ enum: [true] }) ok!: true;
}
export class MeResponse {
  @ApiProperty() username!: string;
  @ApiProperty({ nullable: true, type: String }) displayName!: string | null;
  @ApiProperty() role!: string;
  @ApiProperty() mustChangePassword!: boolean;
  @ApiProperty({ required: false, enum: GOALS, description: 'Students only.' })
  dailyGoal?: number;
}
/** The rotated session after a password change (same fields as /auth/me) plus `changed`. */
export class PasswordChangedResponse extends AuthMeResponse {
  @ApiProperty() changed!: boolean;
}
export class CreatedUserResponse {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiProperty() role!: string;
  @ApiProperty({ nullable: true, type: String }) displayName!: string | null;
  @ApiProperty() mustChangePassword!: boolean;
}
export class CastTargetResponse {
  @ApiProperty() targetId!: string;
  @ApiProperty() skill!: string;
}
export class CastPlanResponse {
  @ApiProperty({ enum: ['review', 'flashcard', 'done'] }) kind!: 'review' | 'flashcard' | 'done';
  @ApiProperty({ required: false, type: [CastTargetResponse], description: 'kind = review.' })
  targets?: CastTargetResponse[];
  @ApiProperty({ required: false, description: 'kind = flashcard.' }) revisionId?: string;
}
export class SkillProgressResponse {
  @ApiProperty({ enum: ['en', 'ja', 'scientific', 'hs'] }) key!: 'en' | 'ja' | 'scientific' | 'hs';
  @ApiProperty() label!: string;
  @ApiProperty() done!: number;
  @ApiProperty() total!: number;
}
export class MeHomeResponse {
  @ApiProperty() releaseId!: string;
  @ApiProperty() internal!: boolean;
  @ApiProperty() learnable!: number;
  @ApiProperty({ type: [OverviewItemResponse] }) haul!: OverviewItemResponse[];
  @ApiProperty({ type: CastPlanResponse }) cast!: CastPlanResponse;
  @ApiProperty({ description: 'Active review rows whose effective due date is now or earlier.' })
  due!: number;
  @ApiProperty({ type: [SkillProgressResponse] }) skills!: SkillProgressResponse[];
  @ApiProperty({
    nullable: true,
    type: String,
    description: 'Latest unexpired session of this login that still has unanswered questions.',
  })
  activeSessionId!: string | null;
}
export class ReviewEntryResponse {
  @ApiProperty() targetId!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Null for HS cases.' })
  itemId!: string | null;
  @ApiProperty({
    description:
      'For a HS code by product form the species and "mã HS"; only a manager reading a learner gets the code there.',
  })
  label!: string;
  @ApiProperty() skill!: string;
  @ApiProperty() stage!: number;
  @ApiProperty({ description: 'Effective due date (ISO).' }) dueAt!: string;
}
export class MeReviewResponse {
  @ApiProperty({ type: [ReviewEntryResponse], description: 'Due now, earliest first.' })
  due!: ReviewEntryResponse[];
  @ApiProperty({ type: [ReviewEntryResponse], description: 'Due later, earliest first.' })
  scheduled!: ReviewEntryResponse[];
}
export class MasteryCountsResponse {
  @ApiProperty() unlearned!: number;
  @ApiProperty() level1!: number;
  @ApiProperty() level2!: number;
  @ApiProperty() level3!: number;
  @ApiProperty() level4!: number;
}
export class SessionHistoryResponse {
  @ApiProperty() sessionId!: string;
  @ApiProperty() at!: string;
  @ApiProperty() mode!: string;
  @ApiProperty() answered!: number;
  @ApiProperty() firstTry!: number;
  @ApiProperty() selfRated!: number;
  @ApiProperty({ nullable: true, type: Number }) percent!: number | null;
}
export class StreakResponse {
  @ApiProperty() current!: number;
  @ApiProperty() longest!: number;
  @ApiProperty() studiedToday!: boolean;
}
export class BadgeResponse {
  @ApiProperty() id!: string;
  @ApiProperty() label!: string;
  @ApiProperty({ nullable: true, type: String }) earnedAt!: string | null;
}
export class AchievementsResponse {
  @ApiProperty({ type: StreakResponse }) streak!: StreakResponse;
  @ApiProperty({ type: [BadgeResponse] }) badges!: BadgeResponse[];
}
export class FiguresResponse {
  @ApiProperty() answered!: number;
  @ApiProperty({ nullable: true, type: Number }) firstTryPercent!: number | null;
  @ApiProperty() selfRated!: number;
}
export class MeProgressResponse {
  @ApiProperty({ type: [SkillProgressResponse] }) skills!: SkillProgressResponse[];
  @ApiProperty({ type: MasteryCountsResponse }) mastery!: MasteryCountsResponse;
  @ApiProperty({ type: [SessionHistoryResponse], description: 'Latest five, newest first.' })
  sessions!: SessionHistoryResponse[];
  @ApiProperty({ type: AchievementsResponse }) achievements!: AchievementsResponse;
  @ApiProperty({ type: FiguresResponse }) figures!: FiguresResponse;
}
export class LevelStepResponse {
  @ApiProperty() name!: string;
  @ApiProperty({ description: 'Points at which the level starts.' }) from!: number;
}
export class LevelResponse extends LevelStepResponse {
  @ApiProperty({ type: LevelStepResponse, nullable: true, description: 'Null at the top level.' })
  next!: LevelStepResponse | null;
}
export class DayCountResponse {
  @ApiProperty({ description: 'Vietnam day, YYYY-MM-DD.' }) day!: string;
  @ApiProperty() answered!: number;
}
export class QuestRewardResponse {
  @ApiProperty() code!: string;
  @ApiProperty() label!: string;
  @ApiProperty() points!: number;
}
export class QuestResponse extends QuestRewardResponse {
  @ApiProperty({ description: 'Capped at the target.' }) done!: number;
  @ApiProperty() target!: number;
  @ApiProperty({ description: 'Awarded; it stays so for the day.' }) completed!: boolean;
}
export class DailyRoundResponse {
  @ApiProperty({ description: 'Answer points of the round, without quests.' }) points!: number;
  @ApiProperty({ description: 'This round reached the goal of a day it touched.' })
  goalReached!: boolean;
  @ApiProperty({
    nullable: true,
    type: String,
    description:
      'Vietnam day of that goal, YYYY-MM-DD; the latest of two. Can be earlier than `day`.',
  })
  goalDay!: string | null;
  @ApiProperty() goalIsToday!: boolean;
  @ApiProperty({ type: [QuestRewardResponse], description: 'Quests this round completed.' })
  quests!: QuestRewardResponse[];
  @ApiProperty({ nullable: true, type: String, description: 'Name of the level reached.' })
  levelUp!: string | null;
  @ApiProperty({ description: 'Vietnam day of the last answer, YYYY-MM-DD.' }) day!: string;
  @ApiProperty() isToday!: boolean;
  @ApiProperty({ description: 'Answers of the whole `day`, other rounds included.' })
  answered!: number;
  @ApiProperty({ enum: GOALS, description: 'The current goal.' }) goal!: number;
}
export class MeDailyResponse {
  @ApiProperty({ enum: GOALS }) goal!: number;
  @ApiProperty() answeredToday!: number;
  @ApiProperty({ description: 'Lifetime total, quests included.' }) points!: number;
  @ApiProperty({ type: LevelResponse }) level!: LevelResponse;
  @ApiProperty({ type: [DayCountResponse], description: 'Seven days, oldest first, today last.' })
  days!: DayCountResponse[];
  @ApiProperty({
    type: [QuestResponse],
    description: "Today's quests; provisional until the day's first answer.",
  })
  quests!: QuestResponse[];
  @ApiProperty({
    required: false,
    nullable: true,
    type: DailyRoundResponse,
    description: 'Only with `session`; null when the session has no answers of this student.',
  })
  round?: DailyRoundResponse | null;
}
export class MeMasteryEntryResponse {
  @ApiProperty({ enum: ['new', 'due', 'learning'] }) status!: 'new' | 'due' | 'learning';
  @ApiProperty({ enum: [0, 1, 2, 3, 4] }) level!: 0 | 1 | 2 | 3 | 4;
}
export class ManagerLearnerResponse {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiProperty({ nullable: true, type: String }) displayName!: string | null;
  @ApiProperty() disabled!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ nullable: true, type: String }) lastLoginAt!: string | null;
}
export class LearnerSessionResponse {
  @ApiProperty({ description: 'Game session id (the session itself may already be deleted).' })
  id!: string;
  @ApiProperty() mode!: string;
  @ApiProperty() startedAt!: string;
  @ApiProperty() lastActivityAt!: string;
  @ApiProperty({ nullable: true, type: String }) endedAt!: string | null;
  @ApiProperty({ nullable: true, enum: ['completed', 'timeout'], type: String })
  endReason!: 'completed' | 'timeout' | null;
  @ApiProperty({
    enum: ['completed', 'timeout', 'active', 'abandoned'],
    description:
      'completed/timeout once ended; otherwise active with activity in the last 30 min, else abandoned.',
  })
  status!: 'completed' | 'timeout' | 'active' | 'abandoned';
  @ApiProperty() answered!: number;
  @ApiProperty() total!: number;
  @ApiProperty() timedOut!: number;
  @ApiProperty() timed!: boolean;
  @ApiProperty({
    description: 'Short label from the User-Agent, e.g. "Safari · iPhone", or "Không rõ".',
  })
  device!: string;
}
export class LearnerSessionsResponse {
  @ApiProperty({ type: [LearnerSessionResponse], description: 'Newest first, at most 20.' })
  sessions!: LearnerSessionResponse[];
}
export class ClientEventResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['error', 'unhandledrejection', 'api'] })
  kind!: 'error' | 'unhandledrejection' | 'api';
  @ApiProperty({ maxLength: 200, description: 'Plain text; URLs without query or hash.' })
  message!: string;
  @ApiProperty({ nullable: true, type: String, description: 'Path only (no query or hash).' })
  page!: string | null;
  @ApiProperty() at!: string;
  @ApiProperty({
    nullable: true,
    type: String,
    description: "The learner's own game session the event happened in, when known.",
  })
  sessionId!: string | null;
  @ApiProperty({ description: 'Short label from the User-Agent, as for sessions.' })
  device!: string;
}
export class ClientEventsResponse {
  @ApiProperty({ type: [ClientEventResponse], description: 'Newest first, at most 20.' })
  events!: ClientEventResponse[];
}
export class LearnerRowResponse {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiProperty({ nullable: true, type: String }) displayName!: string | null;
  @ApiProperty() disabled!: boolean;
  @ApiProperty() learning!: number;
  @ApiProperty() solid!: number;
  @ApiProperty({ nullable: true, type: Number }) avgLevel!: number | null;
  @ApiProperty({ nullable: true, type: String }) lastStudyAt!: string | null;
  @ApiProperty() overdue!: number;
  @ApiProperty() sessions7d!: number;
}
export class LearnerPageResponse {
  @ApiProperty({ type: [LearnerRowResponse] }) items!: LearnerRowResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
}
export class AdminUserRowResponse {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiProperty({ nullable: true, type: String }) displayName!: string | null;
  @ApiProperty() role!: string;
  @ApiProperty() disabled!: boolean;
  @ApiProperty() mustChangePassword!: boolean;
  @ApiProperty() createdAt!: string;
  @ApiProperty({ nullable: true, type: String }) lastLoginAt!: string | null;
}
export class AdminUserPageResponse {
  @ApiProperty({ type: [AdminUserRowResponse] }) items!: AdminUserRowResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
}
export class TemporaryPasswordResponse {
  @ApiProperty({ description: 'Shown once; never stored or logged in clear.' })
  temporaryPassword!: string;
}
export class DeletedUserResponse {
  @ApiProperty() deleted!: boolean;
}
export class BulkUserResultRowResponse {
  @ApiProperty({ description: '1-based position in the submitted rows.' }) line!: number;
  @ApiProperty() username!: string;
  @ApiProperty({ enum: ['created', 'duplicate', 'invalid'] })
  status!: 'created' | 'duplicate' | 'invalid';
  @ApiProperty({
    required: false,
    description:
      'Why the row was not created. `invalid` also covers a transient server error on that row (retry it) and an expired session.',
  })
  message?: string;
  @ApiProperty({
    required: false,
    description: 'Only for a generated password on a real run; shown once, never stored in clear.',
  })
  temporaryPassword?: string;
}
export class BulkCreateUsersResponse {
  @ApiProperty() dryRun!: boolean;
  @ApiProperty() created!: number;
  @ApiProperty({ description: 'Rows with status duplicate.' }) skipped!: number;
  @ApiProperty({ description: 'Rows with status invalid.' }) failed!: number;
  @ApiProperty({ type: [BulkUserResultRowResponse] }) rows!: BulkUserResultRowResponse[];
}
export class FeedbackCreatedResponse {
  @ApiProperty() id!: string;
  @ApiProperty() createdAt!: string;
}
export class FeedbackContextResponse {
  @ApiProperty({ required: false }) userAgent?: string;
  @ApiProperty({ required: false }) viewport?: string;
  @ApiProperty({ required: false }) sessionId?: string;
  @ApiProperty({ required: false }) questionId?: string;
  @ApiProperty({ required: false }) targetLabel?: string;
  @ApiProperty({
    required: false,
    description:
      "Server-derived from the sender's own question (private target id); ignored when sent.",
  })
  targetId?: string;
  @ApiProperty({
    required: false,
    description: 'Server-derived label of the item behind the question; ignored when sent.',
  })
  itemLabel?: string;
}
export class FeedbackSenderResponse {
  @ApiProperty({ enum: ['student', 'trial'] }) type!: 'student' | 'trial';
  @ApiProperty({ required: false, description: 'Student accounts only.' }) username?: string;
  @ApiProperty({
    required: false,
    nullable: true,
    type: String,
    description: 'Student accounts only.',
  })
  displayName?: string | null;
}
export class FeedbackItemResponse {
  @ApiProperty() id!: string;
  @ApiProperty({ enum: ['bug', 'content', 'idea'] }) kind!: 'bug' | 'content' | 'idea';
  @ApiProperty({ description: 'Plain text as sent; render escaped.' }) message!: string;
  @ApiProperty() page!: string;
  @ApiProperty({ type: FeedbackContextResponse }) context!: FeedbackContextResponse;
  @ApiProperty() createdAt!: string;
  @ApiProperty() seen!: boolean;
  @ApiProperty({ nullable: true, type: String }) seenAt!: string | null;
  @ApiProperty({ type: FeedbackSenderResponse }) sender!: FeedbackSenderResponse;
}
export class FeedbackPageResponse {
  @ApiProperty({ type: [FeedbackItemResponse] }) items!: FeedbackItemResponse[];
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
}
export class FeedbackSeenResponse {
  @ApiProperty() id!: string;
  @ApiProperty() seen!: boolean;
}
export class SkillAccuracyResponse {
  @ApiProperty() skill!: string;
  @ApiProperty() attempts!: number;
  @ApiProperty() correct!: number;
}
export class ReportSummaryResponse {
  @ApiProperty({ description: 'Distinct students with a non-skipped answer in the last 7 days.' })
  activeLearners7d!: number;
  @ApiProperty({ description: 'Distinct sessions in the selected window.' }) sessions!: number;
  @ApiProperty({ type: [SkillAccuracyResponse] }) accuracyBySkill!: SkillAccuracyResponse[];
}
export class WeakRowResponse {
  @ApiProperty() targetId!: string;
  @ApiProperty() skill!: string;
  @ApiProperty() label!: string;
  @ApiProperty() learners!: number;
  @ApiProperty() attempts!: number;
  @ApiProperty() wrong!: number;
  @ApiProperty({ description: 'wrong / attempts, rounded to 3 decimals.' }) wrongRate!: number;
}
export class ReportResponse {
  @ApiProperty({ enum: ['7', '30', 'all'] }) days!: '7' | '30' | 'all';
  @ApiProperty() generatedAt!: string;
  @ApiProperty({ type: ReportSummaryResponse }) summary!: ReportSummaryResponse;
  @ApiProperty({
    type: [WeakRowResponse],
    description: 'At least 3 first attempts by 2 learners; most-missed first, at most 50.',
  })
  weakest!: WeakRowResponse[];
}
