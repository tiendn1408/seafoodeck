/** Rounds of HS codes by product form: what is asked, what the view keeps back, what answers say. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ValidationPipe } from '@nestjs/common';
import { Catalog } from './catalog';
import { LearningController } from './controllers';
import type { AuthSession } from './generated/prisma/client';
import type { Group } from './groups';
import { harness, staff, student, type Spec } from './learning-harness';
import type { PrivateQuestion } from './learning';
import type { ActorRequest } from './security';

const T0 = Date.parse('2026-12-26T03:00:00.000Z');
const TOO_SMALL = 'Chưa đủ mã HS theo dạng hàng để mở lượt.';
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;
const insider = { ...student, internal: true } as AuthSession;

/** Product forms as "form: code". */
const forms = (list: Record<string, string>) => ({
  hsForms: Object.entries(list).map(([form, hs6]) => ({
    form,
    hs6,
    source: `HS 2022, ${hs6} ${form}`,
  })),
});
const WHOLE = 'Nguyên con đông lạnh';
const FILLET = 'Phi lê đông lạnh';
/** Two codes of its own per species. */
const deck = (n: number, over: (i: number) => Partial<Spec> = () => ({})): Spec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `S${i}`,
    vi: `Loài S${i}`,
    data: forms({ [WHOLE]: `0303.${10 + i}`, [FILLET]: `0304.${10 + i}` }),
    ...over(i),
  }));

type Score = Record<string, unknown> & { optionUses: Record<string, string> };
interface StartOver {
  actor?: AuthSession;
  group?: Group;
  timed?: boolean;
  ask?: 'mix';
}
function setup(specs: Spec[], wrong = false) {
  const h = harness(specs, wrong);
  h.learning.now = () => T0;
  let keys = 0;
  const start = ({ actor = student, timed = false, ...choice }: StartOver = {}) =>
    h.learning.start(
      actor,
      'hsform',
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
      choice,
    );
  const submit = (id: string, i: number, answer: Record<string, unknown>, actor = student) =>
    h.learning.submit(actor, id, `${id}-q${i}`, `answer-key-${++keys}`, answer) as Promise<Score>;
  const catalog = new Catalog(h.db);
  const codes = async (actor = student) =>
    (await catalog.practiceOverview(actor)).practice.map((s) => s.codes);
  return { ...h, start, submit, codes };
}
/** Runs with HIDE_IDENTIFICATION_MEDIA set to `value`. */
async function withFlag<T>(value: 'on' | 'off', run: () => Promise<T>): Promise<T> {
  const old = process.env.HIDE_IDENTIFICATION_MEDIA;
  process.env.HIDE_IDENTIFICATION_MEDIA = value;
  try {
    return await run();
  } finally {
    if (old === undefined) delete process.env.HIDE_IDENTIFICATION_MEDIA;
    else process.env.HIDE_IDENTIFICATION_MEDIA = old;
  }
}
const editor = { ...staff, role: 'editor' } as AuthSession;
const speciesOf = (q: PrivateQuestion) => /^item-(\w+)\/hs\//.exec(q.targetId)![1];
const codeOfTarget = (q: PrivateQuestion) => q.targetId.split('/hs/')[1];
const labels = (q: { options?: { label: string }[] }) => q.options!.map((o) => o.label);

test('a round opens at the counted size, asking a form with codes of the deck', async () => {
  for (const [specs, size] of [
    [deck(6), 10],
    [deck(6, (i) => ({ data: forms({ [WHOLE]: `0303.${10 + i}` }) })), 6],
  ] as const) {
    const h = setup([...specs]);
    const known = new Set(
      specs.flatMap((s) => (s.data!.hsForms as { hs6: string }[]).map((f) => f.hs6)),
    );
    assert.deepEqual(await h.codes(), [size]);
    const s = await h.start();
    assert.equal(s.mode, 'hsform');
    assert.equal(s.questions.length, size);
    for (const [i, q] of h.last().qs.entries()) {
      const view = s.questions[i];
      const id = speciesOf(q);
      assert.deepEqual([q.type, q.skill, view.type], ['code', 'hs', 'code']);
      assert.equal(new Set(labels(view)).size, 4);
      assert.ok(labels(view).every((code) => known.has(code)));
      assert.equal(view.options!.find((o) => o.id === q.correct)!.label, codeOfTarget(q));
      const { form } = view.goods!;
      assert.deepEqual(view.goods, {
        vi: `Loài ${id}`,
        scientific: `Genus${id} species`,
        form,
        reviewed: true,
      });
      assert.equal(form, codeOfTarget(q).startsWith('0303') ? WHOLE : FILLET);
      assert.equal(view.prompt, `Loài ${id} · ${form}`);
    }
  }
});

test('the view before the answer has the right code among the options only', async () => {
  for (let run = 0; run < 10; run++) {
    const h = setup(deck(6, (i) => ({ image: i < 3 })));
    const s = await h.start();
    for (const [i, q] of h.last().qs.entries()) {
      const { options, ...rest } = s.questions[i];
      assert.ok(labels({ options }).includes(codeOfTarget(q)));
      assert.deepEqual(Object.keys(options![0]), ['id', 'label']);
      const json = JSON.stringify(rest);
      assert.ok(!json.includes(codeOfTarget(q)), json);
      assert.ok(!json.includes(q.correct!), json);
      assert.ok(!/correct|others|optionUses|explanation|target|skill|source/i.test(json), json);
    }
  }
});

test('a species shows its photo when it has a usable one, and no photo field otherwise', async () => {
  const h = setup(
    deck(5, (i) => ({
      photos: [
        [{}],
        [],
        [{ status: 'draft' }],
        [{ ai: true }],
        [{ hash: 'b', revoked: true }, { hash: 'c' }],
      ][i],
    })),
  );
  const s = await h.start();
  const shown = JSON.parse(JSON.stringify(s.questions)) as { image?: { url: string } }[];
  const photos: Record<string, string> = { S0: 'asset-S0', S4: 'asset-S4-1' };
  h.last().qs.forEach((q, i) => {
    const photo = photos[speciesOf(q)];
    assert.equal(q.assetId, photo);
    assert.equal('image' in shown[i], !!photo);
    if (photo) assert.equal(shown[i].image!.url, `https://media.test/${photo}`);
  });
});

test('the photo is credited once answered, beside the source of the code', async () => {
  const h = setup(deck(4, (i) => ({ image: i < 2 })));
  const { id } = await h.start();
  const { qs } = h.last();
  const pictured = qs.findIndex((q) => q.assetId);
  assert.ok(!('photoSource' in (await h.submit(id, pictured, { skip: true }))));
  for (const [i, q] of qs.entries()) {
    if (i === pictured) continue;
    const score = await h.submit(id, i, { optionId: q.correct });
    assert.equal(score.photoSource, q.assetId ? 'c · r\ns' : undefined);
    assert.equal('photoSource' in score, !!q.assetId);
    assert.match(score.source as string, /^HS 2022, /);
  }
});

test('hidden identification photos: a round shows them to content staff only', async () => {
  for (const [flag, actor, shown] of [
    ['on', student, false],
    ['on', trial, false],
    ['on', editor, true],
    ['off', student, true],
  ] as const)
    await withFlag(flag, async () => {
      const h = setup(deck(3, () => ({ image: true })));
      const { id, questions } = await h.start({ actor });
      const { qs } = h.last();
      const score = await h.submit(id, 0, { optionId: qs[0].correct }, actor);
      const resumed = await h.learning.view(actor, id);
      const why = `${flag} ${actor.role}`;
      for (const q of qs) assert.deepEqual([!!q.assetId, !!q.photoSource], [shown, shown], why);
      for (const q of [...questions, ...resumed.questions]) {
        assert.equal(!!q.image, shown, why);
        assert.equal(q.unavailable, false);
      }
      assert.equal('photoSource' in score, shown, why);
      assert.equal('photoSource' in (resumed.questions[0].result as Score), shown, why);
      assert.equal(score.correct, true);
    });
});

test('a round stored before the photos were hidden stops showing them to learners', async () => {
  for (const actor of [student, trial, editor]) {
    const shown = actor === editor;
    const h = setup(deck(3, () => ({ image: true })));
    const { id } = await withFlag('off', () => h.start({ actor }));
    const { qs } = h.last();
    assert.ok(qs.every((q) => q.assetId && q.photoSource));
    const answer = { optionId: qs[0].correct };
    const first = await withFlag('off', () =>
      h.learning.submit(actor, id, `${id}-q0`, 'the-same-key', answer),
    );
    assert.ok('photoSource' in (first as Score));
    await withFlag('on', async () => {
      // Resent with its key, resent with another one, and a question answered only now.
      const scores = [
        await h.learning.submit(actor, id, `${id}-q0`, 'the-same-key', answer),
        await h.submit(id, 0, answer, actor),
        await h.submit(id, 1, { optionId: qs[1].correct }, actor),
      ] as Score[];
      for (const score of scores) {
        assert.equal('photoSource' in score, shown, actor.role);
        assert.equal(score.correct, true);
      }
      const { questions } = await h.learning.view(actor, id);
      for (const q of questions) {
        assert.equal(!!q.image, shown, actor.role);
        assert.equal(q.unavailable, false);
        if (q.result) assert.equal('photoSource' in (q.result as Score), shown, actor.role);
      }
    });
  }
});

test('a retry of a round stored before the photos were hidden has none for learners', async () => {
  for (const actor of [trial, editor]) {
    const h = setup(
      deck(3, () => ({ image: true })),
      true,
    );
    await withFlag('off', () => h.start({ actor }));
    await withFlag('on', async () => {
      const s = await h.learning.start(actor, 'review', 'en', undefined, 'sess-1');
      for (const q of s.questions) assert.equal(!!q.image, actor === editor, actor.role);
    });
  }
});

test('hidden identification photos: a photo question keeps its own', async () => {
  await withFlag('on', async () => {
    const h = setup(deck(4, () => ({ image: true })));
    const s = await h.learning.start(student, 'image');
    assert.ok(s.questions.every((q) => q.image));
  });
});

test('a photo revoked during the round is dropped and the question stays', async () => {
  const h = setup(deck(3, () => ({ image: true })));
  const { id } = await h.start();
  for (const r of h.rows) for (const { asset } of r.media) asset.revokedAt = new Date();
  const view = await h.learning.view(student, id);
  for (const q of view.questions) {
    assert.equal(q.unavailable, false);
    assert.equal(q.image, undefined);
  }
  const score = await h.submit(id, 0, { optionId: h.last().qs[0].correct });
  assert.deepEqual([score.skipped, score.correct], [false, true]);
});

test('a group round asks the group only, with codes of the whole deck, and remembers it', async () => {
  const h = setup(deck(6, (i) => ({ group: i < 2 ? 'mollusc' : 'fish' })));
  assert.deepEqual(await h.codes(), [10, 8, 4]);
  const s = await h.start({ group: 'mollusc' });
  assert.equal(s.questions.length, 4);
  assert.ok(h.last().qs.every((q) => ['S0', 'S1'].includes(speciesOf(q))));
  assert.ok(s.questions.some((q) => labels(q).some((code) => !/1[01]$/.test(code))));
  for (const q of s.questions) assert.deepEqual(q.setup, { group: 'mollusc' });
  for (const q of (await h.start()).questions) assert.ok(!('setup' in q));
});

test('too few codes: the tile is closed and a start is refused', async () => {
  const two = deck(6, (i) => ({
    group: i < 2 ? 'mollusc' : 'fish',
    data: forms({ [WHOLE]: `0303.1${i % 2}` }),
  }));
  const h = setup(two);
  assert.deepEqual(await h.codes(), [0, 0, 0]);
  await assert.rejects(() => h.start(), { status: 400, message: TOO_SMALL });
  await assert.rejects(() => h.start({ group: 'fish' }), {
    status: 400,
    message: 'Nhóm loài này chưa đủ mã HS theo dạng hàng để mở lượt.',
  });
  assert.equal(h.sessionLogs.size, 0);
  const none = setup(deck(6, () => ({ data: {} })));
  assert.deepEqual(await none.codes(), [0]);
  await assert.rejects(() => none.start(), { status: 400, message: TOO_SMALL });
});

test('never on the clock, and without a style', async () => {
  const h = setup(deck(6));
  const s = await h.start({ timed: true });
  assert.equal(h.last().data.timeBudgetMs, null);
  for (const q of s.questions) assert.deepEqual(q.quick, { limitMs: null, remainingMs: null });
  const log = h.sessionLogs.get(s.id)!;
  assert.deepEqual([log.mode, log.timed, log.budgetMs], ['hsform', false, null]);
  await assert.rejects(() => h.start({ ask: 'mix' }), { status: 400 });
});

test('an answer explains the other forms and what every option is for', async () => {
  const h = setup(deck(6));
  const s = await h.start();
  const { qs } = h.last();
  const right = await h.submit(s.id, 0, { optionId: qs[0].correct });
  assert.deepEqual(right.points, { base: 10, speed: 0 });
  const wrongId = qs[1].options!.find((o) => o.id !== qs[1].correct)!.id;
  const wrong = await h.submit(s.id, 1, { optionId: wrongId });
  assert.deepEqual([wrong.correct, wrong.points], [false, { base: 0, speed: 0 }]);
  for (const [i, score] of [right, wrong].entries()) {
    const q = qs[i];
    const id = speciesOf(q);
    const hs6 = codeOfTarget(q);
    const n = hs6.slice(5);
    const whole = hs6.startsWith('0303');
    assert.equal(score.correctOption, q.correct);
    assert.equal(score.targetLabel, `Loài ${id} · ${hs6}`);
    assert.equal(
      score.explanation,
      `Cùng loài này: ${whole ? `${FILLET} là 0304.${n}` : `${WHOLE} là 0303.${n}`}.`,
    );
    assert.equal(score.source, `HS 2022, ${hs6} ${whole ? WHOLE : FILLET}`);
    assert.deepEqual(
      score.optionUses,
      Object.fromEntries(
        q.options!.map((o) => [
          o.id,
          `Loài S${Number(o.label.slice(5)) - 10} · ${o.label.startsWith('0303') ? WHOLE : FILLET}`,
        ]),
      ),
    );
    assert.ok(!('optionNames' in score));
  }
  const skipped = await h.submit(s.id, 2, { skip: true });
  assert.ok(!('optionUses' in skipped) && !('correctOption' in skipped) && !('source' in skipped));
  const reloaded = await h.learning.view(student, s.id);
  assert.deepEqual((reloaded.questions[0].result as Score).optionUses, right.optionUses);
});

test('at most three other forms; a lone form explains its own code', async () => {
  const h = setup([
    ...deck(3, (i) => ({ data: forms({ [WHOLE]: `0303.${10 + i}` }) })),
    {
      id: 'S9',
      vi: 'Loài S9',
      data: forms({ A: '0304.01', B: '0304.02', C: '0304.03', D: '0304.04', E: '0304.05' }),
    },
  ]);
  const { id } = await h.start();
  for (const [i, q] of h.last().qs.entries()) {
    const { explanation } = await h.submit(id, i, { optionId: q.correct });
    const hs6 = codeOfTarget(q);
    if (speciesOf(q) !== 'S9') assert.equal(explanation, `Mã ${hs6} dùng cho: ${WHOLE}.`);
    else {
      const [, list] = /^Cùng loài này: (.*)\.$/.exec(explanation as string)!;
      const named = list.split('; ');
      assert.equal(named.length, 3);
      for (const one of named) {
        const [form, code] = one.split(' là ');
        assert.equal(code, `0304.0${'ABCDE'.indexOf(form) + 1}`);
        assert.notEqual(code, hs6);
      }
    }
  }
});

test('answers of students, trial learners and staff are all accepted', async () => {
  for (const actor of [student, trial, staff]) {
    const h = setup(deck(3));
    const { id } = await h.start({ actor });
    for (const [i, q] of h.last().qs.entries()) {
      const score = await h.submit(id, i, { optionId: q.correct }, actor);
      assert.equal(score.correct, true);
    }
    if (actor === student) assert.equal(h.sessionLogs.get(id)!.endReason, 'completed');
  }
});

test('stored rows that are malformed or contradict each other make no question', async () => {
  const good = deck(4, () => ({}));
  const rows = good[0].data!.hsForms as { form: string; hs6: string; source: string }[];
  good[0].data = {
    hsForms: [rows[0], { ...rows[0], hs6: '0303.99' }, { ...rows[1], source: '' }, null, 7],
  };
  good[1].data = { hsForms: 'hỏng' };
  const h = setup(good);
  assert.deepEqual(await h.codes(), [4]);
  const s = await h.start();
  assert.ok(h.last().qs.every((q) => ['S2', 'S3'].includes(speciesOf(q))));
  // The codes in doubt are not offered either.
  assert.ok(s.questions.every((q) => labels(q).every((code) => /1[23]$/.test(code))));
});

test('unapproved rows are played in an internal release only, and marked', async () => {
  const h = setup(deck(5, (i) => ({ status: i < 3 ? 'approved' : ['draft', 'review'][i - 3] })));
  assert.deepEqual(await h.codes(), [6]);
  const open = await h.start();
  assert.equal(open.questions.length, 6);
  assert.ok(h.last().qs.every((q) => ['S0', 'S1', 'S2'].includes(speciesOf(q))));
  assert.ok(open.questions.every((q) => labels(q).every((code) => /1[012]$/.test(code))));
  h.release.internal = true;
  assert.deepEqual(await h.codes(insider), [10]);
  const inside = await h.start({ actor: insider });
  h.last().qs.forEach((q, i) =>
    assert.equal(
      inside.questions[i].goods!.reviewed,
      ['S0', 'S1', 'S2'].includes(speciesOf(q)),
      speciesOf(q),
    ),
  );
  assert.equal(new Set(h.last().qs.map(speciesOf)).size, 5);
});

test('list and detail give the codes, CITES and whether they were approved', async () => {
  const cites = { status: 'not_listed', source: 'EU 2026/1383', checkedAt: '2026-12-26' };
  const specs = deck(1, () => ({ status: 'draft' }));
  specs[0].data!.cites = cites;
  const h = setup(specs);
  const row = h.rows[0];
  const release = { current: async () => h.release };
  const db = {
    revision: { findFirst: async () => row, findMany: async () => [row], count: async () => 1 },
    $transaction: async (all: Promise<unknown>[]) => Promise.all(all),
  };
  const catalog = Object.assign(new Catalog(db as never), release);
  const read = async () => {
    const one = await catalog.detail(student, row.id);
    assert.deepEqual((await catalog.list(student)).items, [one]);
    return [one.hsForms, one.cites, one.tradeReviewed];
  };
  assert.deepEqual(await read(), [[], null, false]);
  h.release.internal = true;
  assert.deepEqual(await read(), [specs[0].data!.hsForms, cites, false]);
  h.release.internal = false;
  row.status = 'approved';
  assert.deepEqual(await read(), [specs[0].data!.hsForms, cites, true]);
});

test('a retry copies the questions, and still says what every option is for', async () => {
  const h = setup(deck(3), true);
  await h.start({ actor: trial });
  const asked = h.last().qs;
  const s = await h.learning.start(trial, 'review', 'en', undefined, 'sess-1');
  assert.deepEqual(
    s.questions.map((q) => q.goods),
    asked.map((q) => q.goods),
  );
  assert.deepEqual(
    h.last().qs.map((q) => q.optionUses),
    asked.map((q) => q.optionUses),
  );
  for (const q of s.questions) assert.ok(!('quick' in q) && !('setup' in q));
});

test('LearningController: the mode and its group pass the DTO', async () => {
  const h = setup(deck(6, () => ({ group: 'fish' })));
  const controller = new LearningController(h.learning);
  const req = { actor: student, headers: {} } as unknown as ActorRequest;
  const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
  const metatype = (
    Reflect.getMetadata('design:paramtypes', LearningController.prototype, 'start') as unknown[]
  )[1] as new () => object;
  const body = { mode: 'hsform', group: 'fish', timed: true };
  const dto = await pipe.transform(body, { type: 'body', metatype });
  const s = await controller.start(req, dto);
  assert.deepEqual(s.questions[0].setup, { group: 'fish' });
  assert.equal(s.questions[0].quick!.limitMs, null);
});

test('a skipped question keeps the code out of its label', async () => {
  const h = setup(deck(3));
  const { id, questions } = await h.start();
  const q = h.last().qs[0];
  const score = await h.submit(id, 0, { skip: true });
  assert.equal(score.targetLabel, questions[0].prompt);
  assert.equal(score.targetId, q.targetId);
  assert.ok(!JSON.stringify({ ...score, targetId: undefined }).includes(codeOfTarget(q)));
});

test('a code question has no clock to run out', async () => {
  const h = setup(deck(3));
  const { id } = await h.start();
  await assert.rejects(() => h.submit(id, 0, { timeout: true }), {
    status: 400,
    message: 'Chỉ câu hỏi nhanh mới có thể hết giờ.',
  });
  assert.equal((await h.submit(id, 0, { optionId: h.last().qs[0].correct })).correct, true);
});

test('codes of unapproved revisions are marked wherever they are named', async () => {
  // S0 and its twin are one species: only the twin, with the third form, is a draft.
  const twin: Spec = {
    id: 'T',
    vi: 'Loài T',
    scientific: 'GenusS0 species',
    status: 'draft',
    data: forms({ Tươi: '0302.10' }),
  };
  const h = setup([...deck(3), twin]);
  h.release.internal = true;
  const { id } = await h.start({ actor: insider });
  let marked = 0;
  for (const [i, q] of h.last().qs.entries()) {
    const score = await h.submit(id, i, { optionId: q.correct }, insider);
    for (const o of q.options!) {
      const draft = o.label === '0302.10';
      assert.equal(score.optionUses[o.id].endsWith(' (nháp)'), draft);
      if (draft) assert.equal(score.optionUses[o.id], 'Loài T · Tươi (nháp)');
    }
    const explanation = score.explanation as string;
    if (speciesOf(q) !== 'S0') assert.ok(!explanation.includes('nháp'));
    else {
      marked++;
      assert.ok(explanation.includes('Tươi (nháp) là 0302.10'), explanation);
      assert.ok(!explanation.includes('đông lạnh (nháp)'), explanation);
    }
  }
  // Two of the three codes are asked, so the draft one is another form at least once.
  assert.ok(marked >= 1);
  const lone = setup(deck(3, (i) => ({ status: 'draft', data: forms({ [WHOLE]: `0303.1${i}` }) })));
  lone.release.internal = true;
  const s = await lone.start({ actor: insider });
  const q = lone.last().qs[0];
  const { explanation } = await lone.submit(s.id, 0, { optionId: q.correct }, insider);
  assert.equal(explanation, `Mã ${codeOfTarget(q)} dùng cho: ${WHOLE} (nháp).`);
});

test('a draft twin does not mark an approved form', async () => {
  const twin: Spec = { ...deck(1)[0], id: 'T', scientific: 'GenusS0 species', status: 'draft' };
  const h = setup([...deck(4), twin]);
  h.release.internal = true;
  for (let run = 0; run < 20; run++) {
    const { id } = await h.start({ actor: insider });
    for (const [i, q] of h.last().qs.entries()) {
      const score = await h.submit(id, i, { optionId: q.correct }, insider);
      assert.ok(!(score.explanation as string).includes('nháp'), score.explanation as string);
      for (const o of q.options!)
        if (o.id !== q.correct) assert.ok(!score.optionUses[o.id].includes('nháp'));
    }
  }
});

test('a round reads no name aliases', async () => {
  const h = setup(deck(3));
  await h.start();
  const { names } = h.selects.at(-1) as { names: { select: Record<string, boolean> } };
  assert.equal(names.select.aliases, false);
});
