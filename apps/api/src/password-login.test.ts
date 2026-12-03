import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, scryptSync } from 'node:crypto';
import type { HttpException } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  Auth,
  LoginLimiter,
  PASSWORD_PARAMS,
  passwordCheckAsync,
  passwordHash,
  passwordHashAsync,
  passwordMatches,
  storedPasswordParams,
  decoyPasswordParams,
  concurrencyLimit,
  scryptGate,
} from './security';
import { AuthController } from './auth.controller';
import type { Db } from './db';

const PASSWORD = 'correct-horse-16ch';
/** The pre-hardening format: `salt:hex`, scrypt N=16384, r=8, p=1. */
const legacyHash = (password: string) => {
  const salt = randomBytes(32).toString('base64url');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
};
const NEW_FORMAT = /^scrypt\$32768\$8\$3\$[A-Za-z0-9_-]+\$[0-9a-f]{128}$/;

test('passwordHashAsync writes scrypt$32768$8$3$salt$hash and round-trips', async () => {
  assert.deepEqual(PASSWORD_PARAMS, { N: 32768, r: 8, p: 3 });
  const a = await passwordHashAsync(PASSWORD);
  const b = await passwordHashAsync(PASSWORD);
  assert.match(a, NEW_FORMAT);
  assert.notEqual(a, b, 'fresh salt each time');
  assert.deepEqual(await passwordCheckAsync(PASSWORD, a), { ok: true, needsRehash: false });
  assert.deepEqual(await passwordCheckAsync('wrong-password-xx', a), {
    ok: false,
    needsRehash: false,
  });
  // The sync variant (test fixtures) writes the same format and the sync matcher reads both.
  const sync = passwordHash(PASSWORD);
  assert.match(sync, NEW_FORMAT);
  assert.equal(passwordMatches(PASSWORD, sync), true);
  assert.equal(passwordMatches('nope', sync), false);
  assert.deepEqual(await passwordCheckAsync(PASSWORD, sync), { ok: true, needsRehash: false });
});

test('legacy salt:hash still verifies and asks for a rehash only when correct', async () => {
  const old = legacyHash(PASSWORD);
  assert.deepEqual(storedPasswordParams(old), { N: 16384, r: 8, p: 1 });
  assert.deepEqual(await passwordCheckAsync(PASSWORD, old), { ok: true, needsRehash: true });
  assert.deepEqual(await passwordCheckAsync('wrong-password-xx', old), {
    ok: false,
    needsRehash: false,
  });
  assert.equal(passwordMatches(PASSWORD, old), true);
  // Older parameters in the new format also ask for an upgrade.
  const salt = 'abc';
  const weaker = `scrypt$16384$8$1$${salt}$${scryptSync(PASSWORD, salt, 64).toString('hex')}`;
  assert.deepEqual(await passwordCheckAsync(PASSWORD, weaker), { ok: true, needsRehash: true });
});

test('malformed or missing stored values never verify', async () => {
  const good = await passwordHashAsync(PASSWORD);
  const digest = good.split('$')[5];
  for (const bad of [
    undefined,
    null,
    '',
    'garbage',
    ':',
    'salt:',
    ':' + 'ab'.repeat(64),
    'salt:zz',
    'salt:' + 'ab'.repeat(10),
    'a:b:c',
    'scrypt$32768$8$3$salt',
    `scrypt$32768$8$3$$${digest}`,
    `scrypt$32768$8$3$salt$${digest}$x`,
    `scrypt$30000$8$3$salt$${digest}`,
    `scrypt$1073741824$8$3$salt$${digest}`,
    `scrypt$131072$8$3$salt$${digest}`,
    `scrypt$32768$16$3$salt$${digest}`,
    `scrypt$32768$9$3$salt$${digest}`,
    `scrypt$32768$8$5$salt$${digest}`,
    `scrypt$65536$8$4$salt$${digest}x`,
    `scrypt$32768$0$3$salt$${digest}`,
    `scrypt$32768$8$99$salt$${digest}`,
    `scrypt$32768$8$3$salt$${digest.slice(2)}`,
    `bcrypt$32768$8$3$salt$${digest}`,
  ]) {
    assert.deepEqual(
      await passwordCheckAsync(PASSWORD, bad),
      { ok: false, needsRehash: false },
      String(bad),
    );
    if (typeof bad === 'string') assert.equal(passwordMatches(PASSWORD, bad), false, bad);
  }
});

test('decoy uses the current parameters and costs about as much as a wrong password', async () => {
  assert.deepEqual(decoyPasswordParams(), PASSWORD_PARAMS);
  const saved = await passwordHashAsync(PASSWORD);
  const time = async (stored: string | undefined) => {
    const runs: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t = process.hrtime.bigint();
      await passwordCheckAsync('wrong-password-xx', stored);
      runs.push(Number(process.hrtime.bigint() - t));
    }
    return runs.sort((a, b) => a - b)[1];
  };
  const wrong = await time(saved);
  const unknown = await time(undefined);
  // The old decoy (N=16384, p=1) costs about a sixth: a coarse ratio catches a regression.
  assert.ok(unknown > wrong * 0.4, `unknown ${unknown} vs wrong ${wrong}`);
});

// ---- Login limits ----

const MIN = 60000;
const t0 = 1_000_000_000_000;
const outcome = (fn: () => void) => {
  try {
    fn();
    return 200;
  } catch (e) {
    return (e as HttpException).getStatus();
  }
};

test('limiter: 10 failures per (IP, username) in 10 minutes, then 429 even for that pair only', () => {
  const l = new LoginLimiter();
  for (let i = 0; i < 10; i++)
    assert.equal(
      outcome(() => l.check('1.1.1.1', 'Owner', t0)),
      200,
    );
  assert.equal(
    outcome(() => l.check('1.1.1.1', 'owner', t0 + MIN)),
    429,
  );
  assert.equal(
    outcome(() => l.check('2.2.2.2', 'owner', t0 + MIN)),
    200,
    'other IP fine',
  );
  assert.equal(
    outcome(() => l.check('1.1.1.1', 'bob', t0 + MIN)),
    200,
    'other name fine',
  );
  // The window expires.
  assert.equal(
    outcome(() => l.check('1.1.1.1', 'owner', t0 + 10 * MIN + 1)),
    200,
  );
});

test('limiter: 100 failures per username across IPs, then 429 for new IPs', () => {
  const l = new LoginLimiter();
  for (let i = 0; i < 100; i++)
    assert.equal(
      outcome(() => l.check(`10.0.${i >> 4}.${i}`, i % 2 ? 'Owner' : 'owner', t0)),
      200,
    );
  assert.equal(
    outcome(() => l.check('10.9.9.9', 'OWNER', t0)),
    429,
  );
  assert.equal(
    outcome(() => l.check('10.9.9.9', 'bob', t0)),
    200,
  );
  assert.equal(
    outcome(() => l.check('10.9.9.8', 'owner', t0 + 10 * MIN + 1)),
    200,
    'expired',
  );
});

test('limiter: strangers cannot lock out an IP that signed in within 24 h', () => {
  const l = new LoginLimiter();
  l.check('9.9.9.9', 'owner', t0);
  l.succeed('9.9.9.9', 'owner', t0);
  // A stranger burns its own pair budget; a botnet fills the per-username budget.
  for (let i = 0; i < 10; i++) l.check('6.6.6.6', 'owner', t0 + MIN);
  assert.equal(
    outcome(() => l.check('6.6.6.6', 'owner', t0 + MIN)),
    429,
  );
  for (let i = 0; i < 90; i++) l.check(`7.7.${i >> 4}.${i}`, 'owner', t0 + MIN);
  assert.equal(
    outcome(() => l.check('8.8.8.8', 'owner', t0 + MIN)),
    429,
    'new IP locked',
  );
  // The known-good IP still gets in, and still has its own per-pair limit.
  for (let i = 0; i < 10; i++)
    assert.equal(
      outcome(() => l.check('9.9.9.9', 'owner', t0 + 2 * MIN)),
      200,
    );
  assert.equal(
    outcome(() => l.check('9.9.9.9', 'owner', t0 + 2 * MIN)),
    429,
  );
  // The exemption lapses 24 h after the success.
  const later = new LoginLimiter();
  later.check('9.9.9.9', 'owner', t0);
  later.succeed('9.9.9.9', 'owner', t0);
  const day = t0 + 24 * 60 * MIN + 1;
  for (let i = 0; i < 100; i++) later.check(`7.7.${i >> 4}.${i}`, 'owner', day);
  assert.equal(
    outcome(() => later.check('9.9.9.9', 'owner', day)),
    429,
  );
});

test('limiter: below the per-username cap, a stranger never blocks a new IP with the right password', () => {
  const l = new LoginLimiter();
  for (let i = 0; i < 10; i++) l.check('6.6.6.6', 'owner', t0);
  assert.equal(
    outcome(() => l.check('5.5.5.5', 'owner', t0)),
    200,
  );
  l.succeed('5.5.5.5', 'owner', t0);
});

test('limiter: successes never consume budget and only clear their own pair', () => {
  const l = new LoginLimiter();
  for (let i = 0; i < 150; i++) {
    l.check('1.1.1.1', 'alice', t0);
    l.succeed('1.1.1.1', 'alice', t0);
  }
  for (let i = 0; i < 10; i++) l.check('2.2.2.2', 'alice', t0);
  assert.equal(
    outcome(() => l.check('2.2.2.2', 'alice', t0)),
    429,
  );
  l.succeed('3.3.3.3', 'alice', t0);
  assert.equal(
    outcome(() => l.check('2.2.2.2', 'alice', t0)),
    429,
    'other IP success keeps it',
  );
  l.succeed('2.2.2.2', 'alice', t0);
  assert.equal(
    outcome(() => l.check('2.2.2.2', 'alice', t0)),
    200,
  );
  // The 20-per-IP bucket still applies across names and to invite codes.
  const ip = new LoginLimiter();
  for (let i = 0; i < 20; i++) ip.check('4.4.4.4', `user${i}`, t0);
  assert.equal(
    outcome(() => ip.check('4.4.4.4', 'fresh', t0)),
    429,
  );
  assert.equal(
    outcome(() => ip.check('4.4.4.4', undefined, t0 + 10 * MIN + 1)),
    200,
  );
});

// ---- Rehash on login ----

const fakeAuth = () =>
  ({
    actor: async () => ({ id: 'before-sid' }),
    checkWrite: () => undefined,
    create: async (_res: unknown, role: string, _internal: boolean, userId?: string) => ({
      id: 'after-sid',
      role,
      userId,
    }),
    view: (row: { role: string }) => ({ role: row.role }),
  }) as unknown as Auth;

/** One user row; updateMany applies only when its where matches the row (like Postgres). */
const userDb = (passwordHashValue: string, opts: { failRehash?: boolean } = {}) => {
  const row = {
    id: 'u1',
    role: 'admin',
    username: 'owner',
    passwordHash: passwordHashValue,
    disabledAt: null as Date | null,
    displayName: null,
    mustChangePassword: false,
  };
  const rehashes: { where: Record<string, unknown>; count: number }[] = [];
  const db = {
    user: {
      findFirst: async () => ({ ...row }),
      findUnique: async () => ({ ...row }),
      update: async () => ({ ...row }),
      updateMany: async (a: {
        where: { id: string; passwordHash: string };
        data: { passwordHash: string };
      }) => {
        await new Promise((r) => setImmediate(r));
        if (opts.failRehash) throw new Error('db down');
        const hit = a.where.id === row.id && a.where.passwordHash === row.passwordHash;
        if (hit) row.passwordHash = a.data.passwordHash;
        rehashes.push({ where: a.where, count: hit ? 1 : 0 });
        return { count: hit ? 1 : 0 };
      },
    },
    authSession: { delete: async () => ({}) },
  };
  return { db: db as unknown as Db, row, rehashes };
};
const req = (ip: string) => ({ ip, headers: {}, cookies: {} }) as unknown as Request;
const login = (db: Db, credential: string, ip = '10.0.0.1', limiter = new LoginLimiter()) =>
  new AuthController(fakeAuth(), db, limiter)
    .login({ username: 'owner', credential }, req(ip), {} as Response)
    .then(
      () => 200,
      (e: HttpException) => e.getStatus(),
    );
const withRehashFlag = async (value: string | undefined, fn: () => Promise<void>) => {
  const prev = process.env.PASSWORD_REHASH;
  if (value === undefined) delete process.env.PASSWORD_REHASH;
  else process.env.PASSWORD_REHASH = value;
  try {
    await fn();
  } finally {
    if (prev === undefined) delete process.env.PASSWORD_REHASH;
    else process.env.PASSWORD_REHASH = prev;
  }
};

test('login with a legacy hash upgrades it conditionally; a wrong password never does', () =>
  withRehashFlag(undefined, async () => {
    const old = legacyHash(PASSWORD);
    const mem = userDb(old);
    assert.equal(await login(mem.db, 'wrong-password-xx'), 401);
    assert.equal(mem.rehashes.length, 0);
    assert.equal(mem.row.passwordHash, old);
    assert.equal(await login(mem.db, PASSWORD), 200);
    assert.deepEqual(
      mem.rehashes.map((r) => [r.where, r.count]),
      [[{ id: 'u1', passwordHash: old }, 1]],
    );
    assert.match(mem.row.passwordHash, NEW_FORMAT);
    assert.deepEqual(await passwordCheckAsync(PASSWORD, mem.row.passwordHash), {
      ok: true,
      needsRehash: false,
    });
    // Already current: no further write.
    assert.equal(await login(mem.db, PASSWORD), 200);
    assert.equal(mem.rehashes.length, 1);
  }));

test('PASSWORD_REHASH=off keeps the legacy hash; login still works', () =>
  withRehashFlag('off', async () => {
    const old = legacyHash(PASSWORD);
    const mem = userDb(old);
    assert.equal(await login(mem.db, PASSWORD), 200);
    assert.equal(mem.rehashes.length, 0);
    assert.equal(mem.row.passwordHash, old);
  }));

test('concurrent legacy logins rehash once and leave a valid hash', () =>
  withRehashFlag(undefined, async () => {
    const mem = userDb(legacyHash(PASSWORD));
    const limiter = new LoginLimiter();
    const codes = await Promise.all(
      Array.from({ length: 4 }, (_, i) => login(mem.db, PASSWORD, `10.0.0.${i}`, limiter)),
    );
    assert.deepEqual(codes, [200, 200, 200, 200]);
    assert.equal(mem.rehashes.filter((r) => r.count === 1).length, 1);
    assert.equal(passwordMatches(PASSWORD, mem.row.passwordHash), true);
    assert.match(mem.row.passwordHash, NEW_FORMAT);
  }));

test('a failed rehash write does not fail the login', () =>
  withRehashFlag(undefined, async () => {
    const old = legacyHash(PASSWORD);
    const mem = userDb(old, { failRehash: true });
    assert.equal(await login(mem.db, PASSWORD), 200);
    assert.equal(mem.row.passwordHash, old);
  }));

test('a disabled legacy account gets the generic 401 and no rehash', () =>
  withRehashFlag(undefined, async () => {
    const mem = userDb(legacyHash(PASSWORD));
    mem.row.disabledAt = new Date();
    assert.equal(await login(mem.db, PASSWORD), 401);
    assert.equal(mem.rehashes.length, 0);
  }));

test('stored parameters at the upper bounds (N=2^16, r=8, p=4) still verify', async () => {
  const salt = 'edge';
  const key = scryptSync(PASSWORD, salt, 64, { N: 65536, r: 8, p: 4, maxmem: 256 * 65536 * 8 });
  const stored = `scrypt$65536$8$4$${salt}$${key.toString('hex')}`;
  assert.deepEqual(storedPasswordParams(stored), { N: 65536, r: 8, p: 4 });
  assert.deepEqual(await passwordCheckAsync(PASSWORD, stored), { ok: true, needsRehash: true });
  // One step past a bound: treated as malformed (decoy path), never a crash or a match.
  for (const over of [
    stored.replace('$65536$8$4$', '$131072$8$4$'),
    stored.replace('$65536$8$4$', '$65536$9$4$'),
    stored.replace('$65536$8$4$', '$65536$8$5$'),
  ]) {
    assert.equal(storedPasswordParams(over), null, over);
    assert.deepEqual(await passwordCheckAsync(PASSWORD, over), { ok: false, needsRehash: false });
  }
});

// ---- scrypt concurrency ----

const deferred = () => {
  let resolve!: () => void, reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setImmediate(r));

test('concurrencyLimit runs at most max jobs, in FIFO order, and frees a slot on failure', async () => {
  const gate = concurrencyLimit(2);
  const started: number[] = [];
  const jobs = Array.from({ length: 5 }, () => deferred());
  const results = jobs.map((job, i) =>
    gate.run(() => {
      started.push(i);
      return job.promise.then(() => i);
    }),
  );
  await tick();
  assert.deepEqual(started, [0, 1]);
  assert.equal(gate.active, 2);
  assert.equal(gate.waiting, 3);
  jobs[1].reject(new Error('scrypt failed'));
  await assert.rejects(results[1], /scrypt failed/);
  await tick();
  assert.deepEqual(started, [0, 1, 2], 'the failed job released its slot to the oldest waiter');
  jobs[0].resolve();
  assert.equal(await results[0], 0);
  await tick();
  assert.deepEqual(started, [0, 1, 2, 3]);
  // A job that throws synchronously also releases its slot.
  const sync = gate.run(() => {
    throw new Error('boom');
  });
  for (const i of [2, 3]) jobs[i].resolve();
  await assert.rejects(sync, /boom/);
  jobs[4].resolve();
  assert.deepEqual(await Promise.all([results[2], results[3], results[4]]), [2, 3, 4]);
  assert.equal(gate.active, 0);
  assert.equal(gate.waiting, 0);
  assert.equal(gate.peak, 2);
});

test('hash, verify, legacy and decoy all pass through one scrypt gate (default 2 at once)', async () => {
  assert.equal(scryptGate.max, 2);
  scryptGate.peak = 0;
  const saved = await passwordHashAsync(PASSWORD);
  const legacy = legacyHash(PASSWORD);
  await Promise.all([
    ...Array.from({ length: 3 }, () => passwordCheckAsync('wrong-password-xx', saved)),
    ...Array.from({ length: 3 }, () => passwordCheckAsync(PASSWORD, undefined)),
    ...Array.from({ length: 3 }, () => passwordCheckAsync(PASSWORD, legacy)),
    ...Array.from({ length: 3 }, () => passwordHashAsync(PASSWORD)),
  ]);
  assert.equal(scryptGate.peak, 2);
  assert.equal(scryptGate.active, 0);
});
