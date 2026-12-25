/** What the overview says can be played is what a start opens. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'reflect-metadata';
import { practiceOf, type Scope } from './availability';
import { Catalog } from './catalog';
import { CatalogController } from './controllers';
import type { AuthSession } from './generated/prisma/client';
import { GROUPS, type Group } from './groups';
import { harness, student, type Spec } from './learning-harness';
import { buildLookalikeIndex } from './lookalike';
import { ProgressService } from './progress.service';
import type { Ask, Lang } from './quiz';
import type { ActorRequest } from './security';
import { shuffled } from './shuffle';

const LANGS: Lang[] = ['en', 'ja', 'scientific'];
const ASKS: Ask[] = ['mix', 'photo', 'name'];
const trial = { ...student, id: 'trial', role: 'learner', userId: null } as unknown as AuthSession;

function setup(specs: Spec[]) {
  const h = harness(specs);
  const catalog = new Catalog(h.db);
  const overview = (actor = student) =>
    new CatalogController(catalog).overview({ actor } as unknown as ActorRequest);
  const practice = async (actor = student) => (await overview(actor)).practice as Scope[];
  interface Over {
    group?: Group | null;
    ask?: Ask;
    kind?: Lang;
    actor?: AuthSession;
  }
  /** A start as the web makes it for a scope. */
  const start = (mode: string, { group, ask, kind, actor }: Over = {}) =>
    h.learning.start(
      actor ?? student,
      mode,
      kind ?? 'en',
      undefined,
      undefined,
      undefined,
      false,
      undefined,
      8,
      false,
      undefined,
      mode === 'match',
      mode === 'flashcard' ? 3 : undefined,
      { ...(ask ? { ask } : {}), ...(group ? { group } : {}) },
    );
  return { ...h, catalog, overview, practice, start };
}
/** A species with two product forms and codes of its own. */
const codes = (i: number) => ({
  hsForms: ['Tươi', 'Đông lạnh'].map((form, n) => ({
    form,
    hs6: `0307.${10 + 2 * i + n}`,
    source: 'HS 2022',
  })),
});
const deck = (size: number, over: (i: number) => Partial<Spec> = () => ({})): Spec[] =>
  Array.from({ length: size }, (_, i) => ({
    id: `S${i}`,
    vi: `Loài S${i}`,
    family: 'Fam',
    image: true,
    audio: true,
    ...over(i),
  }));

test('the deck, then its groups in order; a group without species is not listed', async () => {
  const h = setup([
    ...deck(4, (i) => ({ group: 'mollusc', data: codes(i) })),
    ...deck(9, (i) => ({ id: `F${i}`, vi: `Cá ${i}`, group: 'fish', image: i < 2, audio: false })),
    ...deck(1, () => ({ id: 'N', vi: 'Không nhóm', audio: false })),
  ]);
  h.cases.push(
    ...['S0', 'F1', 'S1', 'F2', 'F3'].map((id) => ({
      revisionId: `rev-${id}`,
      status: 'approved',
    })),
  );
  h.cases.push({ revisionId: 'rev-S3', status: 'draft' });
  const device = (count: number) => ({ count, voice: 'device' });
  assert.deepEqual(await h.practice(), [
    {
      group: null,
      species: 14,
      flashcard: 9,
      match: 5,
      quiz: { mix: 10, photo: 7, name: 10, mixPhotos: 5 },
      lookalike: 7,
      hs: 3,
      codes: 8,
      listening: {
        en: { count: 4, voice: 'recording' },
        ja: device(10),
        scientific: device(10),
      },
    },
    {
      group: 'fish',
      species: 9,
      flashcard: 9,
      match: 5,
      quiz: { mix: 9, photo: 0, name: 9, mixPhotos: 2 },
      lookalike: 0,
      hs: 3,
      codes: 0,
      listening: { en: device(9), ja: device(9), scientific: device(9) },
    },
    {
      group: 'mollusc',
      species: 4,
      flashcard: 9,
      match: 4,
      quiz: { mix: 4, photo: 4, name: 4, mixPhotos: 2 },
      lookalike: 4,
      hs: 0,
      codes: 8,
      listening: { en: { count: 4, voice: 'recording' }, ja: device(4), scientific: device(4) },
    },
  ]);
});

test('an empty deck and a group of two', async () => {
  const none = { mix: 0, photo: 0, name: 0, mixPhotos: 0 };
  const [empty, ...rest] = await setup([]).practice();
  assert.deepEqual([empty.species, empty.flashcard, empty.match, empty.hs], [0, 0, 0, 0]);
  assert.deepEqual([empty.quiz, rest], [none, []]);
  const [, two] = await setup(
    deck(9, (i) => ({ group: i < 2 ? 'crustacean' : undefined })),
  ).practice();
  assert.deepEqual([two.group, two.species, two.flashcard], ['crustacean', 2, 6]);
  assert.deepEqual([two.quiz, two.match, two.lookalike], [none, 0, 0]);
  assert.equal(two.listening.en.count, 0);
});

test('revoking photos closes the photo rounds without a new release', async () => {
  const h = setup(deck(6, (i) => ({ image: i < 3 })));
  const [before] = await h.practice();
  assert.deepEqual([before.quiz.photo, before.lookalike], [3, 3]);
  h.rows[0].media.find((m) => m.asset.role === 'identification')!.asset.revokedAt = new Date();
  const [after] = await h.practice();
  assert.deepEqual([after.quiz.photo, after.lookalike, after.quiz.mix], [0, 0, 6]);
  await assert.rejects(() => h.start('quiz', { ask: 'photo' }), { status: 400 });
});

test('photos of one file but different originals count the same in any database order', async () => {
  const mine = (i: number) => [
    { hash: 'same', original: 'shared' },
    { hash: 'same', original: `own${i}` },
  ];
  const own = setup(deck(3, (i) => ({ photos: mine(i).reverse() })));
  const shared = setup(deck(3, (i) => ({ photos: mine(i) })));
  for (const [h, count] of [
    [own, 3],
    [shared, 0],
  ] as const)
    for (let turn = 0; turn < 2; turn++) {
      const [scope] = await h.practice();
      assert.deepEqual([scope.quiz.photo, scope.lookalike], [count, count]);
      for (const r of h.rows) r.media.reverse();
    }
});

test('only this endpoint counts: the fields stay, trial learners see the same, /me/home does not', async () => {
  const h = setup(deck(12, (i) => ({ group: GROUPS[i % 4] })));
  h.cases.push(
    ...[0, 1, 2, 3].map((i) => ({ revisionId: `rev-S${i}`, status: i ? 'approved' : 'draft' })),
  );
  const { practice, ...rest } = await h.overview();
  assert.deepEqual(rest, await h.catalog.overview(student));
  assert.equal(rest.hsCases, 3);
  assert.deepEqual((await h.overview(trial)).practice, practice);
  h.catalog.practiceOverview = async () => assert.fail('counted outside the endpoint');
  await new ProgressService(h.db, h.catalog).home(student);
});

test('every count opens and every 0 is refused, over random decks, scopes, modes and styles', async () => {
  let state = 0;
  /** mulberry32: a failing deck is rebuilt from its seed. */
  const pick = (n: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
  const seen = { open: 0, refused: 0, groups: 0, recording: 0, codes: 0 };
  const run = async (seed: number) => {
    state = seed;
    const words = 2 + pick(40);
    const photos = pick(4);
    const families = 1 + pick(8);
    const coded = 1 + pick(4);
    const kinds = 1 + pick(20);
    const word = (prefix: string, own: string) =>
      // The database takes a label of spaces for a name.
      pick(15) === 0 ? ' ' : pick(3) ? `${prefix}${own}` : `${prefix}${pick(words)}`;
    const specs = deck(pick(31), (i) => ({
      vi: word('v', `own${i}`),
      en: word('e', `own${i}`),
      ja: word('j', `own${i}`),
      scientific: word('s', `own${i}`),
      aliases: pick(4) ? [] : [`v${pick(words)}`, `e${pick(words)}`],
      family: `f${pick(families)}`,
      confusableWith: pick(5) ? undefined : [`S${pick(31)}`],
      group: [...GROUPS, undefined, 'birds'][pick(6)],
      photos:
        pick(4) < photos
          ? Array.from({ length: 1 + pick(3) }, () => ({
              hash: pick(3) ? undefined : `p${pick(4)}`,
              original: pick(3) ? undefined : `o${pick(4)}`,
              status: pick(5) ? 'approved' : 'draft',
              ai: pick(8) === 0,
              revoked: pick(8) === 0,
            }))
          : [],
      data: {
        ...(pick(4) ? {} : { enAliases: [`e${pick(words)}`] }),
        ...(pick(4) ? {} : { jaTrade: `j${pick(words)}` }),
        hsForms: Array.from({ length: pick(coded) }, () => ({
          form: `d${pick(4)}`,
          hs6: pick(9) ? `0304.${10 + pick(kinds)}` : 'hỏng',
          source: 'HS 2022',
        })),
      },
      status: pick(4) ? 'approved' : 'draft',
      audio: LANGS.filter(() => pick(2) === 0),
      sound: pick(3) ? undefined : `a${pick(3)}`,
    }));
    const h = setup(specs);
    h.release.internal = pick(4) === 0;
    const actor = { ...(pick(2) ? student : trial), internal: true } as AuthSession;
    for (let i = pick(8); specs.length && i > 0; i--)
      h.cases.push({
        revisionId: `rev-S${pick(specs.length)}`,
        status: pick(5) ? 'approved' : 'draft',
        tariffId: pick(2) ? `t${pick(3)}` : undefined,
        data: {
          kind: ['code', 'code', 'insufficient'][pick(3)],
          // An empty list of steps is a broken one, and a start refuses the round.
          ...(pick(12) ? {} : { guideSteps: [] }),
        },
      });
    const scopes = await h.practice(actor);
    const inDeck = GROUPS.filter((g) => specs.some((s) => s.group === g));
    assert.deepEqual(
      scopes.map((s) => s.group),
      [null, ...inDeck],
    );
    seen.groups += inDeck.length;
    for (const scope of scopes) {
      const { group } = scope;
      const agrees = async (count: number, mode: string, over: { ask?: Ask; kind?: Lang } = {}) => {
        // The database gives the media of a species in any order.
        for (const r of h.rows) r.media = shuffled(r.media);
        const open = () => h.start(mode, { ...over, group, actor });
        const about = `${group} ${mode} ${JSON.stringify(over)} says ${count}`;
        if (!count) {
          seen.refused++;
          await assert.rejects(open, { status: 400 }, about);
          return [];
        }
        seen.open++;
        const { questions } = await open().catch((e: unknown) => {
          throw new Error(about, { cause: e });
        });
        if (mode === 'match') {
          assert.equal(questions.length, 3, about);
          for (const q of questions) assert.ok(q.left!.length >= count, about);
        } else assert.ok(questions.length >= count, `${about}, got ${questions.length}`);
        // The options of an HS case are its own.
        if (mode !== 'hs')
          for (const q of questions) assert.ok(!q.options || q.options.length >= 3, about);
        return questions;
      };
      assert.equal(
        scope.species,
        group ? specs.filter((s) => s.group === group).length : specs.length,
      );
      await agrees(scope.flashcard, 'flashcard');
      await agrees(scope.match, 'match');
      await agrees(scope.lookalike, 'lookalike');
      await agrees(scope.hs, 'hs');
      if ((await agrees(scope.codes, 'hsform')).length) seen.codes++;
      for (const ask of ASKS) await agrees(scope.quiz[ask], 'quiz', { ask });
      for (const kind of LANGS) {
        const { count, voice } = scope.listening[kind];
        for (const q of await agrees(count, 'listening', { kind }))
          assert.equal(q.voice ? 'device' : 'recording', voice);
        if (count && voice === 'recording') seen.recording++;
      }
    }
  };
  const base = Number(process.env.DECK_SEED ?? 1);
  for (let seed = base; seed < base + 100; seed++)
    try {
      await run(seed);
    } catch (e) {
      // The rounds' own shuffles are not seeded, so a seed may need a few runs.
      throw new Error(`Deck seed ${seed}: repeat with DECK_SEED=${seed}`, { cause: e });
    }
  assert.ok(
    Math.min(seen.open, seen.refused, seen.groups, seen.recording, seen.codes) > 50,
    JSON.stringify(seen),
  );
});

test('1000 species are counted quickly, also when their names hardly differ', () => {
  const decks: Record<string, (i: number) => Partial<Spec>> = {
    ordinary: (i) => ({ family: `f${i % 60}` }),
    'one family': () => ({}),
    'two Vietnamese names': (i) => ({ vi: `v${i % 2}` }),
    'two names in every language': (i) => ({
      vi: `v${i % 2}`,
      en: `e${i % 2}`,
      ja: `j${i % 2}`,
      scientific: `s${i % 2}`,
    }),
    'one name, one photo, one sound': () => ({
      vi: 'x',
      en: 'x',
      ja: 'x',
      scientific: 'x',
      photos: [{ hash: 'p' }],
      sound: 'a',
    }),
    'one alias on all': () => ({ aliases: ['chung'] }),
    'one photo': () => ({ photos: [{ hash: 'p' }] }),
  };
  for (const [title, make] of Object.entries(decks)) {
    const rows = deck(1000, (i) => ({
      group: GROUPS[i % 4],
      audio: LANGS,
      data: codes(i % 40),
      ...make(i),
    }));
    const loaded = harness(rows).rows.map((r) => ({ ...r, externalId: r.item.externalId }));
    const start = performance.now();
    const scopes = practiceOf(loaded, [], false, buildLookalikeIndex(loaded));
    const ms = performance.now() - start;
    assert.equal(scopes.length, 5);
    console.log(`practiceOf, 1000 species, ${title}: ${ms.toFixed(0)} ms`);
    // The target is 300 ms; generous for slow CI.
    assert.ok(ms < 1500, `${title}: ${ms} ms`);
  }
});
