import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  ValidationPipe,
} from '@nestjs/common';
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';
import type { Catalog } from './catalog';
import type { Media } from './media';
import { Learning, grade, type PrivateQuestion } from './learning';
import { settledDay } from './learning-harness';
import { ProgressService } from './progress.service';
import { LearningController } from './controllers';
import type { ActorRequest } from './security';

const PREFIX = 'Hết giờ, tính là chưa chính xác.';
const DAY = 86_400_000;
const student = {
  id: 'a1',
  role: 'student',
  userId: 'u1',
  internal: false,
  csrf: 'c',
  expiresAt: new Date(Date.now() + DAY),
} as AuthSession;

const imageQ: PrivateQuestion = {
  type: 'image',
  targetId: 'item-B',
  skill: 'name:en',
  prompt: 'Đây là loài nào?',
  options: [
    { id: 'o-right', label: 'Cá B' },
    { id: 'o-wrong', label: 'Cá C' },
  ],
  correct: 'o-right',
  explanation: 'Cá B có thân dài.',
};
const otherQs: Record<string, PrivateQuestion> = {
  match: {
    type: 'match',
    targetId: 'board',
    skill: 'match:en',
    prompt: 'Ghép',
    pairs: { a: 'x' },
    explanation: '',
  },
  hs: {
    type: 'hs',
    targetId: 'case',
    skill: 'hs',
    prompt: 'HS',
    options: [{ id: 'o1', label: 'Mã' }],
    correct: 'o1',
    explanation: '',
  },
  listening: {
    type: 'listening',
    targetId: 'item-B/listening/en',
    skill: 'listening',
    prompt: 'Nghe',
    options: [{ id: 'o1', label: 'Cá B' }],
    correct: 'o1',
    explanation: '',
  },
  flashcard: {
    type: 'flashcard',
    targetId: 'item-B',
    skill: 'name:en',
    front: 'B',
    prompt: 'Tên',
    explanation: '',
  },
};

test('grade: a timeout on an image question is answered, wrong, not skipped, not self-rated', () => {
  assert.deepEqual(grade(imageQ, { timeout: true }), {
    answered: true,
    skipped: false,
    correct: false,
    selfRated: false,
  });
});
test('grade: a timeout beside the correct option id is still a timeout (wrong)', () => {
  assert.equal(grade(imageQ, { timeout: true, optionId: 'o-right' }).correct, false);
  assert.equal(grade(imageQ, { optionId: 'o-right' }).correct, true);
});
test('grade: skip still wins over timeout; timeout:false is not a timeout', () => {
  assert.equal(grade(imageQ, { skip: true, timeout: true }).skipped, true);
  assert.throws(() => grade(imageQ, { timeout: false }), BadRequestException);
  assert.throws(() => grade(imageQ, { timeout: 'true' }), BadRequestException);
});
test('grade: a timeout is refused for match, hs, listening and flashcard questions', () => {
  for (const q of Object.values(otherQs))
    assert.throws(() => grade(q, { timeout: true }), BadRequestException, q.type);
});

// ---- the real attempt path over a stateful fake database ----

interface Stored {
  questionId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  answer: unknown;
  result: Record<string, unknown>;
}
function harness(
  q: PrivateQuestion = imageQ,
  opts: {
    staleSession?: boolean;
    revoked?: boolean;
    budgetMs?: number;
    shownAt?: Date | null;
    now?: number;
    /** GameSession.createdAt (default T0). */
    createdAt?: Date;
    /** Extra never-shown image questions q2, q3, ... after q1. */
    extraUnshown?: number;
    /** Seed a SessionLog row for 'sess' (a session started after the log existed). */
    log?: boolean;
    /** Every SessionLog write outside the attempt transaction throws (create, updateMany). */
    logFails?: boolean;
  } = {},
) {
  const attempts: Stored[] = [];
  const sessionLogs = new Map<string, Record<string, unknown>>();
  const startedSessions: Record<string, unknown>[] = [];
  const logs: Record<string, unknown>[] = [];
  const progress: Record<string, unknown>[] = [];
  const makeRow = (id: string, position: number, shownAt: Date | null) => ({
    id,
    position,
    private: q,
    shownAt,
    get attempt() {
      return opts.staleSession ? null : (attempts.find((a) => a.questionId === id) ?? null);
    },
  });
  const row = makeRow('q1', 0, opts.shownAt ?? null);
  const rows = [
    row,
    ...Array.from({ length: opts.extraUnshown ?? 0 }, (_, i) => makeRow(`q${i + 2}`, i + 1, null)),
  ];
  if (opts.log)
    sessionLogs.set('sess', {
      id: 'sess',
      userId: 'u1',
      mode: 'image',
      startedAt: new Date(0),
      lastActivityAt: new Date(0),
      endedAt: null,
      endReason: null,
      userAgent: '',
      timed: opts.budgetMs != null,
      budgetMs: opts.budgetMs ?? null,
      questionCount: rows.length,
      answeredCount: 0,
      timedOutCount: 0,
    });
  const sessionLog = {
    findUnique: async ({ where }: { where: { id: string } }) => sessionLogs.get(where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
      Object.assign(sessionLogs.get(where.id)!, data),
  };
  const session = {
    id: 'sess',
    actorId: 'a1',
    releaseId: 'r1',
    mode: 'image',
    reviewOfId: null,
    timeBudgetMs: opts.budgetMs ?? null,
    createdAt: opts.createdAt ?? new Date(T0),
    expiresAt: new Date(Date.now() + DAY),
    release: { internal: false },
    questions: rows,
  };
  const tx = {
    attempt: {
      create: async ({ data }: { data: Stored }) => {
        if (
          attempts.some(
            (a) =>
              a.questionId === data.questionId ||
              (a.actorId === data.actorId && a.idempotencyKey === data.idempotencyKey),
          )
        )
          throw Object.assign(new Error('unique'), { code: 'P2002' });
        attempts.push(data);
        return data;
      },
    },
    revision: {
      findMany: async () => [
        {
          itemId: 'item-B',
          names: [
            { kind: 'vi', label: 'B' },
            { kind: 'en', label: 'B en' },
          ],
        },
      ],
    },
    tradeScenario: { findMany: async () => [] },
    learningAttempt: {
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => (
        logs.push(...data),
        { count: data.length }
      ),
    },
    dailyMark: settledDay,
    reviewProgress: {
      findUnique: async () => null,
      upsert: async ({ create }: { create: Record<string, unknown> }) => void progress.push(create),
    },
    sessionLog,
  };
  const db = {
    gameSession: {
      findFirst: async () => session,
      create: async ({ data }: { data: Record<string, unknown> }) => (
        startedSessions.push(data),
        { id: 'sess' }
      ),
    },
    sessionLog: {
      create: async ({ data }: { data: Record<string, unknown> & { id: string } }) => {
        if (opts.logFails) throw new Error('db down');
        if (sessionLogs.has(data.id)) throw Object.assign(new Error('unique'), { code: 'P2002' });
        sessionLogs.set(data.id, {
          endedAt: null,
          endReason: null,
          answeredCount: 0,
          timedOutCount: 0,
          ...data,
        });
      },
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        if (opts.logFails) throw new Error('db down');
        const row = sessionLogs.get(where.id);
        if (row) Object.assign(row, data);
        return { count: row ? 1 : 0 };
      },
    },
    question: {
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: string; sessionId: string; shownAt: null };
        data: { shownAt: Date };
      }) => {
        const target = rows.find((r) => r.id === where.id);
        if (!target || where.sessionId !== session.id || target.shownAt) return { count: 0 };
        target.shownAt = data.shownAt;
        return { count: 1 };
      },
    },
    attempt: {
      findUnique: async ({
        where: {
          actorId_idempotencyKey: { actorId, idempotencyKey },
        },
      }: {
        where: { actorId_idempotencyKey: { actorId: string; idempotencyKey: string } };
      }) =>
        attempts.find((a) => a.actorId === actorId && a.idempotencyKey === idempotencyKey) ?? null,
      findFirst: async ({
        where: { OR },
      }: {
        where: { OR: { questionId?: string; actorId?: string; idempotencyKey?: string }[] };
      }) =>
        attempts.find((a) =>
          OR.some((c) =>
            c.questionId
              ? a.questionId === c.questionId
              : a.actorId === c.actorId && a.idempotencyKey === c.idempotencyKey,
          ),
        ) ?? null,
    },
    dailyMark: settledDay,
    mediaAsset: {
      findUnique: async () => ({ id: 'img', revokedAt: opts.revoked ? new Date() : null }),
    },
    revision: { findMany: async () => [], findFirst: async () => null },
    tradeScenario: { findMany: async () => [] },
    reviewProgress: { findMany: async () => [] },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as Db;
  const catalog = {
    current: async () => ({ id: 'r1', internal: false }),
  } as unknown as Catalog;
  const svc = new ProgressService(db, catalog);
  svc.afterSubmit = async () => [];
  const learning = new Learning(db, catalog, {} as Media, svc);
  const clock = { now: opts.now ?? Date.now() };
  learning.now = () => clock.now;
  return { learning, attempts, logs, progress, row, clock, sessionLogs, startedSessions };
}
const submit = (h: ReturnType<typeof harness>, key: string, answer: Record<string, unknown>) =>
  h.learning.submit(student, 'sess', 'q1', key, answer) as Promise<Record<string, unknown>>;

test('attempt: a timeout is stored as a wrong, answered attempt that reveals the answer', async () => {
  const h = harness();
  const r = await submit(h, 'timeout-key-0001', { timeout: true });
  assert.equal(r.correct, false);
  assert.equal(r.skipped, false);
  assert.equal(r.answered, true);
  assert.equal(r.selfRated, false);
  assert.equal(r.timedOut, true);
  assert.equal(r.correctOption, 'o-right');
  assert.equal(r.explanation, `${PREFIX} ${imageQ.explanation}`);
  assert.equal(h.attempts.length, 1);
  assert.deepEqual(h.attempts[0].answer, { timeout: true });
  assert.equal(h.attempts[0].result.correct, false);
  assert.equal(h.attempts[0].result.skipped, false);
});

test('attempt: a timeout is logged like a skip and leaves the review schedule alone', async () => {
  const h = harness();
  const r = await submit(h, 'timeout-key-0001', { timeout: true });
  assert.equal(r.timedOut, true);
  assert.equal(h.logs.length, 1);
  assert.equal(h.logs[0].correct, false);
  assert.equal(h.logs[0].skipped, true);
  assert.equal(h.progress.length, 0);
  // A plain wrong option still schedules a review and carries no timedOut flag.
  const w = harness();
  const wrong = await submit(w, 'wrong-key-0001', { optionId: 'o-wrong' });
  assert.equal(wrong.timedOut, undefined);
  assert.equal(w.logs[0].skipped, false);
  assert.equal(w.progress.length, 1);
});

test('attempt: a timeout beside the correct option id is stored wrong, not correct', async () => {
  const h = harness();
  const r = await submit(h, 'timeout-key-0001', { timeout: true, optionId: 'o-right' });
  assert.equal(r.correct, false);
  assert.equal(h.logs[0].correct, false);
});

test('attempt: the same key twice returns the same result and logs one attempt', async () => {
  const h = harness();
  const a = await submit(h, 'timeout-key-0001', { timeout: true });
  const b = await submit(h, 'timeout-key-0001', { timeout: true });
  assert.deepEqual(b, a);
  assert.equal(h.attempts.length, 1);
  assert.equal(h.logs.length, 1);
});

test('attempt: a timeout on a non-image question is a 400 and stores nothing', async () => {
  for (const q of Object.values(otherQs)) {
    const h = harness(q);
    await assert.rejects(
      () => submit(h, 'timeout-key-0001', { timeout: true }),
      BadRequestException,
    );
    assert.equal(h.attempts.length, 0);
  }
});

test('attempt: key check allows [A-Za-z0-9_-] only: timeout-<uuid>-<uuid> (81 chars) passes, a colon is a 400', async () => {
  const key = `timeout-${'a'.repeat(36)}-${'b'.repeat(36)}`;
  assert.equal(key.length, 81);
  const h = harness();
  await submit(h, key, { timeout: true });
  assert.equal(h.attempts[0].idempotencyKey, key);
  const colon = `timeout:${'a'.repeat(36)}:${'b'.repeat(36)}`;
  await assert.rejects(() => submit(harness(), colon, { timeout: true }), BadRequestException);
});

// Pins the CURRENT behaviour for Task 3: a second attempt for an answered question with a
// DIFFERENT key. Same payload returns the stored first result; a different payload is a 409.
test('attempt: second attempt, different key, different payload (option then timeout) is a 409', async () => {
  const h = harness();
  const first = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  await assert.rejects(
    () => submit(h, 'timeout-key-0001', { timeout: true }),
    (e: unknown) => e instanceof ConflictException,
  );
  assert.equal(h.attempts.length, 1);
  assert.equal(h.attempts[0].result.correct, true);
  assert.equal(first.correct, true);
});
test('attempt: second attempt, different key, different payload (timeout then option) is a 409', async () => {
  const h = harness();
  await submit(h, 'timeout-key-0001', { timeout: true });
  await assert.rejects(
    () => submit(h, 'option-key-0001', { optionId: 'o-right' }),
    (e: unknown) => e instanceof ConflictException,
  );
  assert.equal(h.attempts[0].result.correct, false);
});
test('attempt: second timeout with a different key returns the stored first result', async () => {
  const h = harness();
  const a = await submit(h, 'timeout-key-0001', { timeout: true });
  const b = await submit(h, 'timeout-key-0002', { timeout: true });
  assert.deepEqual(b, a);
  assert.equal(h.attempts.length, 1);
  assert.equal(h.logs.length, 1);
});
test('attempt: truly concurrent option then timeout (stale session read) is a 409, first one wins', async () => {
  const h = harness(imageQ, { staleSession: true });
  await submit(h, 'option-key-0001', { optionId: 'o-right' });
  await assert.rejects(
    () => submit(h, 'timeout-key-0001', { timeout: true }),
    (e: unknown) => e instanceof ConflictException,
  );
  assert.equal(h.attempts.length, 1);
  assert.equal(h.attempts[0].result.correct, true);
});

test('attempt: a timeout on an image that is now unavailable is skipped (existing rule)', async () => {
  const h = harness({ ...imageQ, assetId: 'img' }, { revoked: true });
  const r = await submit(h, 'timeout-key-0001', { timeout: true });
  assert.equal(r.skipped, true);
  assert.equal(r.answered, false);
  assert.equal(r.timedOut, undefined);
});

test('attempt: { timeout: 1 } is an invalid payload (400) and stores nothing', async () => {
  const h = harness();
  await assert.rejects(() => submit(h, 'timeout-key-0001', { timeout: 1 }), BadRequestException);
  assert.equal(h.attempts.length, 0);
});
test('attempt: a plain wrong or correct option carries no timeout prefix', async () => {
  for (const [optionId, correct] of [
    ['o-wrong', false],
    ['o-right', true],
  ] as const) {
    const r = await submit(harness(), 'option-key-0001', { optionId });
    assert.equal(r.correct, correct);
    assert.equal(r.explanation, imageQ.explanation);
    assert.ok(!String(r.explanation).includes('Hết giờ'));
  }
});
test('attempt: an empty image explanation leaves the timeout prefix without a trailing space', async () => {
  const r = await submit(harness({ ...imageQ, explanation: '' }), 'timeout-key-0001', {
    timeout: true,
  });
  assert.equal(r.explanation, PREFIX);
});

// ---- server clock on timed image sessions (budget 15 s for the single question) ----

const T0 = Date.now();
const timed = (elapsed: number, shown: boolean | Date = true) =>
  harness(imageQ, {
    budgetMs: 15_000,
    shownAt: shown === true ? new Date(T0) : shown === false ? null : shown,
    now: T0 + elapsed,
  });
const conflictBody = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    assert.ok(e instanceof ConflictException, String(e));
    return e.getResponse() as Record<string, unknown>;
  }
  assert.fail('expected a 409');
};

test('clock: an answer 1 s after the deadline is graded normally (grace)', async () => {
  const h = timed(16_000);
  const r = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  assert.equal(r.correct, true);
  assert.equal(r.timedOut, undefined);
  assert.equal(h.logs[0].skipped, false);
});

test('clock: an answer 3 s after the deadline is forced to a timeout whatever it carries', async () => {
  const h = timed(18_000);
  const r = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  assert.equal(r.correct, false);
  assert.equal(r.answered, true);
  assert.equal(r.skipped, false);
  assert.equal(r.timedOut, true);
  assert.equal(r.correctOption, 'o-right');
  assert.equal(r.explanation, `${PREFIX} ${imageQ.explanation}`);
  assert.equal(h.logs[0].skipped, true);
  assert.equal(h.progress.length, 0);
  // The stored answer is what was sent, so a retry with the same key matches its payload.
  assert.deepEqual(h.attempts[0].answer, { optionId: 'o-right' });
});

test('clock: a late skip is also forced to a timeout', async () => {
  const r = await submit(timed(18_000), 'skip-key-0001', { skip: true });
  assert.equal(r.timedOut, true);
  assert.equal(r.skipped, false);
});

test('clock: a forced timeout replays the stored result for the same key, even later', async () => {
  const h = timed(18_000);
  const a = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  h.clock.now = T0 + 600_000;
  const b = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  assert.deepEqual(b, a);
  assert.equal(h.attempts.length, 1);
  assert.equal(h.logs.length, 1);
});

test('clock: a client timeout while 40 s remain is a 409 with remainingMs and grades nothing', async () => {
  const h = harness(imageQ, { budgetMs: 45_000, shownAt: new Date(T0), now: T0 + 5_000 });
  const body = await conflictBody(submit(h, 'timeout-key-0001', { timeout: true }));
  assert.equal(body.remainingMs, 40_000);
  assert.equal(typeof body.message, 'string');
  assert.equal(h.attempts.length, 0);
  assert.equal(h.logs.length, 0);
});

test('clock: a client timeout is refused above 3 s remaining and accepted at 3 s', async () => {
  const early = await conflictBody(submit(timed(11_999), 'timeout-key-0001', { timeout: true }));
  assert.equal(early.remainingMs, 3_001);
  const r = await submit(timed(12_000), 'timeout-key-0001', { timeout: true });
  assert.equal(r.timedOut, true);
});

test('clock: a never-shown question is charged from session creation to its answer', async () => {
  // The client never called `shown` (old or modified web): 10 s since creation is graded normally.
  const ok = await submit(timed(10_000, false), 'option-key-0001', { optionId: 'o-right' });
  assert.equal(ok.correct, true);
  assert.equal(ok.timedOut, undefined);
  // 600 s later the same answer is past budget + grace: forced timeout.
  const late = await submit(timed(600_000, false), 'option-key-0001', { optionId: 'o-right' });
  assert.equal(late.correct, false);
  assert.equal(late.timedOut, true);
});

test('clock: a client timeout for a never-shown question follows the same 3 s rule', async () => {
  // 5 s since creation: 10 s remain, refused.
  const body = await conflictBody(
    submit(timed(5_000, false), 'timeout-key-0001', { timeout: true }),
  );
  assert.equal(body.remainingMs, 10_000);
  const r = await submit(timed(12_000, false), 'timeout-key-0001', { timeout: true });
  assert.equal(r.timedOut, true);
});

test('clock: a later never-shown question is charged from the previous answer, not from creation', async () => {
  // Budget 2 x 15 s. q1 shown at T0 and answered at 4 s; q2 never shown, answered at 20 s:
  // charged 4 s + 16 s = 20 s, so 10 s remain and a client timeout on q2 is refused.
  const h = harness(imageQ, {
    budgetMs: 30_000,
    shownAt: new Date(T0),
    now: T0 + 4_000,
    extraUnshown: 1,
  });
  await submit(h, 'option-key-0001', { optionId: 'o-right' });
  h.clock.now = T0 + 20_000;
  const body = await conflictBody(
    h.learning.submit(student, 'sess', 'q2', 'timeout-key-q2-01', { timeout: true }),
  );
  assert.equal(body.remainingMs, 10_000);
  // After answering q2 at 20 s the view keeps charging nothing more while no question is open.
  const answered = (await h.learning.submit(student, 'sess', 'q2', 'option-key-q2-01', {
    optionId: 'o-right',
  })) as Record<string, unknown>;
  assert.equal(answered.timedOut, undefined);
  h.clock.now = T0 + 90_000;
  assert.deepEqual(await h.learning.shown(student, 'sess', 'q1'), {
    budgetMs: 30_000,
    usedMs: 20_000,
    remainingMs: 10_000,
  });
});

test('clock: 1.5 s left on the server and three never-shown questions: every timeout is accepted', async () => {
  // Budget 4 x 15 s; q1 has been on screen 58.5 s, leaving 1.5 s. q2-q4 never got `shown`
  // (lost call, or the client clock ended early): each timeout must still be accepted.
  const h = harness(imageQ, {
    budgetMs: 60_000,
    shownAt: new Date(T0),
    now: T0 + 58_500,
    extraUnshown: 3,
  });
  const first = await submit(h, 'timeout-key-0001', { timeout: true });
  assert.equal(first.timedOut, true);
  for (const qid of ['q2', 'q3', 'q4']) {
    const r = (await h.learning.submit(student, 'sess', qid, `timeout-key-${qid}-01`, {
      timeout: true,
    })) as Record<string, unknown>;
    assert.equal(r.timedOut, true, qid);
    assert.equal(r.correct, false, qid);
  }
  assert.equal(h.attempts.length, 4);
  assert.ok(h.logs.every((l) => l.skipped === true));
});

test('clock: an untimed session keeps the old client timeout path', async () => {
  const h = harness(imageQ, { shownAt: new Date(T0), now: T0 + 1_000 });
  const r = await submit(h, 'timeout-key-0001', { timeout: true });
  assert.equal(r.timedOut, true);
});

test('shown: the first call stamps shownAt, later calls return the running clock', async () => {
  const h = timed(0, false);
  assert.deepEqual(await h.learning.shown(student, 'sess', 'q1'), {
    budgetMs: 15_000,
    usedMs: 0,
    remainingMs: 15_000,
  });
  assert.equal(h.row.shownAt?.getTime(), T0);
  h.clock.now = T0 + 4_000;
  assert.deepEqual(await h.learning.shown(student, 'sess', 'q1'), {
    budgetMs: 15_000,
    usedMs: 4_000,
    remainingMs: 11_000,
  });
  assert.equal(h.row.shownAt?.getTime(), T0);
});

test('shown: an answered question is not restamped and stops charging', async () => {
  const h = timed(5_000);
  await submit(h, 'option-key-0001', { optionId: 'o-right' });
  h.clock.now = T0 + 50_000;
  const c = await h.learning.shown(student, 'sess', 'q1');
  assert.deepEqual(c, { budgetMs: 15_000, usedMs: 5_000, remainingMs: 10_000 });
  assert.equal(h.row.shownAt?.getTime(), T0);
});

test('shown: an untimed session or an unknown question is refused', async () => {
  await assert.rejects(() => harness().learning.shown(student, 'sess', 'q1'), BadRequestException);
  await assert.rejects(
    () => timed(0).learning.shown(student, 'sess', 'nope'),
    (e: unknown) => e instanceof Error && e.name === 'NotFoundException',
  );
});

test('view: a timed session carries the clock, an untimed one does not', async () => {
  const media = { url: async () => ({ url: 'u', expiresIn: 60 }) };
  const t = timed(6_000);
  (t.learning as unknown as { media: unknown }).media = media;
  const v = (await t.learning.view(student, 'sess')) as Record<string, unknown>;
  assert.deepEqual(v.clock, { budgetMs: 15_000, usedMs: 6_000, remainingMs: 9_000 });
  const u = harness();
  (u.learning as unknown as { media: unknown }).media = media;
  assert.equal(
    ((await u.learning.view(student, 'sess')) as Record<string, unknown>).clock,
    undefined,
  );
});

// ---- controller and DTO: `timed` ----

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const StartDto = (
  Reflect.getMetadata('design:paramtypes', LearningController.prototype, 'start') as unknown[]
)[1] as new () => object;
const validStart = (body: unknown) =>
  pipe.transform(body, { type: 'body', metatype: StartDto }).then(
    (v) => ({ ok: true as const, value: v as Record<string, unknown> }),
    (e: HttpException) => ({ ok: false as const, status: e.getStatus() }),
  );

test('StartDto: timed must be a real boolean; a string "true" is a 400', async () => {
  assert.deepEqual(await validStart({ mode: 'image', timed: 'true' }), { ok: false, status: 400 });
  const ok = await validStart({ mode: 'image', timed: true });
  assert.equal(ok.ok, true);
  assert.equal(ok.ok && ok.value.timed, true);
  assert.equal((await validStart({ mode: 'image' })).ok, true);
});

test('LearningController.start passes timed and the User-Agent through to Learning.start', async () => {
  const calls: unknown[][] = [];
  const learning = {
    start: async (...args: unknown[]) => (calls.push(args), { id: 'g' }),
  } as unknown as Learning;
  const ctrl = new LearningController(learning);
  const req = { actor: student, headers: { 'user-agent': 'UA/1' } } as unknown as ActorRequest;
  await ctrl.start(req, Object.assign(new StartDto(), { mode: 'image', timed: true }) as never);
  await ctrl.start(
    { actor: student, headers: {} } as unknown as ActorRequest,
    Object.assign(new StartDto(), { mode: 'image' }) as never,
  );
  assert.equal(calls[0][0], student);
  assert.equal(calls[0][1], 'image');
  // (actor, mode, kind, revisionId, reviewOf, reviewTargets, focusTarget, focusCaseId, limit,
  //  timed, userAgent)
  assert.equal(calls[0].length, 11);
  assert.equal(calls[0][9], true);
  assert.equal(calls[0][10], 'UA/1');
  assert.equal(calls[1][9], false);
  assert.equal(calls[1][10], undefined);
});

// ---- SessionLog: written at start for students, updated in the attempt transaction ----

const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
/** A retry session (reviewOf) of the harness session: q1 answered wrong first. */
const startRetry = async (
  h: ReturnType<typeof harness>,
  actor: AuthSession,
  userAgent?: string | string[],
) => {
  await h.learning.submit(actor, 'sess', 'q1', 'wrong-key-0001', { optionId: 'o-wrong' });
  h.sessionLogs.clear();
  return h.learning.start(
    actor,
    'review',
    'en',
    undefined,
    'sess',
    undefined,
    false,
    undefined,
    8,
    false,
    userAgent,
  );
};

test('session log: start writes one row for a student with the request User-Agent (cut to 200)', async () => {
  const h = harness(imageQ, { now: T0 });
  await startRetry(h, student, ' ' + IPHONE + 'x'.repeat(300));
  assert.equal(h.startedSessions.length, 1);
  assert.deepEqual(h.sessionLogs.get('sess'), {
    id: 'sess',
    userId: 'u1',
    mode: 'review',
    startedAt: new Date(T0),
    lastActivityAt: new Date(T0),
    endedAt: null,
    endReason: null,
    userAgent: (IPHONE + 'x'.repeat(300)).slice(0, 200),
    timed: false,
    budgetMs: null,
    questionCount: 1,
    answeredCount: 0,
    timedOutCount: 0,
  });
  const none = harness(imageQ, { now: T0 });
  await startRetry(none, student);
  assert.equal(none.sessionLogs.get('sess')?.userAgent, '');
});

test('session log: invite-code learners and staff write no row, at start or on answers', async () => {
  for (const role of ['learner', 'editor', 'manager', 'admin']) {
    const actor = { ...student, role, userId: role === 'learner' ? null : 'x1' } as AuthSession;
    const h = harness(imageQ, { now: T0 });
    await startRetry(h, actor, IPHONE);
    assert.equal(h.sessionLogs.size, 0, role);
    await h.learning.submit(actor, 'sess', 'q1', 'other-key-0001', { optionId: 'o-wrong' });
    assert.equal(h.sessionLogs.size, 0, role);
  }
});

test('session log: each answer counts and moves lastActivityAt; the last one ends "completed"', async () => {
  const h = harness(imageQ, { log: true, now: T0, extraUnshown: 1 });
  await submit(h, 'option-key-0001', { optionId: 'o-right' });
  assert.deepEqual(
    (({ answeredCount, timedOutCount, lastActivityAt, endedAt, endReason }) => ({
      answeredCount,
      timedOutCount,
      lastActivityAt,
      endedAt,
      endReason,
    }))(h.sessionLogs.get('sess')!),
    {
      answeredCount: 1,
      timedOutCount: 0,
      lastActivityAt: new Date(T0),
      endedAt: null,
      endReason: null,
    },
  );
  h.clock.now = T0 + 9_000;
  await h.learning.submit(student, 'sess', 'q2', 'option-key-0002', { optionId: 'o-wrong' });
  const log = h.sessionLogs.get('sess')!;
  assert.equal(log.answeredCount, 2);
  assert.deepEqual(log.lastActivityAt, new Date(T0 + 9_000));
  assert.deepEqual(log.endedAt, new Date(T0 + 9_000));
  assert.equal(log.endReason, 'completed');
});

test('session log: a timed session whose clock ran out ends "timeout" (forced and client timeouts)', async () => {
  // Budget 2 x 15 s; q1 on screen for 33 s: its answer is forced, then q2's client timeout is
  // accepted (clock already out) and closes the session.
  const h = harness(imageQ, {
    log: true,
    budgetMs: 30_000,
    shownAt: new Date(T0),
    now: T0 + 33_000,
    extraUnshown: 1,
  });
  const forced = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  assert.equal(forced.timedOut, true);
  assert.equal(h.sessionLogs.get('sess')!.timedOutCount, 1);
  assert.equal(h.sessionLogs.get('sess')!.endedAt, null);
  await h.learning.submit(student, 'sess', 'q2', 'timeout-key-0002', { timeout: true });
  const log = h.sessionLogs.get('sess')!;
  assert.equal(log.answeredCount, 2);
  assert.equal(log.timedOutCount, 2);
  assert.equal(log.endReason, 'timeout');
  assert.deepEqual(log.endedAt, new Date(T0 + 33_000));
});

test('session log: a 409 and replays (same or other key) change nothing', async () => {
  const h = harness(imageQ, {
    log: true,
    budgetMs: 45_000,
    shownAt: new Date(T0),
    now: T0 + 5_000,
  });
  await conflictBody(submit(h, 'timeout-key-0001', { timeout: true }));
  assert.equal(h.sessionLogs.get('sess')!.answeredCount, 0);
  await submit(h, 'option-key-0001', { optionId: 'o-right' });
  await submit(h, 'option-key-0001', { optionId: 'o-right' });
  await submit(h, 'option-key-0002', { optionId: 'o-right' });
  assert.equal(h.sessionLogs.get('sess')!.answeredCount, 1);
  assert.equal(h.sessionLogs.get('sess')!.endReason, 'completed');
});

test('session log: a session started before the log existed still grades (no row, no error)', async () => {
  const h = harness();
  const r = await submit(h, 'option-key-0001', { optionId: 'o-right' });
  assert.equal(r.correct, true);
  assert.equal(h.sessionLogs.size, 0);
});

const quietWarn = (t: { mock: { method: (o: object, m: string, f: () => void) => unknown } }) => {
  const warned: string[] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => void warned.push(args.join(' ')));
  return warned;
};

test('session log: a failed create at start is a warning, never a failed start', async (t) => {
  const warned = quietWarn(t);
  const h = harness(imageQ, { now: T0, logFails: true });
  const game = await startRetry(h, student, 'Secret-UA/1');
  assert.equal(game.id, 'sess');
  assert.equal(h.startedSessions.length, 1);
  assert.equal(h.sessionLogs.size, 0);
  assert.equal(warned.length, 1);
  // No user content (User-Agent, ids) in the warning.
  assert.doesNotMatch(warned[0], /Secret-UA|\bu1\b|\bsess\b/);
});

test('session log: shown moves lastActivityAt; no row or a failing write changes nothing else', async (t) => {
  const h = harness(imageQ, { log: true, budgetMs: 15_000, now: T0 + 7_000 });
  await h.learning.shown(student, 'sess', 'q1');
  assert.deepEqual(h.sessionLogs.get('sess')!.lastActivityAt, new Date(T0 + 7_000));
  assert.equal(h.sessionLogs.get('sess')!.answeredCount, 0);
  // Without a row (session from before the log): no row appears.
  const none = harness(imageQ, { budgetMs: 15_000, now: T0 });
  await none.learning.shown(student, 'sess', 'q1');
  assert.equal(none.sessionLogs.size, 0);
  // A failing write: the clock is still returned.
  const warned = quietWarn(t);
  const bad = harness(imageQ, { budgetMs: 15_000, now: T0, logFails: true });
  assert.deepEqual(await bad.learning.shown(student, 'sess', 'q1'), {
    budgetMs: 15_000,
    usedMs: 0,
    remainingMs: 15_000,
  });
  assert.equal(warned.length, 1);
});
