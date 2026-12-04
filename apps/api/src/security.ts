import { mailConfigured } from './mailer';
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
/**
 * Password hashing. Stored format `scrypt$N$r$p$<salt>$<hex key>` (64-byte key); the legacy
 * `<salt>:<hex key>` rows (N=16384, r=8, p=1) still verify and are upgraded on login.
 */
type ScryptParams = { N: number; r: number; p: number };
export const PASSWORD_PARAMS: Readonly<ScryptParams> = Object.freeze({ N: 32768, r: 8, p: 3 });
const LEGACY_PARAMS: Readonly<ScryptParams> = Object.freeze({ N: 16384, r: 8, p: 1 });
const KEY_BYTES = 64;
// scrypt needs about 128 * N * r bytes; Node's default 32 MiB cap is exactly that for N=2^15, r=8
// and refuses it, so allow twice the working set.
const scryptOptions = ({ N, r, p }: ScryptParams) => ({ N, r, p, maxmem: 256 * N * r });
type StoredPassword = ScryptParams & { salt: string; key: Buffer };
const KEY_HEX = new RegExp(`^[0-9a-f]{${KEY_BYTES * 2}}$`);
const inRange = (text: string, min: number, max: number) =>
  /^[1-9]\d{0,9}$/.test(text) && Number(text) >= min && Number(text) <= max;
/**
 * Parses a stored hash, or null when malformed. Parameters are bounded (N a power of two up to
 * 2^16, r up to 8, p up to 4; at most 64 MiB of scrypt memory) so a corrupted row cannot make one
 * login allocate hundreds of megabytes.
 */
function parseStored(saved: string | null | undefined): StoredPassword | null {
  if (!saved) return null;
  const parts = saved.split('$');
  if (parts.length === 6 && parts[0] === 'scrypt') {
    const [, n, r, p, salt, hex] = parts;
    if (!inRange(n, 2, 65536) || (Number(n) & (Number(n) - 1)) !== 0) return null;
    if (!inRange(r, 1, 8) || !inRange(p, 1, 4) || !salt || !KEY_HEX.test(hex)) return null;
    return { N: Number(n), r: Number(r), p: Number(p), salt, key: Buffer.from(hex, 'hex') };
  }
  const legacy = saved.split(':');
  if (legacy.length !== 2 || !legacy[0] || !KEY_HEX.test(legacy[1])) return null;
  return { ...LEGACY_PARAMS, salt: legacy[0], key: Buffer.from(legacy[1], 'hex') };
}
const isCurrent = (s: ScryptParams) =>
  s.N === PASSWORD_PARAMS.N && s.r === PASSWORD_PARAMS.r && s.p === PASSWORD_PARAMS.p;
/** The scrypt parameters of a stored hash, or null when it is malformed. */
export function storedPasswordParams(saved: string): ScryptParams | null {
  const s = parseStored(saved);
  return s && { N: s.N, r: s.r, p: s.p };
}
const format = (salt: string, key: Buffer) =>
  `scrypt$${PASSWORD_PARAMS.N}$${PASSWORD_PARAMS.r}$${PASSWORD_PARAMS.p}$${salt}$${key.toString('hex')}`;
/**
 * FIFO concurrency limit: at most `max` jobs run at once; the rest wait in arrival order. A job
 * that rejects or throws releases its slot like one that resolves. `peak` is for tests.
 */
export function concurrencyLimit(max: number) {
  const queue: (() => void)[] = [];
  const gate = {
    max,
    active: 0,
    peak: 0,
    get waiting() {
      return queue.length;
    },
    async run<T>(job: () => Promise<T>): Promise<T> {
      if (gate.active >= max) await new Promise<void>((resolve) => queue.push(resolve));
      else gate.active++;
      gate.peak = Math.max(gate.peak, gate.active);
      try {
        return await job();
      } finally {
        // Hand the slot straight to the oldest waiter (active stays the same), or free it.
        const next = queue.shift();
        if (next) next();
        else gate.active--;
      }
    },
  };
  return gate;
}
const scryptConcurrency = () => {
  const raw = process.env.SCRYPT_CONCURRENCY;
  const n = raw && /^\d+$/.test(raw) ? Number(raw) : 2;
  return n >= 1 && n <= 16 ? n : 2;
};
/**
 * Every async scrypt (hash, verify, legacy pad and decoy) goes through this gate: each one holds
 * about 32 MiB, and the API container is memory-capped. SCRYPT_CONCURRENCY (1-16, default 2).
 */
export const scryptGate = concurrencyLimit(scryptConcurrency());
const derive = (password: string, salt: string, params: ScryptParams) =>
  scryptGate.run(
    () =>
      new Promise<Buffer>((resolve, reject) =>
        scrypt(password, salt, KEY_BYTES, scryptOptions(params), (error, key) =>
          error ? reject(error) : resolve(key),
        ),
      ),
  );
/** New-format hash on the libuv pool (never blocks the event loop). Every runtime path uses this. */
export async function passwordHashAsync(password: string): Promise<string> {
  const salt = opaque();
  return format(salt, await derive(password, salt, PASSWORD_PARAMS));
}
/**
 * Synchronous new-format hash. Kept only for test fixtures that build hashes in module-level
 * constants or sync factories; runtime code (login, password change, admin, bootstrap, seed)
 * uses passwordHashAsync.
 */
export function passwordHash(password: string): string {
  const salt = opaque();
  return format(salt, scryptSync(password, salt, KEY_BYTES, scryptOptions(PASSWORD_PARAMS)));
}
/** Synchronous verify of either format (tests and tooling only; runtime uses passwordCheckAsync). */
export function passwordMatches(password: string, saved: string) {
  const s = parseStored(saved);
  if (!s) return false;
  return timingSafeEqual(s.key, scryptSync(password, s.salt, KEY_BYTES, scryptOptions(s)));
}
/** Shortest password accepted for a role: account students 8, every staff/manager role 16. */
export const passwordMinFor = (role: string) => (role === 'student' ? 8 : 16);
// Verified against when the account is missing or its hash malformed, so that costs the same
// scrypt work (current parameters) as a wrong password. Random key: nothing ever matches it.
const decoy: StoredPassword = { ...PASSWORD_PARAMS, salt: opaque(), key: randomBytes(KEY_BYTES) };
/** The decoy's parameters (always the current ones; exported for the cost-parity test). */
export const decoyPasswordParams = (): ScryptParams => ({ N: decoy.N, r: decoy.r, p: decoy.p });
/**
 * Verifies a password on the libuv pool. `needsRehash` is true only for a correct password whose
 * stored hash uses other parameters (legacy rows). A missing or malformed hash burns the decoy and
 * fails. A legacy row also burns one decoy round, so a not-yet-upgraded account costs at least as
 * much as an unknown username.
 */
export async function passwordCheckAsync(
  password: string,
  saved: string | null | undefined,
): Promise<{ ok: boolean; needsRehash: boolean }> {
  const stored = parseStored(saved);
  const target = stored ?? decoy;
  const actual = await derive(password, target.salt, target);
  const ok = !!stored && timingSafeEqual(actual, target.key);
  if (stored && !isCurrent(stored)) await derive(password, decoy.salt, decoy);
  return { ok, needsRehash: ok && !isCurrent(target) };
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
      signupEnabled: signupEnabled() && mailConfigured(),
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
/** Login budgets per 10-minute window (fixed, from the first attempt). */
export const LOGIN_LIMITS = { perIp: 20, perPair: 10, perName: 100, windowMs: 600000 } as const;
const KNOWN_IP_MS = 24 * 3600000;
type Bucket = { count: number; until: number };
@Injectable()
export class LoginLimiter {
  private buckets = new Map<string, Bucket>();
  private pairs = new Map<string, Bucket>();
  private names = new Map<string, Bucket>();
  /** `ip \0 name` -> time of the last successful login of that name from that IP. */
  private known = new Map<string, number>();
  private prune(now: number) {
    for (const map of [this.buckets, this.pairs, this.names])
      for (const [key, b] of map) if (b.until < now) map.delete(key);
    for (const [key, at] of this.known) if (now - at >= KNOWN_IP_MS) this.known.delete(key);
  }
  private blocked = () => new HttpException('Quá nhiều lần thử. Thử lại sau 10 phút.', 429);
  private take(map: Map<string, Bucket>, key: string, now: number) {
    const b = map.get(key) ?? { count: 0, until: now + LOGIN_LIMITS.windowMs };
    b.count++;
    map.set(key, b);
  }
  private isKnown(pair: string, now: number) {
    const at = this.known.get(pair);
    return at !== undefined && now - at < KNOWN_IP_MS;
  }
  /**
   * Gate AND reserve, synchronously and before any await in the login flow (unknown usernames
   * included). Throws 429 without counting when the IP (20 / 10 min) or, with a username, the
   * (IP, lowercased name) pair (10 / 10 min) or the name alone (100 / 10 min) is full; otherwise
   * takes one slot in each. An IP that signed in as that name within 24 h skips the per-name
   * bucket entirely, so strangers cannot lock the owner out of a known IP. A failure keeps its slots.
   */
  check(ip: string, username?: string, now = Date.now()) {
    this.prune(now);
    const full = (map: Map<string, Bucket>, key: string, max: number) =>
      (map.get(key)?.count ?? 0) >= max;
    const name = username?.toLowerCase();
    const pair = name === undefined ? undefined : `${ip}\0${name}`;
    const exempt = pair !== undefined && this.isKnown(pair, now);
    if (
      full(this.buckets, ip, LOGIN_LIMITS.perIp) ||
      (pair !== undefined && full(this.pairs, pair, LOGIN_LIMITS.perPair)) ||
      (name !== undefined && !exempt && full(this.names, name, LOGIN_LIMITS.perName))
    )
      throw this.blocked();
    this.take(this.buckets, ip, now);
    if (name === undefined || pair === undefined) return;
    this.take(this.pairs, pair, now);
    if (!exempt) this.take(this.names, name, now);
  }
  /**
   * After a successful login: refunds the IP slot and the per-name slot taken by `check`, clears
   * that (IP, name) pair (never any other) and remembers the IP as known-good for 24 h. Successes
   * never consume budget, and other IPs' failures against the name stay counted.
   */
  succeed(ip: string, username?: string, now = Date.now()) {
    const bucket = this.buckets.get(ip);
    if (bucket && bucket.count > 0) bucket.count--;
    if (username === undefined) return;
    const name = username.toLowerCase();
    const pair = `${ip}\0${name}`;
    const named = this.names.get(name);
    if (!this.isKnown(pair, now) && named && named.count > 0) named.count--;
    this.pairs.delete(pair);
    this.known.set(pair, now);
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
/** Self-signup and email password reset are on only when SELF_SIGNUP is exactly `on` or `true`. */
export const signupEnabled = (env: NodeJS.ProcessEnv = process.env) =>
  env.SELF_SIGNUP === 'on' || env.SELF_SIGNUP === 'true';
/** Budgets of the email-code endpoints (fixed one-hour windows from the first use). */
export const EMAIL_LIMITS = Object.freeze({
  requestsPerIp: 40,
  mailsPerEmail: 5,
  attemptsPerIp: 90,
  windowMs: 3600000,
  cooldownMs: 60000,
});
/** The one 429 of the email-code endpoints (limits and the daily signup cap). */
export const emailTooMany = () =>
  new HttpException('Bạn thao tác quá nhiều lần; thử lại sau.', 429);
/** New self-signup accounts per day from SIGNUP_DAILY_CAP (a positive integer), default 200. */
export function signupDailyCap(env: NodeJS.ProcessEnv = process.env) {
  const raw = env.SIGNUP_DAILY_CAP?.trim();
  return raw && /^\d{1,7}$/.test(raw) && Number(raw) >= 1 ? Number(raw) : 200;
}
/** Calendar day in Vietnam (UTC+7, no daylight saving) of a timestamp. */
const vietnamDay = (now: number) => Math.floor((now + 7 * 3600000) / 86400000);
/**
 * In-process limits of the email-code endpoints. Every check is synchronous and reserves before
 * the caller awaits anything, so concurrent requests cannot outrun a budget. Over budget is a
 * generic 429 that never depends on whether the email has an account.
 */
@Injectable()
export class EmailLimiter {
  private requests = new Map<string, Bucket>();
  private attempts = new Map<string, Bucket>();
  private mails = new Map<string, Bucket>();
  /** `purpose \0 email` -> end of its resend cooldown. */
  private cooldowns = new Map<string, number>();
  private signups = { day: -1, count: 0 };
  private prune(now: number) {
    for (const map of [this.requests, this.attempts, this.mails])
      for (const [key, b] of map) if (b.until <= now) map.delete(key);
    for (const [key, until] of this.cooldowns) if (until <= now) this.cooldowns.delete(key);
  }
  private take(map: Map<string, Bucket>, key: string, max: number, now: number) {
    this.prune(now);
    const b = map.get(key) ?? { count: 0, until: now + EMAIL_LIMITS.windowMs };
    if (b.count >= max) throw emailTooMany();
    b.count++;
    map.set(key, b);
  }
  /** One code request (signup or reset) from an IP: 40 per hour. */
  request(ip: string, now = Date.now()) {
    this.take(this.requests, ip, EMAIL_LIMITS.requestsPerIp, now);
  }
  /** One code check (signup verify or reset confirm) from an IP: 90 per hour. */
  attempt(ip: string, now = Date.now()) {
    this.take(this.attempts, ip, EMAIL_LIMITS.attemptsPerIp, now);
  }
  /**
   * Whether a request may mail this address now. Inside the 60 s cooldown of (purpose, email):
   * `cooldown` (answer normally, send nothing). Otherwise one of the 5 mails per hour per email
   * is taken (429 when none is left) and the cooldown starts. Counted whether or not a mail is
   * actually sent (unknown email at reset), so the 429 reveals nothing about the account.
   */
  mailSlot(purpose: string, email: string, now = Date.now()): 'send' | 'cooldown' {
    this.prune(now);
    const key = `${purpose}\0${email}`;
    if ((this.cooldowns.get(key) ?? 0) > now) return 'cooldown';
    this.take(this.mails, email, EMAIL_LIMITS.mailsPerEmail, now);
    this.cooldowns.set(key, now + EMAIL_LIMITS.cooldownMs);
    return 'send';
  }
  private today(now: number) {
    const day = vietnamDay(now);
    if (this.signups.day !== day) this.signups = { day, count: 0 };
    return this.signups;
  }
  signupCapReached(now = Date.now(), cap = signupDailyCap()) {
    return this.today(now).count >= cap;
  }
  /** Takes one of today's new-account slots, or 429 when the daily cap is reached. */
  reserveSignup(now = Date.now(), cap = signupDailyCap()) {
    const t = this.today(now);
    if (t.count >= cap) throw emailTooMany();
    t.count++;
  }
  /** Gives back a slot whose account was not created. */
  refundSignup(now = Date.now()) {
    const t = this.today(now);
    if (t.count > 0) t.count--;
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
