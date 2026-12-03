/**
 * Auth hardening: sliding expiry (extend only when less than half the TTL remains, never past
 * 7 days from creation) and the per-IP limit on cookie-less GET /auth/me (each one creates a
 * guest session row).
 */
import 'reflect-metadata';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { ExecutionContext, HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import { AccessGuard, Auth, LoginLimiter, SESSION_CAP_MS, hash, sessionDraft } from './security';
import { AuthController } from './auth.controller';
import type { Db } from './db';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const TOKEN = 'session-token';
const saved = process.env.AUTH_TTL_HOURS;
afterEach(() => {
  if (saved === undefined) delete process.env.AUTH_TTL_HOURS;
  else process.env.AUTH_TTL_HOURS = saved;
});

type Row = {
  id: string;
  role: string;
  userId: string | null;
  csrf: string;
  internal: boolean;
  expiresAt: Date;
  createdAt: Date;
};
function rowAt(expiresIn: number, createdAgo: number): Row {
  const now = Date.now();
  return {
    id: hash(TOKEN),
    role: 'learner',
    userId: null,
    csrf: 'csrf-1',
    internal: false,
    expiresAt: new Date(now + expiresIn),
    createdAt: new Date(now - createdAgo),
  };
}
function fakeDb(row: Row | null, opts: { failUpdate?: boolean } = {}) {
  const updates: { where: unknown; data: { expiresAt: Date } }[] = [];
  const created: unknown[] = [];
  const db = {
    authSession: {
      findUnique: async () => row,
      updateMany: async (args: { where: unknown; data: { expiresAt: Date } }) => {
        if (opts.failUpdate) throw new Error('db down');
        updates.push(args);
        return { count: 1 };
      },
      create: async (args: { data: unknown }) => {
        created.push(args.data);
        return args.data;
      },
      deleteMany: async () => ({ count: 0 }),
    },
    user: { findUnique: async () => ({ disabledAt: null, mustChangePassword: false }) },
  } as unknown as Db;
  return { db, updates, created };
}
function fakeRes() {
  const cookies: { name: string; value: string; maxAge: number }[] = [];
  const res = {
    cookie: (name: string, value: string, o: { maxAge: number }) =>
      cookies.push({ name, value, maxAge: o.maxAge }),
  } as unknown as Response;
  return { res, cookies };
}
const reqWith = (token?: string, ip = '10.0.0.1') =>
  ({
    ip,
    method: 'GET',
    headers: {},
    cookies: token ? { seafoodeck_session: token } : {},
  }) as unknown as Request;
const near = (actual: number, expected: number, label: string) =>
  assert.ok(Math.abs(actual - expected) < 5000, `${label}: ${actual} vs ${expected}`);

test('a session with less than half its TTL left is extended to a full TTL, cookie too', async () => {
  const { db, updates } = fakeDb(rowAt(11 * HOUR, 13 * HOUR));
  const { res, cookies } = fakeRes();
  const actor = await new Auth(db).actor(reqWith(TOKEN), res);
  assert.equal(updates.length, 1);
  near(updates[0].data.expiresAt.getTime(), Date.now() + DAY, 'stored expiry');
  near(actor.expiresAt.getTime(), Date.now() + DAY, 'returned expiry');
  assert.equal(actor.csrf, 'csrf-1', 'CSRF token is kept');
  assert.equal(actor.id, hash(TOKEN), 'session id is kept');
  assert.equal(cookies.length, 1);
  assert.equal(cookies[0].value, TOKEN, 'same token, no rotation');
  near(cookies[0].maxAge, DAY, 'cookie max-age');
});

test('a session with more than half its TTL left is not extended', async () => {
  const { db, updates } = fakeDb(rowAt(13 * HOUR, 11 * HOUR));
  const { res, cookies } = fakeRes();
  const actor = await new Auth(db).actor(reqWith(TOKEN), res);
  assert.equal(updates.length, 0);
  assert.equal(cookies.length, 0);
  near(actor.expiresAt.getTime(), Date.now() + 13 * HOUR, 'expiry unchanged');
});

test('extension never goes past 7 days from creation', async () => {
  // Created 6 days 20 hours ago: the cap is 4 hours away, sooner than a full TTL.
  const { db, updates } = fakeDb(rowAt(HOUR, 6 * DAY + 20 * HOUR));
  const { res, cookies } = fakeRes();
  const actor = await new Auth(db).actor(reqWith(TOKEN), res);
  assert.equal(updates.length, 1);
  near(updates[0].data.expiresAt.getTime(), Date.now() + 4 * HOUR, 'capped expiry');
  near(actor.expiresAt.getTime(), Date.now() + 4 * HOUR, 'returned capped expiry');
  near(cookies[0].maxAge, 4 * HOUR, 'cookie max-age follows the cap');
  assert.equal(SESSION_CAP_MS, 7 * DAY);
});

test('a session already at its 7-day cap is not extended and then expires', async () => {
  const atCap = rowAt(HOUR, 7 * DAY - HOUR);
  const { db, updates } = fakeDb(atCap);
  const { res, cookies } = fakeRes();
  await new Auth(db).actor(reqWith(TOKEN), res);
  assert.equal(updates.length, 0);
  assert.equal(cookies.length, 0);
  const expired = rowAt(-1000, 7 * DAY + 1000);
  const later = fakeDb(expired);
  await assert.rejects(new Auth(later.db).actor(reqWith(TOKEN)), { status: 401 });
});

test('the TTL follows AUTH_TTL_HOURS for the half-life rule', async () => {
  process.env.AUTH_TTL_HOURS = '2';
  const early = fakeDb(rowAt(61 * 60000, 59 * 60000));
  await new Auth(early.db).actor(reqWith(TOKEN), fakeRes().res);
  assert.equal(early.updates.length, 0, 'more than an hour of two left');
  const late = fakeDb(rowAt(59 * 60000, 61 * 60000));
  await new Auth(late.db).actor(reqWith(TOKEN), fakeRes().res);
  near(late.updates[0].data.expiresAt.getTime(), Date.now() + 2 * HOUR, '2 h TTL');
});

test('a failed extension write never fails the request', async () => {
  const { db } = fakeDb(rowAt(HOUR, 23 * HOUR), { failUpdate: true });
  const { res, cookies } = fakeRes();
  const actor = await new Auth(db).actor(reqWith(TOKEN), res);
  assert.equal(actor.id, hash(TOKEN));
  assert.equal(cookies.length, 0, 'cookie is not refreshed when the row was not');
});

test('AccessGuard extends the session and refreshes the cookie, never creates a guest', async () => {
  const live = fakeDb(rowAt(HOUR, 23 * HOUR));
  const { res, cookies } = fakeRes();
  const req = Object.assign(reqWith(TOKEN), { res });
  const ctx = { switchToHttp: () => ({ getRequest: () => req }) } as unknown as ExecutionContext;
  assert.equal(await new AccessGuard(new Auth(live.db)).canActivate(ctx), true);
  assert.equal(live.updates.length, 1);
  assert.equal(cookies.length, 1);
  const none = fakeDb(null);
  const bare = Object.assign(reqWith(), { res });
  const ctx2 = { switchToHttp: () => ({ getRequest: () => bare }) } as unknown as ExecutionContext;
  await assert.rejects(new AccessGuard(new Auth(none.db)).canActivate(ctx2), { status: 401 });
  assert.equal(none.created.length, 0);
});

test('a new session records its creation and expires within the cap', () => {
  process.env.AUTH_TTL_HOURS = String(30 * 24);
  const { data } = sessionDraft('learner', false);
  near(data.createdAt.getTime(), Date.now(), 'createdAt');
  near(data.expiresAt.getTime(), Date.now() + 7 * DAY, 'expiry capped at 7 days');
});

const me = (db: Db, limiter: LoginLimiter, req: Request) =>
  new AuthController(new Auth(db), db, limiter).me(req, fakeRes().res);
const statusOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return 200;
  } catch (e) {
    return (e as HttpException).getStatus();
  }
};

test('GET /auth/me without a cookie: 120 per minute per IP, then a generic 429', async () => {
  const limiter = new LoginLimiter();
  const { db, created } = fakeDb(null);
  for (let i = 0; i < 120; i++) assert.equal(await statusOf(me(db, limiter, reqWith())), 200);
  assert.equal(created.length, 120, 'each first load gets its guest session');
  try {
    await me(db, limiter, reqWith());
    assert.fail('expected 429');
  } catch (e) {
    const h = e as HttpException;
    assert.equal(h.getStatus(), 429);
    assert.equal(h.getResponse(), 'Quá nhiều yêu cầu. Vui lòng thử lại sau ít phút.');
  }
  assert.equal(created.length, 120, 'no session row once limited');
  assert.equal(await statusOf(me(db, limiter, reqWith(undefined, '10.0.0.2'))), 200, 'other IP');
});

test('an unknown or expired cookie counts like no cookie', async () => {
  const limiter = new LoginLimiter();
  const { db } = fakeDb(null);
  for (let i = 0; i < 120; i++) await me(db, limiter, reqWith('stale-token'));
  assert.equal(await statusOf(me(db, limiter, reqWith('stale-token'))), 429);
});

test('a valid session is never limited and does not use the budget', async () => {
  const limiter = new LoginLimiter();
  const live = fakeDb(rowAt(20 * HOUR, 4 * HOUR));
  for (let i = 0; i < 40; i++)
    assert.equal(await statusOf(me(live.db, limiter, reqWith(TOKEN))), 200);
  const none = fakeDb(null);
  for (let i = 0; i < 120; i++)
    assert.equal(await statusOf(me(none.db, limiter, reqWith())), 200, `first load ${i + 1}`);
  // Over the budget, a learner who already has a session still loads.
  assert.equal(await statusOf(me(none.db, limiter, reqWith())), 429);
  assert.equal(await statusOf(me(live.db, limiter, reqWith(TOKEN))), 200);
});

test('the cookie-less budget refills after a minute', () => {
  const limiter = new LoginLimiter();
  const t0 = 1_000_000;
  for (let i = 0; i < 120; i++) limiter.checkGuest('10.0.0.9', t0);
  assert.throws(() => limiter.checkGuest('10.0.0.9', t0 + 59000), { status: 429 });
  assert.doesNotThrow(() => limiter.checkGuest('10.0.0.9', t0 + 60001));
});
