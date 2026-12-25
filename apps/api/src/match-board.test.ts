import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allSolved,
  applyPick,
  boardQuestion,
  boardView,
  firstPicks,
  retryBoard,
  seatDue,
  type BoardSpecies,
  type Pick,
  type ReviewBoard,
} from './match-board';

const pairs = { a: 'ra', b: 'rb' };
/** Applies picks in turn; a conflict fails the test. */
const play = (...steps: [string, string][]) =>
  steps.reduce<Pick[]>((picks, [left, right]) => {
    const r = applyPick(pairs, picks, left, right);
    assert.notEqual(r.status, 'conflict');
    return r.status === 'conflict' ? picks : r.picks;
  }, []);

test('applyPick: a right and a wrong pick are recorded in order, the input is not changed', () => {
  const before: Pick[] = [];
  const wrong = applyPick(pairs, before, 'a', 'rb');
  assert.deepEqual(wrong, {
    status: 'recorded',
    correct: false,
    picks: [{ left: 'a', right: 'rb', correct: false }],
  });
  assert.deepEqual(before, []);
  assert.deepEqual(play(['a', 'rb'], ['b', 'rb']), [
    { left: 'a', right: 'rb', correct: false },
    { left: 'b', right: 'rb', correct: true },
  ]);
});

test('firstPicks: wrong then right stays wrong', () => {
  assert.deepEqual(
    [...firstPicks(play(['a', 'decoy'], ['b', 'rb'], ['a', 'ra']))],
    [
      ['a', false],
      ['b', true],
    ],
  );
});

test('applyPick: the same pair again is a repeat and is not stored twice', () => {
  const wrong = play(['a', 'rb']);
  assert.deepEqual(applyPick(pairs, wrong, 'a', 'rb'), {
    status: 'repeat',
    correct: false,
    picks: wrong,
  });
  const solved = play(['a', 'ra']);
  assert.deepEqual(applyPick(pairs, solved, 'a', 'ra'), {
    status: 'repeat',
    correct: true,
    picks: solved,
  });
});

test('applyPick: a solved left or a used right cannot be paired again', () => {
  const picks = play(['a', 'ra']);
  assert.deepEqual(applyPick(pairs, picks, 'a', 'rb'), { status: 'conflict' });
  assert.deepEqual(applyPick(pairs, picks, 'b', 'ra'), { status: 'conflict' });
});

test('allSolved: only when every left has its right name', () => {
  assert.equal(allSolved(pairs, []), false);
  assert.equal(allSolved(pairs, play(['a', 'ra'], ['b', 'decoy'])), false);
  assert.equal(allSolved(pairs, play(['a', 'ra'], ['b', 'decoy'], ['b', 'rb'])), true);
});

test('boardView: solved pairs and pick results, never the right id of a wrong pick', () => {
  const view = boardView({
    kind: 'ja',
    picks: play(['a', 'decoy'], ['a', 'rb'], ['b', 'rb']),
  });
  assert.deepEqual(view, {
    kind: 'ja',
    solved: { b: 'rb' },
    picks: [
      { left: 'a', correct: false },
      { left: 'a', correct: false },
      { left: 'b', correct: true },
    ],
  });
  const wrong = boardView({ kind: 'ja', picks: play(['a', 'decoy'], ['a', 'rb']) });
  assert.ok(!JSON.stringify(wrong).match(/decoy|rb/));
});

const species: BoardSpecies[] = ['x', 'y', 'z'].map((id) => ({
  itemId: `item-${id}`,
  leftId: `left-${id}`,
  vi: `vi ${id}`,
  names: { en: `en ${id}`, ja: `ja ${id}`, scientific: `sci ${id}` },
}));

test('boardQuestion: n lefts in the given order, n + decoys rights, pairs cover the lefts only', () => {
  const q = boardQuestion('ja', species, ['ja other']);
  assert.equal(q.type, 'match');
  assert.equal(q.skill, 'match:ja');
  assert.deepEqual(q.board, { kind: 'ja', picks: [] });
  assert.deepEqual(
    q.left,
    species.map((s) => ({ id: s.leftId, label: s.vi })),
  );
  assert.equal(q.right!.length, 4);
  assert.equal(new Set(q.right!.map((r) => r.id)).size, 4);
  assert.deepEqual(
    Object.keys(q.pairs!),
    species.map((s) => s.leftId),
  );
  for (const s of species) {
    assert.equal(q.right!.find((r) => r.id === q.pairs![s.leftId])!.label, s.names.ja);
    assert.equal(q.targets![s.leftId], s.itemId);
  }
  const decoy = q.right!.find((r) => r.label === 'ja other')!;
  assert.ok(!Object.values(q.pairs!).includes(decoy.id));
  // The decoy looks like every other name.
  for (const r of q.right!) assert.deepEqual(Object.keys(r), ['id', 'label']);
  assert.equal(boardQuestion('en', species, []).right!.length, 3);
});

test('boardQuestion: the decoy lands anywhere and right ids are new each time', () => {
  const places = new Set<number>();
  const ids = new Set<string>();
  for (let i = 0; i < 80; i++) {
    const q = boardQuestion('en', species, ['en other']);
    places.add(q.right!.findIndex((r) => r.label === 'en other'));
    q.right!.forEach((r) => ids.add(r.id));
  }
  assert.equal(places.size, 4);
  assert.equal(ids.size, 320);
});

const named = (id: string, over: Partial<BoardSpecies['names']> & { vi?: string } = {}) => {
  const { vi = `vi ${id}`, ...names } = over;
  return {
    itemId: `item-${id}`,
    leftId: `left-${id}`,
    vi,
    names: { en: `en ${id}`, ja: `ja ${id}`, scientific: `sci ${id}`, ...names },
  };
};

test('seatDue: boards fill to 5, then a new one opens; other languages stay apart', () => {
  const deck = Array.from({ length: 9 }, (_, i) => named(`s${i}`));
  const boards: ReviewBoard[] = [];
  const opened = deck.slice(0, 7).map((s) => seatDue(boards, 'ja', s, deck));
  assert.deepEqual(opened, ['opened', 'joined', 'joined', 'joined', 'joined', 'opened', 'joined']);
  assert.equal(seatDue(boards, 'en', deck[0], deck), 'opened');
  assert.deepEqual(
    boards.map((b) => [b.kind, b.species.length, b.decoys.length]),
    [
      ['ja', 5, 1],
      ['ja', 2, 2],
      ['en', 1, 3],
    ],
  );
});

test('seatDue: clashing names never meet; a species without three options has no seat', () => {
  const twin = [named('a', { ja: 'Same' }), named('b', { ja: ' same' }), named('c'), named('d')];
  const boards: ReviewBoard[] = [];
  assert.equal(seatDue(boards, 'ja', twin[0], twin), 'opened');
  assert.equal(seatDue(boards, 'ja', twin[1], twin), 'opened');
  // `a` and `b` are never on one board, nor is one the decoy of the other: three options remain.
  for (const b of boards) assert.deepEqual([...b.decoys].sort(), ['ja c', 'ja d']);
  assert.equal(seatDue(boards, 'ja', twin[2], twin), 'joined');
  assert.equal(seatDue([], 'ja', twin[0], twin.slice(0, 3)), undefined);
  assert.equal(seatDue([], 'ja', named('e', { ja: ' ' }), twin), undefined);
  // Joining would leave two options, and so would a board of its own: no seat.
  const tight = [named('a'), named('b'), named('c', { vi: 'vi b' }), named('d', { ja: 'ja b' })];
  const own: ReviewBoard[] = [];
  assert.equal(seatDue(own, 'ja', tight[0], [tight[0], tight[2], tight[3]]), 'opened');
  assert.equal(seatDue(own, 'ja', tight[1], [tight[0], tight[2], tight[3]]), undefined);
  assert.equal(own[0].species.length, 1);
});

test('retryBoard: only the misses, no picks, at least 4 names and one more than the rows', () => {
  const five = ['p', 'q', 'r', 's', 't'].map((id) => named(id));
  const q = boardQuestion('en', five, ['en other']);
  const miss = (n: number) => {
    const picks = five.flatMap((s, i) => {
      const right = { left: s.leftId, right: q.pairs![s.leftId], correct: true };
      return i < n ? [{ ...right, right: 'x', correct: false }, right] : [right];
    });
    return retryBoard({ ...q, board: { kind: 'en', picks } });
  };
  for (const [n, rights] of [
    [1, 4],
    [2, 4],
    [4, 5],
    [5, 6],
  ]) {
    const again = miss(n);
    const ids = five.slice(0, n).map((s) => s.leftId);
    assert.deepEqual(
      again.left!.map((l) => l.id),
      ids,
    );
    assert.deepEqual(Object.keys(again.pairs!), ids);
    assert.deepEqual(Object.keys(again.targets!), ids);
    assert.equal(again.right!.length, rights);
    for (const id of ids) assert.ok(again.right!.some((r) => r.id === again.pairs![id]));
    assert.deepEqual(again.board, { kind: 'en', picks: [] });
  }
  // The retry of a retry still has names to choose from.
  const once = miss(1);
  const [l] = once.left!;
  once.board!.picks = [
    { left: l.id, right: 'x', correct: false },
    { left: l.id, right: once.pairs![l.id], correct: true },
  ];
  assert.equal(retryBoard(once).right!.length, 4);
});
