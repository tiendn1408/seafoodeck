import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allSolved,
  applyPick,
  boardQuestion,
  boardView,
  firstPicks,
  type BoardSpecies,
  type Pick,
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
  const view = boardView(play(['a', 'decoy'], ['a', 'rb'], ['b', 'rb']));
  assert.deepEqual(view, {
    solved: { b: 'rb' },
    picks: [
      { left: 'a', correct: false },
      { left: 'a', correct: false },
      { left: 'b', correct: true },
    ],
  });
  assert.ok(!JSON.stringify(boardView(play(['a', 'decoy'], ['a', 'rb']))).match(/decoy|rb/));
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
  assert.deepEqual(q.board, { picks: [] });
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
