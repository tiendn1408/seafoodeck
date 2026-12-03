import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Db } from './db';
import { MAILER, alreadyRegisteredMail, codeMail, type Mail, type Mailer } from './mailer';
import {
  EmailLimiter,
  emailTooMany,
  passwordHashAsync,
  passwordMinFor,
  revokeUserSessions,
} from './security';
import { findUserByUsername } from './users';

export { signupEnabled } from './security';
export type Purpose = 'signup' | 'reset';
export const CODE_TTL_MS = 15 * 60000;
export const MAX_CODE_ATTEMPTS = 5;
export const EMAIL_MAX = 80;
const DISPLAY_NAME_MAX = 80;
const PASSWORD_MAX = 150;
const STUDENT = 'student';
const BAD_CODE = 'Mã không đúng hoặc đã hết hạn.';
const BAD_EMAIL = 'Email không hợp lệ.';
const TAKEN = 'Email này đã có tài khoản. Hãy đăng nhập hoặc đặt lại mật khẩu.';
/** Injection token of the HMAC secret for codes. */
export const EMAIL_CODE_SECRET = 'EMAIL_CODE_SECRET';

/**
 * Conservative address shape (after trim and lower-case): local part of letters, digits and
 * `. _ % + -` without a leading, trailing or doubled dot; a domain of at least two labels of
 * letters, digits and inner hyphens, ending in a 2+ letter TLD. No whitespace, control or non-ASCII.
 */
const EMAIL_PATTERN =
  /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** The stored form of an email (trimmed, lower-case), or null when it is not acceptable. */
export function normalizeEmail(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return email.length <= EMAIL_MAX && EMAIL_PATTERN.test(email) ? email : null;
}
/** Six digits from `crypto.randomInt` (zero-padded). */
export const newCode = (rand: (max: number) => number = (max) => randomInt(max)) =>
  String(rand(1000000)).padStart(6, '0');
/** HMAC-SHA256 hex of the code, keyed by the server secret and bound to purpose and email. */
export const codeHash = (secret: string, purpose: Purpose, email: string, code: string) =>
  createHmac('sha256', secret).update(`${purpose}\0${email}\0${code}`).digest('hex');
/** Constant-time comparison against a stored hash; a malformed stored value never matches. */
export function codeMatches(
  secret: string,
  purpose: Purpose,
  email: string,
  code: string,
  stored: string,
) {
  if (!/^[0-9a-f]{64}$/.test(stored)) return false;
  const actual = Buffer.from(codeHash(secret, purpose, email, code), 'hex');
  return timingSafeEqual(actual, Buffer.from(stored, 'hex'));
}
/** Only an active student account can reset its password by email (staff never can). */
const resettable = <U extends { role: string; disabledAt: Date | null }>(
  user: U | null,
): user is U => !!user && user.role === STUDENT && !user.disabledAt;
type CodeState = { attempts: number; expiresAt: Date; consumedAt: Date | null };
/** A code can still be tried: not consumed, not expired, fewer than 5 attempts so far. */
export const codeUsable = (row: CodeState, now: number) =>
  !row.consumedAt && row.expiresAt.getTime() > now && row.attempts < MAX_CODE_ATTEMPTS;
/**
 * The HMAC secret: EMAIL_CODE_SECRET when set, otherwise random per process (a restart then
 * voids codes already sent; users ask for a new one).
 */
export const codeSecretFromEnv = (env: NodeJS.ProcessEnv = process.env) =>
  env.EMAIL_CODE_SECRET?.trim() || randomBytes(32).toString('hex');

/**
 * Self-signup and password reset by a 6-digit code sent by email. Only the newest code of an
 * (email, purpose) pair counts; a new request deletes older ones. A signup creates no account
 * until its code is confirmed (the pending password hash and name wait on the code row), so no one
 * can hold an email they do not receive. Request answers never depend on whether the email has an
 * account; mail goes out after the answer (`defer`), and a failed send is only logged.
 */
@Injectable()
export class EmailAccounts {
  /** Clock, code generator, password hasher, background runner and log: replaceable in tests. */
  now: () => number = () => Date.now();
  newCode: () => string = () => newCode();
  hashPassword: (password: string) => Promise<string> = passwordHashAsync;
  defer: (job: () => Promise<void>) => void = (job) => void job();
  log: (line: string) => void = (line) => console.warn(line);
  constructor(
    private db: Db,
    @Inject(MAILER) private mailer: Mailer | null,
    private limiter: EmailLimiter,
    @Inject(EMAIL_CODE_SECRET) private secret: string,
  ) {}
  /** A mail transport is configured. */
  ready() {
    return !!this.mailer;
  }

  /** POST signup/request. Resolves the same way for new and existing emails. */
  async requestSignup(ip: string, rawEmail: string, rawName: string, password: string) {
    const now = this.now();
    this.limiter.request(ip, now);
    const email = this.email(rawEmail);
    const displayName = typeof rawName === 'string' ? rawName.trim() : '';
    if (!displayName || displayName.length > DISPLAY_NAME_MAX)
      throw new BadRequestException(`Tên hiển thị cần từ 1 đến ${DISPLAY_NAME_MAX} ký tự.`);
    this.checkPassword(password);
    if (this.limiter.signupCapReached(now)) throw emailTooMany();
    if (this.limiter.mailSlot('signup', email, now) === 'cooldown') return;
    // Hashed for new and existing emails alike, so both answers cost the same.
    const passwordHash = await this.hashPassword(password);
    if (await findUserByUsername(this.db, email)) {
      this.deliver('signup-exists', alreadyRegisteredMail(email));
      return;
    }
    const code = await this.storeCode('signup', email, now, { passwordHash, displayName });
    this.deliver('signup-code', codeMail('signup', email, code));
  }

  /** POST signup/verify: creates the student (username = email). The caller signs it in. */
  async verifySignup(ip: string, rawEmail: string, code: string) {
    const now = this.now();
    this.limiter.attempt(ip, now);
    const email = this.email(rawEmail);
    this.limiter.reserveSignup(now);
    try {
      const row = await this.check('signup', email, code, now);
      if (!row.passwordHash) throw new BadRequestException(BAD_CODE);
      return await this.db.$transaction(async (tx) => {
        if (await findUserByUsername(tx, email)) throw new ConflictException(TAKEN);
        await this.consume(tx, row.id, now);
        const user = await tx.user
          .create({
            data: {
              username: email,
              passwordHash: row.passwordHash!,
              role: STUDENT,
              displayName: row.displayName,
              lastLoginAt: new Date(now),
            },
            select: { id: true, displayName: true },
          })
          .catch((e: unknown) => {
            if ((e as { code?: string } | null)?.code === 'P2002')
              throw new ConflictException(TAKEN);
            throw e;
          });
        await tx.audit.create({
          data: { actorId: user.id, action: 'user.signup', targetId: user.id, detail: {} },
        });
        return { id: user.id, displayName: user.displayName ?? null };
      });
    } catch (error) {
      this.limiter.refundSignup(now);
      throw error;
    }
  }

  /** POST reset/request: a code only for an active student whose username is this email. */
  async requestReset(ip: string, rawEmail: string) {
    const now = this.now();
    this.limiter.request(ip, now);
    const email = this.email(rawEmail);
    if (this.limiter.mailSlot('reset', email, now) === 'cooldown') return;
    const user = await findUserByUsername(this.db, email);
    if (!resettable(user)) return;
    const code = await this.storeCode('reset', email, now, {});
    this.deliver('reset-code', codeMail('reset', email, code));
  }

  /** POST reset/confirm: new password, every session of the account revoked; does not sign in. */
  async confirmReset(ip: string, rawEmail: string, code: string, newPassword: string) {
    const now = this.now();
    this.limiter.attempt(ip, now);
    const email = this.email(rawEmail);
    this.checkPassword(newPassword);
    const row = await this.check('reset', email, code, now);
    const passwordHash = await this.hashPassword(newPassword);
    await this.db.$transaction(async (tx) => {
      const user = await findUserByUsername(tx, email);
      // Turned staff, locked or deleted since the code was sent: same answer as a wrong code.
      if (!resettable(user)) throw new BadRequestException(BAD_CODE);
      await this.consume(tx, row.id, now);
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false },
      });
      await revokeUserSessions(tx, user.id);
      await tx.audit.create({
        data: {
          actorId: user.id,
          action: 'user.password-reset-email',
          targetId: user.id,
          detail: {},
        },
      });
    });
  }

  private email(raw: string) {
    const email = normalizeEmail(raw);
    if (!email) throw new BadRequestException(BAD_EMAIL);
    return email;
  }
  private checkPassword(password: string) {
    const min = passwordMinFor(STUDENT);
    if (typeof password !== 'string' || password.length < min || password.length > PASSWORD_MAX)
      throw new BadRequestException(`Mật khẩu cần từ ${min} đến ${PASSWORD_MAX} ký tự.`);
  }
  /** Replaces every code of (email, purpose) with a new one; returns the code in clear. */
  private async storeCode(
    purpose: Purpose,
    email: string,
    now: number,
    pending: { passwordHash?: string; displayName?: string },
  ) {
    const code = this.newCode();
    await this.db.$transaction(async (tx) => {
      await tx.emailCode.deleteMany({ where: { email, purpose } });
      await tx.emailCode.create({
        data: {
          email,
          purpose,
          codeHash: codeHash(this.secret, purpose, email, code),
          expiresAt: new Date(now + CODE_TTL_MS),
          ...pending,
        },
      });
    });
    return code;
  }
  /**
   * The newest code of (email, purpose) when `code` matches it. Every try first takes one of the
   * row's 5 attempts in a single conditional update (concurrent guesses cannot exceed 5), then
   * compares in constant time. Any failure is the same 400.
   */
  private async check(purpose: Purpose, email: string, code: string, now: number) {
    const row = await this.db.emailCode.findFirst({
      where: { email, purpose },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    if (!row || !codeUsable(row, now)) throw new BadRequestException(BAD_CODE);
    const taken = await this.db.emailCode.updateMany({
      where: {
        id: row.id,
        consumedAt: null,
        attempts: { lt: MAX_CODE_ATTEMPTS },
        expiresAt: { gt: new Date(now) },
      },
      data: { attempts: { increment: 1 } },
    });
    if (taken.count !== 1 || typeof code !== 'string' || !/^\d{6}$/.test(code))
      throw new BadRequestException(BAD_CODE);
    if (!codeMatches(this.secret, purpose, email, code, row.codeHash))
      throw new BadRequestException(BAD_CODE);
    return row;
  }
  /** Marks the code used, inside the caller's transaction; a second use loses the race. */
  private async consume(tx: Pick<Db, 'emailCode'>, id: string, now: number) {
    const done = await tx.emailCode.updateMany({
      where: { id, consumedAt: null },
      data: { consumedAt: new Date(now) },
    });
    if (done.count !== 1) throw new BadRequestException(BAD_CODE);
  }
  /** Sends after the answer; a failure is logged with its kind and reason only (no code, no address). */
  private deliver(kind: string, mail: Mail) {
    const mailer = this.mailer;
    if (!mailer) return;
    this.defer(() =>
      mailer.send(mail).catch((error: unknown) => {
        this.log(`Email ${kind} not delivered: ${(error as Error)?.message ?? 'error'}`);
      }),
    );
  }
}
