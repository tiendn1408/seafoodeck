/** Mixed quick rounds: photo and name questions, what the view shows, and how answers are kept. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationPipe, type HttpException } from '@nestjs/common';
import { LearningController } from './controllers';
import type { AuthSession } from './generated/prisma/client';
import { inGroup, type Group } from './groups';
import { harness, student, type Spec } from './learning-harness';
import type { PrivateQuestion } from './learning';
import { recentSessions, type LogRow } from './progress-achievements';
import { quizCount, type Ask, type Lang } from './quiz';
import type { ActorRequest } from './security';

const T0 = Date.parse('2026-12-25T03:00:00.000Z');
const deck = (n: number, photos = n): Spec[] =>
  Array.from({ length: n }, (_, i) => ({ id: `S${i}`, vi: `Loài S${i}`, image: i < photos }));
const LANGS = ['en', 'ja', 'scientific'] as const;
const nameIn = (id: string, kind: 'vi' | Lang) =>
  ({ vi: `Loài ${id}`, en: `en ${id}`, ja: `ja ${id}`, scientific: `Genus${id} species` })[kind];
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;

type Score = Record<string, unknown> & { points: unknown; optionNames: Record<string, object> };
interface StartOver {
  mode?: string;
  timed?: boolean;
  actor?: AuthSession;
  group?: Group;
}
function setup(specs: Spec[] = deck(12)) {
  const h = harness(specs);
  const time = { now: T0 };
  h.learning.now = () => time.now;
  let keys = 0;
  const start = (
    ask?: Ask,
    { mode = 'quiz', timed = false, actor = student, group }: StartOver = {},
  ) =>
    h.learning.start(
      actor,
      mode,
      undefined,
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      8,
      timed,
      undefined,
      false,
      undefined,
      { ...(ask ? { ask } : {}), ...(group ? { group } : {}) },
    );
  const submit = (id: string, i: number, answer: Record<string, unknown>, actor = student) =>
    h.learning.submit(actor, id, `${id}-q${i}`, `answer-key-${++keys}`, answer) as Promise<Score>;
  return { ...h, time, start, submit };
}
const speciesOf = (q: PrivateQuestion) => q.targetId.replace('item-', '');
const isForeignPhoto = (q: PrivateQuestion) => q.type === 'image' && q.answerLang !== 'vi';

test('mix: ten species, photo and name questions, the skill follows the languages', async () => {
  const h = setup();
  const s = await h.start();
  assert.equal(s.mode, 'quiz');
  const { qs } = h.last();
  assert.equal(qs.length, 10);
  assert.equal(new Set(qs.map((q) => q.targetId)).size, 10);
  assert.equal(qs.filter((q) => q.type === 'image').length, 5);
  assert.equal(qs.filter((q) => q.type === 'name').length, 5);
  assert.ok(qs.some(isForeignPhoto) && qs.some((q) => q.type === 'image' && !isForeignPhoto(q)));
  const prompts = {
    vi: 'Nhìn hình, chọn đúng loài',
    en: 'Nhìn hình, chọn tên tiếng Anh',
    ja: 'Nhìn hình, chọn tên tiếng Nhật',
    scientific: 'Nhìn hình, chọn tên khoa học',
  };
  for (const [i, q] of qs.entries()) {
    const id = speciesOf(q);
    const view = s.questions[i];
    const answer = q.answerLang!;
    assert.equal(view.answerLang, answer);
    assert.equal(view.options!.length, 4);
    assert.equal(view.options!.find((o) => o.id === q.correct)!.label, nameIn(id, answer));
    if (q.type === 'image') {
      assert.equal(q.skill, answer === 'vi' ? 'image' : `match:${answer}`);
      assert.equal(view.prompt, prompts[answer]);
      assert.equal(view.image!.url, `https://media.test/asset-${id}`);
      assert.ok(!('asked' in view));
    } else {
      const { text, lang } = view.asked!;
      assert.equal(answer, 'vi');
      assert.equal(q.skill, `match:${lang}`);
      assert.equal(text, nameIn(id, lang));
      assert.equal(view.prompt, `“${text}” là loài nào?`);
      assert.equal(view.image, undefined);
    }
  }
});

test('the view before the answer has no key, no other names and no Vietnamese name to find', async () => {
  for (let run = 0; run < 10; run++) {
    const h = setup();
    const s = await h.start();
    for (const [i, q] of h.last().qs.entries()) {
      const view = s.questions[i];
      assert.deepEqual(
        Object.keys(view).filter((k) => (view as Record<string, unknown>)[k] !== undefined),
        [
          'id',
          'type',
          'prompt',
          'options',
          ...(q.type === 'image' ? ['image'] : []),
          'quick',
          'setup',
          ...(q.type === 'name' ? ['asked'] : []),
          'answerLang',
          'unavailable',
        ].sort((a, b) => Object.keys(view).indexOf(a) - Object.keys(view).indexOf(b)),
      );
      const json = JSON.stringify(view);
      assert.ok(!/correct|optionNames|targetName|explanation/.test(json));
      const id = speciesOf(q);
      if (isForeignPhoto(q)) assert.ok(!json.includes('Loài'), json);
      for (const k of LANGS)
        if (k !== q.answerLang && k !== q.asked?.lang)
          assert.ok(!json.includes(nameIn(id, k)), `${k} of ${id} in ${json}`);
    }
  }
});

test('answers: logged under the skill with the Vietnamese name; other names come after', async () => {
  const h = setup();
  const s = await h.start('mix', { timed: true });
  const { qs } = h.last();
  for (const [i, q] of qs.entries()) {
    await h.learning.shown(student, s.id, `${s.id}-q${i}`);
    h.time.now += 2_400;
    const score = await h.submit(s.id, i, { optionId: q.correct });
    const id = speciesOf(q);
    assert.equal(score.correct, true);
    assert.equal(score.skill, q.skill);
    assert.equal(score.targetLabel, `Loài ${id}`);
    assert.deepEqual(score.points, { base: 10, speed: 7 });
    assert.equal(score.explanation, `Nhận diện ${id}`);
    assert.ok(!('items' in score));
    for (const o of q.options!) {
      const other = /S\d+/.exec(o.label)![0];
      const kinds = (['vi', ...LANGS] as const).filter((k) => k !== q.answerLang);
      assert.deepEqual(
        score.optionNames[o.id],
        Object.fromEntries(kinds.map((k) => [k, nameIn(other, k)])),
      );
    }
    const log = h.logs.at(-1) as unknown as LogRow & { speedPoints: number };
    assert.deepEqual(
      [log.targetId, log.skill, log.mode, log.label, log.isReview, log.speedPoints],
      [q.targetId, q.skill, 'quiz', `Loài ${id}`, false, 7],
    );
  }
  assert.equal(h.logs.length, qs.length);
  assert.equal(h.progress.length, qs.length);
  const reloaded = await h.learning.view(student, s.id);
  assert.ok(reloaded.questions.every((q) => q.result));
  const rows = h.logs.map((l) => ({ ...l, at: l.at.toISOString() })) as unknown as LogRow[];
  assert.equal(recentSessions(rows)[0].mode, 'quiz');
});

test('a wrong foreign answer schedules the name again; a skip reveals nothing', async () => {
  const h = setup();
  const s = await h.start('photo');
  const { qs } = h.last();
  const i = qs.findIndex(isForeignPhoto);
  const wrong = qs[i].options!.find((o) => o.id !== qs[i].correct)!.id;
  const score = await h.submit(s.id, i, { optionId: wrong });
  assert.equal(score.correct, false);
  assert.equal(score.correctOption, qs[i].correct);
  assert.deepEqual(
    h.progress.map((p) => [p.targetId, p.skill, p.stage]),
    [[qs[i].targetId, qs[i].skill, 0]],
  );
  const skipped = await h.submit(s.id, (i + 1) % qs.length, { skip: true });
  assert.ok(!('optionNames' in skipped) && !('correctOption' in skipped));
});

test('timed as the other quick rounds: 10 s each, also for a name question', async () => {
  const h = setup();
  const s = await h.start('name', { timed: true });
  assert.equal(h.last().data.timeBudgetMs, 100_000);
  assert.equal((s as { clock?: unknown }).clock, undefined);
  assert.deepEqual(s.questions[0].quick, { limitMs: 10_000, remainingMs: 10_000 });
  await h.learning.shown(student, s.id, `${s.id}-q0`);
  h.time.now += 5_000;
  await assert.rejects(() => h.submit(s.id, 0, { timeout: true }), { status: 409 });
  h.time.now += 7_001;
  const late = await h.submit(s.id, 0, { optionId: h.last().qs[0].correct });
  assert.equal(late.timedOut, true);
  assert.deepEqual(late.points, { base: 0, speed: 0 });
  assert.equal(h.progress.length, 0);
  const untimed = await h.start('name');
  assert.deepEqual(untimed.questions[0].quick, { limitMs: null, remainingMs: null });
  assert.equal(h.sessionLogs.get(untimed.id)!.mode, 'quiz');
});

test('each style asks only its own forms, and is never switched', async () => {
  const h = setup();
  await h.start('photo');
  assert.ok(h.last().qs.every((q) => q.type === 'image'));
  await h.start('name');
  assert.ok(h.last().qs.every((q) => q.type === 'name'));
  const bare = setup(deck(12, 0));
  await assert.rejects(() => bare.start('photo'), {
    status: 400,
    message:
      'Chưa đủ 3 loài có ảnh nhận diện để chơi kiểu Nhìn hình. Có thể chọn kiểu Trộn hoặc Nhìn tên.',
  });
  assert.equal(bare.sessionLogs.size, 0);
  await bare.start();
  assert.equal(bare.last().qs.length, 10);
  assert.ok(bare.last().qs.every((q) => q.type === 'name'));
  for (const ask of ['mix', 'name'] as const)
    await assert.rejects(() => setup(deck(2)).start(ask), { status: 400, message: /^Chưa đủ 3/ });
});

test('a refused style advises only styles that would open', async () => {
  const refused = 'Chưa đủ 3 loài có ảnh nhận diện để chơi kiểu Nhìn hình.';
  await assert.rejects(() => setup(deck(2)).start('photo'), { status: 400, message: refused });
  // One name in all languages: such a species can only be asked by photo, so only a mix opens.
  const same = { vi: 'Surimi', en: 'Surimi', ja: 'Surimi', scientific: 'Surimi' };
  const mixed = [...deck(2, 0), { id: 'X', ...same, image: true }];
  await assert.rejects(() => setup(mixed).start('photo'), {
    status: 400,
    message: `${refused} Có thể chọn kiểu Trộn.`,
  });
  assert.equal((await setup(mixed).start()).questions.length, 3);
});

test('ask is for the quiz only', async () => {
  const h = setup();
  for (const mode of ['image', 'lookalike', 'match', 'flashcard', 'hs', 'listening', 'review'])
    await assert.rejects(() => h.start('mix', { mode }), { status: 400 }, mode);
  await assert.rejects(() => h.start('all' as Ask), { status: 400 });
  // A retry copies its questions, so a style would be ignored.
  const { id } = await h.start();
  for (const choice of [{ ask: 'mix' }, { group: 'fish' }, { ask: 'name', group: 'fish' }] as const)
    await assert.rejects(
      () =>
        h.learning.start(
          student,
          'quiz',
          'en',
          undefined,
          id,
          ...([undefined, false, undefined, 8, false, undefined, false, undefined] as const),
          choice,
        ),
      { status: 400, message: /^(Chỉ|Không chọn)/ },
    );
});

test('the round remembers its style; other modes do not carry the new fields', async () => {
  const h = setup();
  for (const [ask, kept] of [
    [undefined, 'mix'],
    ['photo', 'photo'],
    ['name', 'name'],
  ] as const) {
    const { id } = await h.start(ask);
    const reloaded = await h.learning.view(student, id);
    for (const q of reloaded.questions) assert.deepEqual(q.setup, { ask: kept });
  }
  for (const mode of ['image', 'match', 'flashcard'])
    for (const q of (await h.start(undefined, { mode })).questions)
      assert.ok(!('setup' in q) && !('asked' in q) && !('answerLang' in q), mode);
  const listening = await h.start(undefined, { mode: 'listening' });
  for (const q of listening.questions) assert.deepEqual(q.setup, { kind: 'en' });
});

test('a start opens at least what the count says, and refuses a count of 0, also in a group', async () => {
  let refused = 0;
  for (let run = 0; run < 150; run++) {
    const some = (n: number) => Math.floor(Math.random() * n);
    const specs = Array.from({ length: 2 + some(8) }, (_, i) => ({
      id: `S${i}`,
      vi: `Loài ${some(9)}`,
      en: `en ${some(9)}`,
      image: some(2) === 0,
      group: some(2) ? 'fish' : 'mollusc',
    }));
    const h = setup(specs);
    const rows = (await h.db.revision.findMany({ where: {} })) as unknown as Parameters<
      typeof quizCount
    >[0];
    for (const group of [undefined, 'fish'] as const)
      for (const ask of ['mix', 'photo', 'name'] as const) {
        const count = quizCount(inGroup(rows, group), rows, ask, false);
        const open = () => h.start(ask, { group });
        const deckOf = JSON.stringify({ specs, group, ask });
        if (count) assert.ok((await open()).questions.length >= count, deckOf);
        else {
          refused++;
          await assert.rejects(open, { status: 400 }, deckOf);
        }
      }
  }
  assert.ok(refused > 50);
});

test('a deck above 100 species: the few with a photo are always found', async () => {
  const h = setup(deck(300, 0).map((s, i) => ({ ...s, image: i >= 297 })));
  await h.start('photo');
  assert.deepEqual(
    h
      .last()
      .qs.map((q) => q.targetId)
      .sort(),
    ['item-S297', 'item-S298', 'item-S299'],
  );
});

test('trial learners play it without a log', async () => {
  const h = setup();
  const s = await h.start('mix', { actor: trial });
  await h.submit(s.id, 0, { optionId: h.last().qs[0].correct }, trial);
  assert.equal(h.logs.length, 0);
});

test('a retry copies the questions without the clock or the setup', async () => {
  const h = harness(deck(12), true);
  await h.learning.start(student, 'quiz');
  const asked = h.last().qs;
  const none = undefined;
  const s = await h.learning.start(student, 'review', 'en', none, 'sess-1');
  assert.equal(s.mode, 'review');
  assert.deepEqual(
    s.questions.map((q) => [q.type, q.prompt, q.asked, q.answerLang]),
    asked.map((q) => [q.type, q.prompt, q.asked, q.answerLang]),
  );
  for (const q of s.questions) assert.ok(!('quick' in q) && !('setup' in q));
});

test('a name first met in a quiz is reviewed on a matching board', async () => {
  const h = setup();
  const s = await h.start('photo');
  const { qs } = h.last();
  const i = qs.findIndex((q) => q.skill === 'match:ja');
  await h.submit(s.id, i, { optionId: qs[i].correct });
  const [learned] = h.progress as { targetId: string; skill: string }[];
  assert.equal(learned.skill, 'match:ja');
  h.due.push({ targetId: learned.targetId, skill: learned.skill });
  const none = undefined;
  await h.learning.start(
    student,
    'review',
    'en',
    none,
    none,
    none,
    false,
    none,
    8,
    false,
    none,
    true,
  );
  const [board] = h.last().qs;
  assert.equal(h.last().qs.length, 1);
  assert.equal(board.board!.kind, 'ja');
  assert.deepEqual(Object.values(board.targets!), [learned.targetId]);
  // The old screen gets its single question.
  await h.learning.start(student, 'review');
  assert.equal(h.last().qs[0].skill, 'match:ja');
});

test('LearningController: ask and group pass the DTO and reach the round', async () => {
  const h = setup();
  const controller = new LearningController(h.learning);
  const req = { actor: student, headers: {} } as unknown as ActorRequest;
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const metatype = (
    Reflect.getMetadata('design:paramtypes', LearningController.prototype, 'start') as unknown[]
  )[1] as new () => object;
  const parse = (body: object) => pipe.transform(body, { type: 'body', metatype });
  const s = await controller.start(req, await parse({ mode: 'quiz', ask: 'name', timed: true }));
  assert.deepEqual(s.questions[0].setup, { ask: 'name' });
  assert.equal(s.questions[0].quick!.limitMs, 10_000);
  for (const bad of [{ ask: 'all' }, { group: 'birds' }, { style: 'mix' }])
    await assert.rejects(
      () => parse({ mode: 'quiz', ...bad }),
      (e: HttpException) => e.getStatus() === 400,
    );
});

test('whatever a quiz teaches can be reviewed, however few photos the deck has', async () => {
  const shared = deck(12).map((s, i) => ({
    ...s,
    image: false,
    photos: i < 5 ? [{ original: i < 4 ? 'one photo' : 'another' }] : [],
  }));
  const none = undefined;
  for (const [name, specs] of [
    ['1 photo', deck(12, 1)],
    ['2 photos', deck(12, 2)],
    ['4 of 5 photos share an original', shared],
  ] as const) {
    const skills = new Set<string>();
    for (let run = 0; run < 15; run++) {
      const h = setup(specs);
      const s = await h.start();
      const { qs } = h.last();
      for (const [i, q] of qs.entries()) await h.submit(s.id, i, { optionId: q.correct });
      assert.equal(h.progress.length, qs.length);
      for (const { targetId, skill } of h.progress as { targetId: string; skill: string }[]) {
        h.due.splice(0, Infinity, { targetId, skill });
        for (const board of [true, false]) {
          const at = `${name}: ${skill} of ${targetId}, board ${board}`;
          await assert.doesNotReject(
            () =>
              h.learning.start(
                student,
                'review',
                ...(['en', none, none, none, false, none, 8, false, none] as const),
                board,
              ),
            at,
          );
          const asked = h.last().qs;
          assert.equal(asked.length, 1, at);
          assert.equal(asked[0].skill, skill, at);
          if (skill === 'image') {
            assert.equal(asked[0].targetId, targetId, at);
            assert.ok(asked[0].options!.length >= 3, at);
          }
        }
        skills.add(skill);
      }
      // A learner's own photo round still needs three different photos.
      await assert.rejects(() => h.start(none, { mode: 'image' }), { status: 400 }, name);
    }
    assert.deepEqual([...skills].sort(), ['image', 'match:en', 'match:ja', 'match:scientific']);
  }
});

test('a photo review still needs three different names, and the photo itself', async () => {
  const review = (specs: Spec[]) => {
    const h = setup(specs);
    h.due.push({ targetId: 'item-S0', skill: 'image' });
    return h.learning.start(student, 'review');
  };
  const nothing = { status: 400, message: 'Chưa có mục nào đến hạn ôn.' };
  await assert.rejects(() => review(deck(2, 1)), nothing);
  await assert.rejects(() => review(deck(12, 0)), nothing);
  await assert.rejects(
    () => review(deck(4, 1).map((s, i) => (i ? { ...s, vi: 'Một tên' } : s))),
    nothing,
  );
  assert.equal((await review(deck(3, 1))).questions.length, 1);
});
