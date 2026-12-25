import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clash,
  planQuiz,
  reshuffled,
  quizCount,
  type Ask,
  type Lang,
  type QuizPick,
  type QuizRow,
} from './quiz';
import { shuffled } from './shuffle';

const LANGS: Lang[] = ['en', 'ja', 'scientific'];
let seq = 0;
interface Given {
  vi?: string;
  en?: string;
  ja?: string;
  scientific?: string;
  aliases?: string[];
  data?: Record<string, unknown>;
  /** Hash of the original photo. */
  photo?: string;
}
function sp(given: Given = {}) {
  const n = ++seq;
  const label = { vi: `Loài ${n}`, en: `Species ${n}`, ja: `魚${n}`, scientific: `Genus sp${n}` };
  return {
    id: `r${String(n).padStart(6, '0')}`,
    itemId: `i${n}`,
    data: (given.data ?? {}) as unknown,
    names: (['vi', ...LANGS] as const).map((kind) => ({
      kind: kind as string,
      label: given[kind] ?? label[kind],
      aliases: kind === 'vi' ? (given.aliases ?? []) : [],
    })),
    media: given.photo
      ? [
          {
            asset: {
              id: `a-${n}`,
              role: 'identification',
              status: 'approved',
              hash: given.photo,
              metadata: {} as unknown,
            },
          },
        ]
      : [],
  };
}
type Row = ReturnType<typeof sp>;
type Pick = QuizPick<Row, Row['media'][number]['asset']>;
const deck = (size: number, photos = 0, group?: string) =>
  Array.from({ length: size }, (_, i) =>
    sp({ photo: i < photos ? `h${seq}` : undefined, data: { taxonomicGroup: group } }),
  );
const plan = (
  candidates: Row[],
  over: Partial<{ pool: Row[]; ask: Ask; max: number; order: 'random' | 'fixed' }> = {},
): Pick[] =>
  planQuiz({
    candidates,
    pool: candidates,
    ask: 'mix',
    internal: false,
    max: 10,
    order: 'random',
    ...over,
  });
const name = (r: QuizRow, kind: string) => r.names.find((n) => n.kind === kind)!.label;
const lang = ({ form }: Pick) => (form.ask === 'name' ? form.from : form.answer);
const photos = (round: Pick[]) => round.filter((p) => p.form.ask === 'photo');
const times = (n: number, run: () => void) => {
  for (let i = 0; i < n; i++) run();
};

/** What every round must respect, whatever the deck. */
function check(round: Pick[]) {
  assert.equal(new Set(round.map((p) => p.target.id)).size, round.length, 'a species once');
  const seenPhotos = photos(round).map((p) => p.asset!.hash);
  assert.equal(new Set(seenPhotos).size, seenPhotos.length, 'an original photo once');
  for (const { target, asset, form, options } of round) {
    assert.ok(options.length === 3 || options.length === 4);
    assert.equal(options.filter((o) => o.id === target.id).length, 1);
    assert.equal(!!asset, form.ask === 'photo');
    if (asset) assert.ok(target.media.some((m) => m.asset === asset));
    if (form.ask === 'name') assert.notEqual(name(target, form.from), name(target, 'vi'));
    // A photo stands for the Vietnamese names of its species.
    const told = form.ask === 'name' ? [form.from, form.answer] : ['vi' as const, form.answer];
    for (const o of options) {
      if (o !== target) assert.ok(!clash(target, o, told), 'one right option');
      for (const p of options) {
        if (p === o) continue;
        assert.ok(!clash(o, p, [form.answer]), 'options differ');
        assert.ok(!clash(o, p, ['scientific']), 'one species, one option');
      }
    }
  }
}

test('clash: labels and aliases of the given languages', () => {
  const a = sp({ vi: 'Cá hồi', aliases: ['Cá hồi hồng'], en: 'Pink salmon' });
  assert.ok(clash(a, sp({ vi: 'Cá hồi' }), ['vi']), 'label = label');
  assert.ok(clash(a, sp({ vi: 'Cá hồi hồng' }), ['vi']), 'alias = label');
  assert.ok(clash(sp({ vi: 'Cá hồi hồng' }), a, ['vi']), 'label = alias');
  assert.ok(clash(a, sp({ aliases: ['Cá hồi hồng'] }), ['vi']), 'alias = alias');
  assert.ok(clash(a, sp({ data: { enAliases: ['pink salmon'] } }), ['en']));
  assert.ok(!clash(a, sp(), ['vi', ...LANGS]));
});

test('clash: width, case, spaces and Unicode form do not matter', () => {
  const a = sp({ vi: 'Cá hồi', en: 'Pink Salmon', ja: 'カラフトマス' });
  assert.ok(clash(a, sp({ vi: ' CÁ HỒI '.normalize('NFD') }), ['vi']));
  assert.ok(clash(a, sp({ en: 'PINK salmon' }), ['en']));
  assert.ok(clash(a, sp({ ja: 'カラフトマス' }), ['ja']));
});

test('clash: Japanese kanji and trade names', () => {
  const a = sp({ ja: 'ウシエビ', data: { jaKanji: '牛海老', jaTrade: 'ブラックタイガー' } });
  assert.ok(clash(a, sp({ ja: '牛海老' }), ['ja']));
  assert.ok(clash(a, sp({ data: { jaTrade: 'ブラックタイガー' } }), ['ja']));
  assert.ok(!clash(a, sp({ data: { jaTrade: 'ブラックタイガー' } }), ['en']));
});

test('clash: other languages and empty or broken fields are ignored', () => {
  const a = sp({ en: 'Salmon', aliases: [''], data: { enAliases: ['', 3], jaKanji: null } });
  assert.ok(!clash(a, sp({ en: 'Salmon' }), ['vi', 'ja']));
  assert.ok(!clash(a, sp({ aliases: [''], data: { enAliases: ['', 3], jaKanji: null } }), ['vi']));
  assert.ok(!clash(a, sp({ data: { enAliases: 'Salmon' } }), ['en']));
  assert.ok(!clash(a, sp({ data: { enAliases: ['', 3], jaKanji: ' ' } }), ['en', 'ja']));
});

test('clash: a foreign name stored as a Vietnamese alias counts when both languages are given', () => {
  const a = sp({ vi: 'Tôm sú', aliases: ['ブラックタイガー'] });
  const b = sp({ ja: 'ブラックタイガー' });
  assert.ok(clash(a, b, ['ja', 'vi']));
  assert.ok(!clash(a, b, ['ja']));
});

test('21 species with 16 photos: 10 questions, 5 with a photo, alternating', () => {
  const rows = deck(21, 16);
  const asked = new Set<string>();
  times(100, () => {
    const round = plan(rows);
    check(round);
    assert.deepEqual(
      round.map((p) => p.form.ask),
      Array.from({ length: 10 }, (_, i) => (i % 2 ? 'name' : 'photo')),
    );
    assert.deepEqual(
      photos(round).map((p) => p.form.answer === 'vi'),
      [true, false, true, false, true],
    );
    const used = LANGS.map((l) => round.filter((p) => lang(p) === l).length);
    assert.ok(Math.max(...used) - Math.min(...used) <= 1, used.join());
    assert.ok(round.every((p) => p.options.length === 4));
    for (const p of round) if (p.form.ask === 'name' && p.target.media.length) asked.add('named');
  });
  assert.ok(asked.has('named'), 'a species with a photo is also asked by name');
});

test('no photo: 10 name questions with even languages', () => {
  const rows = deck(21);
  times(100, () => {
    const round = plan(rows);
    check(round);
    assert.equal(round.length, 10);
    assert.equal(photos(round).length, 0);
    const used = LANGS.map((l) => round.filter((p) => lang(p) === l).length);
    assert.deepEqual(used.sort(), [3, 3, 4]);
  });
});

test('one photo: exactly one photo question, answered in Vietnamese', () => {
  const rows = deck(21, 1);
  times(100, () => {
    const round = plan(rows);
    check(round);
    assert.equal(round.length, 10);
    assert.deepEqual(
      photos(round).map((p) => p.form.answer),
      ['vi'],
    );
  });
});

test('photo questions are at most half of a short round', () => {
  for (const [size, expected] of [
    [3, 1],
    [4, 2],
    [5, 2],
    [7, 3],
  ]) {
    const rows = deck(size, size);
    times(100, () => {
      const round = plan(rows);
      check(round);
      assert.equal(round.length, size);
      assert.equal(photos(round).length, expected);
    });
  }
});

test('4 species make 4 questions, 2 species none', () => {
  const four = deck(4);
  const two = deck(2, 2);
  times(100, () => {
    assert.equal(plan(four).length, 4);
    for (const ask of ['mix', 'photo', 'name'] as const) assert.equal(plan(two, { ask }).length, 0);
  });
  assert.equal(quizCount(four, four, 'mix', false), 4);
  assert.equal(quizCount(two, two, 'mix', false), 0);
});

test('a group too small for a round counts 0 even when outsiders fill the options', () => {
  const pair = deck(2);
  assert.equal(quizCount(pair, [...pair, ...deck(5)], 'mix', false), 0);
});

test('distractors come from the group first, then from outside', () => {
  const group = deck(3, 3, 'fish');
  const pool = [...deck(10, 0, 'mollusc'), ...group, ...deck(10)];
  const outsiders = new Set<string>();
  times(100, () => {
    const round = plan(group, { pool });
    check(round);
    assert.equal(round.length, 3);
    for (const p of round) {
      assert.equal(p.options.length, 4);
      for (const r of group) assert.ok(p.options.includes(r));
      outsiders.add(p.options.find((o) => !group.includes(o))!.id);
    }
  });
  assert.ok(outsiders.size > 10, 'outsiders are random');
});

test('a target without a group takes distractors from everywhere', () => {
  const rows = [...deck(4), ...deck(8, 0, 'fish')];
  const seen = new Set<string>();
  times(100, () => {
    for (const p of plan(rows.slice(0, 4), { pool: rows }))
      for (const o of p.options) seen.add(o.id);
  });
  assert.equal(seen.size, rows.length);
});

test('ask photo: only photo questions, Vietnamese and foreign in turn', () => {
  const rows = deck(12, 7);
  times(100, () => {
    const round = plan(rows, { ask: 'photo' });
    check(round);
    assert.deepEqual(
      round.map((p) => p.form.ask === 'photo' && p.form.answer === 'vi'),
      [true, false, true, false, true, false, true],
    );
  });
  assert.equal(quizCount(rows, rows, 'photo', false), 7);
  assert.equal(quizCount(deck(9, 2), deck(9), 'photo', false), 0);
});

test('ask name: only name questions, also for species with a photo', () => {
  const rows = deck(12, 12);
  times(100, () => {
    const round = plan(rows, { ask: 'name' });
    check(round);
    assert.equal(round.length, 10);
    assert.equal(photos(round).length, 0);
  });
});

test('only usable photos of distinct originals make photo questions', () => {
  const rows = deck(12);
  const photo = (over: object) => ({
    asset: {
      id: `a-${++seq}`,
      role: 'identification',
      status: 'approved',
      hash: `h${seq}`,
      metadata: {} as unknown,
      ...over,
    },
  });
  rows[0].media = [photo({ aiGenerated: true })];
  rows[1].media = [photo({ role: 'profile' })];
  rows[2].media = [photo({ revokedAt: new Date() })];
  rows[3].media = [photo({ status: 'draft' })];
  rows[4].media = [photo({ metadata: { originalImageId: 'same' } })];
  rows[5].media = [photo({ metadata: { originalImageId: 'same' } })];
  times(100, () => {
    const round = plan(rows);
    check(round);
    assert.equal(photos(round).length, 1);
    assert.ok([rows[4], rows[5]].includes(photos(round)[0].target));
  });
  assert.equal(quizCount(rows, rows, 'photo', true), 0);
  const internal = { candidates: rows, pool: rows, ask: 'photo' as const, internal: true };
  assert.equal(planQuiz({ ...internal, max: 10, order: 'fixed' }).length, 2);
});

test('species sharing a name or an alias never share a question', () => {
  const twins = [
    [sp({ vi: 'Mực', photo: 'x1' }), sp({ aliases: ['mực'], photo: 'x2' })],
    [sp({ en: 'Squid', photo: 'x3' }), sp({ data: { enAliases: ['SQUID'] }, photo: 'x4' })],
    [sp({ ja: 'イカ', photo: 'x5' }), sp({ data: { jaTrade: 'イカ' }, photo: 'x6' })],
  ];
  const rows = [...twins.flat(), ...deck(3, 3)];
  const kinds = ['vi', 'en', 'ja'];
  for (const ask of ['mix', 'photo', 'name'] as const)
    times(100, () => {
      const round = plan(rows, { ask });
      check(round);
      assert.equal(round.length, 9);
      for (const p of round)
        twins.forEach((pair, i) => {
          const both = pair.every((r) => p.options.includes(r));
          // Two wrong options may share a name in the asked language: neither is the answer.
          const about =
            p.form.answer === kinds[i] || (lang(p) === kinds[i] && pair.includes(p.target));
          assert.ok(!(both && about), `${kinds[i]} twins in ${JSON.stringify(p.form)}`);
        });
    });
});

test('a photo question with foreign answers never offers two species of one Vietnamese name', () => {
  // A foreign trade name is often stored with the Vietnamese aliases.
  const a = sp({ vi: 'Tôm sú', aliases: ['Black tiger'], photo: 'b1' });
  const b = sp({ vi: 'Tôm sú', photo: 'b2' });
  const c = sp({ en: 'Black tiger', photo: 'b3' });
  const rows = [a, b, c, ...deck(3, 3)];
  times(100, () => {
    for (const p of photos(plan(rows, { ask: 'photo' }))) {
      if (p.target === a || p.target === b)
        assert.ok(!(p.options.includes(a) && p.options.includes(b)));
      if (p.target === a && p.form.answer === 'en') assert.ok(!p.options.includes(c));
    }
  });
});

test('one species under two trade names never fills two options', () => {
  const twins = [
    sp({ scientific: 'Penaeus monodon', photo: 't1' }),
    sp({ scientific: 'PENAEUS monodon ', photo: 't2' }),
  ];
  const others = deck(3, 3);
  const rows = [...twins, ...others];
  for (const ask of ['mix', 'photo', 'name'] as const) {
    // Twins as targets, then only as wrong options.
    for (const candidates of [rows, others])
      times(100, () => {
        const round = plan(candidates, { pool: rows, ask });
        check(round);
        assert.equal(round.length, candidates.length);
        for (const p of round) assert.ok(!twins.every((t) => p.options.includes(t)));
      });
    assert.equal(plan(twins, { pool: [...twins, others[0]], ask }).length, 0);
  }
});

test('the search for two options that go together knows the scientific name', () => {
  // Taken first, the hub fits with nobody. `a` and `b` have the same Vietnamese names but are two
  // species: only `b` goes with `c`.
  const hub = sp({ vi: 'H', aliases: ['A', 'C'] });
  const a = sp({ vi: 'A', scientific: 'S c' });
  const b = sp({ vi: 'A', scientific: 'S b' });
  const c = sp({ vi: 'C', scientific: 'S c' });
  const target = sp();
  const pool = [hub, a, b, c, target];
  assert.equal(plan([target], { pool, order: 'fixed' }).length, 1);
  times(100, () => {
    const round = plan([target], { pool });
    check(round);
    assert.equal(round.length, 1);
  });
});

test('a name equal to the answer is not asked; another language takes its place', () => {
  const rows = Array.from({ length: 6 }, (_, i) => sp({ vi: `Basa ${i}`, en: `BASA ${i}` }));
  times(100, () => {
    const round = plan(rows);
    check(round);
    assert.equal(round.length, 6);
    assert.ok(round.every((p) => lang(p) !== 'en'));
  });
});

test('a species that can only be asked by photo gets a photo question', () => {
  const same = 'Surimi';
  const only = sp({ vi: same, en: same, ja: same, scientific: same, photo: 's1' });
  const rows = [...deck(3, 3), only];
  times(100, () => {
    const round = plan(rows);
    check(round);
    assert.equal(round.length, 4);
    assert.equal(round.find((p) => p.target === only)!.form.ask, 'photo');
  });
  assert.equal(quizCount(rows, rows, 'name', false), 3);
});

test('a species that clashes with many does not spoil the options of others', () => {
  // The hub clashes with every other distractor: options work only without it.
  const hub = sp({ aliases: ['A', 'B'] });
  const rows = [sp({ vi: 'T' }), hub, sp({ vi: 'A' }), sp({ vi: 'B' })];
  times(100, () => {
    const round = plan([rows[0]], { pool: rows });
    check(round);
    assert.equal(round.length, 1);
    assert.ok(!round[0].options.includes(hub));
  });
  assert.equal(plan([rows[0]], { pool: rows, order: 'fixed' }).length, 1);
});

test('blank names are neither asked nor offered', () => {
  const rows = [...deck(5, 5), sp({ en: ' ', photo: 'e1' }), sp({ vi: '', photo: 'e2' })];
  times(100, () => {
    for (const p of plan(rows)) {
      assert.ok(name(p.target, lang(p)).trim());
      assert.ok(p.options.every((o) => name(o, p.form.answer).trim()));
    }
  });
});

test('the options and the species are shuffled', () => {
  const rows = deck(12, 12);
  const places = new Set<number>();
  const firsts = new Set<string>();
  times(200, () => {
    const [p] = plan(rows);
    places.add(p.options.indexOf(p.target));
    firsts.add(p.target.id);
  });
  assert.equal(places.size, 4);
  assert.ok(firsts.size > 6);
});

test('fixed gives the same round whatever the order of the rows', () => {
  const rows = deck(15, 9, 'fish');
  const ids = (round: Pick[]) =>
    round.map((p) => [p.target.id, p.form, p.asset?.id, p.options.map((o) => o.id)]);
  const first = ids(plan(rows, { order: 'fixed' }));
  times(20, () =>
    assert.deepEqual(ids(plan(shuffled(rows), { pool: shuffled(rows), order: 'fixed' })), first),
  );
});

test('random is never shorter than fixed, over random decks full of clashes', () => {
  let state = 0;
  /** mulberry32: a failing deck is rebuilt from its seed. */
  const pick = (n: number) => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n);
  };
  const word = (n: number) => `n${pick(n)}`;
  let short = 0;
  const run = (seed: number) => {
    state = seed;
    const words = 2 + pick(12);
    const rows = Array.from({ length: pick(14) }, () =>
      sp({
        vi: word(words),
        en: word(words),
        ja: word(words),
        scientific: word(words * 2),
        aliases: pick(3) ? [] : [word(words)],
        data: {
          taxonomicGroup: ['fish', 'mollusc', undefined][pick(3)],
          ...(pick(4) ? {} : { enAliases: [word(words)], jaTrade: word(words) }),
        },
        photo: pick(2) ? `p${pick(8)}` : undefined,
      }),
    );
    const candidates = rows.filter(() => pick(4));
    for (const ask of ['mix', 'photo', 'name'] as const) {
      const fixed = plan(candidates, { pool: rows, ask, order: 'fixed' });
      check(fixed);
      if (fixed.length < Math.min(10, candidates.length)) short++;
      const count = quizCount(candidates, rows, ask, false);
      assert.equal(count, fixed.length < 3 ? 0 : fixed.length);
      times(5, () => {
        const round = plan(shuffled(candidates), { pool: shuffled(rows), ask });
        check(round);
        assert.ok(round.length >= fixed.length, `${ask} ${round.length} < ${fixed.length}`);
        if (ask === 'mix') {
          assert.ok(photos(round).length <= Math.max(1, Math.floor(round.length / 2)));
          const byPhoto = plan(candidates, { pool: rows, ask: 'photo', order: 'fixed' }).length;
          assert.equal(photos(round).length > 0, byPhoto > 0);
        }
      });
    }
  };
  const base = Number(process.env.QUIZ_SEED) || Date.now() % 1e9;
  for (let seed = base; seed < base + 200; seed++)
    try {
      run(seed);
    } catch (e) {
      // The planner's own shuffles are not seeded, so a seed may need a few runs.
      throw new Error(`Deck seed ${seed}: repeat with QUIZ_SEED=${seed}`, { cause: e });
    }
  assert.ok(short > 50, 'the decks are hard enough to matter');
});

test('an unlucky random order falls back to the fixed round', () => {
  // Two species share a name, two share a photo, and two can only be asked by photo: which photo
  // goes to whom decides how many species are left for name questions.
  const photoOnly = (label: string, photo: string) =>
    sp({ vi: label, en: label, ja: label, scientific: label, photo });
  const rows = [
    photoOnly('Cá A', 'f0'),
    sp({ vi: 'Cá B', photo: 'f1' }),
    photoOnly('Cá C', 'f1'),
    sp({ vi: 'Cá C', photo: 'f2' }),
  ];
  assert.equal(plan(rows, { order: 'fixed' }).length, 3);
  const orders = new Set<string>();
  times(300, () => {
    const round = plan(rows);
    check(round);
    assert.deepEqual(
      round.map((p) => p.form.ask),
      ['photo', 'name', 'name'],
    );
    orders.add(round.map((p) => p.target.id).join());
  });
  assert.ok(orders.size > 1);
});

test('the fallback shuffles a fixed round without breaking its alternation', () => {
  const rows = deck(20, 20);
  const fixed = plan(rows, { order: 'fixed' });
  const kinds = (round: Pick[]) => round.map((p) => `${p.form.ask} ${p.form.answer === 'vi'}`);
  const orders = new Set<string>();
  const places = new Set<number>();
  times(100, () => {
    const round = reshuffled(fixed);
    check(round);
    assert.deepEqual(kinds(round), kinds(fixed));
    assert.deepEqual(new Set(round.map((p) => p.target)), new Set(fixed.map((p) => p.target)));
    orders.add(round.map((p) => p.target.id).join());
    places.add(round[0].options.indexOf(round[0].target));
  });
  assert.ok(orders.size > 50);
  assert.equal(places.size, 4);
});

test('1000 species are counted quickly', () => {
  const rows = Array.from({ length: 1000 }, (_, i) =>
    sp({
      photo: `big${i}`,
      aliases: [`Tên khác ${i}`],
      data: { taxonomicGroup: ['fish', 'crustacean', 'mollusc', 'other'][i % 4] },
    }),
  );
  const start = performance.now();
  for (let scope = 0; scope < 5; scope++)
    for (const ask of ['mix', 'photo', 'name'] as const)
      assert.equal(
        quizCount(scope ? rows.filter((_, i) => i % 4 === scope - 1) : rows, rows, ask, false),
        10,
      );
  const ms = performance.now() - start;
  console.log(`quizCount: 5 scopes x 3 styles over 1000 species in ${ms.toFixed(0)} ms`);
  // Generous for slow CI; a quadratic count would take far longer.
  assert.ok(ms < 1500, `${ms} ms`);
});

test('a species is asked exactly when three options go together, checked the slow way', () => {
  const some = (n: number) => Math.floor(Math.random() * n);
  let none = 0;
  for (let run = 0; run < 400; run++) {
    // Sizes around 32 and 64, where the packed sets of rows grow by a word.
    const words = 2 + some(4);
    const word = () => `w${some(words)}`;
    const rows = Array.from({ length: [4, 8, 31, 32, 33, 65][some(6)] }, () =>
      sp({
        vi: word(),
        en: some(2) ? word() : undefined,
        scientific: some(3) ? undefined : word(),
        aliases: some(2) ? [word()] : [],
        photo: some(2) ? `p${seq}` : undefined,
      }),
    );
    const target = rows[some(rows.length)];
    const possible = (told: ('vi' | Lang)[], answer: 'vi' | Lang) => {
      const fit = rows.filter((r) => r !== target && !clash(target, r, told));
      const wrong = fit.filter((r) => !clash(target, r, ['scientific']));
      return wrong.some((a) =>
        wrong.some((b) => !clash(a, b, ['scientific']) && !clash(a, b, [answer])),
      );
    };
    const byName = LANGS.some(
      (l) => name(target, l) !== name(target, 'vi') && possible([l, 'vi'], 'vi'),
    );
    const byPhoto =
      target.media.length > 0 &&
      (['vi', ...LANGS] as const).some((l) => possible([...new Set(['vi', l] as const)], l));
    if (!byName) none++;
    for (const order of ['fixed', 'random'] as const) {
      assert.equal(plan([target], { pool: rows, ask: 'name', order }).length, byName ? 1 : 0);
      assert.equal(plan([target], { pool: rows, ask: 'photo', order }).length, byPhoto ? 1 : 0);
    }
  }
  assert.ok(none > 40);
});

test('1000 species whose names hardly differ are planned quickly', () => {
  const G = ['fish', 'crustacean', 'mollusc', 'other'];
  const two = (i: number) => `Tên ${i % 2}`;
  const decks: Record<string, (i: number) => Given> = {
    'two Vietnamese names': (i) => ({ vi: two(i) }),
    'two Vietnamese names, scientific names in pairs': (i) => ({
      vi: two(i),
      scientific: `S ${i >> 1}`,
    }),
    'two names in every language': (i) => ({
      vi: two(i),
      en: `en ${i % 2}`,
      ja: `ja ${i % 2}`,
      scientific: `S ${i % 2}`,
    }),
    'one name': () => ({ vi: 'x', en: 'x', ja: 'x', scientific: 'x' }),
    'one alias on all': () => ({ aliases: ['chung'] }),
    'one alias per group': (i) => ({ aliases: [G[i % 4]] }),
    'one alias per group, two of them': (i) => ({ aliases: [`a${i % 2}`, `b${i >> 1}`] }),
    '50 aliases on all': () => ({ aliases: Array.from({ length: 50 }, (_, k) => `chung ${k}`) }),
    'aliases of a neighbour': (i) => ({ aliases: [`k${i}`, `k${i + 1}`] }),
    'random few names': () => ({
      vi: `v${Math.floor(Math.random() * 3)}`,
      aliases: [`v${Math.floor(Math.random() * 4)}`],
      scientific: `S ${Math.floor(Math.random() * 40)}`,
    }),
  };
  for (const [title, make] of Object.entries(decks)) {
    const rows = Array.from({ length: 1000 }, (_, i) =>
      sp({ photo: `deg${i}`, data: { taxonomicGroup: G[i % 4] }, ...make(i) }),
    );
    let worst = 0;
    for (const ask of ['mix', 'photo', 'name'] as const)
      for (const order of ['fixed', 'random'] as const) {
        // Another array: nothing is known about it from the plan before.
        const pool = [...rows];
        const start = performance.now();
        check(plan(pool, { ask, order }));
        worst = Math.max(worst, performance.now() - start);
      }
    console.log(`planQuiz, ${title}: at most ${worst.toFixed(0)} ms`);
    // The target is 300 ms; generous for slow CI.
    assert.ok(worst < 1500, `${title}: ${worst} ms`);
  }
});
