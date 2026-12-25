import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';
import type { Catalog } from './catalog';
import type { Media } from './media';
import { Learning, buildPrivateSteps, grade, type PrivateQuestion } from './learning';
import type { HsStep } from './hs';
import { settledDay } from './learning-harness';
import { ProgressService } from './progress.service';

const DAY = 86_400_000;
const student = {
  id: 'a1',
  role: 'student',
  userId: 'u1',
  internal: false,
  csrf: 'c',
  expiresAt: new Date(Date.now() + DAY),
} as AuthSession;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** A code case with two guide steps; ids are fixed so leaks are easy to search for. */
const stepsQ: PrivateQuestion = {
  type: 'hs',
  targetId: 'case-1',
  skill: 'hs',
  prompt: 'Tôm thẻ hấp chín còn vỏ, đông lạnh',
  options: [
    { id: 'code-right', label: '1605.21' },
    { id: 'code-wrong', label: '0306.17' },
  ],
  correct: 'code-right',
  followUps: [{ id: 'fu-1', label: 'Hàng nguyên con hay phi lê?' }],
  explanation: 'Đã hấp chín nên sang chương 16.',
  source: 'Biểu thuế 2026',
  catalog: 'VN · 2026 · Cấp 6 số',
  steps: [
    {
      prompt: 'STEP-ONE-PROMPT',
      options: [
        { id: 's1-fresh', label: 'Tươi' },
        { id: 's1-cooked', label: 'Đã hấp chín' },
      ],
      correct: 's1-cooked',
      trap: 'TRAP-ONE',
    },
    {
      prompt: 'STEP-TWO-PROMPT',
      options: [
        { id: 's2-shell', label: 'Còn vỏ' },
        { id: 's2-peeled', label: 'Bóc vỏ' },
      ],
      correct: 's2-shell',
      trap: 'TRAP-TWO',
    },
  ],
};
const { steps: _unused, ...plainQ } = stepsQ;
void _unused;

interface Stored {
  questionId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  answer: unknown;
  result: Record<string, unknown>;
}
/** Stateful fake database: `private` is read as a fresh copy and only changes via update. */
function harness(q: PrivateQuestion = stepsQ) {
  let stored = clone(q) as unknown;
  const attempts: Stored[] = [];
  const updates: unknown[] = [];
  const created: PrivateQuestion[] = [];
  /** SessionLog activity writes (updateMany); `logFails` makes them throw. */
  const logTouches: { where: unknown; data: unknown }[] = [];
  const logState = { fails: false };
  const attemptOf = () => attempts.find((a) => a.questionId === 'q1') ?? null;
  const session = {
    id: 'sess',
    actorId: 'a1',
    releaseId: 'r1',
    mode: 'hs',
    reviewOfId: null,
    expiresAt: new Date(Date.now() + DAY),
    release: { internal: false },
    get questions() {
      return [
        { id: 'q1', sessionId: 'sess', position: 0, private: clone(stored), attempt: attemptOf() },
      ];
    },
  };
  const question = {
    findFirst: async ({ where }: { where: { id: string; sessionId: string } }) =>
      where.id === 'q1' && where.sessionId === 'sess'
        ? { id: 'q1', sessionId: 'sess', position: 0, private: clone(stored), attempt: attemptOf() }
        : null,
    update: async ({ where, data }: { where: { id: string }; data: { private: unknown } }) => {
      assert.equal(where.id, 'q1');
      stored = clone(data.private);
      updates.push(stored);
      return { id: 'q1', private: stored };
    },
  };
  const tx = {
    question,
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
    revision: { findMany: async () => [] },
    tradeScenario: { findMany: async () => [] },
    learningAttempt: {
      createMany: async ({ data }: { data: unknown[] }) => ({ count: data.length }),
    },
    reviewProgress: { findUnique: async () => null, upsert: async () => undefined },
    sessionLog: { findUnique: async () => null },
  };
  const db = {
    gameSession: {
      findFirst: async () => session,
      create: async ({ data }: { data: { questions: { create: { private: unknown }[] } } }) => (
        created.push(...data.questions.create.map((c) => clone(c.private) as PrivateQuestion)),
        { id: 'sess' }
      ),
    },
    question,
    attempt: {
      findUnique: async ({
        where: {
          actorId_idempotencyKey: { actorId, idempotencyKey },
        },
      }: {
        where: { actorId_idempotencyKey: { actorId: string; idempotencyKey: string } };
      }) =>
        attempts.find((a) => a.actorId === actorId && a.idempotencyKey === idempotencyKey) ?? null,
      findFirst: async () => attemptOf(),
    },
    dailyMark: settledDay,
    mediaAsset: { findUnique: async () => null },
    revision: { findMany: async () => [], findFirst: async () => null },
    tradeScenario: { findMany: async () => [] },
    reviewProgress: { findMany: async () => [] },
    sessionLog: {
      create: async () => ({}),
      updateMany: async (arg: { where: unknown; data: unknown }) => {
        if (logState.fails) throw new Error('db down');
        logTouches.push(arg);
        return { count: 1 };
      },
    },
    $transaction: async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
  } as unknown as Db;
  const catalog = { current: async () => ({ id: 'r1', internal: false }) } as unknown as Catalog;
  const svc = new ProgressService(db, catalog);
  svc.afterSubmit = async () => [];
  const learning = new Learning(db, catalog, {} as Media, svc);
  return {
    learning,
    attempts,
    updates,
    created,
    logTouches,
    logState,
    get private() {
      return stored as PrivateQuestion;
    },
  };
}
type H = ReturnType<typeof harness>;
type ViewQ = Record<string, unknown> & { steps?: Record<string, unknown>[] };
const viewQ = async (h: H) => (await h.learning.view(student, 'sess')).questions[0] as ViewQ;
const viewJson = async (h: H) => JSON.stringify(await h.learning.view(student, 'sess'));
const commit = (h: H, n: number, optionId: string) =>
  h.learning.commitStep(student, 'sess', 'q1', n, optionId);
const submit = (h: H, key: string, answer: Record<string, unknown>) =>
  h.learning.submit(student, 'sess', 'q1', key, answer) as Promise<Record<string, unknown>>;
const bad = (message?: string) => (e: unknown) =>
  e instanceof BadRequestException && (message === undefined || e.message === message);

// ---- (c) start-session mapping ----

const source: HsStep[] = [
  {
    prompt: 'Tươi hay chế biến?',
    options: [
      { label: 'Tươi', correct: false },
      { label: 'Đông lạnh', correct: false },
      { label: 'Đã hấp chín', correct: true },
      { label: 'Tẩm bột', correct: false },
    ],
    trap: 'Hấp chín là chế biến.',
  },
  {
    prompt: 'Còn vỏ hay bóc vỏ?',
    options: [
      { label: 'Còn vỏ', correct: true },
      { label: 'Bóc vỏ', correct: false },
    ],
  },
];

test('buildPrivateSteps: unique ids, correct id points to the original correct label, no pick, trap copied', () => {
  const built = buildPrivateSteps(source);
  assert.equal(built.length, 2);
  const ids = built.flatMap((s) => s.options.map((o) => o.id));
  assert.equal(new Set(ids).size, ids.length);
  built.forEach((s, i) => {
    assert.equal(s.prompt, source[i].prompt);
    assert.deepEqual(
      [...s.options.map((o) => o.label)].sort(),
      source[i].options.map((o) => o.label).sort(),
    );
    assert.equal(
      s.options.find((o) => o.id === s.correct)!.label,
      source[i].options.find((o) => o.correct)!.label,
    );
    assert.ok(!('picked' in s));
    for (const o of s.options) assert.deepEqual(Object.keys(o).sort(), ['id', 'label']);
  });
  assert.equal(built[0].trap, 'Hấp chín là chế biến.');
  assert.ok(!('trap' in built[1]));
});

test('buildPrivateSteps: options are shuffled (not always the authored order)', () => {
  const orders = new Set<string>();
  for (let i = 0; i < 60; i++)
    orders.add(
      buildPrivateSteps(source)[0]
        .options.map((o) => o.label)
        .join('|'),
    );
  assert.ok(orders.size > 1);
});

// ---- (d) view of a fresh steps question ----

test('view (fresh): only the first step, no answers, no code options, nothing leaks', async () => {
  const h = harness();
  const q = await viewQ(h);
  assert.equal(q.options, undefined);
  assert.equal(q.steps!.length, 1);
  assert.deepEqual(q.steps![0], {
    prompt: 'STEP-ONE-PROMPT',
    options: [
      { id: 's1-fresh', label: 'Tươi' },
      { id: 's1-cooked', label: 'Đã hấp chín' },
    ],
  });
  const json = await viewJson(h);
  for (const secret of [
    'code-right',
    '1605.21',
    'TRAP-ONE',
    'TRAP-TWO',
    'STEP-TWO-PROMPT',
    's2-shell',
    'Còn vỏ',
    'correctOption',
    '"correct"',
    'picked',
  ])
    assert.ok(!json.includes(secret), secret);
});

// ---- (e) view after commits ----

test('view (step 1 committed): step 1 has feedback, step 2 is current without answers', async () => {
  const h = harness();
  await commit(h, 0, 's1-fresh');
  const q = await viewQ(h);
  assert.equal(q.options, undefined);
  assert.equal(q.steps!.length, 2);
  assert.deepEqual(q.steps![0], {
    prompt: 'STEP-ONE-PROMPT',
    options: stepsQ.steps![0].options,
    picked: 's1-fresh',
    correct: false,
    correctOption: 's1-cooked',
    trap: 'TRAP-ONE',
  });
  assert.deepEqual(q.steps![1], { prompt: 'STEP-TWO-PROMPT', options: stepsQ.steps![1].options });
  const json = await viewJson(h);
  for (const secret of ['TRAP-TWO', 'code-right', '1605.21'])
    assert.ok(!json.includes(secret), secret);
});

test('view (all steps committed): code options appear and every step carries feedback', async () => {
  const h = harness();
  await commit(h, 0, 's1-cooked');
  await commit(h, 1, 's2-peeled');
  const q = await viewQ(h);
  assert.deepEqual(q.options, stepsQ.options);
  assert.deepEqual(
    q.steps!.map((s) => [s.picked, s.correct, s.correctOption, s.trap]),
    [
      ['s1-cooked', true, 's1-cooked', 'TRAP-ONE'],
      ['s2-peeled', false, 's2-shell', 'TRAP-TWO'],
    ],
  );
  assert.ok(
    !(await viewJson(h)).includes('correctOption":"code-right'),
    'code answer still hidden',
  );
});

test('view (after a skip with steps uncommitted): options shown, unpicked steps without answers', async () => {
  const h = harness();
  await commit(h, 0, 's1-cooked');
  await submit(h, 'skip-key-0001', { skip: true });
  const q = await viewQ(h);
  assert.deepEqual(q.options, stepsQ.options);
  assert.equal(q.steps!.length, 2);
  assert.equal(q.steps![0].trap, 'TRAP-ONE');
  assert.deepEqual(q.steps![1], { prompt: 'STEP-TWO-PROMPT', options: stepsQ.steps![1].options });
});

// ---- (f) commitStep ----

test('commitStep: stores the first pick and reports allCommitted after the last', async () => {
  const h = harness();
  const r0 = await commit(h, 0, 's1-cooked');
  assert.deepEqual(r0, {
    step: 0,
    picked: 's1-cooked',
    correct: true,
    correctOption: 's1-cooked',
    trap: 'TRAP-ONE',
    allCommitted: false,
  });
  assert.equal(h.private.steps![0].picked, 's1-cooked');
  assert.equal(h.private.steps![1].picked, undefined);
  const r1 = await commit(h, 1, 's2-peeled');
  assert.deepEqual(r1, {
    step: 1,
    picked: 's2-peeled',
    correct: false,
    correctOption: 's2-shell',
    trap: 'TRAP-TWO',
    allCommitted: true,
  });
  assert.equal(h.updates.length, 2);
  // Only `picked` changed in the private JSON.
  const expected = clone(stepsQ);
  expected.steps![0].picked = 's1-cooked';
  expected.steps![1].picked = 's2-peeled';
  assert.deepEqual(h.private, expected);
});

test('commitStep: the first pick is final (same option or another option returns the stored result)', async () => {
  const h = harness();
  const first = await commit(h, 0, 's1-fresh');
  assert.deepEqual(await commit(h, 0, 's1-fresh'), first);
  assert.deepEqual(await commit(h, 0, 's1-cooked'), first);
  assert.equal(h.private.steps![0].picked, 's1-fresh');
  assert.equal(h.updates.length, 1);
});

test('commitStep: out of order is refused', async () => {
  const h = harness();
  await assert.rejects(() => commit(h, 1, 's2-shell'), bad('Cần nộp bước trước.'));
  assert.equal(h.updates.length, 0);
});

test('commitStep: bad step index or an option of another step/question is a 400', async () => {
  const h = harness();
  for (const n of [-1, 2, 3, 1.5, Number.NaN])
    await assert.rejects(() => commit(h, n, 's1-cooked'), bad(), String(n));
  for (const optionId of ['s2-shell', 'code-right', 'fu-1', 'nope', ''])
    await assert.rejects(() => commit(h, 0, optionId), bad(), optionId);
  await commit(h, 0, 's1-cooked');
  await assert.rejects(() => commit(h, 0, 's2-shell'), bad());
  assert.equal(h.updates.length, 1);
});

test('commitStep: refused once the case has an attempt', async () => {
  const h = harness();
  await commit(h, 0, 's1-cooked');
  await commit(h, 1, 's2-shell');
  await submit(h, 'code-key-0001', { optionId: 'code-right' });
  await assert.rejects(() => commit(h, 1, 's2-shell'), bad());
  const s = harness();
  await submit(s, 'skip-key-0001', { skip: true });
  await assert.rejects(() => commit(s, 0, 's1-cooked'), bad());
  assert.equal(s.updates.length, 0);
});

test('commitStep: moves the session log activity; a failing log write never fails the step', async (t) => {
  const h = harness();
  h.learning.now = () => Date.parse('2026-12-03T05:00:00.000Z');
  await commit(h, 0, 's1-cooked');
  assert.deepEqual(h.logTouches, [
    { where: { id: 'sess' }, data: { lastActivityAt: new Date('2026-12-03T05:00:00.000Z') } },
  ]);
  const warned: string[] = [];
  t.mock.method(console, 'warn', (...args: unknown[]) => void warned.push(args.join(' ')));
  h.logState.fails = true;
  const r = await commit(h, 1, 's2-shell');
  assert.equal(r.allCommitted, true);
  assert.equal(warned.length, 1);
  assert.doesNotMatch(warned[0], /\bsess\b|s2-shell/);
});

test('commitStep: an unknown question is a 404', async () => {
  const h = harness();
  await assert.rejects(
    () => h.learning.commitStep(student, 'sess', 'q-other', 0, 's1-cooked'),
    NotFoundException,
  );
});

// ---- (g) grading ----

test('grade: code right and every step right is correct; the result lists every step with traps', async () => {
  const h = harness();
  await commit(h, 0, 's1-cooked');
  await commit(h, 1, 's2-shell');
  const r = await submit(h, 'code-key-0001', { optionId: 'code-right' });
  assert.equal(r.correct, true);
  assert.equal(r.correctOption, 'code-right');
  assert.deepEqual(r.steps, [
    {
      prompt: 'STEP-ONE-PROMPT',
      picked: 's1-cooked',
      correct: true,
      correctOption: 's1-cooked',
      trap: 'TRAP-ONE',
    },
    {
      prompt: 'STEP-TWO-PROMPT',
      picked: 's2-shell',
      correct: true,
      correctOption: 's2-shell',
      trap: 'TRAP-TWO',
    },
  ]);
  assert.deepEqual(h.attempts[0].result.steps, r.steps);
});

test('grade: code right but one step wrong is not correct', async () => {
  const h = harness();
  await commit(h, 0, 's1-fresh');
  await commit(h, 1, 's2-shell');
  const r = await submit(h, 'code-key-0001', { optionId: 'code-right' });
  assert.equal(r.correct, false);
  assert.equal(r.answered, true);
  assert.equal((r.steps as { correct: boolean }[])[0].correct, false);
  assert.equal((r.steps as { trap: string }[])[0].trap, 'TRAP-ONE');
});

test('grade: steps all right but code wrong is not correct', async () => {
  const h = harness();
  await commit(h, 0, 's1-cooked');
  await commit(h, 1, 's2-shell');
  const r = await submit(h, 'code-key-0001', { optionId: 'code-wrong' });
  assert.equal(r.correct, false);
});

test('grade: uncommitted steps are a 400 and store nothing', async () => {
  const h = harness();
  await assert.rejects(
    () => submit(h, 'code-key-0001', { optionId: 'code-right' }),
    bad('Cần nộp xong các bước dẫn.'),
  );
  await commit(h, 0, 's1-cooked');
  await assert.rejects(
    () => submit(h, 'code-key-0002', { optionId: 'code-right' }),
    bad('Cần nộp xong các bước dẫn.'),
  );
  assert.equal(h.attempts.length, 0);
  assert.throws(() => grade(stepsQ, { optionId: 'code-right' }), bad('Cần nộp xong các bước dẫn.'));
});

test('grade: skip on an uncommitted steps case is a skip without steps', async () => {
  const h = harness();
  const r = await submit(h, 'skip-key-0001', { skip: true });
  assert.equal(r.skipped, true);
  assert.equal(r.correct, false);
  assert.ok(!('steps' in r));
  assert.ok(!('correctOption' in r));
  assert.ok(!JSON.stringify(r).includes('TRAP-'));
});

test('grade: a replay with the same key returns the stored result', async () => {
  const h = harness();
  await commit(h, 0, 's1-cooked');
  await commit(h, 1, 's2-shell');
  const a = await submit(h, 'code-key-0001', { optionId: 'code-right' });
  const b = await submit(h, 'code-key-0001', { optionId: 'code-right' });
  assert.deepEqual(b, a);
  assert.equal(h.attempts.length, 1);
});

test('retry of wrong answers ("làm lại câu sai") starts the steps again, with no stored picks', async () => {
  const h = harness();
  await commit(h, 0, 's1-fresh');
  await commit(h, 1, 's2-shell');
  const r = await submit(h, 'code-key-0001', { optionId: 'code-right' });
  assert.equal(r.correct, false);
  await h.learning.start(student, 'hs', 'en', undefined, 'sess');
  assert.equal(h.created.length, 1);
  assert.deepEqual(h.created[0], stepsQ);
});

// ---- (h) a question without steps behaves as before ----

test('no steps: view, commit and grading as before', async () => {
  const h = harness(plainQ);
  const q = await viewQ(h);
  assert.deepEqual(Object.keys(q), [
    'id',
    'type',
    'prompt',
    'front',
    'options',
    'left',
    'right',
    'followUps',
    'catalog',
    'image',
    'audio',
    'unavailable',
    'result',
  ]);
  assert.deepEqual(q.options, plainQ.options);
  await assert.rejects(() => commit(h, 0, 'code-right'), bad('Câu này không có bước dẫn.'));
  assert.equal(h.updates.length, 0);
  const r = await submit(h, 'code-key-0001', { optionId: 'code-right' });
  assert.equal(r.correct, true);
  assert.ok(!('steps' in r));
  assert.deepEqual(Object.keys(r).sort(), [
    'answered',
    'at',
    'contentVersion',
    'correct',
    'correctOption',
    'explanation',
    'progress',
    'questionId',
    'row',
    'selfRated',
    'skill',
    'skipped',
    'source',
    'targetId',
    'targetLabel',
  ]);
  assert.ok(!('steps' in (await viewQ(h))));
  assert.deepEqual(grade(plainQ, { optionId: 'code-wrong' }), {
    answered: true,
    skipped: false,
    correct: false,
    selfRated: false,
  });
});

// ---- (i) legacy `steps` key of older content (another shape) is never read ----

/** Older content stores `data.steps = [{ question, options, explanation }]`; never used at runtime. */
const legacySteps = [
  {
    question: 'LEGACY-QUESTION',
    options: [
      { label: 'LEGACY-A', correct: true },
      { label: 'LEGACY-B', correct: false },
    ],
    explanation: 'LEGACY-EXPLANATION',
  },
];
const scenarioData = (i: number, extra: Record<string, unknown> = {}) => ({
  prompt: `CASE-${i}`,
  explanation: 'Giải thích.',
  kind: 'code',
  facts: { cooked: true },
  options: [
    { label: '1605.21', correct: true },
    { label: '0306.17', correct: false },
  ],
  ...extra,
});
/** Starts an hs session over three stored scenarios and returns what the session stored. */
async function startHs(datas: Record<string, unknown>[]) {
  let created: PrivateQuestion[] = [];
  const names = ['vi', 'en', 'ja', 'scientific'].map((kind) => ({ kind, label: `n-${kind}` }));
  const db = {
    revision: {
      findMany: async () => [
        { id: 'rev1', itemId: 'item1', item: { externalId: 'item1' }, names, media: [] },
      ],
    },
    tradeScenario: {
      findMany: async () =>
        datas.map((data, i) => ({
          id: `case-${i}`,
          revisionId: 'rev1',
          tariffId: `t${i}`,
          data,
          tariff: { source: 'Biểu thuế', market: 'VN', version: '2026', level: 6 },
        })),
    },
    gameSession: {
      create: async ({ data }: { data: { questions: { create: { private: unknown }[] } } }) => {
        created = data.questions.create.map((c) => clone(c.private) as PrivateQuestion);
        return { id: 'sess' };
      },
      findFirst: async () => ({
        id: 'sess',
        actorId: 'a1',
        releaseId: 'r1',
        mode: 'hs',
        reviewOfId: null,
        expiresAt: new Date(Date.now() + DAY),
        release: { internal: false },
        questions: created.map((p, position) => ({
          id: `q${position}`,
          sessionId: 'sess',
          position,
          private: clone(p),
          attempt: null,
        })),
      }),
    },
    mediaAsset: { findUnique: async () => null },
    sessionLog: { create: async () => ({}) },
  } as unknown as Db;
  const catalog = { current: async () => ({ id: 'r1', internal: false }) } as unknown as Catalog;
  const learning = new Learning(db, catalog, {} as Media, {} as ProgressService);
  await learning.start(student, 'hs');
  const view = (await learning.view(student, 'sess')) as unknown as { questions: ViewQ[] };
  return { created, view: view.questions };
}
const sortById = (qs: PrivateQuestion[]) =>
  [...qs].sort((a, b) => a.targetId.localeCompare(b.targetId));

test('legacy steps: a case with only the older `steps` key starts, views and grades as a case without steps', async () => {
  const legacy = await startHs([0, 1, 2].map((i) => scenarioData(i, { steps: legacySteps })));
  const plain = await startHs([0, 1, 2].map((i) => scenarioData(i)));
  assert.equal(legacy.created.length, 3);
  for (const q of legacy.created) assert.ok(!('steps' in q));
  // Same shape as a case without steps (ids are random, so compare without them).
  const strip = (q: PrivateQuestion) =>
    JSON.parse(
      JSON.stringify({ ...q, options: q.options?.map((o) => o.label), correct: undefined }),
    ) as unknown;
  const strips = (qs: PrivateQuestion[]) =>
    sortById(qs).map((q) => {
      const s = strip(q) as Record<string, unknown>;
      delete s.followUps;
      delete s.correctFollowUp;
      return s;
    });
  assert.deepEqual(strips(legacy.created), strips(plain.created));
  for (const v of legacy.view) assert.ok(!('steps' in v));
  assert.ok(!JSON.stringify(legacy.view).includes('LEGACY'));
  for (const q of legacy.created)
    assert.deepEqual(grade(q, { optionId: q.correct as string }), {
      answered: true,
      skipped: false,
      correct: true,
      selfRated: false,
    });
});

test('legacy steps: a case with both the older `steps` and valid `guideSteps` uses only guideSteps', async () => {
  const { created, view } = await startHs(
    [0, 1, 2].map((i) => scenarioData(i, { steps: legacySteps, guideSteps: source })),
  );
  for (const q of created) {
    assert.deepEqual(
      q.steps!.map((s) => s.prompt),
      source.map((s) => s.prompt),
    );
    assert.ok(!JSON.stringify(q).includes('LEGACY'));
  }
  for (const v of view) assert.equal(v.steps![0].prompt, source[0].prompt);
});

test('legacy steps: broken guideSteps still fail start with the steps 400', async () => {
  await assert.rejects(
    () => startHs([0, 1, 2].map((i) => scenarioData(i, { guideSteps: [] }))),
    (e: unknown) =>
      e instanceof BadRequestException && e.message.startsWith('Các bước dẫn không hợp lệ: '),
  );
});

test('buildPrivateSteps: a blank (whitespace-only) trap is not copied', () => {
  const built = buildPrivateSteps([
    { ...source[1], trap: '   ' },
    { ...source[1], trap: '' },
  ]);
  for (const s of built) assert.ok(!('trap' in s));
});
