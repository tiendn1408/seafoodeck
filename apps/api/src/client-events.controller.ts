import { Body, Controller, HttpCode, HttpException, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBody,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiProperty,
  ApiTags,
} from '@nestjs/swagger';
import { Db } from './db';
import {
  CLIENT_EVENT_KINDS,
  CLIENT_EVENT_MESSAGE_MAX,
  CLIENT_EVENT_PAGE_MAX,
  CLIENT_EVENT_SESSION_ID_MAX,
  CLIENT_EVENTS_PER_HOUR,
  parseClientEvent,
} from './client-events';
import { clipUserAgent } from './session-log';
import { AccessGuard, ActorRequest, requireRole } from './security';

export const CLIENT_EVENTS_TOO_MANY = 'Quá nhiều sự kiện; thử lại sau.';
const HOUR = 3_600_000;

/** Documentation only: the body is validated by parseClientEvent (other keys dropped). */
class ClientEventBody {
  @ApiProperty({ enum: CLIENT_EVENT_KINDS }) kind!: string;
  @ApiProperty({
    minLength: 1,
    description: `Cut to ${CLIENT_EVENT_MESSAGE_MAX} characters; query and hash of URLs removed.`,
  })
  message!: string;
  @ApiProperty({
    required: false,
    description: `Path only: origin, query and hash removed, cut to ${CLIENT_EVENT_PAGE_MAX}.`,
  })
  page?: string;
  @ApiProperty({
    required: false,
    maxLength: CLIENT_EVENT_SESSION_ID_MAX,
    description: "Kept only when it is the student's own game session.",
  })
  sessionId?: string;
}

/**
 * Browser errors from the learner site (account students only): uncaught errors, unhandled
 * promise rejections and failed session start/answer requests. Capped at CLIENT_EVENTS_PER_HOUR
 * per AuthSession (counted in the database); the JSON body is capped at 4 kB in main.ts. The
 * User-Agent comes from the request header, never from the body.
 */
@ApiTags('Client events')
@UseGuards(AccessGuard)
@ApiCookieAuth('seafoodeck_session')
@Controller('client-events')
export class ClientEventsController {
  constructor(private db: Db) {}
  /** Overridable clock so tests can pin time. */
  now = () => Date.now();

  @ApiBody({ type: ClientEventBody })
  @ApiNoContentResponse({ description: 'Stored.' })
  @HttpCode(204)
  @Post()
  async create(@Req() req: ActorRequest, @Body() body: unknown): Promise<void> {
    requireRole(req, ['student']);
    const userId = req.actor.userId;
    if (!userId) throw new HttpException('Tài khoản không có quyền thao tác này.', 403);
    const input = parseClientEvent(body);
    const now = this.now();
    const recent = await this.db.clientEvent.count({
      where: { actorId: req.actor.id, at: { gte: new Date(now - HOUR) } },
    });
    if (recent >= CLIENT_EVENTS_PER_HOUR) throw new HttpException(CLIENT_EVENTS_TOO_MANY, 429);
    const own = input.sessionId
      ? await this.db.sessionLog.findFirst({
          where: { id: input.sessionId, userId },
          select: { id: true },
        })
      : null;
    await this.db.clientEvent.create({
      data: {
        userId,
        actorId: req.actor.id,
        sessionId: own ? input.sessionId : null,
        kind: input.kind,
        message: input.message,
        page: input.page,
        userAgent: clipUserAgent(req.headers?.['user-agent']),
        at: new Date(now),
      },
    });
  }
}
