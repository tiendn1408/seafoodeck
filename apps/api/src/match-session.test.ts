/** A match round on boards: three legs over the same species, graded pair by pair. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { LearningController } from './controllers';
import type { AuthSession } from './generated/prisma/client';
import { harness, student, type Spec } from './learning-harness';
import { ProgressService } from './progress.service';
import type { ActorRequest } from './security';

const T0 = Date.parse('2026-12-25T03:00:00.000Z');
const deck = (n: number): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `S${i}`, vi: `Loài S${i}` }));
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;

function setup(specs: Spec[] = deck(12)) {
  const h = harness(specs);
  h.learning.now = () => T0;
  let keys = 0;
  const start = (
    over: { mode?: string; revisionId?: string; board?: boolean; actor?: AuthSession } = {},
  ) =>
    h.learning.start(
      over.actor ?? student,
      over.mode ?? 'match',
      'en',
      over.revisionId,
      undefined,
      undefined,
      false,
      undefined,
      8,
      false,
      undefined,
      over.board ?? true,
    );
  const submit = (id: string, q: number, answer: Record<string, unknown>, actor = student) =>
    h.learning.submit(actor, id, `${id}-q${q}`, `answer-key-${++keys}`, answer) as Promise<
      Record<string, unknown> & { items: { targetId: string; label: string; correct: boolean }[] }
    >;
  const pick = (id: string, q: number, left: string, right: string, actor = student) =>
    h.learning.pickPair(actor, id, `${id}-q${q}`, left, right);
  const question = (q: number) => h.last().qs[q];
  const wrongFor = (q: number, left: string) =>
    question(q).right!.find((r) => r.id !== question(q).pairs![left])!.id;
  /** Solves leg `q`; the first `missed` species get a wrong first pick. */
  const solve = async (id: string, q: number, missed = 0, actor = student) => {
    const lefts = question(q).left!.map((l) => l.id);
    // Misses first, while every other name of the column is still free.
    for (const l of lefts.slice(0, missed)) await pick(id, q, l, wrongFor(q, l), actor);
    for (const l of lefts) await pick(id, q, l, question(q).pairs![l], actor);
  };
  return { ...h, start, submit, pick, question, wrongFor, solve };
}

test('start: three legs, same species, left ids and order; right ids new; one decoy per leg', async () => {
  const h = setup();
  const s = await h.start({ revisionId: 'rev-S7' });
  assert.equal(s.mode, 'match');
  assert.equal(s.questions.length, 3);
  const { qs } = h.last();
  assert.deepEqual(
    qs.map((q) => q.skill),
    ['match:en', 'match:ja', 'match:scientific'],
  );
  for (const q of qs) {
    assert.deepEqual(q.left, qs[0].left);
    assert.deepEqual(q.targets, qs[0].targets);
    assert.equal(q.left!.length, 5);
    assert.equal(q.right!.length, 6);
  }
  const rights = qs.flatMap((q) => q.right!.map((r) => r.id));
  assert.equal(new Set(rights).size, 18);
  assert.ok(Object.values(qs[0].targets!).includes('item-S7'));
  // `ja S3` and `GenusS3 species` name the same species: decoys differ between legs.
  const decoys = qs.map((q) => {
    const right = new Set(Object.values(q.pairs!));
    return /S\d+/.exec(q.right!.find((r) => !right.has(r.id))!.label)![0];
  });
  assert.equal(new Set(decoys).size, 3);
  for (const d of decoys) assert.ok(!Object.values(qs[0].targets!).includes(`item-${d}`));
});

test('start: no two species of a round share a name in any language, decoy included', async () => {
  const specs = deck(12);
  specs[1].vi = specs[0].vi.toUpperCase();
  specs[3].en = ' EN S2 ';
  specs[5].ja = 'ja S4';
  specs[7].scientific = 'GenusS6 species';
  const clashes = [
    ['S0', 'S1'],
    ['S2', 'S3'],
    ['S4', 'S5'],
    ['S6', 'S7'],
  ];
  const name = {
    en: (s: Spec) => s.en ?? `en ${s.id}`,
    ja: (s: Spec) => s.ja ?? `ja ${s.id}`,
    scientific: (s: Spec) => s.scientific ?? `Genus${s.id} species`,
  };
  for (let i = 0; i < 60; i++) {
    const h = setup(specs);
    await h.start();
    const { qs } = h.last();
    const used = new Set(Object.values(qs[0].targets!).map((t) => t.replace('item-', '')));
    for (const [a, b] of clashes) assert.ok(!(used.has(a) && used.has(b)), `${a} ${b}`);
    (['en', 'ja', 'scientific'] as const).forEach((kind, leg) => {
      const q = qs[leg];
      const right = new Set(Object.values(q.pairs!));
      const decoy = q.right!.find((r) => !right.has(r.id))!.label;
      // Some owner of the decoy name shares no name at all with a species on the board.
      const free = specs.filter(
        (s) =>
          name[kind](s) === decoy &&
          !clashes.some((c) => c.includes(s.id) && c.some((other) => used.has(other))),
      );
      assert.ok(free.length > 0, decoy);
    });
  }
});

test('start: small decks give 5 without a decoy, then 4 or 3 species, then the usual error', async () => {
  for (const n of [5, 4, 3]) {
    const h = setup(deck(n));
    await h.start();
    for (const q of h.last().qs) {
      assert.equal(q.left!.length, n);
      assert.equal(q.right!.length, n);
    }
  }
  await assert.rejects(() => setup(deck(2)).start(), {
    message: 'Chưa đủ 3 cặp tên không mơ hồ.',
  });
  // Two spare species for three legs: the first is used again.
  const h = setup(deck(7));
  await h.start();
  for (const q of h.last().qs) assert.equal(q.right!.length, 6);
});

test('start: board is for match and review only', async () => {
  const h = setup();
  for (const mode of ['flashcard', 'image', 'lookalike', 'hs', 'full', 'listening'])
    await assert.rejects(() => h.start({ mode }), BadRequestException, mode);
  assert.equal(h.sessionLogs.size, 0);
});

test('without board: one question, no board in the view, graded with { pairs }', async () => {
  const h = setup();
  const s = await h.start({ board: false });
  assert.equal(s.questions.length, 1);
  assert.ok(!('board' in s.questions[0]));
  const q = h.question(0);
  assert.equal(q.right!.length, 5);
  const [l] = q.left!;
  await assert.rejects(() => h.pick(s.id, 0, l.id, q.pairs![l.id]), BadRequestException);
  await assert.rejects(() => h.submit(s.id, 0, { board: true }), BadRequestException);
  const r = await h.submit(s.id, 0, { pairs: q.pairs });
  assert.equal(r.correct, true);
  assert.equal(r.items.length, 5);
});

test('{ board: true } is refused on other question types', async () => {
  const h = setup();
  const s = await h.start({ mode: 'flashcard', board: false });
  await assert.rejects(
    () => h.submit(s.id, 0, { board: true, rating: 'known' }),
    BadRequestException,
  );
});

test('pair endpoint: wrong, then right; the leg keeps the first pick', async () => {
  const h = setup();
  const s = await h.start();
  const q = h.question(0);
  // PostgreSQL jsonb does not keep key order: results must follow `left`, not `pairs`.
  q.pairs = Object.fromEntries(Object.entries(q.pairs!).reverse());
  const [first] = q.left!;
  const wrong = h.wrongFor(0, first.id);
  assert.deepEqual(await h.pick(s.id, 0, first.id, wrong), {
    left: first.id,
    right: wrong,
    correct: false,
    board: { kind: 'en', solved: {}, picks: [{ left: first.id, correct: false }] },
    allSolved: false,
  });
  const right = q.pairs![first.id];
  const solved = {
    left: first.id,
    right,
    correct: true,
    board: {
      kind: 'en',
      solved: { [first.id]: right },
      picks: [
        { left: first.id, correct: false },
        { left: first.id, correct: true },
      ],
    },
    allSolved: false,
  };
  assert.deepEqual(await h.pick(s.id, 0, first.id, right), solved);
  // A resend answers the same and stores nothing.
  assert.deepEqual(await h.pick(s.id, 0, first.id, right), solved);
  assert.deepEqual((await h.learning.view(student, s.id)).questions[0].board, solved.board);
  await assert.rejects(() => h.pick(s.id, 0, first.id, wrong), ConflictException);
  await assert.rejects(() => h.pick(s.id, 0, q.left![1].id, right), ConflictException);

  await h.solve(s.id, 0);
  const r = await h.submit(s.id, 0, { board: true });
  assert.equal(r.correct, false);
  assert.deepEqual(
    r.items,
    q.left!.map((l, i) => ({ targetId: q.targets![l.id], label: l.label, correct: i > 0 })),
  );
  assert.deepEqual(r.correctPairs, q.pairs);
  assert.deepEqual(
    h.logs.map((l) => [l.targetId, l.skill, l.correct]),
    q.left!.map((l, i) => [q.targets![l.id], 'match:en', i > 0]),
  );
});

test('pair endpoint: foreign ids are a 400, an unknown question or another login a 404', async () => {
  const h = setup();
  const s = await h.start();
  const [en, ja] = [h.question(0), h.question(1)];
  const left = en.left![0].id;
  for (const [l, r] of [
    [left, ja.pairs![left]],
    [left, left],
    [en.pairs![left], left],
    ['__proto__', en.pairs![left]],
    ['', ''],
  ])
    await assert.rejects(() => h.pick(s.id, 0, l, r), BadRequestException, `${l} ${r}`);
  await assert.rejects(() => h.pick(s.id, 7, left, en.pairs![left]), NotFoundException);
  const other = { ...student, id: 'a2', userId: 'u2' } as AuthSession;
  await assert.rejects(() => h.pick(s.id, 0, left, en.pairs![left], other), NotFoundException);
  assert.deepEqual(h.question(0).board, { kind: 'en', picks: [] });
});

/** Makes the fake database refuse a commit whose question changed since it was read (40001). */
function serializable(h: ReturnType<typeof setup>) {
  const db = h.db as unknown as {
    question: {
      findFirst: (a: { where: { id: string; sessionId: string } }) => Promise<unknown>;
      update: (a: { where: { id: string }; data: { private: unknown } }) => Promise<unknown>;
    };
    $transaction: unknown;
  };
  const versions = new Map<string, number>();
  const seen = { conflicts: 0, isolation: [] as unknown[] };
  db.$transaction = async (
    fn: (tx: unknown) => Promise<unknown>,
    options?: { isolationLevel?: string },
  ) => {
    seen.isolation.push(options?.isolationLevel);
    const read = new Map<string, number>();
    const writes: Parameters<typeof db.question.update>[0][] = [];
    const result = await fn({
      ...db,
      question: {
        ...db.question,
        findFirst: async (a: { where: { id: string; sessionId: string } }) => {
          read.set(a.where.id, versions.get(a.where.id) ?? 0);
          return db.question.findFirst(a);
        },
        update: async (a: (typeof writes)[number]) => void writes.push(a),
      },
    });
    if (writes.some((w) => (versions.get(w.where.id) ?? 0) !== read.get(w.where.id))) {
      seen.conflicts++;
      throw Object.assign(new Error('write conflict'), { code: 'P2034' });
    }
    for (const w of writes) {
      versions.set(w.where.id, (versions.get(w.where.id) ?? 0) + 1);
      await db.question.update(w);
    }
    return result;
  };
  return seen;
}

test('two concurrent first picks of one species: both are kept in one order, one is first', async () => {
  const h = setup();
  const s = await h.start();
  const seen = serializable(h);
  const q = h.question(0);
  const left = q.left![0].id;
  const [a, b] = q.right!.filter((r) => r.id !== q.pairs![left]).map((r) => r.id);
  await Promise.all([h.pick(s.id, 0, left, a), h.pick(s.id, 0, left, b)]);
  assert.ok(seen.conflicts > 0, 'the two really overlapped');
  assert.ok(seen.isolation.every((i) => i === 'Serializable'));
  assert.equal(h.question(0).board!.picks.length, 2);

  // The same pair sent twice at once is one pick; a right pick racing a wrong one stays second or
  // turns the other away.
  const l2 = q.left![1].id;
  await Promise.all([h.pick(s.id, 0, l2, q.pairs![l2]), h.pick(s.id, 0, l2, q.pairs![l2])]);
  assert.equal(h.question(0).board!.picks.filter((p) => p.left === l2).length, 1);
  const l3 = q.left![2].id;
  // Wrong for l3 and not taken by l2: `a` could be l3's own name.
  const open = q.right!.find((r) => ![q.pairs![l2], q.pairs![l3]].includes(r.id))!;
  const raced = await Promise.allSettled([
    h.pick(s.id, 0, l3, open.id),
    h.pick(s.id, 0, l3, q.pairs![l3]),
  ]);
  const stored = h.question(0).board!.picks.filter((p) => p.left === l3);
  assert.equal(stored.length, raced.filter((r) => r.status === 'fulfilled').length);
  assert.equal(stored.filter((p) => p.correct).length, 1);
});

test('view before a leg is closed: no key, no target, no hint of the decoy or a tried name', async () => {
  const h = setup();
  const s = await h.start();
  const q = h.question(0);
  const left = q.left![0].id;
  const wrong = h.wrongFor(0, left);
  await h.pick(s.id, 0, left, wrong);
  await h.solve(s.id, 0);
  const view = await h.learning.view(student, s.id);
  const json = JSON.stringify(view);
  for (const secret of ['pairs', 'Pairs', 'targets', 'item-', 'decoy', 'skill', 'result'])
    assert.ok(!json.includes(secret), secret);
  view.questions.forEach((v, i) => {
    for (const r of v.right!) assert.deepEqual(Object.keys(r), ['id', 'label']);
    assert.equal(v.board!.kind, ['en', 'ja', 'scientific'][i]);
    if (i) assert.deepEqual([v.board!.solved, v.board!.picks], [{}, []]);
  });
  assert.equal(view.questions[0].board!.picks.length, 6);
  for (const p of view.questions[0].board!.picks)
    assert.deepEqual(Object.keys(p), ['left', 'correct']);
});

test('closing a leg: early is a 400, { pairs } is a 400, a second close changes nothing', async () => {
  const h = setup();
  const s = await h.start();
  const q = h.question(0);
  await assert.rejects(() => h.submit(s.id, 0, { board: true }), BadRequestException);
  const lefts = q.left!.map((l) => l.id);
  for (const l of lefts.slice(1)) await h.pick(s.id, 0, l, q.pairs![l]);
  await assert.rejects(() => h.submit(s.id, 0, { board: true }), BadRequestException);
  await assert.rejects(() => h.submit(s.id, 0, { pairs: q.pairs }), BadRequestException);
  const last = await h.pick(s.id, 0, lefts[0], q.pairs![lefts[0]]);
  assert.equal(last.allSolved, true);
  await assert.rejects(() => h.submit(s.id, 0, { pairs: q.pairs }), BadRequestException);
  const r = await h.submit(s.id, 0, { board: true });
  assert.equal(r.correct, true);
  assert.deepEqual(await h.submit(s.id, 0, { board: true }), r);
  assert.equal(h.logs.length, 5);
  await assert.rejects(() => h.pick(s.id, 0, lefts[0], q.pairs![lefts[0]]), ConflictException);
});

test('a page from before the boards is told to reload when it closes one with { pairs }', async () => {
  const h = setup();
  const s = await h.start();
  const { pairs } = h.question(0);
  const stale = { status: 400, message: 'Trang này là bản cũ. Tải lại trang để chơi tiếp.' };
  await assert.rejects(() => h.submit(s.id, 0, { pairs }), stale);
  await assert.rejects(() => h.submit(s.id, 0, {}), {
    status: 400,
    message: 'Bảng này ghép từng cặp.',
  });
  assert.equal(h.logs.length, 0);
});

test('a board cannot be skipped, before or after a wrong pick; a classic match can', async () => {
  const h = setup();
  const s = await h.start();
  const message = 'Bảng ghép từng cặp không bỏ qua được.';
  await assert.rejects(() => h.submit(s.id, 0, { skip: true }), { status: 400, message });
  const left = h.question(0).left![0].id;
  await h.pick(s.id, 0, left, h.wrongFor(0, left));
  await assert.rejects(() => h.submit(s.id, 0, { skip: true }), { status: 400, message });
  await assert.rejects(() => h.submit(s.id, 0, { board: true, skip: true }), { status: 400 });
  assert.equal(h.logs.length, 0);
  const old = await h.start({ board: false });
  assert.equal((await h.submit(old.id, 0, { skip: true })).skipped, true);
});

test('a round logs 5 rows per leg and 10 points for each first-try pair', async () => {
  const h = setup();
  const svc = new ProgressService(h.db, h.catalog);
  const s = await h.start();
  const missed = [0, 2, 1];
  for (let leg = 0; leg < 3; leg++) {
    await h.solve(s.id, leg, missed[leg]);
    assert.equal(h.logs.length, leg * 5, 'nothing is logged before the leg closes');
    await h.submit(s.id, leg, { board: true });
  }
  assert.deepEqual(
    ['match:en', 'match:ja', 'match:scientific'].map((k) => [
      h.logs.filter((l) => l.skill === k).length,
      h.logs.filter((l) => l.skill === k && !l.correct).length,
    ]),
    [
      [5, 0],
      [5, 2],
      [5, 1],
    ],
  );
  const daily = await svc.daily(student, s.id, T0);
  assert.equal(daily.round!.points, 120);
  assert.equal(daily.answeredToday, 15);
  assert.equal(h.sessionLogs.get(s.id)!.questionCount, 3);
});

test('a pick moves the session log activity', async () => {
  const h = setup();
  const s = await h.start();
  const touched: unknown[] = [];
  (h.db as unknown as { sessionLog: { updateMany: unknown } }).sessionLog.updateMany = async (
    arg: unknown,
  ) => (touched.push(arg), { count: 1 });
  const left = h.question(0).left![0].id;
  await h.pick(s.id, 0, left, h.wrongFor(0, left));
  assert.deepEqual(touched, [{ where: { id: s.id }, data: { lastActivityAt: new Date(T0) } }]);
});

test('a trial learner plays all legs and nothing is logged', async () => {
  const h = setup();
  const s = await h.start({ actor: trial });
  for (let leg = 0; leg < 3; leg++) {
    await h.solve(s.id, leg, 1, trial);
    const r = await h.submit(s.id, leg, { board: true }, trial);
    assert.deepEqual(
      r.items.map((i) => i.correct),
      [false, true, true, true, true],
    );
  }
  assert.equal(h.logs.length + h.marks.length + h.progress.length + h.sessionLogs.size, 0);
});

test('LearningController: start passes board through, pairs reach the board', async () => {
  const h = setup();
  const controller = new LearningController(h.learning);
  const req = { actor: student, headers: {} } as unknown as ActorRequest;
  assert.equal((await controller.start(req, { mode: 'match' })).questions.length, 1);
  assert.equal((await controller.start(req, { mode: 'match', board: false })).questions.length, 1);
  const s = await controller.start(req, { mode: 'match', board: true });
  assert.equal(s.questions.length, 3);
  const q = h.question(0);
  const left = q.left![0].id;
  const r = await controller.pair(req, s.id, `${s.id}-q0`, { left, right: q.pairs![left] });
  assert.equal(r.correct, true);
});
