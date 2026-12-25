import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeCount, codeTargets, planCodes, type CodePick } from './codes';
import { nameKey } from './distinct';

let seq = 0;
/** A species with `forms` as "form: code". */
function sp(forms: Record<string, string>, given: { scientific?: string; group?: string } = {}) {
  const n = ++seq;
  return {
    id: `r${String(n).padStart(6, '0')}`,
    itemId: `i${n}`,
    data: {
      taxonomicGroup: given.group ?? 'fish',
      hsForms: Object.entries(forms).map(([form, hs6]) => ({ form, hs6, source: 'HS 2022' })),
    } as unknown,
    names: [
      { kind: 'vi', label: `Loài ${n}` },
      { kind: 'scientific', label: given.scientific ?? `Genus sp${n}` },
    ],
  };
}
type Row = ReturnType<typeof sp>;
type Pick = CodePick<Row>;
const code = (n: number) =>
  `03${String(Math.floor(n / 100)).padStart(2, '0')}.${String(n % 100).padStart(2, '0')}`;
const plan = (candidates: Row[], how: Partial<Parameters<typeof planCodes<Row>>[0]> = {}): Pick[] =>
  planCodes({ candidates, pool: candidates, max: 10, order: 'random', ...how });
const codesOf = (p: Pick) => p.options.map((o) => o.hs6);
const wrongOf = (p: Pick) => codesOf(p).filter((c) => c !== p.hs6);
const times = (n: number, run: () => void) => Array.from({ length: n }, run);
/** Species that only bring codes. */
const filler = (n: number, group = 'other') =>
  Array.from({ length: n }, (_, i) => sp({ [`Dạng lạ ${i}`]: code(900 + i) }, { group }));

test('forms that share a code are one target, asked by any of its forms', () => {
  const a = sp({ Tươi: code(1), 'Ướp lạnh': code(1) });
  const pool = [a, ...filler(3)];
  const asked = new Set<string>();
  times(60, () => {
    const round = plan([a], { pool });
    assert.equal(round.length, 1);
    assert.equal(round[0].target, a);
    asked.add(round[0].form);
  });
  assert.deepEqual([...asked].sort(), ['Tươi', 'Ướp lạnh'].sort());
});

test('every species is asked once before a second code, at most two codes each', () => {
  const pool = Array.from({ length: 4 }, (_, i) =>
    sp({ A: code(i * 3), B: code(i * 3 + 1), C: code(i * 3 + 2) }),
  );
  times(50, () => {
    const round = plan(pool);
    assert.equal(round.length, 8);
    assert.equal(new Set(round.slice(0, 4).map((p) => p.target)).size, 4);
    assert.equal(new Set(round.slice(4).map((p) => p.target)).size, 4);
    assert.equal(new Set(round.map((p) => `${p.target.id} ${p.hs6}`)).size, 8);
  });
  const many = Array.from({ length: 12 }, (_, i) => sp({ A: code(i), B: code(50 + i) }));
  const round = plan(many);
  assert.equal(round.length, 10);
  assert.equal(new Set(round.map((p) => p.target)).size, 10);
});

test('the two questions of one species are at least three apart in a round of six or more', () => {
  const twos = Array.from({ length: 2 }, (_, i) => sp({ A: code(i), B: code(20 + i) }));
  const ones = Array.from({ length: 4 }, (_, i) => sp({ A: code(40 + i) }));
  const threes = Array.from({ length: 3 }, (_, i) => sp({ A: code(60 + i), B: code(70 + i) }));
  for (const [pool, size] of [
    [[...ones, ...twos], 8],
    [threes, 6],
  ] as const)
    for (const order of ['random', 'fixed'] as const)
      times(100, () => {
        const round = plan([...pool], { order });
        assert.equal(round.length, size);
        const last = new Map<Row, number>();
        round.forEach(({ target }, i) => {
          if (last.has(target)) assert.ok(i - last.get(target)! >= 3);
          last.set(target, i);
        });
      });
});

test('each question has up to four different codes, the right one once, with a row that has it', () => {
  const pool = Array.from({ length: 8 }, (_, i) =>
    sp({ A: code(i % 5), B: code(10 + (i % 3)) }, { group: i % 2 ? 'fish' : 'mollusc' }),
  );
  const places = new Set<number>();
  times(100, () => {
    for (const p of plan(pool)) {
      assert.equal(p.options.length, 4);
      assert.equal(new Set(codesOf(p)).size, 4);
      const right = p.options.find((o) => o.hs6 === p.hs6)!;
      assert.deepEqual(right, { hs6: p.hs6, row: p.target, form: p.form });
      for (const o of p.options) {
        const rows = (o.row.data as { hsForms: { form: string; hs6: string }[] }).hsForms;
        assert.ok(rows.some((r) => r.form === o.form && r.hs6 === o.hs6));
      }
      places.add(codesOf(p).indexOf(p.hs6));
    }
  });
  assert.equal(places.size, 4);
});

test('a question needs three codes; two are not enough', () => {
  const one = [sp({ A: code(1) }), sp({ A: code(1) }), sp({ A: code(1) })];
  const two = [sp({ A: code(1), B: code(2) }), sp({ A: code(1) }), sp({ A: code(2) })];
  for (const pool of [one, two, []]) {
    for (const order of ['random', 'fixed'] as const) assert.deepEqual(plan(pool, { order }), []);
    assert.equal(codeCount(pool, pool), 0);
    assert.deepEqual(codeTargets(pool), []);
  }
  const three = [...two, sp({ A: code(3) })];
  for (const p of plan(three)) assert.equal(p.options.length, 3);
  assert.equal(codeCount(three, three), 5);
});

test('wrong codes: own species, then the form in the group, the form elsewhere, then the rest', () => {
  const a = sp({ 'Phi lê': code(1), Tươi: code(2) });
  const mate = sp({ ' PHI LÊ ': code(3), Khô: code(4) });
  const far = sp({ 'Phi lê': code(5) }, { group: 'mollusc' });
  const rest = filler(6, 'fish');
  const ask = (pool: Row[]) => plan([a], { pool, only: { itemId: a.itemId, hs6: code(1) } })[0];
  times(40, () => {
    assert.deepEqual(wrongOf(ask([...rest, far, mate, a])).sort(), [code(2), code(3), code(5)]);
    const far2 = sp({ 'Phi lê': code(6) }, { group: 'mollusc' });
    const mate2 = sp({ 'phi lê': code(7) });
    // Two of the group fill the places before the form of any other species.
    assert.deepEqual(wrongOf(ask([...rest, far, far2, mate2, mate, a])).sort(), [
      code(2),
      code(3),
      code(7),
    ]);
    const last = wrongOf(ask([...rest, mate, a]));
    assert.ok(last.includes(code(2)) && last.includes(code(3)));
    assert.equal(last.length, 3);
  });
});

test('a species without a group has no group-mates', () => {
  const a = sp({ A: code(1) }, { group: 'unknown' });
  const others = [2, 3, 4, 5, 6].map((n) =>
    sp({ A: code(n) }, { group: n < 4 ? 'unknown' : 'fish' }),
  );
  const seen = new Set<string>();
  times(100, () => wrongOf(plan([a], { pool: [a, ...others] })[0]).forEach((c) => seen.add(c)));
  assert.equal(seen.size, 5);
});

test('two items of one scientific name are one species', () => {
  const a = sp({ A: code(1), B: code(2) }, { scientific: 'Thunnus albacares' });
  const b = sp({ A: code(1), C: code(3), D: code(4) }, { scientific: ' thunnus ALBACARES ' });
  const pool = [a, b, ...filler(4)];
  const askedOf = new Set<string>();
  times(100, () => {
    const round = plan(pool);
    const own = round.filter((p) => p.target === a || p.target === b);
    assert.equal(own.length, 2);
    assert.notEqual(own[0].hs6, own[1].hs6);
    for (const p of own) {
      if (p.hs6 === code(1)) askedOf.add(p.target.id);
      const forms = [
        ['A', code(1)],
        ['B', code(2)],
        ['C', code(3)],
        ['D', code(4)],
      ];
      assert.deepEqual(
        p.others.map((o) => [o.form, o.hs6]).sort(),
        forms.filter(([, hs6]) => hs6 !== p.hs6),
      );
    }
  });
  assert.equal(askedOf.size, 2);
});

test('species without a scientific name stay apart', () => {
  const pool = [1, 2, 3].map((n) => sp({ A: code(n) }, { scientific: ' ' }));
  const round = plan(pool);
  assert.equal(new Set(round.map((p) => p.target)).size, 3);
  assert.deepEqual(
    round.map((p) => p.others),
    [[], [], []],
  );
});

test('a form with two codes in one species is neither asked nor offered to it', () => {
  const scientific = 'Thunnus albacares';
  const a = sp({ 'Phi lê': code(1), Tươi: code(3) }, { scientific });
  const b = sp({ 'PHI LÊ': code(2) }, { scientific });
  const pool = [a, b, ...filler(4)];
  times(100, () => {
    // Only `a` may be asked, but the whole pool tells that its fillet is in doubt.
    const round = plan([a], { pool });
    assert.deepEqual(
      round.map((p) => p.hs6),
      [code(3)],
    );
    assert.ok(!codesOf(round[0]).includes(code(1)) && !codesOf(round[0]).includes(code(2)));
    assert.deepEqual(round[0].others, []);
    // Others are not shown a use that is in doubt either.
    for (const p of plan(pool))
      for (const o of p.options) assert.notEqual(nameKey(o.form), nameKey('Phi lê'));
  });
  assert.deepEqual(
    codeTargets(pool).filter((t) => t.startsWith(`${a.itemId}/`)),
    [`${a.itemId}/hs/${code(3)}`],
  );
  assert.deepEqual(plan([b], { pool, only: { itemId: b.itemId, hs6: code(2) } }), []);
});

test('a code in doubt for one form can still be the right one for another', () => {
  const scientific = 'Thunnus albacares';
  const a = sp({ A: code(1), B: code(1) }, { scientific });
  const b = sp({ A: code(2) }, { scientific });
  const round = plan([a, b], { pool: [a, b, ...filler(4)] });
  assert.deepEqual(
    round.map((p) => [p.target, p.form, p.hs6]),
    [[a, 'B', code(1)]],
  );
  assert.ok(!codesOf(round[0]).includes(code(2)));
});

test('codes in doubt for a species are not wrong options for it, even when others use them', () => {
  const scientific = 'Thunnus albacares';
  const a = sp({ A: code(1), B: code(3) }, { scientific });
  const b = sp({ A: code(2) }, { scientific });
  const users = [sp({ B: code(1) }), sp({ B: code(2) })];
  const pool = [a, b, ...users, sp({ C: code(4) }), sp({ C: code(5) })];
  times(50, () => {
    const [p] = plan([a], { pool });
    assert.deepEqual(wrongOf(p).sort(), [code(4), code(5)]);
  });
  // Without the two codes in doubt only one wrong code is left.
  const small = pool.slice(0, 5);
  assert.deepEqual(plan([a], { pool: small }), []);
  assert.ok(!codeTargets(small).some((t) => t.startsWith(`${a.itemId}/`)));
});

test('one row that contradicts itself is in doubt too', () => {
  const a = sp({ A: code(1), ' a ': code(2) });
  assert.deepEqual(plan([a], { pool: [a, ...filler(4)] }), []);
});

test('a group round asks its species and takes wrong codes from the whole deck', () => {
  const fish = [1, 2, 3].map((n) => sp({ A: code(1), [`B${n}`]: code(1) }));
  const pool = [...fish, ...filler(5, 'mollusc')];
  const round = plan(fish, { pool });
  assert.equal(round.length, 3);
  for (const p of round) {
    assert.ok(fish.includes(p.target));
    assert.equal(p.options.length, 4);
  }
  assert.equal(codeCount(fish, pool), 3);
  assert.equal(codeCount(fish, fish), 0);
});

test('a review asks only its target, in a round of one', () => {
  const pool = [sp({ A: code(1), B: code(2) }), sp({ A: code(3) }), sp({ A: code(4) })];
  const only = { itemId: pool[0].itemId, hs6: code(2) };
  const round = plan(pool, { only });
  assert.equal(round.length, 1);
  assert.equal(round[0].target, pool[0]);
  assert.equal(round[0].hs6, code(2));
  assert.deepEqual(plan(pool, { only: { ...only, hs6: code(3) } }), []);
  assert.deepEqual(plan(pool, { only: { ...only, itemId: 'none' } }), []);
  assert.deepEqual(plan(pool.slice(0, 1), { only }), []);
});

test('of rows that give the same form and code, a preferred one is named', () => {
  const scientific = 'Gadus morhua';
  const forms = { A: code(1), B: code(2) };
  const [first, approved, last] = [1, 2, 3].map(() => sp(forms, { scientific }));
  const [draftOther, approvedOther] = [1, 2].map(() => sp({ C: code(3) }));
  const pool = [first, approved, last, draftOther, approvedOther];
  const prefer = (r: Row) => r === approved || r === approvedOther;
  for (const order of ['random', 'fixed'] as const)
    times(30, () => {
      const [pick] = plan([first], { pool, order, max: 1, prefer });
      // The species asked stays the one asked.
      assert.equal(pick.target, first);
      assert.equal(pick.options.find((o) => o.hs6 === pick.hs6)!.row, first);
      assert.ok(pick.others.length === 1 && pick.others[0].row === approved);
      const wrong = pick.options.filter((o) => o.hs6 !== pick.hs6);
      assert.deepEqual(new Set(wrong.map((o) => o.row)), new Set([approved, approvedOther]));
    });
  // Another form of the same code is no reason to change the row.
  const lone = sp({ D: code(3) });
  const [pick] = plan([first], { pool: [first, lone, ...filler(1)], prefer, order: 'fixed' });
  assert.equal(pick.options.find((o) => o.hs6 === code(3))!.row, lone);
});

test('a round asks the preferred row of a form, a review the row it is about', () => {
  const scientific = 'Gadus morhua';
  const draft = sp({ A: code(1), B: code(1) }, { scientific });
  const approved = sp({ A: code(1) }, { scientific });
  const pool = [draft, approved, ...filler(3)];
  const prefer = (r: Row) => r === approved;
  const asked = new Set<string>();
  times(80, () => {
    const [pick] = plan([draft, approved], { pool, prefer });
    asked.add(pick.form);
    // Only the draft has form B, which is still asked.
    assert.equal(pick.target, pick.form === 'A' ? approved : draft);
    const only = { itemId: draft.itemId, hs6: code(1) };
    assert.equal(plan(pool, { prefer, only, max: 1 })[0].target, draft);
  });
  assert.deepEqual([...asked].sort(), ['A', 'B']);
});

test('broken stored rows are ignored', () => {
  const pool = [1, 2, 3].map((n) => sp({ A: code(n) }));
  const broken = [null, 'x', {}, { hsForms: 'x' }, { hsForms: [null, { form: 'A', hs6: '1' }] }];
  const all = [...pool, ...broken.map((data) => ({ ...sp({}), data: data as unknown }))];
  assert.equal(codeCount(all, all), 3);
});

test('the targets of a deck are its codes, once each', () => {
  const a = sp({ A: code(1), B: code(1), C: code(2) });
  const b = sp({ A: code(3) });
  assert.deepEqual(codeTargets([b, a]).sort(), [
    `${a.itemId}/hs/${code(1)}`,
    `${a.itemId}/hs/${code(2)}`,
    `${b.itemId}/hs/${code(3)}`,
  ]);
});

test('the fixed order is the same every time and for any order of the rows', () => {
  const pool = Array.from({ length: 9 }, (_, i) => sp({ A: code(i), B: code(20 + (i % 4)) }));
  assert.deepEqual(plan(pool, { order: 'fixed' }), plan([...pool].reverse(), { order: 'fixed' }));
});

test('a round is never shorter than counted', () => {
  const decks = [
    [sp({ A: code(1), B: code(2) }), sp({ A: code(1), C: code(3) }), sp({ A: code(2) })],
    Array.from({ length: 7 }, (_, i) =>
      sp(
        { A: code(i % 3), B: code(3 + (i % 2)), C: code(5) },
        { scientific: `Genus s${i % 4}`, group: i % 2 ? 'fish' : 'mollusc' },
      ),
    ),
    Array.from({ length: 15 }, (_, i) => sp({ A: code(i) })),
  ];
  for (const pool of decks) {
    const counted = codeCount(pool, pool);
    assert.ok(counted >= 3);
    times(200, () => assert.ok(plan(pool).length >= counted));
  }
});

test('a deck of 1,000 species is counted for five scopes in time', () => {
  const groups = ['fish', 'crustacean', 'mollusc', 'other'];
  const make = () =>
    Array.from({ length: 1000 }, (_, i) =>
      sp(
        {
          A: code(i % 90),
          B: code(100 + (i % 80)),
          C: code(200 + (i % 70)),
          D: code(300 + (i % 60)),
        },
        { group: groups[i % 4] },
      ),
    );
  const measure = () => {
    const pool = make();
    const start = performance.now();
    assert.equal(codeCount(pool, pool), 10);
    for (const g of groups) {
      const mates = pool.filter((r) => (r.data as { taxonomicGroup: string }).taxonomicGroup === g);
      assert.equal(codeCount(mates, pool), 10);
    }
    return performance.now() - start;
  };
  // The best of three, so that a busy machine does not fail it.
  const ms = Math.min(measure(), measure(), measure());
  assert.ok(ms < 200, `${ms} ms`);
});
