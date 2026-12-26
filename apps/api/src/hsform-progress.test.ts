/** What an answer on a HS code leaves behind: its log, its review, the gauge and the reports. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Catalog } from './catalog';
import type { AuthSession } from './generated/prisma/client';
import { DAY, harness, staff, student, type Spec } from './learning-harness';
import { codeFingerprint } from './progress-fingerprint';
import { ProgressService, speciesSeen } from './progress.service';

const T0 = Date.parse('2026-12-26T03:00:00.000Z');
const LATER = T0 + 30 * DAY;
const WHOLE = 'Nguyên con đông lạnh';
const FILLET = 'Phi lê đông lạnh';
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;

type Row = { form: string; hs6: string; source: string };
const forms = (list: Record<string, string>) => ({
  hsForms: Object.entries(list).map(([form, hs6]): Row => ({ form, hs6, source: `HS ${hs6}` })),
});
/** Species S0, S1…: whole fish 0303.1n, fillet 0304.1n. */
const deck = (n: number, over: (i: number) => Partial<Spec> = () => ({})): Spec[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `S${i}`,
    vi: `Loài S${i}`,
    data: forms({ [WHOLE]: `0303.${10 + i}`, [FILLET]: `0304.${10 + i}` }),
    ...over(i),
  }));
const code = (id: string, hs6: string) => ({ targetId: `item-${id}/hs/${hs6}`, skill: 'hs' });
const name = (id: string) => ({ targetId: `item-${id}`, skill: 'name:en' });

/** The real progress service over the in-memory Db that Learning writes to. */
function setup(specs: Spec[]) {
  const h = harness(specs);
  h.learning.now = () => T0;
  const svc = new ProgressService(h.db, new Catalog(h.db));
  Object.assign(h.service, {
    dueForReview: (actor: AuthSession, limit: number) => svc.dueForReview(actor, limit, LATER),
    afterSubmit: svc.afterSubmit.bind(svc),
    summaryRows: svc.summaryRows.bind(svc),
  });
  const start = (
    mode: string,
    { actor = student, targets }: { actor?: AuthSession; targets?: (typeof h)['due'] } = {},
  ) => h.learning.start(actor, mode, 'en', undefined, undefined, targets);
  let keys = 0;
  const submit = (id: string, i: number, answer: Record<string, unknown>, actor = student) =>
    h.learning.submit(actor, id, `${id}-q${i}`, `answer-key-${++keys}`, answer) as Promise<
      Record<string, unknown>
    >;
  /** Answers every question of a round right. */
  const play = async (mode: string) => {
    const { id } = await start(mode);
    for (const [i, q] of h.last().qs.entries()) await submit(id, i, { optionId: q.correct });
    return id;
  };
  /** A progress row as an answer stores it, due and past the first interval. */
  const learned = async (target: { targetId: string; skill: string }, stage = 1) => {
    const { versionOf } = await svc.active(student);
    h.progress.push({
      userId: 'u1',
      ...target,
      stage,
      dueAt: new Date(T0),
      lastAttemptAt: new Date(T0),
      lastSessionId: 'old',
      contentVersion: versionOf(target.targetId) ?? 'none',
      selfRated: false,
    });
  };
  const rowsOf = (id: string) =>
    (h.rows.find((r) => r.id === `rev-${id}`)!.data as unknown as { hsForms: Row[] }).hsForms;
  /** Another release: the same species with other rows. */
  const replaceRows = (id: string, list: Record<string, string>) =>
    Object.assign(
      h.rows.find((r) => r.id === `rev-${id}`)!,
      { data: forms(list) },
    );
  const gauge = async () => {
    const hs = (await svc.home(student, LATER)).skills.find((s) => s.key === 'hs')!;
    return [hs.done, hs.total];
  };
  const asked = () => h.last().qs.map((q) => [q.type, q.targetId]);
  return { ...h, svc, start, submit, play, learned, rowsOf, replaceRows, gauge, asked };
}

test('an answer writes one log row of the code target, which is then scheduled', async () => {
  const h = setup(deck(6));
  const { id } = await h.start('hsform');
  const q = h.last().qs[0];
  const score = await h.submit(id, 0, { optionId: q.correct });
  assert.equal(h.logs.length, 1);
  const log = h.logs[0] as unknown as Record<string, unknown>;
  assert.deepEqual([log.targetId, log.skill, log.mode], [q.targetId, 'hs', 'hsform']);
  assert.equal(log.label, q.targetName);
  assert.match(log.contentVersion as string, /^[0-9a-f]{64}$/);
  // What the answer stored is what the release says now, else the row would never come up.
  const { rows, versionOf } = await h.svc.active(student);
  assert.equal(versionOf(q.targetId), log.contentVersion);
  assert.deepEqual(
    rows.map((r) => [r.targetId, r.skill]),
    [[q.targetId, 'hs']],
  );
  assert.deepEqual(
    (score.progress as { targetId: string }[]).map((p) => p.targetId),
    [q.targetId],
  );
});

test('the version follows the code, its forms and the scientific name, not other codes', async () => {
  const h = setup(deck(6));
  const target = code('S0', '0303.10').targetId;
  const version = async () => (await h.svc.active(student)).versionOf(target);
  const before = await version();
  assert.ok(before);
  h.replaceRows('S0', { [WHOLE]: '0303.10', [FILLET]: '0304.99' });
  assert.equal(await version(), before);
  h.replaceRows('S0', { [WHOLE]: '0303.10', Tươi: '0303.10' });
  assert.notEqual(await version(), before);
  h.replaceRows('S0', { [WHOLE]: '0303.98' });
  assert.equal(await version(), undefined);
});

test('a due code comes back in a review as a code question on that species and code', async () => {
  const h = setup(deck(6, (i) => ({ image: i === 2 })));
  for (const t of [code('S2', '0304.12'), name('S1'), code('S2', '0303.12')]) await h.learned(t);
  const s = await h.start('review');
  assert.deepEqual(h.asked(), [
    ['code', 'item-S2/hs/0304.12'],
    ['flashcard', 'item-S1'],
    ['code', 'item-S2/hs/0303.12'],
  ]);
  const [q] = h.last().qs;
  assert.equal(q.skill, 'hs');
  assert.equal(q.options!.find((o) => o.id === q.correct)!.label, '0304.12');
  assert.ok(!('quick' in s.questions[0]) && !('setup' in s.questions[0]));
  assert.equal(s.questions[0].goods!.form, FILLET);
  const score = await h.submit(s.id, 0, { optionId: q.correct });
  assert.equal(score.correct, true);
  assert.ok(!('points' in score));
  const row = h.logs[0] as unknown as Record<string, unknown>;
  assert.deepEqual([row.mode, row.isReview, row.skill], ['review', true, 'hs']);
});

test('hidden identification photos: a due code has none for a learner, a photo question has', async () => {
  const old = process.env.HIDE_IDENTIFICATION_MEDIA;
  try {
    for (const [flag, shown] of [
      ['on', false],
      ['off', true],
    ] as const) {
      process.env.HIDE_IDENTIFICATION_MEDIA = flag;
      const h = setup(deck(6, () => ({ image: true })));
      await h.learned(code('S2', '0304.12'));
      await h.learned({ targetId: 'item-S1', skill: 'image' });
      const s = await h.start('review');
      const { qs } = h.last();
      assert.deepEqual(qs.map((q) => q.type).sort(), ['code', 'image']);
      for (const [i, q] of qs.entries()) {
        const has = q.type === 'image' || shown;
        assert.deepEqual([!!q.assetId, !!s.questions[i].image], [has, has], `${flag} ${q.type}`);
        if (q.type !== 'code') continue;
        const score = await h.submit(s.id, i, { optionId: q.correct });
        assert.equal('photoSource' in score, shown, flag);
      }
      const editor = { ...staff, role: 'editor' } as AuthSession;
      const own = await h.start('review', { actor: editor, targets: [code('S2', '0304.12')] });
      assert.ok(own.questions[0].image, flag);
    }
  } finally {
    if (old === undefined) delete process.env.HIDE_IDENTIFICATION_MEDIA;
    else process.env.HIDE_IDENTIFICATION_MEDIA = old;
  }
});

test('further codes of one species come after everything else in a review', async () => {
  const h = setup(deck(6));
  const targets = [
    code('S2', '0304.12'),
    code('S2', '0303.12'),
    code('S1', '0303.11'),
    name('S1'),
    code('S1', '0304.11'),
    name('S2'),
  ];
  for (const t of targets) await h.learned(t);
  const expected = [0, 2, 3, 5, 1, 4].map((i) => targets[i].targetId);
  const ids = () => h.last().qs.map((q) => q.targetId);
  await h.start('review');
  assert.deepEqual(ids(), expected);
  await h.start('review', { actor: trial, targets });
  assert.deepEqual(ids(), expected);
  // The limit still takes the first due targets, whatever their place in the session.
  await h.learning.start(
    student,
    'review',
    'en',
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    3,
  );
  assert.deepEqual(
    ids(),
    [0, 2, 1].map((i) => targets[i].targetId),
  );
});

test('codes of two items of one species are kept apart too', async () => {
  const twin: Spec = { ...deck(1)[0], id: 'T', scientific: 'GenusS0 species' };
  const h = setup([...deck(3), twin]);
  for (const t of [code('S0', '0303.10'), code('T', '0304.10'), name('S1')]) await h.learned(t);
  await h.start('review');
  assert.deepEqual(
    h.last().qs.map((q) => q.targetId),
    ['item-S0/hs/0303.10', 'item-S1', 'item-T/hs/0304.10'],
  );
});

test('trial learners and staff who pick their targets get code questions', async () => {
  for (const actor of [trial, staff]) {
    const h = setup(deck(6));
    await h.start('review', { actor, targets: [code('S3', '0303.13'), name('S0')] });
    assert.deepEqual(h.asked(), [
      ['code', 'item-S3/hs/0303.13'],
      ['flashcard', 'item-S0'],
    ]);
    for (const gone of [code('S3', '0303.99'), code('S9', '0303.13')])
      await assert.rejects(() => h.start('review', { actor, targets: [gone] }), {
        status: 400,
        message: 'Mục ôn không còn đủ dữ liệu trong bộ hiện hành.',
      });
  }
});

test('a corrected or withdrawn code leaves the review, and the rest still opens', async () => {
  const h = setup(deck(6));
  for (const t of [code('S0', '0303.10'), code('S1', '0303.11'), name('S2')]) await h.learned(t);
  h.replaceRows('S0', { [WHOLE]: '0303.77', [FILLET]: '0304.10' });
  await h.start('review');
  assert.deepEqual(h.asked(), [
    ['code', 'item-S1/hs/0303.11'],
    ['flashcard', 'item-S2'],
  ]);
  // A release from before the codes.
  for (const r of h.rows) r.data = { identification: 'x' };
  await h.start('review');
  assert.deepEqual(h.asked(), [['flashcard', 'item-S2']]);
  const { due, scheduled } = await h.svc.review(student, LATER);
  assert.deepEqual([due.map((e) => e.targetId), scheduled], [['item-S2'], []]);
  assert.deepEqual(await h.gauge(), [0, 0]);
  assert.equal((await h.svc.home(student, LATER)).due, 1);
  await h.svc.progress(student, LATER);
});

test('a target the schedule still holds but nothing can ask is skipped', async () => {
  const h = setup(deck(6));
  const targets = [code('S0', '0303.99'), name('S2')];
  Object.assign(h.service, { dueForReview: async () => targets });
  await h.start('review');
  assert.deepEqual(h.asked(), [['flashcard', 'item-S2']]);
});

test('a code no round could ask is not active: draft, in doubt, too few codes', async () => {
  const target = code('S0', '0303.10');
  const insider = { ...student, internal: true } as AuthSession;
  const open = async (h: ReturnType<typeof setup>) =>
    !!(await h.svc.active(insider)).versionOf(target.targetId);
  const draft = setup(deck(6, (i) => ({ status: i ? 'approved' : 'draft' })));
  assert.equal(await open(draft), false);
  assert.deepEqual(await draft.gauge(), [0, 10]);
  draft.release.internal = true;
  assert.equal(await open(draft), true);
  const doubt = setup([
    ...deck(6),
    { id: 'T', vi: 'T', scientific: 'GenusS0 species', data: forms({ [WHOLE]: '0303.66' }) },
  ]);
  assert.equal(await open(doubt), false);
  assert.deepEqual(await doubt.gauge(), [0, 11]);
  const few = setup(deck(1));
  assert.equal(await open(few), false);
  assert.deepEqual(await few.gauge(), [0, 0]);
  const unnamed = setup(deck(6, (i) => (i ? {} : { ja: '' })));
  assert.equal(await open(unnamed), false);
});

test('HS cases are reviewed as before', async () => {
  const h = setup(deck(6));
  h.cases.push(...[0, 1, 2].map((i) => ({ revisionId: `rev-S${i}`, status: 'approved' })));
  await h.learned({ targetId: 'case-1', skill: 'hs' });
  await h.start('review');
  assert.deepEqual(h.asked(), [['hs', 'case-1']]);
});

test('the gauge counts cases and codes, and never more done than there are', async () => {
  const h = setup(deck(3));
  h.cases.push(...[0, 1, 2].map((i) => ({ revisionId: `rev-S${i}`, status: 'approved' })));
  assert.deepEqual(await h.gauge(), [0, 9]);
  await h.learned(code('S0', '0303.10'));
  await h.learned(code('S1', '0303.11'), 0);
  await h.learned({ targetId: 'case-0', skill: 'hs' });
  assert.deepEqual(await h.gauge(), [2, 9]);
});

test('two items of one species are two targets each, both open to a round and a review', async () => {
  const twin: Spec = { ...deck(1)[0], id: 'T', scientific: 'GenusS0 species' };
  const h = setup([...deck(3), twin]);
  assert.deepEqual(await h.gauge(), [0, 8]);
  for (const id of ['S0', 'T'])
    for (const hs6 of ['0303.10', '0304.10']) await h.learned(code(id, hs6));
  assert.deepEqual(await h.gauge(), [4, 8]);
  await h.start('review');
  assert.equal(h.last().qs.length, 4);
});

test('the review list names the species and keeps the code to the target', async () => {
  const h = setup(deck(6));
  await h.learned(code('S0', '0303.10'));
  const { due } = await h.svc.review(student, LATER);
  assert.equal(due.length, 1);
  const { targetId, ...rest } = due[0];
  assert.equal(targetId, 'item-S0/hs/0303.10');
  assert.deepEqual([rest.itemId, rest.label, rest.skill], ['item-S0', 'Loài S0 · mã HS', 'hs']);
  assert.ok(!JSON.stringify(rest).includes('0303.10'));
  // A manager is not the one asked, and two codes of a species must be told apart.
  const manager = { ...student, role: 'manager', userId: 'm1' } as AuthSession;
  const seen = await h.svc.review(manager, LATER, 'u1');
  assert.equal(seen.due[0].label, 'Loài S0 · 0303.10');
});

test('codes do not count as species learned, nor as HS cases of the day', async () => {
  const h = setup(deck(6));
  await h.play('hsform');
  const log = h.logs.map((r) => ({ ...r, at: r.at.toISOString() }));
  assert.equal(log.length, 10);
  assert.equal(speciesSeen(log as never).species, 0);
  const { mastery, sessions } = await h.svc.progress(student, T0);
  assert.equal(mastery.unlearned, 6);
  assert.deepEqual(
    sessions.map((s) => s.mode),
    ['hsform'],
  );
  h.marks.push({
    userId: 'u1',
    day: '2026-12-26',
    code: 'hs3',
    doneAt: null,
    sessionId: null,
    points: 0,
  });
  const { quests } = await h.svc.daily(student, undefined, T0);
  assert.deepEqual(quests.find((q) => q.code === 'hs3')!.done, 0);
});

test('the summary tells when a code comes back', async () => {
  const h = setup(deck(6));
  const id = await h.play('hsform');
  const { entries } = await h.learning.summary(student, id);
  for (const [i, e] of entries.entries()) {
    assert.equal(e.label, h.last().qs[i].targetName);
    assert.equal(typeof e.nextReviewInDays, 'number');
  }
});

test('codeFingerprint: order, case and outer spaces of the forms do not matter', () => {
  const base = codeFingerprint('Gadus morhua', '0303.63', [WHOLE, 'Cắt khúc']);
  assert.match(base, /^[0-9a-f]{64}$/);
  assert.equal(codeFingerprint(' gadus morhua ', '0303.63', ['CẮT KHÚC ', WHOLE]), base);
  assert.notEqual(codeFingerprint('Gadus morhua', '0303.64', [WHOLE, 'Cắt khúc']), base);
  assert.notEqual(codeFingerprint('Gadus morhua', '0303.63', [WHOLE]), base);
  assert.notEqual(codeFingerprint('Gadus chalcogrammus', '0303.63', [WHOLE, 'Cắt khúc']), base);
});

test('the codes of 1,000 species are worked out once, and quickly', async () => {
  const h = setup(
    deck(1000, (i) => ({
      data: forms(
        Object.fromEntries(
          [0, 1, 2, 3].map((f) => [`Dạng ${f}`, `030${f}.${String(i % 90).padStart(2, '0')}`]),
        ),
      ),
    })),
  );
  const took = (run: () => unknown) => {
    const at = performance.now();
    run();
    return performance.now() - at;
  };
  const { versionOf } = await h.svc.active(student);
  const target = 'item-S5/hs/0301.05';
  const first = took(() => assert.ok(versionOf(target)));
  assert.ok(first < 200, `${first} ms`);
  const next = took(() => assert.ok(versionOf(target)));
  assert.ok(next < 50, `${next} ms`);
});
