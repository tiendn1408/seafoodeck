import { Body, Controller, HttpException, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiCreatedResponse, ApiProperty, ApiTags } from '@nestjs/swagger';
import { Db } from './db';
import { FeedbackContextResponse, FeedbackCreatedResponse } from './contract';
import { FEEDBACK_KINDS, itemLabelOf, parseFeedback, type LabelledQuestion } from './feedback';
import { AccessGuard, ActorRequest, requireRole } from './security';

export const FEEDBACK_PER_HOUR = 10;
/** Abuse cap across all senders: invite codes can open many sessions. */
export const FEEDBACK_GLOBAL_PER_HOUR = 200;
export const FEEDBACK_TOO_MANY = 'Bạn đã gửi quá nhiều góp ý; thử lại sau.';
const HOUR = 3_600_000;

/** Documentation only: the body is validated by parseFeedback (unknown context keys dropped). */
class FeedbackBody {
  @ApiProperty({ enum: FEEDBACK_KINDS }) kind!: string;
  @ApiProperty({ minLength: 1, maxLength: 1000, description: 'Trimmed; plain text.' })
  message!: string;
  @ApiProperty({ maxLength: 200 }) page!: string;
  @ApiProperty({
    required: false,
    type: FeedbackContextResponse,
    description: 'Each value at most 200 characters; other keys are dropped.',
  })
  context?: FeedbackContextResponse;
}

/**
 * In-app feedback from the learner site (account students and invite-code trial sessions).
 * Limited to FEEDBACK_PER_HOUR per AuthSession and FEEDBACK_GLOBAL_PER_HOUR in total, counted in
 * the database. When the context names a question of the sender's own session, the server adds
 * `targetId` and `itemLabel` (session and question ids expire; the client label is generic).
 */
@ApiTags('Feedback')
@UseGuards(AccessGuard)
@ApiCookieAuth('seafoodeck_session')
@Controller('feedback')
export class FeedbackController {
  constructor(private db: Db) {}
  /** Overridable clock so tests can pin time. */
  now = () => Date.now();

  @ApiBody({ type: FeedbackBody })
  @ApiCreatedResponse({ type: FeedbackCreatedResponse })
  @Post()
  async create(@Req() req: ActorRequest, @Body() body: unknown) {
    requireRole(req, ['learner', 'student']);
    const input = parseFeedback(body);
    const now = this.now();
    const since = new Date(now - HOUR);
    const recent = await this.db.feedback.count({
      where: { actorId: req.actor.id, createdAt: { gte: since } },
    });
    if (recent >= FEEDBACK_PER_HOUR) throw new HttpException(FEEDBACK_TOO_MANY, 429);
    const everyone = await this.db.feedback.count({ where: { createdAt: { gte: since } } });
    if (everyone >= FEEDBACK_GLOBAL_PER_HOUR) throw new HttpException(FEEDBACK_TOO_MANY, 429);
    const { sessionId, questionId } = input.context;
    const question =
      sessionId && questionId
        ? await this.db.question.findFirst({
            where: { id: questionId, sessionId, session: { actorId: req.actor.id } },
          })
        : null;
    const item = question?.private as unknown as LabelledQuestion | undefined;
    // Server keys are set after the client whitelist, so a client can never supply them.
    const context = item
      ? { ...input.context, targetId: item.targetId, itemLabel: itemLabelOf(item) }
      : input.context;
    const row = await this.db.feedback.create({
      data: {
        actorId: req.actor.id,
        userId: req.actor.userId ?? null,
        role: req.actor.role,
        kind: input.kind,
        message: input.message,
        page: input.page,
        context,
        createdAt: new Date(now),
      },
    });
    return { id: row.id, createdAt: row.createdAt.toISOString() };
  }
}
