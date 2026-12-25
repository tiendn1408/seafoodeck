/** Flashcard rounds over several species: which ones, and in what order the cards come. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSync } from 'class-validator';
import { LearningController } from './controllers';
import type { Catalog } from './catalog';
import type { AuthSession } from './generated/prisma/client';
import { DAY, harness, student, type Spec } from './learning-harness';
import { itemFingerprint } from './progress-fingerprint';
import { ProgressService } from './progress.service';
import type { ActorRequest } from './security';

const deck = (n: number): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `S${i}`, vi: `Loài S${i}` }));
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;
const StartDto = (
  Reflect.getMetadata('design:paramtypes', LearningController.prototype, 'start') as unknown[]
)[1] as new () => object;
const LANGUAGES = ['name:en', 'name:ja', 'name:scientific'];

function setup(n = 12) {
  const h = harness(deck(n));
  const start = (
    speciesCount?: number,
    over: { mode?: string; revisionId?: string; actor?: AuthSession } = {},
  ) =>
    h.learning.start(
      over.actor ?? student,
      over.mode ?? 'flashcard',
      'en',
      over.revisionId,
      undefined,
      undefined,
      false,
      undefined,
      8,
      false,
      undefined,
      false,
      speciesCount,
    );
  const cards = () => h.last().qs.map((q) => [q.targetId.replace('item-', ''), q.skill]);
  const species = () => [...new Set(cards().map(([id]) => id))];
  return { ...h, start, cards, species };
}

test('3 species: 9 cards, every round has all species, each in another language', async () => {
  const h = setup();
  await h.start(3, { actor: trial });
  const cards = h.cards();
  assert.equal(cards.length, 9);
  const order = h.species();
  assert.equal(order.length, 3);
  for (let r = 0; r < 3; r++) {
    const round = cards.slice(r * 3, r * 3 + 3);
    assert.deepEqual(
      round.map(([id]) => id),
      order,
    );
    assert.deepEqual(
      round.map(([, skill]) => skill),
      [0, 1, 2].map((s) => LANGUAGES[(s + r) % 3]),
    );
  }
  assert.equal(new Set(cards.map((c) => c.join())).size, 9);
});

test('each card asks for one language and reveals exactly that name of its species', async () => {
  const h = setup();
  const s = await h.start(3, { actor: trial });
  const asked = {
    'name:en': (id: string) => ['Tên tiếng Anh', `en ${id}`],
    'name:ja': (id: string) => ['Tên tiếng Nhật', `ja ${id}`],
    'name:scientific': (id: string) => ['Tên khoa học', `Genus${id} species`],
  };
  for (const [i, [id, skill]] of h.cards().entries()) {
    const [prompt, label] = asked[skill as keyof typeof asked](id);
    assert.equal(s.questions[i].prompt, prompt);
    assert.equal(s.questions[i].front, `Loài ${id}`);
    const reveal = await h.learning.reveal(trial, s.id, `${s.id}-q${i}`);
    assert.equal(reveal.label, label);
  }
});

test('a student gets the study order first, then random species', async () => {
  const h = setup();
  h.order.push('item-S7', 'item-gone', 'item-S2');
  await h.start(3);
  assert.deepEqual(h.species().slice(0, 2), ['S7', 'S2']);
  assert.equal(h.species().length, 3);
  await h.start(1);
  assert.deepEqual(
    h.cards(),
    LANGUAGES.map((l) => ['S7', l]),
  );
  // Also when the deck is larger than the usual sample.
  const big = setup(300);
  big.order.push('item-S299', 'item-S150', 'item-S1');
  await big.start(3);
  assert.deepEqual(big.species(), ['S299', 'S150', 'S1']);
});

test('the chosen species comes first and is not repeated', async () => {
  const h = setup();
  h.order.push('item-S7', 'item-S4', 'item-S2');
  await h.start(3, { revisionId: 'rev-S4' });
  assert.deepEqual(h.species(), ['S4', 'S7', 'S2']);
  await h.start(2, { revisionId: 'rev-S9' });
  assert.deepEqual(h.species(), ['S9', 'S7']);
  await assert.rejects(() => h.start(3, { revisionId: 'rev-gone' }), { status: 400 });
});

test('a trial learner gets random species and no study order is read', async () => {
  const h = setup();
  h.service.studyOrder = async () => assert.fail('not for trials');
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    await h.start(3, { actor: trial });
    seen.add(h.species()[0]);
  }
  assert.ok(seen.size > 1);
});

test('small decks give shorter rounds', async () => {
  const h = setup(2);
  await h.start(3);
  assert.equal(h.cards().length, 6);
  assert.equal(h.species().length, 2);
});

test('speciesCount is for flashcards, 1 to 3', async () => {
  const h = setup();
  for (const mode of ['match', 'image', 'lookalike', 'hs', 'full', 'review', 'listening'])
    await assert.rejects(() => h.start(3, { mode }), { status: 400 }, mode);
  for (const bad of [0, 4, 1.5]) await assert.rejects(() => h.start(bad), { status: 400 });
  const errors = (speciesCount: unknown) =>
    validateSync(Object.assign(new StartDto(), { mode: 'flashcard', speciesCount })).length;
  assert.deepEqual([1, 2, 3, 0, 4, '3'].map(errors), [0, 0, 0, 1, 1, 1]);
  assert.equal(h.sessionLogs.size, 0);
});

test('without speciesCount: three cards of one species, the study order is not read', async () => {
  const h = setup();
  h.service.studyOrder = async () => assert.fail('not asked for');
  await h.start(undefined, { revisionId: 'rev-S5' });
  assert.deepEqual(
    h.cards(),
    LANGUAGES.map((l) => ['S5', l]),
  );
});

test('LearningController passes speciesCount through', async () => {
  const h = setup();
  const controller = new LearningController(h.learning);
  const req = { actor: student, headers: {} } as unknown as ActorRequest;
  assert.equal((await controller.start(req, { mode: 'flashcard' })).questions.length, 3);
  const s = await controller.start(req, { mode: 'flashcard', speciesCount: 3 });
  assert.equal(s.questions.length, 9);
  await assert.rejects(async () => controller.start(req, { mode: 'match', speciesCount: 3 }), {
    status: 400,
  });
});

test('studyOrder: due species, earliest first, then the ones not learned yet', async () => {
  const h = setup(6);
  const names = (id: string) => [
    { kind: 'vi', label: `Loài ${id}` },
    { kind: 'en', label: `en ${id}` },
    { kind: 'ja', label: `ja ${id}` },
    { kind: 'scientific', label: `Genus${id} species` },
  ];
  const now = Date.now();
  const learned = (id: string, dueInDays: number) =>
    h.progress.push({
      userId: 'u1',
      targetId: `item-${id}`,
      skill: 'name:en',
      stage: 1,
      dueAt: new Date(now + dueInDays * DAY),
      lastAttemptAt: new Date(now - 30 * DAY),
      lastSessionId: 'old',
      contentVersion: itemFingerprint(names(id)),
      selfRated: false,
    });
  learned('S1', -1);
  learned('S4', -3);
  learned('S2', 2);
  const catalog = {
    ...h.catalog,
    overview: async () => ({
      items: deck(6).map((s) => ({ revisionId: `rev-${s.id}`, itemId: `item-${s.id}`, vi: s.vi })),
      learnable: 6,
      hsCases: 0,
      releaseId: 'r1',
      internal: false,
    }),
  } as unknown as Catalog;
  const service = new ProgressService(h.db, catalog);
  const order = await service.studyOrder(student);
  assert.deepEqual(order, ['item-S4', 'item-S1', 'item-S0', 'item-S3', 'item-S5']);
  assert.deepEqual(await service.studyOrder(trial), []);
  h.service.studyOrder = () => service.studyOrder(student);
  await h.start(3);
  assert.deepEqual(h.species(), ['S4', 'S1', 'S0']);
});
