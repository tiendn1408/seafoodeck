import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  ApiProperty,
  ApiQuery,
  ApiTags,
  getSchemaPath,
} from '@nestjs/swagger';
import { Db } from './db';
import { localMinute, toCsv } from './csv';
import {
  ClientEventsResponse,
  FeedbackPageResponse,
  FeedbackSeenResponse,
  ReportResponse,
  LearnerPageResponse,
  LearnerSessionsResponse,
  ManagerLearnerResponse,
  MeMasteryEntryResponse,
  MeProgressResponse,
  MeReviewResponse,
} from './contract';
import { ProgressService } from './progress.service';
import type { LearnerMetrics } from './progress-manager';
import { inLast7Days } from './progress-manager';
import { AccessGuard, ActorRequest, requireManager } from './security';
import { buildReport, REPORT_DAYS, windowStart, type ReportDays } from './report';
import { deviceLabel, sessionStatus } from './session-log';
import { codeOf } from './targets';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const bool = ({ value }: { value: unknown }) => value === true || value === 'true';
export const LEARNER_SORTS = [
  'name',
  'lastStudyAt',
  'learning',
  'solid',
  'avgLevel',
  'overdue',
  'sessions7d',
] as const;
type LearnerSort = (typeof LEARNER_SORTS)[number];
export const LEARNER_FILTERS = ['idle7d', 'overdue', 'disabled'] as const;
export const MAX_LEARNER_LIMIT = 200;
export const DEFAULT_LEARNER_LIMIT = 50;
export const SESSION_LOG_LIMIT = 20;
export const CLIENT_EVENT_LOG_LIMIT = 20;

export class LearnersQuery {
  @ApiProperty({ required: false, enum: LEARNER_SORTS, default: 'lastStudyAt' })
  @IsOptional()
  @IsIn(LEARNER_SORTS)
  sort?: LearnerSort;
  @ApiProperty({ required: false, enum: ['asc', 'desc'] })
  @IsOptional()
  @IsIn(['asc', 'desc'])
  dir?: 'asc' | 'desc';
  @ApiProperty({
    required: false,
    enum: LEARNER_FILTERS,
    description: 'idle7d: no answer in 7 days (never-studied included); overdue; disabled.',
  })
  @IsOptional()
  @IsIn(LEARNER_FILTERS)
  filter?: (typeof LEARNER_FILTERS)[number];
  @ApiProperty({ required: false, maxLength: 80 })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(80)
  q?: string;
  @ApiProperty({ required: false, default: 1, minimum: 1, maximum: 1_000_000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page?: number;
  @ApiProperty({ required: false, default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;
  @ApiProperty({ required: false, default: false })
  @Transform(bool)
  @IsOptional()
  includeDisabled?: boolean;
}

export const FEEDBACK_STATUSES = ['new', 'seen', 'all'] as const;
export const DEFAULT_FEEDBACK_LIMIT = 20;
export const MAX_FEEDBACK_LIMIT = 100;
export class FeedbackQuery {
  @ApiProperty({ required: false, enum: FEEDBACK_STATUSES, default: 'new' })
  @IsOptional()
  @IsIn(FEEDBACK_STATUSES)
  status?: (typeof FEEDBACK_STATUSES)[number];
  @ApiProperty({ required: false, default: 1, minimum: 1, maximum: 1_000_000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page?: number;
  @ApiProperty({ required: false, default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
export class FeedbackSeenDto {
  @ApiProperty() @IsBoolean() seen!: boolean;
}
const DAY = 86_400_000;
const daysOf = (value: string | undefined): ReportDays => {
  if (value === undefined) return '30';
  if ((REPORT_DAYS as readonly string[]).includes(value)) return value as ReportDays;
  throw new BadRequestException('Khoảng thời gian chỉ nhận 7, 30 hoặc all.');
};

interface LearnerRow extends LearnerMetrics {
  id: string;
  username: string;
  displayName: string | null;
  disabled: boolean;
}
const collator = new Intl.Collator('vi', { sensitivity: 'base' });
const lower = (s: string) => s.toLowerCase();
const sortKey = (r: LearnerRow, sort: LearnerSort): number | string | null =>
  sort === 'name'
    ? r.displayName?.trim() || r.username
    : sort === 'lastStudyAt'
      ? r.lastStudyAt === null
        ? null
        : Date.parse(r.lastStudyAt)
      : r[sort];
const posInt = (v: unknown, fallback: number, max: number) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : fallback;
};

/**
 * Read-only per-learner views for managers and admins. Progress reuses ProgressService, so each
 * response is the same JSON `/me/*` returns for that learner. Only `student` accounts are
 * addressable (any other id, including the caller's, is 404); locked students stay visible.
 */
@ApiTags('Manager')
@ApiExtraModels(MeMasteryEntryResponse)
@UseGuards(AccessGuard)
@ApiCookieAuth('seafoodeck_session')
@Controller('manager')
export class ManagerController {
  constructor(
    private db: Db,
    private svc: ProgressService,
  ) {}
  /** Overridable clock so tests can pin time. */
  now = () => Date.now();

  /**
   * Every matching student with figures. `q`, locked state and the filters run in memory over the
   * already-loaded student set (pilot scale), so `%`/`_` in `q` are literal and nothing reaches SQL.
   * Queries: students, progress rows, non-skipped attempts (+ the fixed catalog reads), whatever
   * the learner count.
   */
  private async table(req: ActorRequest, query: LearnersQuery): Promise<LearnerRow[]> {
    requireManager(req);
    const now = this.now();
    const q = lower((query.q ?? '').trim());
    const students = (await this.db.user.findMany({ where: { role: 'student' } })).filter((u) => {
      const locked = u.disabledAt !== null;
      if (query.filter === 'disabled') {
        if (!locked) return false;
      } else if (locked && !query.includeDisabled) return false;
      return !q || lower(u.username).includes(q) || lower(u.displayName ?? '').includes(q);
    });
    const metrics = await this.svc.learnerMetricsBatch(
      req.actor,
      students.map((u) => u.id),
      now,
    );
    const rows = students.map((u): LearnerRow => ({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      disabled: u.disabledAt !== null,
      ...metrics.get(u.id)!,
    }));
    const kept = rows.filter((r) =>
      query.filter === 'idle7d'
        ? r.lastStudyAt === null || !inLast7Days(r.lastStudyAt, now)
        : query.filter === 'overdue'
          ? r.overdue > 0
          : true,
    );
    const sort = query.sort ?? 'lastStudyAt';
    const dir = (query.dir ?? (sort === 'name' ? 'asc' : 'desc')) === 'asc' ? 1 : -1;
    return kept.sort((a, b) => {
      const x = sortKey(a, sort);
      const y = sortKey(b, sort);
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1; // nulls last in both directions
      } else if (x !== y) {
        const c =
          typeof x === 'string' ? collator.compare(x, y as string) : (x as number) - (y as number);
        if (c !== 0) return c * dir;
      }
      const ua = lower(a.username);
      const ub = lower(b.username);
      return ua < ub ? -1 : ua > ub ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
  }

  @ApiOkResponse({ type: LearnerPageResponse })
  @Get('learners')
  async learners(@Req() req: ActorRequest, @Query() query: LearnersQuery) {
    const all = await this.table(req, query);
    const limit = posInt(query.limit, DEFAULT_LEARNER_LIMIT, MAX_LEARNER_LIMIT);
    const page = posInt(query.page, 1, 1_000_000);
    return { items: all.slice((page - 1) * limit, page * limit), total: all.length, page, limit };
  }

  @ApiOkResponse({
    description: 'Same filters and sort as the table, without pagination (UTF-8 CSV with BOM).',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  @Get('learners.csv')
  async learnersCsv(
    @Req() req: ActorRequest,
    @Query() query: LearnersQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    const all = await this.table(req, query);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="hoc-vien.csv"');
    return toCsv(
      [
        'Tên đăng nhập',
        'Tên hiển thị',
        'Đang học',
        'Đã vững',
        'Mức nhớ TB',
        'Lần học cuối',
        'Quá hạn',
        'Phiên 7 ngày',
        'Trạng thái',
      ],
      all.map((r) => [
        r.username,
        r.displayName,
        r.learning,
        r.solid,
        r.avgLevel,
        localMinute(r.lastStudyAt),
        r.overdue,
        r.sessions7d,
        r.disabled ? 'Đã khóa' : 'Đang hoạt động',
      ]),
    );
  }

  private async student(req: ActorRequest, id: string) {
    requireManager(req);
    const user = await this.db.user.findUnique({ where: { id } });
    if (!user || user.role !== 'student') throw new NotFoundException('Không tìm thấy học viên.');
    return user;
  }
  @ApiOkResponse({ type: ManagerLearnerResponse })
  @Get('learners/:id')
  async learner(@Req() req: ActorRequest, @Param('id') id: string) {
    const u = await this.student(req, id);
    return {
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      disabled: u.disabledAt !== null,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt ? u.lastLoginAt.toISOString() : null,
    };
  }
  @ApiOkResponse({ type: MeReviewResponse })
  @Get('learners/:id/review')
  async review(@Req() req: ActorRequest, @Param('id') id: string) {
    return this.svc.review(req.actor, this.now(), (await this.student(req, id)).id);
  }
  @ApiOkResponse({ type: MeProgressResponse })
  @Get('learners/:id/progress')
  async progress(@Req() req: ActorRequest, @Param('id') id: string) {
    return this.svc.progress(req.actor, this.now(), (await this.student(req, id)).id);
  }
  @ApiOkResponse({
    description: 'Status and mastery level per itemId of the current catalog.',
    schema: {
      type: 'object',
      additionalProperties: { $ref: getSchemaPath(MeMasteryEntryResponse) },
    },
  })
  @Get('learners/:id/mastery')
  async mastery(@Req() req: ActorRequest, @Param('id') id: string) {
    return this.svc.mastery(req.actor, this.now(), (await this.student(req, id)).id);
  }
  /** The learner's last 20 game sessions from the durable SessionLog, newest first. */
  @ApiOkResponse({ type: LearnerSessionsResponse })
  @Get('learners/:id/sessions')
  async sessions(@Req() req: ActorRequest, @Param('id') id: string) {
    const userId = (await this.student(req, id)).id;
    const now = this.now();
    const rows = await this.db.sessionLog.findMany({
      where: { userId },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: SESSION_LOG_LIMIT,
    });
    return {
      sessions: rows.map((r) => ({
        id: r.id,
        mode: r.mode,
        startedAt: r.startedAt.toISOString(),
        lastActivityAt: r.lastActivityAt.toISOString(),
        endedAt: r.endedAt ? r.endedAt.toISOString() : null,
        endReason: r.endedAt ? (r.endReason === 'timeout' ? 'timeout' : 'completed') : null,
        status: sessionStatus(r, now),
        answered: r.answeredCount,
        total: r.questionCount,
        timedOut: r.timedOutCount,
        timed: r.timed,
        device: deviceLabel(r.userAgent),
      })),
    };
  }
  /** The learner's last 20 browser errors (POST /client-events), newest first. */
  @ApiOkResponse({ type: ClientEventsResponse })
  @Get('learners/:id/client-events')
  async clientEvents(@Req() req: ActorRequest, @Param('id') id: string) {
    const userId = (await this.student(req, id)).id;
    const rows = await this.db.clientEvent.findMany({
      where: { userId },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: CLIENT_EVENT_LOG_LIMIT,
    });
    return {
      events: rows.map((r) => ({
        id: r.id,
        kind: r.kind as 'error' | 'unhandledrejection' | 'api',
        message: r.message,
        page: r.page,
        at: r.at.toISOString(),
        sessionId: r.sessionId,
        device: deviceLabel(r.userAgent),
      })),
    };
  }
  /** Feedback inbox, newest first. Messages are returned as stored (plain text, never HTML). */
  @ApiOkResponse({ type: FeedbackPageResponse })
  @Get('feedback')
  async feedback(@Req() req: ActorRequest, @Query() query: FeedbackQuery) {
    requireManager(req);
    const status = query.status ?? 'new';
    const where =
      status === 'new' ? { seenAt: null } : status === 'seen' ? { seenAt: { not: null } } : {};
    const limit = posInt(query.limit, DEFAULT_FEEDBACK_LIMIT, MAX_FEEDBACK_LIMIT);
    const page = posInt(query.page, 1, 1_000_000);
    const [rows, total] = await Promise.all([
      this.db.feedback.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.db.feedback.count({ where }),
    ]);
    const ids = [...new Set(rows.map((r) => r.userId).filter((id): id is string => !!id))];
    const accounts = new Map(
      (ids.length
        ? await this.db.user.findMany({
            where: { id: { in: ids } },
            select: { id: true, username: true, displayName: true },
          })
        : []
      ).map((u) => [u.id, u]),
    );
    const items = rows.map((r) => {
      const account = r.userId ? accounts.get(r.userId) : undefined;
      return {
        id: r.id,
        kind: r.kind,
        message: r.message,
        page: r.page,
        context: r.context,
        createdAt: r.createdAt.toISOString(),
        seen: r.seenAt !== null,
        seenAt: r.seenAt ? r.seenAt.toISOString() : null,
        sender: r.userId
          ? {
              type: 'student' as const,
              ...(account ? { username: account.username, displayName: account.displayName } : {}),
            }
          : { type: 'trial' as const },
      };
    });
    return { items, total, page, limit };
  }

  @ApiCreatedResponse({ type: FeedbackSeenResponse })
  @Post('feedback/:id/seen')
  async markSeen(@Req() req: ActorRequest, @Param('id') id: string, @Body() dto: FeedbackSeenDto) {
    requireManager(req);
    const seen = dto.seen === true;
    const { count } = await this.db.feedback.updateMany({
      where: { id },
      data: seen
        ? { seenAt: new Date(this.now()), seenBy: req.actor.userId ?? req.actor.id }
        : { seenAt: null, seenBy: null },
    });
    if (count === 0) throw new NotFoundException('Không tìm thấy góp ý.');
    return { id, seen };
  }

  /**
   * Non-skipped answers of unlocked students, aggregated in memory (pilot scale). Retries and
   * self-rated rows are loaded too: they count towards activeLearners7d, and buildReport ignores
   * them for every other figure. Loads from the earlier of the window start and seven days ago, so
   * activeLearners7d is right whatever the window.
   */
  private async classReport(req: ActorRequest, value: string | undefined) {
    requireManager(req);
    const days = daysOf(value);
    const now = this.now();
    const start = windowStart(now, days);
    const from = start === null ? null : Math.min(start, now - 7 * DAY);
    const rows = await this.db.learningAttempt.findMany({
      where: {
        user: { role: 'student', disabledAt: null },
        skipped: false,
        ...(from === null ? {} : { at: { gte: new Date(from) } }),
      },
      select: {
        userId: true,
        sessionId: true,
        targetId: true,
        skill: true,
        mode: true,
        attemptNumber: true,
        correct: true,
        skipped: true,
        selfRated: true,
        label: true,
        at: true,
      },
    });
    const report = buildReport(
      rows.map((r) => ({ ...r, at: r.at.toISOString() })),
      now,
      days,
    );
    // An HS case's stored label is its answer code (or "Chưa đủ thông tin"): name it by the first
    // line of the case prompt instead, keeping the stored label when the case is gone. The label of
    // a code by product form names its species already.
    const hsIds = [
      ...new Set(
        report.weakest
          .filter((w) => w.skill === 'hs' && !codeOf(w.targetId))
          .map((w) => w.targetId),
      ),
    ];
    if (hsIds.length) {
      const cases = await this.db.tradeScenario.findMany({ where: { id: { in: hsIds } } });
      const prompts = new Map(
        cases.map((c) => [c.id, (c.data as { prompt?: unknown } | null)?.prompt]),
      );
      for (const w of report.weakest) {
        const prompt = w.skill === 'hs' ? prompts.get(w.targetId) : undefined;
        if (typeof prompt === 'string' && prompt.trim()) w.label = prompt.split('\n')[0];
      }
    }
    return report;
  }

  @ApiOkResponse({ type: ReportResponse })
  @ApiQuery({ name: 'days', required: false, enum: REPORT_DAYS })
  @Get('report')
  report(@Req() req: ActorRequest, @Query('days') days?: string) {
    return this.classReport(req, days);
  }

  @ApiOkResponse({
    description: 'The most-missed table of the report (UTF-8 CSV with BOM).',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  @ApiQuery({ name: 'days', required: false, enum: REPORT_DAYS })
  @Get('report.csv')
  async reportCsv(
    @Req() req: ActorRequest,
    @Query('days') days: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const report = await this.classReport(req, days);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="bao-cao-${report.days}.csv"`);
    return toCsv(
      ['Mục', 'Kỹ năng', 'Số học viên', 'Số lượt', 'Số sai', 'Tỉ lệ sai', 'Mã mục'],
      report.weakest.map((w) => [
        w.label,
        w.skill,
        w.learners,
        w.attempts,
        w.wrong,
        w.wrongRate,
        w.targetId,
      ]),
    );
  }
}
