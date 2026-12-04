/**
 * Email accounts: self-signup and password reset with a 6-digit code. Pure helpers, the limiter,
 * the service against an in-memory database with an injected clock, code generator and mailer,
 * and the controller (flags, 503, CSRF/Origin, DTOs, session rotation).
 */
import 'reflect-metadata';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { Request, Response } from 'express';
import {
  CODE_TTL_MS,
  EmailAccounts,
  codeHash,
  codeMatches,
  codeUsable,
  newCode,
  normalizeEmail,
  signupEnabled,
} from './email-accounts';
import {
  EmailAccountsController,
  ResetConfirmDto,
  ResetRequestDto,
  SignupRequestDto,
  CodeDto,
  SignupVerifyDto,
} from './email-accounts.controller';
import { Auth, EMAIL_LIMITS, EmailLimiter, hash, passwordHash, passwordMatches } from './security';
import type { Mail, Mailer } from './mailer';
import type { Db } from './db';

const MIN = 60000;
const HOUR = 60 * MIN;
const T0 = Date.UTC(2026, 11, 5, 3, 0, 0);
const SECRET = 'test-secret-0123456789abcdef0123456789';
const TOO_MANY = 'Bạn thao tác quá nhiều lần; thử lại sau.';
const BAD_CODE = 'Mã không đúng hoặc đã hết hạn.';

const envKeys = ['SELF_SIGNUP', 'SIGNUP_DAILY_CAP', 'STUDIO_ORIGIN', 'PUBLIC_ORIGIN'];
const savedEnv = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
afterEach(() => {
  for (const k of envKeys)
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
});

// ---- pure helpers ----

test('normalizeEmail trims, lower-cases and accepts only conservative addresses up to 80 chars', () => {
  assert.equal(normalizeEmail('  An.Nguyen+deck@Example.COM '), 'an.nguyen+deck@example.com');
  assert.equal(normalizeEmail('a_b-c@sub.mail.example.vn'), 'a_b-c@sub.mail.example.vn');
  const local = 'a'.repeat(80 - '@ex.vn'.length);
  assert.equal(normalizeEmail(`${local}@ex.vn`), `${local}@ex.vn`);
  for (const bad of [
    '',
    'plain',
    '@example.com',
    'a@',
    'a@b',
    'a@b.c',
    'a b@example.com',
    'a@exa mple.com',
    'a\u0000@example.com',
    'a\t@example.com',
    '.a@example.com',
    'a.@example.com',
    'a..b@example.com',
    'a@-example.com',
    'a@example-.com',
    'a@example..com',
    'a@@example.com',
    'a"b@example.com',
    'a<b>@example.com',
    'an@ví-dụ.vn',
    'á@example.com',
    `a${local}@ex.vn`,
  ])
    assert.equal(normalizeEmail(bad), null, JSON.stringify(bad));
});

test('newCode: 6 digits from randomInt, zero-padded', () => {
  assert.equal(
    newCode(() => 42),
    '000042',
  );
  assert.equal(
    newCode(() => 999999),
    '999999',
  );
  let seenMax = 0;
  newCode((max) => ((seenMax = max), 0));
  assert.equal(seenMax, 1000000);
  for (let i = 0; i < 50; i++) assert.match(newCode(), /^\d{6}$/);
});

test('codeHash is HMAC-SHA256 hex bound to secret, purpose and email; codeMatches is exact', () => {
  const h = codeHash(SECRET, 'signup', 'an@example.com', '123456');
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.notEqual(h, codeHash('other-secret', 'signup', 'an@example.com', '123456'));
  assert.notEqual(h, codeHash(SECRET, 'reset', 'an@example.com', '123456'));
  assert.notEqual(h, codeHash(SECRET, 'signup', 'bi@example.com', '123456'));
  assert.notEqual(h, hash('123456'), 'not a bare hash of the code');
  assert.equal(codeMatches(SECRET, 'signup', 'an@example.com', '123456', h), true);
  assert.equal(codeMatches(SECRET, 'signup', 'an@example.com', '123457', h), false);
  assert.equal(codeMatches(SECRET, 'reset', 'an@example.com', '123456', h), false);
  // A malformed stored value never matches (and never throws in timingSafeEqual).
  for (const bad of ['', 'zz', h.slice(2), h + '00'])
    assert.equal(codeMatches(SECRET, 'signup', 'an@example.com', '123456', bad), false);
});

test('codeUsable: not consumed, not expired, fewer than 5 attempts', () => {
  const row = { attempts: 0, expiresAt: new Date(T0 + CODE_TTL_MS), consumedAt: null };
  assert.equal(CODE_TTL_MS, 15 * MIN);
  assert.equal(codeUsable(row, T0), true);
  assert.equal(codeUsable(row, T0 + CODE_TTL_MS - 1), true);
  assert.equal(codeUsable(row, T0 + CODE_TTL_MS), false);
  assert.equal(codeUsable({ ...row, attempts: 4 }, T0), true);
  assert.equal(codeUsable({ ...row, attempts: 5 }, T0), false);
  assert.equal(codeUsable({ ...row, consumedAt: new Date(T0) }, T0), false);
});

test('signupEnabled: SELF_SIGNUP on or true only', () => {
  assert.equal(signupEnabled({}), false);
  for (const v of ['', 'off', 'false', '1', 'yes', 'ON ', 'TRUE'])
    assert.equal(signupEnabled({ SELF_SIGNUP: v }), false, v);
  assert.equal(signupEnabled({ SELF_SIGNUP: 'on' }), true);
  assert.equal(signupEnabled({ SELF_SIGNUP: 'true' }), true);
});

// ---- limiter ----

const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (e) {
    return (e as HttpException).getStatus();
  }
};
const message = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    const body = (e as HttpException).getResponse();
    return typeof body === 'string' ? body : (body as { message: string }).message;
  }
  return undefined;
};

test('EmailLimiter: 40 code requests per hour per IP, 90 code attempts per hour per IP', () => {
  assert.deepEqual(
    { ...EMAIL_LIMITS },
    {
      requestsPerIp: 40,
      mailsPerEmail: 5,
      attemptsPerIp: 90,
      windowMs: HOUR,
      cooldownMs: MIN,
    },
  );
  const l = new EmailLimiter();
  for (let i = 0; i < 40; i++)
    assert.equal(
      status(() => l.request('1.1.1.1', T0)),
      200,
    );
  assert.equal(
    status(() => l.request('1.1.1.1', T0)),
    429,
  );
  assert.equal(
    message(() => l.request('1.1.1.1', T0)),
    TOO_MANY,
  );
  assert.equal(
    status(() => l.request('1.1.1.2', T0)),
    200,
  );
  assert.equal(
    status(() => l.request('1.1.1.1', T0 + HOUR)),
    200,
    'window over',
  );
  for (let i = 0; i < 90; i++)
    assert.equal(
      status(() => l.attempt('1.1.1.1', T0)),
      200,
    );
  assert.equal(
    status(() => l.attempt('1.1.1.1', T0)),
    429,
  );
  assert.equal(
    message(() => l.attempt('1.1.1.1', T0)),
    TOO_MANY,
  );
});

test('EmailLimiter: 60 s cooldown per (purpose, email); 5 mails per hour per email', () => {
  const l = new EmailLimiter();
  assert.equal(l.mailSlot('signup', 'a@x.vn', T0), 'send');
  assert.equal(l.mailSlot('signup', 'a@x.vn', T0 + MIN - 1), 'cooldown');
  assert.equal(l.mailSlot('reset', 'a@x.vn', T0 + 1), 'send', 'other purpose, own cooldown');
  assert.equal(l.mailSlot('signup', 'a@x.vn', T0 + MIN), 'send');
  assert.equal(l.mailSlot('signup', 'a@x.vn', T0 + 2 * MIN), 'send');
  assert.equal(l.mailSlot('signup', 'a@x.vn', T0 + 3 * MIN), 'send');
  // Fifth mail of the hour was the last one.
  assert.equal(
    status(() => l.mailSlot('signup', 'a@x.vn', T0 + 4 * MIN)),
    429,
  );
  assert.equal(
    message(() => l.mailSlot('reset', 'a@x.vn', T0 + 5 * MIN)),
    TOO_MANY,
  );
  assert.equal(l.mailSlot('signup', 'b@x.vn', T0 + 4 * MIN), 'send');
  assert.equal(l.mailSlot('signup', 'a@x.vn', T0 + HOUR), 'send', 'window over');
});

test('EmailLimiter: daily signup cap per Vietnam calendar day, refundable', () => {
  const l = new EmailLimiter();
  assert.equal(l.signupCapReached(T0, 2), false);
  l.reserveSignup(T0, 2);
  l.reserveSignup(T0, 2);
  assert.equal(l.signupCapReached(T0, 2), true);
  assert.equal(
    status(() => l.reserveSignup(T0, 2)),
    429,
  );
  l.refundSignup(T0);
  assert.equal(l.signupCapReached(T0, 2), false);
  l.reserveSignup(T0, 2);
  // 17:00 UTC is midnight in Vietnam: a new day.
  const nextDay = Date.UTC(2026, 11, 5, 17, 0, 0);
  assert.equal(l.signupCapReached(nextDay - 1, 2), true);
  assert.equal(l.signupCapReached(nextDay, 2), false);
});

// ---- service ----

type UserRow = {
  id: string;
  username: string;
  passwordHash: string;
  role: string;
  displayName: string | null;
  disabledAt: Date | null;
  mustChangePassword: boolean;
  createdAt: Date;
  lastLoginAt: Date | null;
};
type CodeRow = {
  id: string;
  email: string;
  purpose: string;
  codeHash: string;
  attempts: number;
  expiresAt: Date;
  consumedAt: Date | null;
  createdAt: Date;
  passwordHash: string | null;
  displayName: string | null;
};
type SessionRow = {
  id: string;
  userId: string | null;
  role: string;
  csrf: string;
  internal: boolean;
  expiresAt: Date;
  createdAt: Date;
};
type Where = Record<string, unknown>;
const cmp = (value: unknown, cond: unknown): boolean => {
  if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
    const c = cond as Record<string, unknown>;
    if ('lt' in c) return (value as number | Date) < (c.lt as number | Date);
    if ('gt' in c) return (value as number | Date) > (c.gt as number | Date);
    if ('not' in c) return value !== c.not;
    if ('equals' in c)
      return c.mode === 'insensitive'
        ? String(value).toLowerCase() === String(c.equals).toLowerCase()
        : value === c.equals;
  }
  if (cond instanceof Date) return (value as Date)?.getTime() === cond.getTime();
  return value === cond;
};
const matches = (row: Record<string, unknown>, where: Where = {}) =>
  Object.entries(where).every(([k, v]) => cmp(row[k], v));

function memoryDb(users: Partial<UserRow>[] = []) {
  let seq = 0;
  const userRows = new Map<string, UserRow>();
  const add = (u: Partial<UserRow>) => {
    const row: UserRow = {
      id: `u${++seq}`,
      username: 'someone',
      passwordHash: passwordHash('old-password'),
      role: 'student',
      displayName: null,
      disabledAt: null,
      mustChangePassword: false,
      createdAt: new Date(T0),
      lastLoginAt: null,
      ...u,
    };
    userRows.set(row.id, row);
    return row;
  };
  users.forEach(add);
  const codes: CodeRow[] = [];
  const sessions = new Map<string, SessionRow>();
  const audits: { actorId: string; action: string; targetId: string }[] = [];
  let createdAt = T0;
  const db = {
    user: {
      findFirst: async ({ where }: { where: Where }) =>
        [...userRows.values()].find((u) => matches(u, where)) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) => userRows.get(where.id) ?? null,
      create: async ({ data }: { data: Partial<UserRow> }) => {
        const lower = data.username!.toLowerCase();
        if ([...userRows.values()].some((u) => u.username.toLowerCase() === lower))
          throw Object.assign(new Error('Unique constraint'), { code: 'P2002' });
        return add(data);
      },
      update: async ({ where, data }: { where: { id: string }; data: Partial<UserRow> }) => {
        const row = userRows.get(where.id)!;
        Object.assign(row, data);
        return row;
      },
    },
    emailCode: {
      findFirst: async ({ where }: { where: Where }) =>
        codes
          .filter((c) => matches(c, where))
          .sort(
            (a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1),
          )[0] ?? null,
      create: async ({ data }: { data: Partial<CodeRow> }) => {
        const row = {
          id: `c${++seq}`,
          attempts: 0,
          consumedAt: null,
          // The real column defaults to the database clock; keep creation order strictly increasing.
          createdAt: new Date(++createdAt),
          passwordHash: null,
          displayName: null,
          ...data,
        } as CodeRow;
        codes.push(row);
        return row;
      },
      deleteMany: async ({ where }: { where: Where }) => {
        const gone = codes.filter((c) => matches(c, where));
        for (const c of gone) codes.splice(codes.indexOf(c), 1);
        return { count: gone.length };
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: Where;
        data: { attempts?: { increment: number }; consumedAt?: Date };
      }) => {
        const hit = codes.filter((c) => matches(c, where));
        for (const c of hit) {
          if (data.attempts) c.attempts += data.attempts.increment;
          if (data.consumedAt) c.consumedAt = data.consumedAt;
        }
        return { count: hit.length };
      },
    },
    authSession: {
      findUnique: async ({ where }: { where: { id: string } }) => sessions.get(where.id) ?? null,
      create: async ({ data }: { data: SessionRow }) => (sessions.set(data.id, data), data),
      delete: async ({ where }: { where: { id: string } }) => {
        const row = sessions.get(where.id);
        sessions.delete(where.id);
        return row;
      },
      deleteMany: async ({ where }: { where: Where }) => {
        let count = 0;
        for (const [id, s] of sessions)
          if (matches(s, where)) {
            sessions.delete(id);
            count++;
          }
        return { count };
      },
      updateMany: async () => ({ count: 0 }),
    },
    audit: {
      create: async ({ data }: { data: { actorId: string; action: string; targetId: string } }) =>
        audits.push(data),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
  };
  return { db: db as unknown as Db, userRows, codes, sessions, audits, add };
}

class MemoryMailer implements Mailer {
  readonly kind = 'capture' as const;
  sent: Mail[] = [];
  fail = false;
  async send(mail: Mail) {
    if (this.fail) throw new Error('Resend HTTP 500');
    this.sent.push(mail);
  }
}

function setup(users: Partial<UserRow>[] = [], opts: { mailer?: Mailer | null } = {}) {
  const mem = memoryDb(users);
  const mailer = new MemoryMailer();
  const limiter = new EmailLimiter();
  const svc = new EmailAccounts(
    mem.db,
    opts.mailer === undefined ? mailer : opts.mailer,
    limiter,
    SECRET,
  );
  let now = T0;
  svc.now = () => now;
  const codesOut = ['111111', '222222', '333333', '444444', '555555', '666666'];
  svc.newCode = () => codesOut.shift() ?? '999999';
  const jobs: Promise<void>[] = [];
  const logs: string[] = [];
  svc.defer = (job) => void jobs.push(job());
  svc.log = (line) => logs.push(line);
  // Fast hashing in service tests (the real scrypt is covered elsewhere).
  svc.hashPassword = async (p) => passwordHash(p);
  return {
    ...mem,
    svc,
    mailer,
    limiter,
    logs,
    advance: (ms: number) => (now += ms),
    flush: () => Promise.all(jobs.splice(0)),
  };
}
const code = async (p: Promise<unknown>) =>
  p.then(
    () => 200,
    (e: HttpException) => (e instanceof HttpException ? e.getStatus() : 500),
  );
const IP = '10.0.0.1';
const EMAIL = 'an@example.com';
const PW = 'mat-khau-dai';

test('signup: request sends a code; verify creates the student with the name and password sent with the code', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, '  An@Example.com ');
  await s.flush();
  assert.equal(s.mailer.sent.length, 1);
  assert.equal(s.mailer.sent[0].to, EMAIL);
  assert.ok(s.mailer.sent[0].text.includes('111111'));
  assert.equal(s.codes.length, 1);
  const row = s.codes[0];
  assert.equal(row.email, EMAIL);
  assert.equal(row.purpose, 'signup');
  assert.equal(row.codeHash, codeHash(SECRET, 'signup', EMAIL, '111111'));
  assert.equal(row.expiresAt.getTime(), T0 + CODE_TTL_MS);
  assert.equal(row.passwordHash, null, 'the row holds no password');
  assert.equal(row.displayName, null);
  assert.equal(s.userRows.size, 0, 'no account before the code is confirmed');
  s.advance(5 * MIN);
  const user = await s.svc.verifySignup(IP, 'AN@example.com', '111111', ' An Nguyễn ', PW);
  assert.equal(user.displayName, 'An Nguyễn');
  const created = s.userRows.get(user.id)!;
  assert.equal(created.username, EMAIL);
  assert.equal(created.role, 'student');
  assert.equal(created.mustChangePassword, false);
  assert.equal(created.lastLoginAt?.getTime(), T0 + 5 * MIN);
  assert.ok(passwordMatches(PW, created.passwordHash));
  assert.ok(s.codes[0].consumedAt, 'code consumed');
  assert.deepEqual(
    s.audits.map((a) => a.action),
    ['user.signup'],
  );
  // A consumed code cannot be used again.
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW)), 400);
});

test('signup: same email requested twice: only the latest code verifies', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  s.advance(MIN);
  await s.svc.requestSignup(IP, EMAIL);
  await s.flush();
  assert.equal(s.mailer.sent.length, 2);
  assert.equal(s.codes.length, 1, 'the new request replaced the old code');
  await assert.rejects(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW), (e: HttpException) => {
    assert.equal(e.getStatus(), 400);
    assert.equal((e.getResponse() as { message: string }).message, BAD_CODE);
    return true;
  });
  const user = await s.svc.verifySignup(IP, EMAIL, '222222', 'Second', 'second-password');
  assert.equal(user.displayName, 'Second');
  assert.ok(passwordMatches('second-password', s.userRows.get(user.id)!.passwordHash));
});

test('signup: an older row left behind by a race never verifies; only the newest counts', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  // Simulate a concurrent request whose delete ran before the first insert: two rows remain.
  await s.db.emailCode.create({
    data: {
      email: EMAIL,
      purpose: 'signup',
      codeHash: codeHash(SECRET, 'signup', EMAIL, '777777'),
      expiresAt: new Date(T0 + CODE_TTL_MS),
    },
  });
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW)), 400);
  assert.equal(s.userRows.size, 0);
  assert.equal((await s.svc.verifySignup(IP, EMAIL, '777777', 'Race', PW)).displayName, 'Race');
});

test('signup: a request inside the 60 s cooldown answers normally but sends and changes nothing', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  s.advance(MIN - 1000);
  await s.svc.requestSignup(IP, EMAIL);
  await s.flush();
  assert.equal(s.mailer.sent.length, 1);
  assert.equal(s.codes.length, 1);
  assert.equal((await s.svc.verifySignup(IP, EMAIL, '111111', 'First', PW)).displayName, 'First');
});

test('signup: an existing username equal to the email (any case) gets the "already" mail, no code', async () => {
  const s = setup([{ username: 'An@Example.com', role: 'manager' }]);
  await s.svc.requestSignup(IP, EMAIL);
  await s.flush();
  assert.equal(s.codes.length, 0);
  assert.equal(s.mailer.sent.length, 1);
  assert.match(s.mailer.sent[0].text, /đã có tài khoản/);
  assert.equal(/\d{6}/.test(s.mailer.sent[0].text), false);
  assert.equal(s.userRows.size, 1);
});

test('signup: an account created after the code was sent makes verify a 409 and keeps the code', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  s.add({ username: 'AN@EXAMPLE.COM' });
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW)), 409);
  assert.equal(s.codes[0].consumedAt, null);
  assert.equal(s.userRows.size, 1);
  assert.equal(s.limiter.signupCapReached(T0, 1), false, 'cap slot refunded');
});

test('signup: 5 wrong codes kill the code even if the 6th is right', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  for (let i = 0; i < 5; i++)
    assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '000000', 'An', PW)), 400);
  assert.equal(s.codes[0].attempts, 5);
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW)), 400);
  assert.equal(s.userRows.size, 0);
});

test('signup: the right code on the 5th try still works', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  for (let i = 0; i < 4; i++) await code(s.svc.verifySignup(IP, EMAIL, '000000', 'An', PW));
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW)), 200);
});

test('signup: an expired code is refused', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  s.advance(CODE_TTL_MS);
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW)), 400);
  assert.equal(s.userRows.size, 0);
});

test('signup: no code, wrong purpose and unknown email all give the same 400', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  assert.equal(await code(s.svc.verifySignup(IP, 'bi@example.com', '111111', 'An', PW)), 400);
  assert.equal(await code(s.svc.confirmReset(IP, EMAIL, '111111', 'new-password-1')), 400);
});

test('signup: daily cap answers 429 at request and at verify', async () => {
  process.env.SIGNUP_DAILY_CAP = '1';
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  await s.svc.requestSignup(IP, 'bi@example.com');
  await s.svc.verifySignup(IP, EMAIL, '111111', 'An', PW);
  assert.equal(await code(s.svc.verifySignup(IP, 'bi@example.com', '222222', 'An', PW)), 429);
  assert.equal(s.codes.find((c) => c.email === 'bi@example.com')!.consumedAt, null);
  assert.equal(await code(s.svc.requestSignup(IP, 'ca@example.com')), 429);
  await s.flush();
  assert.equal(s.mailer.sent.length, 2);
});

test('signup: whoever asked for the code cannot choose the password: the verifier does', async () => {
  const s = setup();
  // An attacker asks for a code for the victim's email; the victim's own request is inside the cooldown.
  await s.svc.requestSignup('9.9.9.9', EMAIL);
  s.advance(1000);
  await s.svc.requestSignup(IP, EMAIL);
  await s.flush();
  assert.equal(s.mailer.sent.length, 1);
  const user = await s.svc.verifySignup(IP, EMAIL, '111111', 'Victim', 'victim-password');
  assert.ok(passwordMatches('victim-password', s.userRows.get(user.id)!.passwordHash));
});

test('signup: invalid name or password is a 400 at verify and keeps the code', async () => {
  const s = setup();
  await s.svc.requestSignup(IP, EMAIL);
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', '   ', PW)), 400);
  assert.equal(await code(s.svc.verifySignup(IP, EMAIL, '111111', 'An', 'short')), 400);
  assert.equal(s.codes[0].attempts, 0);
  assert.equal(s.userRows.size, 0);
});

test('signup: invalid email is a 400 before anything is sent', async () => {
  const s = setup();
  assert.equal(await code(s.svc.requestSignup(IP, 'not-an-email')), 400);
  await s.flush();
  assert.equal(s.mailer.sent.length, 0);
  assert.equal(s.codes.length, 0);
});

test('requests: 5 mails per email per hour, then 429 for new and existing accounts alike', async () => {
  for (const users of [[], [{ username: EMAIL }]]) {
    const s = setup(users);
    const ips = ['1.0.0.1', '1.0.0.2', '1.0.0.3', '1.0.0.4', '1.0.0.5', '1.0.0.6'];
    const got: number[] = [];
    for (const ip of ips) {
      got.push(await code(s.svc.requestSignup(ip, EMAIL)));
      s.advance(MIN);
    }
    assert.deepEqual(got, [200, 200, 200, 200, 200, 429], JSON.stringify(users));
  }
  // Reset counts the same way whether or not the account exists.
  for (const users of [[], [{ username: EMAIL }]]) {
    const s = setup(users);
    const got: number[] = [];
    for (let i = 0; i < 6; i++) {
      got.push(await code(s.svc.requestReset(`2.0.0.${i}`, EMAIL)));
      s.advance(MIN);
    }
    assert.deepEqual(got, [200, 200, 200, 200, 200, 429], JSON.stringify(users));
  }
});

test('requests: 40 per IP per hour across both endpoints', async () => {
  const s = setup();
  const got: number[] = [];
  for (let i = 0; i < 41; i++)
    got.push(
      await code(
        i % 2
          ? s.svc.requestReset(IP, `r${i}@example.com`)
          : s.svc.requestSignup(IP, `s${i}@example.com`),
      ),
    );
  assert.deepEqual(got.slice(0, 40), Array(40).fill(200));
  assert.equal(got[40], 429);
});

test('attempts: 90 verify+confirm per IP per hour', async () => {
  const s = setup();
  const got: number[] = [];
  for (let i = 0; i < 91; i++)
    got.push(
      await code(
        i % 2
          ? s.svc.verifySignup(IP, 'x@example.com', '000000', 'An', PW)
          : s.svc.confirmReset(IP, 'x@example.com', '000000', 'new-password-1'),
      ),
    );
  assert.deepEqual(got.slice(0, 90), Array(90).fill(400));
  assert.equal(got[90], 429);
});

test('reset: code mail, new password works, old does not, every session revoked, no login', async () => {
  const s = setup([{ username: EMAIL, displayName: 'An' }]);
  const user = [...s.userRows.values()][0];
  await s.db.authSession.create({
    data: {
      id: 's1',
      userId: user.id,
      role: 'student',
      csrf: 'c',
      internal: false,
      expiresAt: new Date(T0 + HOUR),
      createdAt: new Date(T0),
    },
  });
  await s.db.authSession.create({
    data: {
      id: 's2',
      userId: 'other',
      role: 'student',
      csrf: 'c',
      internal: false,
      expiresAt: new Date(T0 + HOUR),
      createdAt: new Date(T0),
    },
  });
  await s.svc.requestReset(IP, 'An@Example.com');
  await s.flush();
  assert.equal(s.mailer.sent.length, 1);
  assert.ok(s.mailer.sent[0].text.includes('111111'));
  assert.equal(s.codes[0].purpose, 'reset');
  assert.equal(s.codes[0].passwordHash, null);
  await s.svc.confirmReset(IP, EMAIL, '111111', 'brand-new-pass');
  assert.ok(passwordMatches('brand-new-pass', user.passwordHash));
  assert.equal(passwordMatches('old-password', user.passwordHash), false);
  assert.equal(s.sessions.has('s1'), false);
  assert.equal(s.sessions.has('s2'), true);
  assert.deepEqual(
    s.audits.map((a) => a.action),
    ['user.password-reset-email'],
  );
  assert.equal(await code(s.svc.confirmReset(IP, EMAIL, '111111', 'another-pass-1')), 400);
});

test('reset: unknown email, staff account, disabled student send nothing and change nothing', async () => {
  const s = setup([
    { username: 'admin@example.com', role: 'admin' },
    { username: 'manager@example.com', role: 'manager' },
    { username: 'locked@example.com', disabledAt: new Date(T0) },
  ]);
  const before = [...s.userRows.values()].map((u) => u.passwordHash);
  for (const email of [
    'nobody@example.com',
    'admin@example.com',
    'manager@example.com',
    'locked@example.com',
  ])
    assert.equal(await code(s.svc.requestReset(IP, email)), 200, email);
  await s.flush();
  assert.equal(s.mailer.sent.length, 0);
  assert.equal(s.codes.length, 0);
  assert.equal(
    await code(s.svc.confirmReset(IP, 'admin@example.com', '111111', 'x'.repeat(20))),
    400,
  );
  assert.deepEqual(
    [...s.userRows.values()].map((u) => u.passwordHash),
    before,
  );
});

test('reset: an account turned staff or locked after the code was sent is refused at confirm', async () => {
  const s = setup([{ username: EMAIL }]);
  await s.svc.requestReset(IP, EMAIL);
  const user = [...s.userRows.values()][0];
  const old = user.passwordHash;
  user.role = 'admin';
  assert.equal(await code(s.svc.confirmReset(IP, EMAIL, '111111', 'brand-new-pass')), 400);
  assert.equal(user.passwordHash, old);
});

test('reset: 5 wrong codes kill it; a new request after the cooldown replaces it', async () => {
  const s = setup([{ username: EMAIL }]);
  await s.svc.requestReset(IP, EMAIL);
  for (let i = 0; i < 5; i++)
    assert.equal(await code(s.svc.confirmReset(IP, EMAIL, '000000', 'brand-new-pass')), 400);
  assert.equal(await code(s.svc.confirmReset(IP, EMAIL, '111111', 'brand-new-pass')), 400);
  s.advance(MIN);
  await s.svc.requestReset(IP, EMAIL);
  assert.equal(s.codes.length, 1);
  assert.equal(await code(s.svc.confirmReset(IP, EMAIL, '222222', 'brand-new-pass')), 200);
});

test('mail failure is not revealed to the caller and is logged without the code', async () => {
  const s = setup();
  s.mailer.fail = true;
  assert.equal(await code(s.svc.requestSignup(IP, EMAIL)), 200);
  await s.flush();
  assert.equal(s.logs.length, 1);
  assert.match(s.logs[0], /signup/);
  assert.equal(s.logs[0].includes('111111'), false);
  assert.equal(s.logs[0].includes(EMAIL), false);
});

// ---- controller ----

const CSRF = 'csrf-guest';
const TOKEN = 'guest-token';
function guestSession(mem: ReturnType<typeof memoryDb>) {
  return mem.db.authSession.create({
    data: {
      id: hash(TOKEN),
      userId: null,
      role: 'guest',
      csrf: CSRF,
      internal: false,
      expiresAt: new Date(Date.now() + HOUR),
      createdAt: new Date(),
    },
  });
}
const httpReq = (headers: Record<string, string> = { 'x-csrf-token': CSRF }) =>
  ({
    ip: IP,
    method: 'POST',
    headers,
    cookies: { seafoodeck_session: TOKEN },
  }) as unknown as Request;
function cookieRes() {
  const jar: { token?: string } = {};
  const res = {
    cookie: (_name: string, value: string) => (jar.token = value),
  } as unknown as Response;
  return { jar, res };
}
async function controllerSetup(users: Partial<UserRow>[] = [], mailer?: Mailer | null) {
  const s = setup(users, { mailer });
  await guestSession(s);
  const ctrl = new EmailAccountsController(new Auth(s.db), s.db, s.svc);
  return { ...s, ctrl };
}
const call = (p: Promise<unknown>) =>
  p.then(
    (body) => ({ status: 200, body: body as Record<string, unknown> | undefined }),
    (e: HttpException) => ({
      status: e.getStatus(),
      body: e.getResponse() as Record<string, unknown>,
    }),
  );

test('controller: every endpoint is a 404 unless SELF_SIGNUP is on', async () => {
  delete process.env.SELF_SIGNUP;
  const c = await controllerSetup();
  const { res } = cookieRes();
  const results = await Promise.all([
    call(c.ctrl.signupRequest({ email: EMAIL }, httpReq())),
    call(
      c.ctrl.signupVerify(
        { email: EMAIL, code: '111111', displayName: 'An', password: PW },
        httpReq(),
        res,
      ),
    ),
    call(c.ctrl.resetRequest({ email: EMAIL }, httpReq())),
    call(c.ctrl.resetConfirm({ email: EMAIL, code: '111111', newPassword: PW }, httpReq())),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [404, 404, 404, 404],
  );
});

test('controller: without a mail transport the request endpoints answer 503 "Đăng ký chưa mở."', async () => {
  process.env.SELF_SIGNUP = 'on';
  const c = await controllerSetup([], null);
  for (const r of [
    await call(c.ctrl.signupRequest({ email: EMAIL }, httpReq())),
    await call(c.ctrl.resetRequest({ email: EMAIL }, httpReq())),
  ]) {
    assert.equal(r.status, 503);
    assert.equal(r.body?.message, 'Đăng ký chưa mở.');
  }
});

test('controller: CSRF token and Origin are checked like login', async () => {
  process.env.SELF_SIGNUP = 'true';
  process.env.PUBLIC_ORIGIN = 'https://learn.example.com';
  process.env.STUDIO_ORIGIN = 'https://studio.example.com';
  const c = await controllerSetup();
  const { res } = cookieRes();
  const bad = [
    httpReq({}),
    httpReq({ 'x-csrf-token': 'wrong' }),
    httpReq({ 'x-csrf-token': CSRF, origin: 'https://evil.example.com' }),
    httpReq({ 'x-csrf-token': CSRF, origin: 'https://studio.example.com' }),
  ];
  for (const r of bad) {
    assert.equal((await call(c.ctrl.signupRequest({ email: EMAIL }, r))).status, 403);
    assert.equal(
      (
        await call(
          c.ctrl.signupVerify(
            { email: EMAIL, code: '111111', displayName: 'An', password: PW },
            r,
            res,
          ),
        )
      ).status,
      403,
    );
    assert.equal((await call(c.ctrl.resetRequest({ email: EMAIL }, r))).status, 403);
    assert.equal(
      (await call(c.ctrl.resetConfirm({ email: EMAIL, code: '111111', newPassword: PW }, r)))
        .status,
      403,
    );
  }
  await c.flush();
  assert.equal(c.mailer.sent.length, 0);
  const ok = httpReq({ 'x-csrf-token': CSRF, origin: 'https://learn.example.com' });
  assert.deepEqual(await call(c.ctrl.signupRequest({ email: EMAIL }, ok)), {
    status: 200,
    body: { ok: true },
  });
  // Without a session there is no CSRF token to match: 401 like login.
  const noCookie = { ...httpReq(), cookies: {} } as unknown as Request;
  assert.equal((await call(c.ctrl.resetRequest({ email: EMAIL }, noCookie))).status, 401);
});

test('controller: request bodies are identical for new, existing and unknown emails', async () => {
  process.env.SELF_SIGNUP = 'on';
  const c = await controllerSetup([{ username: 'old@example.com' }]);
  const bodies = [
    await c.ctrl.signupRequest({ email: EMAIL }, httpReq()),
    await c.ctrl.signupRequest({ email: 'old@example.com' }, httpReq()),
    await c.ctrl.resetRequest({ email: 'old@example.com' }, httpReq()),
    await c.ctrl.resetRequest({ email: 'nobody@example.com' }, httpReq()),
  ];
  for (const b of bodies) assert.deepEqual(b, { ok: true });
});

test('controller: verify rotates the guest session into the student session and returns the auth view', async () => {
  process.env.SELF_SIGNUP = 'on';
  process.env.MAIL_TRANSPORT = 'capture';
  const c = await controllerSetup();
  await c.ctrl.signupRequest({ email: EMAIL }, httpReq());
  const { jar, res } = cookieRes();
  const body = (await c.ctrl.signupVerify(
    { email: EMAIL, code: '111111', displayName: 'An', password: PW },
    httpReq(),
    res,
  )) as Record<string, unknown>;
  assert.ok(jar.token && jar.token !== TOKEN, 'new cookie');
  assert.equal(c.sessions.has(hash(TOKEN)), false, 'guest session deleted');
  const fresh = c.sessions.get(hash(jar.token!))!;
  assert.equal(fresh.role, 'student');
  assert.equal(body.role, 'student');
  assert.equal(body.csrf, fresh.csrf);
  assert.notEqual(body.csrf, CSRF);
  assert.equal(body.userId, fresh.userId);
  assert.equal(body.displayName, 'An');
  assert.equal(body.mustChangePassword, false);
  assert.equal(body.signupEnabled, true);
  assert.equal('passwordHash' in body, false);
});

test('controller: reset confirm answers nothing (204) and does not sign in', async () => {
  process.env.SELF_SIGNUP = 'on';
  const c = await controllerSetup([{ username: EMAIL }]);
  await c.ctrl.resetRequest({ email: EMAIL }, httpReq());
  const sessionsBefore = c.sessions.size;
  const out = await c.ctrl.resetConfirm(
    { email: EMAIL, code: '111111', newPassword: 'brand-new-pass' },
    httpReq(),
  );
  assert.equal(out, undefined);
  assert.equal(c.sessions.size, sessionsBefore, 'guest session kept, nothing created');
  assert.equal(
    Reflect.getMetadata('__httpCode__', EmailAccountsController.prototype.resetConfirm),
    204,
  );
  for (const m of ['signupRequest', 'resetRequest'] as const)
    assert.equal(Reflect.getMetadata('__httpCode__', EmailAccountsController.prototype[m]), 202, m);
});

test('controller: GET /auth/me view carries signupEnabled from SELF_SIGNUP', async () => {
  const mem = memoryDb();
  const auth = new Auth(mem.db);
  const row = await guestSession(mem);
  delete process.env.SELF_SIGNUP;
  assert.equal(auth.view(row as never).signupEnabled, false);
  process.env.SELF_SIGNUP = 'on';
  delete process.env.MAIL_TRANSPORT;
  delete process.env.RESEND_API_KEY;
  delete process.env.MAIL_FROM;
  assert.equal(auth.view(row as never).signupEnabled, false, 'flag on but mail not configured');
  process.env.MAIL_TRANSPORT = 'capture';
  assert.equal(auth.view(row as never).signupEnabled, true);
});

test('DTOs: lengths, digits-only code and Vietnamese messages', async () => {
  const errors = async (cls: new () => object, body: object) =>
    (await validate(plainToInstance(cls, body))).map((e) => e.property).sort();
  assert.deepEqual(await errors(SignupRequestDto, { email: EMAIL }), []);
  assert.deepEqual(await errors(SignupRequestDto, { email: 'e'.repeat(81) }), ['email']);
  const ok = { displayName: 'An', password: 'x'.repeat(8) };
  assert.deepEqual(
    await errors(SignupVerifyDto, {
      email: EMAIL,
      code: '1234567',
      displayName: '',
      password: 'x'.repeat(7),
    }),
    ['code', 'displayName', 'password'],
  );
  assert.deepEqual(
    await errors(SignupVerifyDto, {
      email: EMAIL,
      code: '123456',
      displayName: 'x'.repeat(81),
      password: 'x'.repeat(151),
    }),
    ['displayName', 'password'],
  );
  assert.deepEqual(await errors(SignupVerifyDto, { email: EMAIL, code: '012345', ...ok }), []);
  for (const bad of ['12345', '1234567', '12345a', ' 12345', '１２３４５６'])
    assert.deepEqual(
      await errors(SignupVerifyDto, { email: EMAIL, code: bad, ...ok }),
      ['code'],
      bad,
    );
  assert.deepEqual(await errors(ResetRequestDto, { email: 3 }), ['email']);
  assert.deepEqual(
    await errors(ResetConfirmDto, { email: EMAIL, code: '123456', newPassword: 'x'.repeat(7) }),
    ['newPassword'],
  );
  assert.deepEqual(
    await errors(ResetConfirmDto, { email: EMAIL, code: '123456', newPassword: 'x'.repeat(150) }),
    [],
  );
  const [err] = await validate(plainToInstance(CodeDto, { email: EMAIL, code: 'abc' }));
  assert.match(Object.values(err.constraints ?? {})[0], /6 chữ số/);
});
