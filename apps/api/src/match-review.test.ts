/** Review with boards: due pairs of one language share a board; a retry asks only the misses. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthSession } from './generated/prisma/client';
import { harness, staff, student, type Spec, type StoredLog } from './learning-harness';

const deck = (n: number): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `S${i}`, vi: `Loài S${i}` }));
const t = (skill: string, i: number | string) => ({ targetId: `item-S${i}`, skill });
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;
type Target = ReturnType<typeof t>;

function setup(specs: Spec[] = deck(12), due: Target[] = []) {
  const h = harness(specs);
  h.due.push(...due);
  let keys = 0;
  const review = (
    over: {
      limit?: number;
      board?: boolean;
      actor?: AuthSession;
      targets?: Target[];
      reviewOf?: string;
    } = {},
  ) =>
    h.learning.start(
      over.actor ?? student,
      'review',
      'en',
      undefined,
      over.reviewOf,
      over.targets,
      false,
      undefined,
      over.limit ?? 8,
      false,
      undefined,
      over.board ?? true,
    );
  const question = (q: number) => h.last().qs[q];
  /** Solves board `q` of the latest session and closes it; the first `missed` rows miss once. */
  const play = async (id: string, q: number, missed = 0, actor = student) => {
    const { left, right, pairs } = question(q);
    const pick = (l: string, r: string) => h.learning.pickPair(actor, id, `${id}-q${q}`, l, r);
    for (const l of left!.slice(0, missed))
      await pick(l.id, right!.find((r) => r.id !== pairs![l.id])!.id);
    for (const l of left!) await pick(l.id, pairs![l.id]);
    return h.learning.submit(actor, id, `${id}-q${q}`, `answer-key-${++keys}`, { board: true });
  };
  /** Item ids on the left of each question of the latest session. */
  const rows = () =>
    h.last().qs.map((q) => (q.left ?? []).map((l) => q.targets![l.id].replace('item-', '')));
  const rights = () => h.last().qs.map((q) => q.right?.length);
  return { ...h, review, question, play, rows, rights };
}
const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `S${from + i}`);

test('7 due Japanese pairs: boards of 5 and 2, only due species on the left', async () => {
  const h = setup(
    deck(12),
    Array.from({ length: 7 }, (_, i) => t('match:ja', i)),
  );
  const s = await h.review();
  assert.deepEqual(h.rows(), [range(0, 5), range(5, 7)]);
  assert.deepEqual(h.rights(), [6, 4]);
  for (const q of h.last().qs) {
    assert.equal(q.skill, 'match:ja');
    assert.equal(new Set(q.right!.map((r) => r.label)).size, q.right!.length);
    for (const l of q.left!)
      assert.equal(
        q.right!.find((r) => r.id === q.pairs![l.id])!.label,
        `ja ${l.label.replace('Loài ', '')}`,
      );
  }
  assert.deepEqual(
    s.questions.map((q) => q.board),
    [
      { kind: 'ja', solved: {}, picks: [] },
      { kind: 'ja', solved: {}, picks: [] },
    ],
  );
  assert.equal(h.sessionLogs.get(s.id)!.questionCount, 2);
});

test('one due pair: one row, four names; a deck of 3 gives three', async () => {
  const h = setup(deck(12), [t('match:en', 4)]);
  await h.review();
  assert.deepEqual([h.rows(), h.rights()], [[['S4']], [4]]);
  const small = setup(deck(3), [t('match:en', 1)]);
  await small.review();
  assert.deepEqual([small.rows(), small.rights()], [[['S1']], [3]]);
});

test('mixed skills keep the due order; a board sits at its earliest target', async () => {
  const h = setup(deck(12), [
    t('name:en', 0),
    t('match:ja', 1),
    t('match:en', 2),
    t('name:ja', 3),
    t('match:ja', 4),
    t('match:en', 1),
  ]);
  await h.review();
  assert.deepEqual(
    h.last().qs.map((q) => q.skill),
    ['name:en', 'match:ja', 'match:en', 'name:ja'],
  );
  assert.deepEqual(h.rows(), [[], ['S1', 'S4'], ['S2', 'S1'], []]);
  assert.equal(h.question(0).targetId, 'item-S0');
  assert.equal(h.question(3).targetId, 'item-S3');
});

test('due species with the same Japanese or Vietnamese name go to separate boards', async () => {
  const specs = deck(12);
  specs[1].ja = ' JA S0';
  specs[2].vi = 'loài s0';
  for (let i = 0; i < 40; i++) {
    const h = setup(
      specs,
      [0, 1, 2, 3].map((n) => t('match:ja', n)),
    );
    await h.review();
    assert.deepEqual(h.rows(), [
      ['S0', 'S3'],
      ['S1', 'S2'],
    ]);
    // Neither is it offered as a decoy next to its namesake: S2's name would be right for S0.
    const labels = h.last().qs.map((q) => q.right!.map((r) => r.label.trim().toLowerCase()));
    assert.ok(!labels[0].includes('ja s2'));
    assert.equal(labels[0].filter((l) => l === 'ja s0').length, 1);
    assert.equal(labels[1].filter((l) => l === 'ja s0').length, 1);
  }
});

test('limit counts targets, and targets that cannot be built take none of it', async () => {
  const h = setup(deck(12), [
    t('match:en', 'gone'),
    { targetId: 'case-gone', skill: 'hs' },
    { targetId: 'item-S9/listening/en', skill: 'match:en' },
    { targetId: 'item-S9', skill: 'match:fr' },
    t('match:en', 0),
    t('name:en', 1),
    t('match:en', 2),
    t('match:en', 3),
  ]);
  await h.review({ limit: 3 });
  assert.deepEqual(h.rows(), [['S0', 'S2'], []]);
  const none = setup(deck(12), [t('match:en', 'gone')]);
  await assert.rejects(() => none.review(), {
    status: 400,
    message: 'Chưa có mục nào đến hạn ôn.',
  });
  const tiny = setup(deck(2), [t('match:en', 0), t('name:en', 1)]);
  await tiny.review({ limit: 1 });
  assert.equal(tiny.question(0).skill, 'name:en');
});

test('due pairs are seated without a session of their own', async () => {
  const h = setup(
    deck(12),
    range(0, 7).map((_, i) => t('match:ja', i)),
  );
  const store = (h.db as unknown as { gameSession: { create: (a: unknown) => Promise<unknown> } })
    .gameSession;
  const create = store.create;
  let created = 0;
  store.create = async (a) => (created++, create(a));
  await h.review();
  assert.equal(created, 1);
});

test('a big deck still seats every due species', async () => {
  const due = [299, 150, 3].map((n) => t('match:scientific', n));
  const h = setup(deck(300), due);
  await h.review();
  assert.deepEqual(h.rows(), [['S299', 'S150', 'S3']]);
  assert.deepEqual(h.rights(), [4]);
});

test('sent targets: grouped too, but one that cannot be built is a 400', async () => {
  for (const actor of [staff, trial]) {
    const h = setup();
    await h.review({ actor, targets: [t('match:en', 1), t('match:en', 2)] });
    assert.deepEqual(h.rows(), [['S1', 'S2']]);
    for (const bad of [
      t('match:en', 'gone'),
      t('match:fr', 1),
      { targetId: 'item-S1', skill: 'match' },
    ])
      await assert.rejects(() => h.review({ actor, targets: [t('match:en', 1), bad] }), {
        status: 400,
      });
    // No targets at all does not fall back to a match round.
    await assert.rejects(() => h.review({ actor }), { status: 400 });
    await assert.rejects(
      () => h.review({ actor, targets: Array.from({ length: 31 }, () => t('match:en', 1)) }),
      { status: 400 },
    );
  }
});

test('without board a due pair still gets its own classic question', async () => {
  const h = setup(deck(12), [t('match:ja', 0), t('match:ja', 1)]);
  const s = await h.review({ board: false });
  assert.equal(s.questions.length, 2);
  for (const q of s.questions) {
    assert.ok(!('board' in q));
    assert.equal(q.left!.length, 5);
  }
});

test('answering a review board logs the due species only, by first pick; 5 rows make review5', async () => {
  const h = setup(
    deck(12),
    range(0, 5).map((_, i) => t('match:ja', i)),
  );
  h.service.questPlan = async () => ['review5'];
  const s = await h.review();
  await h.play(s.id, 0, 2);
  assert.deepEqual(
    h.logs.map((l) => [l.targetId, l.skill, l.correct]),
    range(0, 5).map((id, i) => [`item-${id}`, 'match:ja', i >= 2]),
  );
  // The schedule moves for the due species only: not for the decoy or the names picked wrongly.
  assert.deepEqual(
    h.progress.map((p) => `${p.targetId} ${p.skill}`).sort(),
    range(0, 5).map((id) => `item-${id} match:ja`),
  );
  for (const l of h.logs as (StoredLog & { isReview: boolean; attemptNumber: number })[])
    assert.deepEqual([l.isReview, l.attemptNumber], [true, 1]);
  const mark = h.marks.find((m) => m.code === 'review5')!;
  assert.ok(mark.doneAt);
  assert.equal(mark.points, 30);
});

test('retry after a round: one board per leg with misses, only the missed species', async () => {
  for (const [actor, board] of [
    [student, true],
    [trial, false],
  ] as const) {
    const h = setup();
    const s = await h.learning.start(
      ...([actor, 'match', 'en', undefined, undefined, undefined, false] as const),
      ...([undefined, 8, false, undefined, true] as const),
    );
    const before = h.last().qs;
    await h.play(s.id, 0, 1, actor);
    await h.play(s.id, 1, 2, actor);
    await h.play(s.id, 2, 0, actor);
    const again = await h.review({ actor, reviewOf: s.id, board });
    const { qs } = h.last();
    assert.deepEqual(
      qs.map((q) => [q.skill, q.left!.map((l) => l.label), q.right!.length]),
      [
        ['match:en', before[0].left!.slice(0, 1).map((l) => l.label), 4],
        ['match:ja', before[1].left!.slice(0, 2).map((l) => l.label), 4],
      ],
    );
    assert.deepEqual(
      again.questions.map((q) => [q.board, q.result]),
      ['en', 'ja'].map((kind) => [{ kind, solved: {}, picks: [] }, undefined]),
    );

    const logged = h.logs.length;
    await h.play(again.id, 0, 0, actor);
    await h.play(again.id, 1, 1, actor);
    if (actor === student) {
      const rows = h.logs.slice(logged) as (StoredLog & { attemptNumber: number })[];
      assert.deepEqual(
        rows.map((l) => [l.skill, l.correct, l.attemptNumber]),
        [
          ['match:en', true, 2],
          ['match:ja', false, 2],
          ['match:ja', true, 2],
        ],
      );
    } else assert.equal(h.logs.length, 0);
    // The retry of a retry: one row left, still four names.
    await h.review({ actor, reviewOf: again.id, board });
    assert.deepEqual([h.rows().map((r) => r.length), h.rights()], [[1], [4]]);
  }
});

test('retry of a classic match copies the whole question, as before', async () => {
  const h = setup();
  const s = await h.learning.start(student, 'match', 'ja');
  const q = h.question(0);
  const ids = Object.keys(q.pairs!);
  const pairs = Object.fromEntries(ids.map((l, i) => [l, q.pairs![ids[(i + 1) % ids.length]]]));
  await h.learning.submit(student, s.id, `${s.id}-q0`, 'classic-key-1', { pairs });
  await h.review({ reviewOf: s.id });
  assert.deepEqual(h.question(0), q);
});

test('a due pair finds its few fitting names in a large deck that shares one name', async () => {
  // Only S1 and S2 differ from S0: a random part of the deck would mostly miss them.
  const specs = deck(400).map((s, i) => (i < 3 ? s : { ...s, ja: 'ja S0' }));
  for (let i = 0; i < 5; i++) {
    const h = setup(specs, [t('match:ja', 0)]);
    await h.review();
    assert.deepEqual([h.rows(), h.rights()], [[['S0']], [3]]);
  }
});

test('two decoys may share a Vietnamese name: it is never shown', async () => {
  // Drawn first, S1 must not keep S2 and S3 off the board.
  const specs = deck(4);
  specs[1] = { ...specs[1], vi: 'A', ja: 'x' };
  specs[2] = { ...specs[2], vi: 'A', ja: 'y' };
  specs[3] = { ...specs[3], vi: 'C', ja: 'x' };
  for (let i = 0; i < 40; i++) {
    const h = setup(specs, [t('match:ja', 0)]);
    await h.review();
    assert.deepEqual(h.rights(), [3]);
  }
});
