/** Practice limited to one group of species, in every mode. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthSession } from './generated/prisma/client';
import { harness, student, type Spec } from './learning-harness';
import type { Group } from './groups';
import type { Ask } from './quiz';
import { shuffled } from './shuffle';

const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;
/** `inside` molluscs among fish; everything has photo, recording and one family. */
const deck = (size: number, inside: number, over: Partial<Spec> = {}): Spec[] =>
  shuffled(
    Array.from({ length: size }, (_, i) => ({
      id: i < inside ? `M${i}` : `F${i}`,
      vi: `Loài ${i}`,
      family: 'Fam',
      image: true,
      audio: true,
      group: i < inside ? 'mollusc' : 'fish',
      ...over,
    })),
  );
interface Over {
  group?: Group;
  revisionId?: string;
  reviewOf?: string;
  board?: boolean;
  speciesCount?: number;
  actor?: AuthSession;
  kind?: 'en' | 'ja';
  ask?: Ask;
}
function setup(specs: Spec[]) {
  const h = harness(specs);
  const start = (mode: string, over: Over = {}) =>
    h.learning.start(
      over.actor ?? student,
      mode,
      over.kind ?? 'en',
      over.revisionId,
      over.reviewOf,
      undefined,
      false,
      undefined,
      8,
      false,
      undefined,
      over.board ?? false,
      over.speciesCount,
      { group: 'group' in over ? over.group : 'mollusc', ...(over.ask ? { ask: over.ask } : {}) },
    );
  /** Species asked in the last round. */
  const asked = () => [
    ...new Set(
      h
        .last()
        .qs.flatMap((q) => (q.targets ? Object.values(q.targets) : [q.targetId]))
        .map((t) => t.replace('item-', '').replace(/\/.*/, '')),
    ),
  ];
  return { ...h, start, asked };
}
const FOUR = ['M0', 'M1', 'M2', 'M3'];

test('300 species, a group of 4: every quick mode asks exactly those four', async () => {
  const h = setup(deck(300, 4));
  for (const mode of ['quiz', 'image', 'lookalike', 'listening'])
    for (let run = 0; run < 5; run++) {
      const s = await h.start(mode);
      assert.deepEqual(h.asked().sort(), FOUR, mode);
      const kind = mode === 'listening' ? { kind: 'en' } : mode === 'quiz' ? { ask: 'mix' } : {};
      for (const q of s.questions) {
        assert.deepEqual(q.setup, { ...kind, group: 'mollusc' });
        assert.equal(q.options!.length, 4);
      }
    }
});

test('a group of 3: options are filled from the deck, except in listening', async () => {
  const h = setup(deck(300, 3));
  for (const [mode, options] of [
    ['quiz', 4],
    ['image', 4],
    ['lookalike', 4],
    ['listening', 3],
  ] as const)
    for (let run = 0; run < 5; run++) {
      const s = await h.start(mode);
      assert.deepEqual(h.asked().sort(), ['M0', 'M1', 'M2'], mode);
      assert.deepEqual(
        s.questions.map((q) => q.options!.length),
        [options, options, options],
        mode,
      );
    }
});

test('match: the species are of the group, the spare names may not be', async () => {
  const h = setup(deck(300, 4));
  for (let run = 0; run < 5; run++) {
    await h.start('match', { board: true });
    assert.deepEqual(h.asked().sort(), FOUR);
    for (const q of h.last().qs) {
      assert.equal(q.right!.length, 5);
      assert.deepEqual(q.setup, { group: 'mollusc' });
    }
    await h.start('match');
    assert.deepEqual(h.asked().sort(), FOUR);
  }
});

test('flashcards: the study order inside the group, then others of it', async () => {
  const h = setup(deck(300, 4));
  h.order.push('item-F9', 'item-M3', 'item-F8', 'item-M1');
  await h.start('flashcard', { speciesCount: 3 });
  assert.deepEqual(h.asked().slice(0, 2), ['M3', 'M1']);
  assert.ok(FOUR.includes(h.asked()[2]));
  assert.equal(h.last().qs.length, 9);
  for (let run = 0; run < 10; run++) {
    await h.start('flashcard', { speciesCount: 3, actor: trial });
    assert.ok(h.asked().every((id) => FOUR.includes(id)));
    await h.start('flashcard');
    assert.equal(h.asked().length, 1);
    assert.ok(FOUR.includes(h.asked()[0]));
  }
});

test('hs: cases of the group only', async () => {
  const h = setup(deck(300, 4));
  const add = (...ids: string[]) =>
    h.cases.push(...ids.map((id) => ({ revisionId: `rev-${id}`, status: 'approved' })));
  add('F10', 'F11', 'M0', 'F12', 'M1');
  await assert.rejects(() => h.start('hs'), {
    status: 400,
    message: 'Nhóm loài này chưa đủ 3 hồ sơ HS.',
  });
  add('M1');
  const s = await h.start('hs');
  assert.deepEqual(
    h.last().qs.map((q) => q.targetId),
    ['case-2', 'case-4', 'case-5'],
  );
  assert.deepEqual(s.questions[0].setup, { group: 'mollusc' });
  await h.start('hs', { group: undefined });
  assert.equal(h.last().qs[0].targetId, 'case-0');
});

test('a group of 2: flashcards have 6 cards, every other mode says the group is too small', async () => {
  const h = setup(deck(30, 2));
  await h.start('flashcard', { speciesCount: 3 });
  assert.equal(h.last().qs.length, 6);
  const logs = h.sessionLogs.size;
  for (const mode of ['quiz', 'image', 'lookalike', 'listening', 'match', 'hs'])
    for (const board of mode === 'match' ? [true, false] : [false])
      await assert.rejects(
        () => h.start(mode, { board }),
        // Nothing else opens in this group, so nothing is advised.
        { status: 400, message: /^Nhóm loài này chưa đủ 3((?!Có thể).)*$/ },
        mode,
      );
  await assert.rejects(() => h.start('quiz', { ask: 'photo' }), {
    status: 400,
    message: 'Nhóm loài này chưa đủ 3 loài có ảnh nhận diện để chơi kiểu Nhìn hình.',
  });
  assert.equal(h.sessionLogs.size, logs);
});

test('a refused photo round in a group names what does open there', async () => {
  const h = setup(deck(30, 4).map((s) => ({ ...s, image: s.group === 'fish' })));
  for (const [mode, ask, message] of [
    ['quiz', 'photo', /kiểu Nhìn hình\. Có thể chọn kiểu Trộn hoặc Nhìn tên\.$/],
    ['image', undefined, /Có thể học Ghép tên\.$/],
    ['lookalike', undefined, /Có thể học Đố nhanh\.$/],
  ] as const)
    await assert.rejects(() => h.start(mode, { ask }), { status: 400, message }, mode);
});

test('a group without species is refused in every mode', async () => {
  const h = setup(deck(30, 0));
  for (const mode of ['quiz', 'image', 'lookalike', 'listening', 'match', 'hs', 'flashcard'])
    await assert.rejects(
      () => h.start(mode),
      { status: 400, message: 'Nhóm loài này chưa có mục đủ bốn tên để học.' },
      mode,
    );
});

test('group goes with no chosen species, retry or review', async () => {
  const h = setup(deck(30, 4));
  await h.start('match');
  await assert.rejects(() => h.start('match', { revisionId: 'rev-M1' }), { status: 400 });
  await assert.rejects(() => h.start('match', { reviewOf: 'sess-1' }), { status: 400 });
  await assert.rejects(() => h.start('review'), { status: 400 });
  await assert.rejects(() => h.start('match', { group: 'birds' as Group }), { status: 400 });
});

test('match and listening open what a fixed order finds, though a clash can end them early', async () => {
  // F3 shares a name with each of two others: taken early, it leaves only two species.
  const specs: Spec[] = [
    { id: 'F0', vi: 'Một' },
    { id: 'F1', vi: 'Hai', en: 'two' },
    { id: 'F2', vi: 'Ba', en: 'three' },
    { id: 'F3', vi: 'Hai', en: 'three' },
  ].map((s) => ({ ...s, group: 'fish' }));
  const h = setup(specs);
  for (let run = 0; run < 60; run++)
    for (const group of [undefined, 'fish'] as const)
      for (const board of [true, false]) {
        await h.start('match', { group, board });
        assert.equal(h.asked().length, 3);
      }
});

test('without a group: no setup on the old modes and any species may come', async () => {
  const h = setup(deck(12, 2));
  for (const mode of ['image', 'lookalike', 'match', 'flashcard']) {
    const s = await h.start(mode, { group: undefined });
    for (const q of s.questions) assert.ok(!('setup' in q), mode);
  }
  await h.start('listening', { group: undefined, kind: 'ja' });
  assert.deepEqual(h.last().qs[0].setup, { kind: 'ja' });
});
