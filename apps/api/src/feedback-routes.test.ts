import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { HttpException } from '@nestjs/common';
import type { Response } from 'express';
import type { Db } from './db';
import type { ActorRequest } from './security';
import type { ProgressService } from './progress.service';
import { FEEDBACK_GLOBAL_PER_HOUR, FeedbackController } from './feedback.controller';
import { ManagerController } from './manager.controller';

const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const HOUR = 3_600_000;
const DAY = 86_400_000;

interface FeedbackRow {
  id: string;
  actorId: string;
  userId: string | null;
  role: string;
  kind: string;
  message: string;
  page: string;
  context: unknown;
  createdAt: Date;
  seenAt: Date | null;
  seenBy: string | null;
}
type Where = Record<string, unknown>;
const feedback: FeedbackRow[] = [];
const user = (id: string, role: string, over: Record<string, unknown> = {}) => ({
  id,
  username: 'name-' + id,
  passwordHash: 'secret-hash',
  role,
  displayName: null as string | null,
  disabledAt: null as Date | null,
  ...over,
});
const users = [
  user('s1', 'student', { displayName: 'Học viên 1' }),
  user('s2', 'student'),
  user('s3', 'student', { disabledAt: new Date(NOW - 10 * DAY) }),
  user('s4', 'student'),
  user('s5', 'student'),
  user('s6', 'student'),
  user('m1', 'manager'),
];
const attempt = (userId: string, n: number, over: Record<string, unknown> = {}) => ({
  id: userId + '-' + n,
  userId,
  sessionId: 'sess-' + userId,
  questionId: 'q' + n,
  targetId: 'item-A',
  skill: 'name:vi',
  mode: 'flashcard',
  isReview: false,
  attemptNumber: 1,
  correct: false,
  skipped: false,
  selfRated: false,
  label: 'Cá ngừ',
  at: new Date(NOW - DAY),
  ...over,
});
let attempts: ReturnType<typeof attempt>[] = [];
interface QuestionRow {
  id: string;
  sessionId: string;
  actorId: string;
  private: Record<string, unknown>;
}
const questions: QuestionRow[] = [
  {
    id: 'q-image',
    sessionId: 'gs-1',
    actorId: 'auth-s1',
    private: {
      type: 'image',
      targetId: 'item-image',
      prompt: 'Ảnh này là loài nào?',
      options: [
        { id: 'o1', label: 'Cá thu' },
        { id: 'o2', label: 'Cá ngừ vây vàng' },
      ],
      correct: 'o2',
    },
  },
  {
    id: 'q-flash',
    sessionId: 'gs-1',
    actorId: 'auth-s1',
    private: {
      type: 'flashcard',
      targetId: 'item-flash',
      front: 'Tôm sú',
      prompt: 'Tên tiếng Anh',
    },
  },
  {
    id: 'q-hs',
    sessionId: 'gs-1',
    actorId: 'auth-s1',
    private: {
      type: 'hs',
      targetId: 'case-1',
      prompt: 'Lô cá ngừ đông lạnh nguyên con\nBên bán: ...',
      options: [{ id: 'h1', label: '0303.42' }],
      correct: 'h1',
    },
  },
  {
    id: 'q-other',
    sessionId: 'gs-2',
    actorId: 'auth-s2',
    private: { type: 'flashcard', targetId: 'item-other', front: 'Mực', prompt: 'Tên tiếng Nhật' },
  },
];
let scenarios: { id: string; data: unknown }[] = [];
let scenarioCalls: string[][] = [];
let lastAttemptWhere: Where | undefined;

const matchFeedback =
  (w: Where = {}) =>
  (f: FeedbackRow) => {
    if (w.id !== undefined && f.id !== w.id) return false;
    if (w.actorId !== undefined && f.actorId !== w.actorId) return false;
    const created = w.createdAt as { gte?: Date } | undefined;
    if (created?.gte && f.createdAt < created.gte) return false;
    if (w.seenAt === null && f.seenAt !== null) return false;
    if (
      w.seenAt !== undefined &&
      w.seenAt !== null &&
      (w.seenAt as { not?: null }).not === null &&
      f.seenAt === null
    )
      return false;
    return true;
  };
let nextId = 0;
const db = {
  feedback: {
    count: async (arg: { where?: Where }) => feedback.filter(matchFeedback(arg.where)).length,
    create: async (arg: { data: Omit<FeedbackRow, 'id' | 'seenAt' | 'seenBy'> }) => {
      const row: FeedbackRow = {
        id: 'fb-' + String(nextId++).padStart(3, '0'),
        seenAt: null,
        seenBy: null,
        ...arg.data,
        createdAt: arg.data.createdAt ?? new Date(NOW),
      };
      feedback.push(row);
      return row;
    },
    findMany: async (arg: { where?: Where; orderBy: unknown; skip?: number; take?: number }) => {
      const sorted = feedback
        .filter(matchFeedback(arg.where))
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1));
      return sorted.slice(arg.skip ?? 0, (arg.skip ?? 0) + (arg.take ?? sorted.length));
    },
    updateMany: async (arg: { where: { id: string }; data: Partial<FeedbackRow> }) => {
      const hit = feedback.filter((f) => f.id === arg.where.id);
      for (const f of hit) Object.assign(f, arg.data);
      return { count: hit.length };
    },
  },
  question: {
    findFirst: async (arg: {
      where: { id: string; sessionId: string; session: { actorId: string } };
    }) =>
      questions.find(
        (q) =>
          q.id === arg.where.id &&
          q.sessionId === arg.where.sessionId &&
          q.actorId === arg.where.session?.actorId,
      ) ?? null,
  },
  tradeScenario: {
    findMany: async (arg: { where: { id: { in: string[] } } }) => {
      scenarioCalls.push(arg.where.id.in);
      return scenarios.filter((c) => arg.where.id.in.includes(c.id));
    },
  },
  user: {
    findMany: async (arg: { where: { id: { in: string[] } } }) =>
      users.filter((u) => arg.where.id.in.includes(u.id)),
  },
  learningAttempt: {
    findMany: async (arg: { where: Where }) => {
      lastAttemptWhere = arg.where;
      const w = arg.where as {
        user: { role: string; disabledAt: null };
        skipped: boolean;
        attemptNumber?: number;
        selfRated?: boolean;
        at?: { gte: Date };
      };
      return attempts.filter((a) => {
        const u = users.find((x) => x.id === a.userId)!;
        return (
          u.role === w.user.role &&
          (w.user.disabledAt !== null || u.disabledAt === null) &&
          a.skipped === w.skipped &&
          // Honoured when present, so a query that narrows them is caught by the figures.
          (w.attemptNumber === undefined || a.attemptNumber === w.attemptNumber) &&
          (w.selfRated === undefined || a.selfRated === w.selfRated) &&
          (!w.at || a.at >= w.at.gte)
        );
      });
    },
  },
} as unknown as Db;

const sender = new FeedbackController(db);
sender.now = () => NOW;
const manager = new ManagerController(db, {} as ProgressService);
manager.now = () => NOW;
const req = (role: string, id: string, userId: string | null = null) =>
  ({
    actor: { id, role, userId, internal: false, csrf: 'c', expiresAt: new Date(NOW + DAY) },
  }) as unknown as ActorRequest;
const asStudent = req('student', 'auth-s1', 's1');
const asTrial = req('learner', 'auth-trial');
const asManager = req('manager', 'auth-m1', 'm1');
const body = (message = 'Ảnh bị mờ', over: Record<string, unknown> = {}) => ({
  kind: 'bug',
  message,
  page: '/learn',
  ...over,
});
const status = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
  } catch (e) {
    return (e as HttpException).getStatus();
  }
  return 200;
};
const reset = () => {
  feedback.length = 0;
  nextId = 0;
};
const fakeRes = () => {
  const headers: Record<string, string> = {};
  return {
    headers,
    setHeader: (k: string, v: string) => (headers[k] = v),
  } as unknown as Response & { headers: Record<string, string> };
};

test('POST /feedback stores a student message with userId and a trial message without', async () => {
  reset();
  const a = await sender.create(
    asStudent,
    body('  sai tên  ', { context: { questionId: 'q1', extra: 'x' } }),
  );
  assert.deepEqual(a, { id: 'fb-000', createdAt: new Date(NOW).toISOString() });
  await sender.create(asTrial, body('khách', { kind: 'idea' }));
  assert.deepEqual(
    feedback.map((f) => [f.actorId, f.userId, f.role, f.kind, f.message, f.context]),
    [
      ['auth-s1', 's1', 'student', 'bug', 'sai tên', { questionId: 'q1' }],
      ['auth-trial', null, 'learner', 'idea', 'khách', {}],
    ],
  );
  assert.equal(await status(() => sender.create(asStudent, body('', {}))), 400);
  assert.equal(feedback.length, 2);
});

test('POST /feedback: only learner and student roles', async () => {
  reset();
  for (const role of ['manager', 'admin', 'editor', 'reviewer', 'publisher'])
    assert.equal(await status(() => sender.create(req(role, 'x', 'u'), body())), 403, role);
  assert.equal(feedback.length, 0);
});

test('POST /feedback: 10 per hour per session, the 11th is 429; others and old rows unaffected', async () => {
  reset();
  // Rows just over an hour old do not count.
  for (let i = 0; i < 5; i++)
    feedback.push({
      id: 'old-' + i,
      actorId: 'auth-s1',
      userId: 's1',
      role: 'student',
      kind: 'bug',
      message: 'old',
      page: '/',
      context: {},
      createdAt: new Date(NOW - HOUR - 1),
      seenAt: null,
      seenBy: null,
    });
  for (let i = 1; i <= 10; i++)
    assert.equal(await status(() => sender.create(asStudent, body())), 200, String(i));
  let err: HttpException | undefined;
  try {
    await sender.create(asStudent, body());
  } catch (e) {
    err = e as HttpException;
  }
  assert.equal(err?.getStatus(), 429);
  assert.equal(err?.message, 'Bạn đã gửi quá nhiều góp ý; thử lại sau.');
  // Another session of the same account is a different actor.
  assert.equal(await status(() => sender.create(req('student', 'auth-s1b', 's1'), body())), 200);
  assert.equal(await status(() => sender.create(asTrial, body())), 200);
  // An hour later the first session may send again.
  sender.now = () => NOW + HOUR + 1;
  try {
    assert.equal(await status(() => sender.create(asStudent, body())), 200);
  } finally {
    sender.now = () => NOW;
  }
});

const seed = async () => {
  reset();
  const add = async (r: ActorRequest, message: string, minutesAgo: number) => {
    const { id } = await sender.create(r, body(message));
    feedback.find((f) => f.id === id)!.createdAt = new Date(NOW - minutesAgo * 60_000);
    return id;
  };
  const ids = {
    oldest: await add(asStudent, 'cũ nhất', 30),
    trial: await add(asTrial, '<script>alert(1)</script>', 20),
    formula: await add(req('student', 'auth-s2', 's2'), '=HYPERLINK("http://x","y")', 10),
    newest: await add(asStudent, 'mới nhất', 1),
  };
  return ids;
};

test('GET /manager/feedback: newest first, status filter, pagination', async () => {
  const ids = await seed();
  const all = await manager.feedback(asManager, { status: 'all' });
  assert.deepEqual(
    all.items.map((i) => i.id),
    [ids.newest, ids.formula, ids.trial, ids.oldest],
  );
  assert.deepEqual([all.total, all.page, all.limit], [4, 1, 20]);
  await manager.markSeen(asManager, ids.trial, { seen: true });
  const fresh = await manager.feedback(asManager, {});
  assert.deepEqual(
    fresh.items.map((i) => i.id),
    [ids.newest, ids.formula, ids.oldest],
  );
  assert.equal(fresh.total, 3);
  const seen = await manager.feedback(asManager, { status: 'seen' });
  assert.deepEqual(
    seen.items.map((i) => i.id),
    [ids.trial],
  );
  const page2 = await manager.feedback(asManager, { status: 'all', page: 2, limit: 3 });
  assert.deepEqual(
    page2.items.map((i) => i.id),
    [ids.oldest],
  );
  assert.deepEqual([page2.total, page2.page, page2.limit], [4, 2, 3]);
  assert.equal((await manager.feedback(asManager, { limit: 500 })).limit, 100);
});

test('GET /manager/feedback: sender mapping and messages returned verbatim', async () => {
  const ids = await seed();
  const items = Object.fromEntries(
    (await manager.feedback(asManager, { status: 'all' })).items.map((i) => [i.id, i]),
  );
  assert.deepEqual(items[ids.newest], {
    id: ids.newest,
    kind: 'bug',
    message: 'mới nhất',
    page: '/learn',
    context: {},
    createdAt: new Date(NOW - 60_000).toISOString(),
    seen: false,
    seenAt: null,
    sender: { type: 'student', username: 'name-s1', displayName: 'Học viên 1' },
  });
  assert.deepEqual(items[ids.formula].sender, {
    type: 'student',
    username: 'name-s2',
    displayName: null,
  });
  assert.deepEqual(items[ids.trial].sender, { type: 'trial' });
  assert.equal(items[ids.trial].message, '<script>alert(1)</script>');
  assert.equal(items[ids.formula].message, '=HYPERLINK("http://x","y")');
  assert.ok(!/passwordHash|secret-hash|auth-s1/.test(JSON.stringify(items)));
});

test('POST /manager/feedback/:id/seen sets and clears seenAt and seenBy; unknown id 404', async () => {
  const ids = await seed();
  assert.deepEqual(await manager.markSeen(asManager, ids.oldest, { seen: true }), {
    id: ids.oldest,
    seen: true,
  });
  const row = feedback.find((f) => f.id === ids.oldest)!;
  assert.deepEqual([row.seenAt?.toISOString(), row.seenBy], [new Date(NOW).toISOString(), 'm1']);
  const item = (await manager.feedback(asManager, { status: 'seen' })).items[0];
  assert.deepEqual([item.seen, item.seenAt], [true, new Date(NOW).toISOString()]);
  assert.deepEqual(await manager.markSeen(asManager, ids.oldest, { seen: false }), {
    id: ids.oldest,
    seen: false,
  });
  assert.deepEqual([row.seenAt, row.seenBy], [null, null]);
  assert.equal(await status(() => manager.markSeen(asManager, 'missing', { seen: true })), 404);
});

test('manager feedback and report routes: only manager and admin', async () => {
  await seed();
  const calls = (r: ActorRequest) => [
    () => manager.feedback(r, {}),
    () => manager.markSeen(r, 'fb-000', { seen: true }),
    () => manager.report(r, '30'),
    () => manager.reportCsv(r, '30', fakeRes()),
  ];
  for (const r of [
    asStudent,
    asTrial,
    req('editor', 'e', 'e'),
    req('reviewer', 'r', 'r'),
    req('publisher', 'p', 'p'),
  ])
    for (const call of calls(r)) assert.equal(await status(call), 403, r.actor.role);
  for (const r of [asManager, req('admin', 'a', 'a')])
    for (const call of calls(r)) assert.equal(await status(call), 200, r.actor.role);
});

test('GET /manager/report: only first attempts of unlocked students; bad days is 400', async () => {
  attempts = [
    attempt('s1', 1),
    attempt('s1', 2, { attemptNumber: 2 }),
    attempt('s2', 3),
    attempt('s2', 4, { attemptNumber: 3 }),
    attempt('s3', 5), // locked student
    attempt('s3', 6),
    attempt('m1', 7), // not a student
  ];
  let r = await manager.report(asManager, '30');
  assert.deepEqual(r.weakest, []); // 2 eligible attempts only
  attempts.push(attempt('s2', 8, { label: 'Cá ngừ vây vàng', at: new Date(NOW - HOUR) }));
  r = await manager.report(asManager, undefined);
  assert.equal(r.days, '30');
  assert.deepEqual(r.weakest, [
    {
      targetId: 'item-A',
      skill: 'name:vi',
      label: 'Cá ngừ vây vàng',
      learners: 2,
      attempts: 3,
      wrong: 3,
      wrongRate: 1,
    },
  ]);
  assert.equal(r.summary.activeLearners7d, 2);
  // The query narrows by `at` from the earlier of the window start (Vietnam midnight starting the
  // last 30 calendar days: 01/11 00:00 VN) and seven days ago (a superset of the 7 VN days).
  await manager.report(asManager, '7');
  assert.deepEqual((lastAttemptWhere?.at as { gte: Date }).gte, new Date(NOW - 7 * DAY));
  await manager.report(asManager, '30');
  assert.deepEqual(
    (lastAttemptWhere?.at as { gte: Date }).gte,
    new Date('2026-10-31T17:00:00.000Z'),
  );
  await manager.report(asManager, 'all');
  assert.equal(lastAttemptWhere?.at, undefined);
  for (const bad of ['14', 'ALL', '', '7 ', 'x'])
    assert.equal(await status(() => manager.report(asManager, bad)), 400, bad);
  assert.equal(await status(() => manager.reportCsv(asManager, '90', fakeRes())), 400);
});

test('GET /manager/report: self-rated-only and retry-only students count as active, nothing else changes', async () => {
  attempts = [attempt('s1', 1), attempt('s2', 2), attempt('s2', 3, { correct: true })];
  const before = await manager.report(asManager, '30');
  assert.equal(before.summary.activeLearners7d, 2);
  assert.equal(before.weakest.length, 1);
  attempts.push(
    attempt('s4', 4, { selfRated: true, correct: true, at: new Date(NOW - 2 * DAY) }), // self-rated only
    attempt('s5', 5, { attemptNumber: 2, at: new Date(NOW - 2 * DAY) }), // retry only
    attempt('s6', 6, { skipped: true, at: new Date(NOW - 2 * DAY) }), // skipped only: not active
  );
  for (const days of ['7', '30', 'all']) {
    const ref = await (async () => {
      const saved = attempts;
      attempts = saved.slice(0, 3);
      try {
        return await manager.report(asManager, days);
      } finally {
        attempts = saved;
      }
    })();
    const after = await manager.report(asManager, days);
    assert.equal(after.summary.activeLearners7d, 4, days);
    assert.deepEqual(after.weakest, ref.weakest, days);
    assert.equal(after.summary.sessions, ref.summary.sessions, days);
    assert.deepEqual(after.summary.accuracyBySkill, ref.summary.accuracyBySkill, days);
  }
  assert.equal(lastAttemptWhere?.attemptNumber, undefined);
  assert.equal(lastAttemptWhere?.selfRated, undefined);
  assert.equal(lastAttemptWhere?.skipped, false);
});

test('GET /manager/report.csv: BOM, Vietnamese header, formulas neutralised like learners.csv', async () => {
  attempts = [
    attempt('s1', 1, { label: '=cmd' }),
    attempt('s2', 2, { label: '=cmd' }),
    attempt('s2', 3, { label: '=cmd', correct: true }),
  ];
  const res = fakeRes();
  const csv = await manager.reportCsv(asManager, 'all', res);
  assert.equal(res.headers['Content-Type'], 'text/csv; charset=utf-8');
  assert.match(res.headers['Content-Disposition'], /^attachment; filename="bao-cao-[\w-]+\.csv"$/);
  const lines = csv.split('\r\n');
  assert.ok(csv.startsWith('﻿'));
  assert.equal(lines[0], '﻿Mục,Kỹ năng,Số học viên,Số lượt,Số sai,Tỉ lệ sai,Mã mục');
  assert.equal(lines[1], "'=cmd,name:vi,2,3,2,0.667,item-A");
  assert.equal(lines.length, 3);
  assert.ok(!/s1|s2|name-/.test(csv));
});

const oldRows = (n: number, minutesAgo: number, actorId = 'flood') => {
  for (let i = 0; i < n; i++)
    feedback.push({
      id: `${actorId}-${minutesAgo}-${i}`,
      actorId: `${actorId}-${i}`,
      userId: null,
      role: 'learner',
      kind: 'idea',
      message: 'x',
      page: '/',
      context: {},
      createdAt: new Date(NOW - minutesAgo * 60_000),
      seenAt: null,
      seenBy: null,
    });
};

test('POST /feedback: global cap of 200 per hour across all sessions', async () => {
  assert.equal(FEEDBACK_GLOBAL_PER_HOUR, 200);
  reset();
  oldRows(50, 61); // older than an hour: never counted
  oldRows(198, 30);
  // The 199th row of the hour passes.
  assert.equal(await status(() => sender.create(asStudent, body())), 200);
  // With 199 rows in the hour the next one (the 200th) still passes.
  assert.equal(await status(() => sender.create(asTrial, body())), 200);
  let err: HttpException | undefined;
  try {
    await sender.create(req('learner', 'auth-new'), body());
  } catch (e) {
    err = e as HttpException;
  }
  assert.equal(err?.getStatus(), 429);
  assert.equal(err?.message, 'Bạn đã gửi quá nhiều góp ý; thử lại sau.');
  assert.equal(feedback.filter((f) => f.createdAt >= new Date(NOW - HOUR)).length, 200);
});

test('POST /feedback: 199 rows in the hour pass, 200 is 429; the per-session limit still applies', async () => {
  reset();
  oldRows(199, 10);
  assert.equal(await status(() => sender.create(asStudent, body())), 200); // 200th row stored
  assert.equal(await status(() => sender.create(req('learner', 'auth-x'), body())), 429);
  reset();
  oldRows(100, 10);
  for (let i = 0; i < 10; i++) await sender.create(asStudent, body());
  assert.equal(await status(() => sender.create(asStudent, body())), 429); // per session
  assert.equal(await status(() => sender.create(asTrial, body())), 200);
});

test("POST /feedback: server adds targetId and itemLabel for the sender's own question", async () => {
  reset();
  const send = (questionId: string, r = asStudent, extra: Record<string, string> = {}) =>
    sender.create(
      r,
      body('sai', {
        context: { sessionId: 'gs-1', questionId, targetLabel: 'Ảnh này là loài nào?', ...extra },
      }),
    );
  await send('q-image');
  await send('q-flash');
  await send('q-hs');
  assert.deepEqual(
    feedback.map((f) => {
      const c = f.context as Record<string, string>;
      return [c.targetId, c.itemLabel, c.targetLabel];
    }),
    [
      ['item-image', 'Cá ngừ vây vàng', 'Ảnh này là loài nào?'],
      ['item-flash', 'Tôm sú', 'Ảnh này là loài nào?'],
      ['case-1', 'Lô cá ngừ đông lạnh nguyên con', 'Ảnh này là loài nào?'],
    ],
  );
});

test('POST /feedback: foreign, expired or missing questions add no server keys; client values ignored', async () => {
  reset();
  const ctxs = [
    { sessionId: 'gs-2', questionId: 'q-other' }, // another actor's question
    { sessionId: 'gs-1', questionId: 'q-gone' }, // expired / deleted
    { sessionId: 'gs-2', questionId: 'q-image' }, // wrong session for the question
    { questionId: 'q-image' }, // no session id
    { targetId: 'forged', itemLabel: 'forged' }, // client-supplied server keys
  ];
  for (const context of ctxs) await sender.create(asStudent, body('x', { context }));
  for (const f of feedback) {
    const c = f.context as Record<string, string>;
    assert.equal(c.targetId, undefined);
    assert.equal(c.itemLabel, undefined);
  }
  assert.equal(feedback.length, ctxs.length);
  // A forged value next to a real question is replaced by the server's.
  await sender.create(
    asStudent,
    body('x', {
      context: {
        sessionId: 'gs-1',
        questionId: 'q-flash',
        targetId: 'forged',
        itemLabel: 'forged',
      },
    }),
  );
  const last = feedback[feedback.length - 1].context as Record<string, string>;
  assert.deepEqual([last.targetId, last.itemLabel], ['item-flash', 'Tôm sú']);
});

test('GET /manager/report: HS rows named by the case prompt; missing case keeps the stored label', async () => {
  const hs = (userId: string, n: number, targetId: string, label: string) =>
    attempt(userId, n, { targetId, skill: 'hs', mode: 'hs', label });
  attempts = [
    hs('s1', 1, 'case-1', '0303.42'),
    hs('s2', 2, 'case-1', '0303.42'),
    hs('s2', 3, 'case-1', '0303.42'),
    hs('s1', 4, 'case-2', 'Chưa đủ thông tin'),
    hs('s2', 5, 'case-2', 'Chưa đủ thông tin'),
    hs('s4', 6, 'case-2', 'Chưa đủ thông tin'),
    attempt('s1', 7),
    attempt('s2', 8),
    attempt('s4', 9),
  ];
  scenarios = [
    { id: 'case-1', data: { prompt: 'Lô cá ngừ đông lạnh nguyên con\nBên bán: ...' } },
    { id: 'case-other', data: { prompt: 'Không có trong báo cáo' } },
  ];
  scenarioCalls = [];
  const r = await manager.report(asManager, '30');
  const byId = Object.fromEntries(r.weakest.map((w) => [w.targetId, w.label]));
  assert.deepEqual(byId, {
    'case-1': 'Lô cá ngừ đông lạnh nguyên con',
    'case-2': 'Chưa đủ thông tin', // case gone: stored label
    'item-A': 'Cá ngừ',
  });
  assert.equal(scenarioCalls.length, 1);
  assert.deepEqual([...scenarioCalls[0]].sort(), ['case-1', 'case-2']);
  const csv = (await manager.reportCsv(asManager, '30', fakeRes())).split('\r\n');
  assert.equal(csv[0], '﻿Mục,Kỹ năng,Số học viên,Số lượt,Số sai,Tỉ lệ sai,Mã mục');
  assert.ok(csv.includes('Lô cá ngừ đông lạnh nguyên con,hs,2,3,3,1,case-1'), csv.join('\n'));
  assert.ok(csv.includes('Chưa đủ thông tin,hs,3,3,3,1,case-2'), csv.join('\n'));
  // No HS rows: no scenario lookup.
  attempts = [attempt('s1', 1), attempt('s2', 2), attempt('s4', 3)];
  scenarioCalls = [];
  await manager.report(asManager, '30');
  assert.equal(scenarioCalls.length, 0);
});

test('GET /manager/report: a HS code keeps its stored label and is not looked up as a case', async () => {
  const targetId = 'item-A/hs/0304.87';
  const label = 'Cá ngừ vây vàng · 0304.87';
  attempts = [1, 2, 3].map((n) =>
    attempt(n % 2 ? 's1' : 's2', n, { targetId, skill: 'hs', mode: 'hsform', label }),
  );
  scenarios = [];
  scenarioCalls = [];
  const { weakest } = await manager.report(asManager, '30');
  assert.deepEqual(
    weakest.map((w) => [w.targetId, w.label]),
    [[targetId, label]],
  );
  assert.equal(scenarioCalls.length, 0);
});
