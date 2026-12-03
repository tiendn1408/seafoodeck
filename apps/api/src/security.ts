import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
  ForbiddenException,
  HttpException,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { createHash, randomBytes, scrypt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import type { AuthSession } from './generated/prisma/client';
import { Db } from './db';

export const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
export const opaque = () => randomBytes(32).toString('base64url');
export function passwordHash(password: string) {
  const salt = opaque();
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
/** Same format as passwordHash, computed on the libuv pool so long batches do not block requests. */
export function passwordHashAsync(password: string): Promise<string> {
  const salt = opaque();
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 64, (error, key) =>
      error ? reject(error) : resolve(`${salt}:${key.toString('hex')}`),
    ),
  );
}
export function passwordMatches(password: string, saved: string) {
  const [salt, digest] = saved.split(':');
  if (!salt || !digest) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(digest, 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
/** Shortest password accepted for a role: account students 8, every staff/manager role 16. */
export const passwordMinFor = (role: string) => (role === 'student' ? 8 : 16);
// Burned on unknown usernames so a missing account costs the same scrypt work as a wrong password.
const decoyHash = passwordHash(opaque());
export function passwordCheck(password: string, saved: string | undefined) {
  return passwordMatches(password, saved ?? decoyHash) && saved !== undefined;
}
/** Deletes a user's sessions (optionally keeping one), e.g. after a password change or disable. */
export function revokeUserSessions(
  db: Pick<Db, 'authSession'>,
  userId: string,
  keepSessionId?: string,
) {
  return db.authSession.deleteMany({
    where: { userId, ...(keepSessionId ? { id: { not: keepSessionId } } : {}) },
  });
}
export type Realm = 'learner' | 'studio';
/** Learner and account students live on PUBLIC_ORIGIN; every staff/manager role on STUDIO_ORIGIN. */
export const realmOf = (role: string): Realm =>
  role === 'learner' || role === 'student' ? 'learner' : 'studio';
/** `new URL(v).origin` (lowercase host, default port dropped); null when v is not a URL. */
export function normalizeOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const origin = new URL(value.trim()).origin;
    return origin === 'null' ? null : origin;
  } catch {
    return null;
  }
}
/** An operator-set origin in its comparable form; an unparsable value is kept raw (never matches a browser). */
const configured = (value: string | undefined) =>
  value ? (normalizeOrigin(value) ?? value) : undefined;
const publicOrigin = () => configured(process.env.PUBLIC_ORIGIN);
const studioOrigin = () => configured(process.env.STUDIO_ORIGIN);
/**
 * Startup check for STUDIO_ORIGIN (unset is fine): it must be a bare http(s) origin (a trailing slash,
 * capitals and a default port are normalised when matching, but the value itself must already be
 * canonical because compose copies it into the S3 CORS list; a path, query or credentials are
 * refused) and differ from PUBLIC_ORIGIN. Returns the problem text, or undefined.
 */
export function studioOriginProblem(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const raw = env.STUDIO_ORIGIN;
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return 'STUDIO_ORIGIN is not a valid URL; use a bare origin such as https://studio.example.com.';
  }
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  )
    return 'STUDIO_ORIGIN must be a bare http(s) origin (scheme and host, no path, query or credentials).';
  if (url.origin === normalizeOrigin(env.PUBLIC_ORIGIN))
    return 'STUDIO_ORIGIN must differ from PUBLIC_ORIGIN.';
  if (raw !== url.origin)
    return `STUDIO_ORIGIN must be written exactly as ${url.origin} (it is also the S3 CORS entry).`;
  return undefined;
}
const allowedOrigins = () => [publicOrigin(), studioOrigin()].filter((o): o is string => !!o);
/** Which realm an Origin header belongs to; `none` when the header is absent. */
export function originRealm(origin: string | undefined): Realm | 'unknown' | 'none' {
  if (!origin) return 'none';
  const seen = normalizeOrigin(origin) ?? origin;
  if (seen === publicOrigin()) return 'learner';
  if (studioOrigin() && seen === studioOrigin()) return 'studio';
  return 'unknown';
}
/** True when the realms are split (STUDIO_ORIGIN set), the login has an Origin, and it is not the role's realm. */
export function loginRealmRefused(origin: string | undefined, role: string) {
  if (!process.env.STUDIO_ORIGIN) return false;
  const found = originRealm(origin);
  return found !== 'none' && found !== realmOf(role);
}
export type ActorRequest = Request & { actor: AuthSession };
const cookie = 'seafoodeck_session';
/** One wording for expired, missing and locked sessions alike, so a lock is never revealed. */
export const SESSION_EXPIRED = 'Phiên đăng nhập đã hết. Vui lòng đăng nhập lại.';
const ttlMs = () => Number(process.env.AUTH_TTL_HOURS ?? 24) * 3600000;
type AccountState = { disabledAt: Date | null; mustChangePassword: boolean } | null;
const accountCache = Symbol('seafoodeck.account');
type CachedRequest = Request & {
  [accountCache]?: { userId: string; state: Promise<AccountState> };
};
/**
 * The account fields every request needs (lock and forced password change), read once per request
 * and shared by MustChangePasswordGuard and Auth.actor through a Symbol slot on the request object,
 * so it dies with the request. Callers only reach this for sessions that carry a userId.
 */
function accountState(db: Pick<Db, 'user'>, req: Request, userId: string) {
  const r = req as CachedRequest;
  const hit = r[accountCache];
  if (hit && hit.userId === userId) return hit.state;
  const state = db.user.findUnique({
    where: { id: userId },
    select: { disabledAt: true, mustChangePassword: true },
  });
  r[accountCache] = { userId, state };
  return state;
}
/** Locked or deleted account: drop the leftover session row and answer like an expired session. */
async function dropSession(db: Pick<Db, 'authSession'>, sessionId: string) {
  await db.authSession.deleteMany({ where: { id: sessionId } });
}
/** No session outlives this, counted from its creation, however often it is used. */
export const SESSION_CAP_MS = 7 * 24 * 3600000;
/**
 * Sliding expiry: once less than half the TTL is left, the session runs a full TTL from now,
 * but never past `createdAt` + 7 days. Null when nothing changes.
 */
export function extendedExpiry(
  row: { expiresAt: Date; createdAt: Date },
  now = Date.now(),
): Date | null {
  const ttl = ttlMs();
  if (row.expiresAt.getTime() - now >= ttl / 2) return null;
  const next = Math.min(now + ttl, row.createdAt.getTime() + SESSION_CAP_MS);
  // NaN (a row without createdAt) compares false: no extension.
  return next > row.expiresAt.getTime() ? new Date(next) : null;
}
/** A new session's token and row data (fresh CSRF); persist `data`, then `Auth.setCookie(token)`. */
export function sessionDraft(role: string, internal: boolean, userId?: string) {
  const token = opaque();
  const now = Date.now();
  return {
    token,
    data: {
      id: hash(token),
      role,
      internal,
      userId,
      csrf: opaque(),
      createdAt: new Date(now),
      expiresAt: new Date(now + Math.min(ttlMs(), SESSION_CAP_MS)),
    },
  };
}
@Injectable()
export class Auth {
  constructor(private db: Db) {}
  /**
   * The request's live session, or null (no cookie, unknown, expired, or a locked account, whose
   * row is dropped). A session past half its TTL is extended (same id, token and CSRF) and, when
   * `res` is given, its cookie is sent again with the new lifetime.
   */
  async current(req: Request, res?: Response): Promise<AuthSession | null> {
    const token = req.cookies?.[cookie];
    const row = token && (await this.db.authSession.findUnique({ where: { id: hash(token) } }));
    if (!row || row.expiresAt.getTime() <= Date.now()) return null;
    // Account sessions only: invite learners and guests never cost a user lookup.
    const account = row.userId && (await accountState(this.db, req, row.userId));
    const locked = !!row.userId && (!account || !!account.disabledAt);
    if (locked) {
      await dropSession(this.db, row.id);
      return null;
    }
    const live = await this.slide(row, token, res);
    return { ...live, internal: live.internal && process.env.ALLOW_INTERNAL_DEMO === 'true' };
  }
  /** Sliding expiry (see `extendedExpiry`); a failed write keeps the old expiry, never fails. */
  private async slide(row: AuthSession, token: string, res?: Response): Promise<AuthSession> {
    const now = Date.now();
    const expiresAt = extendedExpiry(row, now);
    if (!expiresAt) return row;
    try {
      await this.db.authSession.updateMany({ where: { id: row.id }, data: { expiresAt } });
    } catch {
      return row;
    }
    if (res) this.setCookie(res, token, expiresAt.getTime() - now);
    return { ...row, expiresAt };
  }
  /**
   * The live session. Without one: a new guest session when `res` is given (unless `guest` is
   * false), after `beforeGuest` (which may throw, e.g. a rate limit); otherwise the 401.
   */
  async actor(
    req: Request,
    res?: Response,
    opts: { guest?: boolean; beforeGuest?: () => void } = {},
  ) {
    const row = await this.current(req, res);
    if (row) return row;
    if (!res || opts.guest === false) throw new UnauthorizedException(SESSION_EXPIRED);
    opts.beforeGuest?.();
    return this.create(res, 'guest', false);
  }
  async create(res: Response, role: string, internal: boolean, userId?: string) {
    const { token, data } = sessionDraft(role, internal, userId);
    const row = await this.db.authSession.create({ data });
    this.setCookie(res, token, data.expiresAt.getTime() - data.createdAt.getTime());
    return row;
  }
  setCookie(res: Response, token: string, maxAge = Math.min(ttlMs(), SESSION_CAP_MS)) {
    res.cookie(cookie, token, {
      httpOnly: true,
      secure: process.env.COOKIE_SECURE !== 'false',
      sameSite: 'strict',
      path: '/',
      maxAge,
    });
  }
  /**
   * CSRF token, then the Origin allow-list: PUBLIC_ORIGIN or STUDIO_ORIGIN (an absent Origin stays
   * allowed for scripts). Login passes `skipOrigin` when realms are split, because it answers a bad
   * Origin like a wrong password instead of with this 403.
   */
  checkWrite(req: Request, actor: AuthSession, opts: { skipOrigin?: boolean } = {}) {
    if (req.headers['x-csrf-token'] !== actor.csrf)
      throw new ForbiddenException('CSRF token không hợp lệ.');
    const origin = req.headers.origin;
    if (!opts.skipOrigin && origin && !allowedOrigins().includes(normalizeOrigin(origin) ?? origin))
      throw new ForbiddenException('Origin không hợp lệ.');
  }
  view(actor: AuthSession) {
    return {
      role: actor.role,
      internal: actor.internal,
      csrf: actor.csrf,
      expiresAt: actor.expiresAt.toISOString(),
    };
  }
}
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(private auth: Auth) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<ActorRequest>();
    // `req.res` only carries a refreshed cookie; a guard never creates a guest session.
    req.actor = await this.auth.actor(req, req.res, { guest: false });
    if (req.actor.role === 'guest') throw new UnauthorizedException('Cần mã mời để mở bộ học.');
    if (!['GET', 'HEAD'].includes(req.method)) this.auth.checkWrite(req, req.actor);
    return true;
  }
}
export function requireRole(req: ActorRequest, roles: string[]) {
  if (!roles.includes(req.actor.role))
    throw new ForbiddenException('Tài khoản không có quyền thao tác này.');
}
export function requireStudent(req: ActorRequest) {
  if (req.actor.role === 'learner' || req.actor.role === 'guest')
    throw new ForbiddenException('Đăng nhập tài khoản để xem tiến độ.');
  if (req.actor.role !== 'student' || !req.actor.userId)
    throw new ForbiddenException('Tài khoản không có quyền thao tác này.');
}
export function requireManager(req: ActorRequest) {
  requireRole(req, ['manager', 'admin']);
}
/** Session belongs to a user account (not an invite-code learner or guest). */
export function requireAccount(req: ActorRequest): string {
  if (!req.actor.userId) throw new ForbiddenException('Đăng nhập tài khoản để xem hồ sơ.');
  return req.actor.userId;
}
@Injectable()
export class AdminOnlyGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    requireRole(ctx.switchToHttp().getRequest<ActorRequest>(), [
      'editor',
      'reviewer',
      'publisher',
      'admin',
    ]);
    return true;
  }
}
@Injectable()
export class EditingGuard implements CanActivate {
  canActivate(ctx: ExecutionContext) {
    requireRole(ctx.switchToHttp().getRequest<ActorRequest>(), ['editor', 'admin']);
    return true;
  }
}
@Injectable()
export class LoginLimiter {
  private buckets = new Map<string, { count: number; until: number }>();
  private names = new Map<string, { count: number; until: number }>();
  private prune(now: number) {
    for (const [key, b] of this.buckets) if (b.until < now) this.buckets.delete(key);
    for (const [key, b] of this.names) if (b.until < now) this.names.delete(key);
  }
  private blocked = () => new HttpException('Quá nhiều lần thử. Thử lại sau 10 phút.', 429);
  /**
   * Gate AND reserve, synchronously and before any await in the login flow: throws 429 when the IP
   * (20 / 10 min) or, with a username, the lowercased name (10 / 10 min) is already full, without
   * counting further; otherwise takes one slot in each bucket. A failed login keeps its slot.
   */
  check(ip: string, username?: string) {
    const now = Date.now();
    this.prune(now);
    const name = username?.toLowerCase();
    const bucket = this.buckets.get(ip) ?? { count: 0, until: now + 600000 };
    const named = name === undefined ? undefined : this.names.get(name);
    if (bucket.count >= 20 || (named?.count ?? 0) >= 10) throw this.blocked();
    bucket.count++;
    this.buckets.set(ip, bucket);
    if (name === undefined) return;
    const next = named ?? { count: 0, until: now + 600000 };
    next.count++;
    this.names.set(name, next);
  }
  /**
   * After a successful login: refunds the IP slot taken by `check` and clears the bucket of the
   * username that just authenticated (never any other), so successes never consume the budget.
   */
  succeed(ip: string, username?: string) {
    const bucket = this.buckets.get(ip);
    if (bucket && bucket.count > 0) bucket.count--;
    if (username !== undefined) this.names.delete(username.toLowerCase());
  }
  private guests = new Map<string, { count: number; until: number }>();
  /**
   * GET /auth/me without a live session creates a guest session row: 120 / minute per IP, then a
   * generic 429 (no row). Requests that carry a live session never reach this.
   */
  checkGuest(ip: string, now = Date.now()) {
    for (const [key, b] of this.guests) if (b.until <= now) this.guests.delete(key);
    const bucket = this.guests.get(ip) ?? { count: 0, until: now + 60000 };
    if (bucket.count >= 120)
      throw new HttpException('Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.', 429);
    bucket.count++;
    this.guests.set(ip, bucket);
  }
  private passwordChecks = new Map<string, { count: number; until: number }>();
  /** Current-password checks (POST /me/password): 10 / 10 min per user, apart from login buckets. */
  checkPassword(userId: string) {
    const now = Date.now();
    for (const [key, b] of this.passwordChecks) if (b.until < now) this.passwordChecks.delete(key);
    const key = `pw:${userId}`;
    const bucket = this.passwordChecks.get(key) ?? { count: 0, until: now + 600000 };
    if (++bucket.count > 10)
      throw new HttpException('Quá nhiều lần thử. Thử lại sau 10 phút.', 429);
    this.passwordChecks.set(key, bucket);
  }
}
/** Marks a handler as reachable while the account must still change its password. */
export const AllowWhilePasswordChange = () => SetMetadata('allowWhilePasswordChange', true);
/**
 * Global guard. Runs before controller guards, so it resolves the session cookie itself and
 * reads the flags fresh from the user row (never cached on the session, so clearing or locking
 * takes effect on the very next request; the row is shared with Auth.actor for this request
 * only). A locked or deleted account gets the expired-session 401 and loses the session row.
 * Invite-code learners, guests and unauthenticated requests have no userId and are untouched.
 */
@Injectable()
export class MustChangePasswordGuard implements CanActivate {
  constructor(
    private db: Db,
    private reflector: Reflector,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    if (
      this.reflector.getAllAndOverride<boolean>('allowWhilePasswordChange', [
        ctx.getHandler(),
        ctx.getClass(),
      ])
    )
      return true;
    const req = ctx.switchToHttp().getRequest<Request>();
    const token = req.cookies?.[cookie];
    if (!token) return true;
    const session = await this.db.authSession.findUnique({
      where: { id: hash(token) },
      select: { id: true, userId: true, expiresAt: true },
    });
    if (!session?.userId || session.expiresAt.getTime() <= Date.now()) return true;
    const user = await accountState(this.db, req, session.userId);
    if (!user || user.disabledAt) {
      await dropSession(this.db, session.id);
      throw new UnauthorizedException(SESSION_EXPIRED);
    }
    if (user.mustChangePassword)
      throw new ForbiddenException({
        message: 'Cần đổi mật khẩu trước.',
        code: 'MUST_CHANGE_PASSWORD',
      });
    return true;
  }
}
