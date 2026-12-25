import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GOALS,
  DEFAULT_GOAL,
  QUEST_POINTS,
  QUEST_LABELS,
  lastDays,
  levelOf,
  planQuests,
  questProgress,
  roundView,
  rowPoints,
} from './daily';
import type { DailyRow, MarkRow, QuestCode } from './daily';

const row = (over: Partial<DailyRow> = {}): DailyRow => ({
  sessionId: 's1',
  questionId: 'q1',
  targetId: 't1',
  mode: 'image',
  skill: 'image',
  isReview: false,
  attemptNumber: 1,
  correct: true,
  skipped: false,
  selfRated: false,
  speedPoints: 0,
  at: '2026-06-01T03:00:00Z',
  ...over,
});
const many = (n: number, f: (i: number) => Partial<DailyRow>) =>
  Array.from({ length: n }, (_, i) => row({ questionId: `q${i}`, ...f(i) }));

test('constants', () => {
  assert.deepEqual([...GOALS], [10, 20, 30]);
  assert.equal(DEFAULT_GOAL, 10);
  assert.equal(QUEST_POINTS, 30);
  assert.equal(QUEST_LABELS.review5, 'Ôn tập 5 câu');
  assert.equal(QUEST_LABELS.correct15, 'Trả lời đúng 15 câu');
  assert.equal(QUEST_LABELS.twoGames, 'Chơi 2 kiểu bài khác nhau');
  assert.equal(QUEST_LABELS.goodRound, 'Đúng 8 câu trong một lượt');
  assert.equal(QUEST_LABELS.hs3, 'Làm 3 hồ sơ HS');
});

test('rowPoints', () => {
  const b = { correct: false, skipped: false, selfRated: false, speedPoints: 0 };
  assert.equal(rowPoints({ ...b, correct: true, skipped: true }), 0);
  assert.equal(rowPoints({ ...b, selfRated: true }), 5);
  assert.equal(rowPoints({ ...b, selfRated: true, correct: true }), 5);
  assert.equal(rowPoints({ ...b, correct: true, speedPoints: 7 }), 17);
  assert.equal(rowPoints({ ...b, correct: true }), 10);
  assert.equal(rowPoints(b), 0);
});

test('levelOf', () => {
  assert.deepEqual(levelOf(0), {
    name: 'Tập sự',
    from: 0,
    next: { name: 'Thuyền viên', from: 500 },
  });
  assert.equal(levelOf(499).name, 'Tập sự');
  assert.equal(levelOf(500).name, 'Thuyền viên');
  assert.equal(levelOf(1999).name, 'Thuyền viên');
  assert.equal(levelOf(2000).name, 'Thủy thủ trưởng');
  assert.equal(levelOf(6000).name, 'Thuyền phó');
  assert.deepEqual(levelOf(15000), { name: 'Thuyền trưởng', from: 15000, next: null });
  assert.equal(levelOf(99999).next, null);
});

test('planQuests slot 1 depends on due items', () => {
  const has = { hsCases: 9, quizQuestions: 20 };
  assert.equal(planQuests('2026-06-01', { ...has, due: 4 })[0], 'correct15');
  assert.equal(planQuests('2026-06-01', { ...has, due: 5 })[0], 'review5');
  assert.equal(planQuests('2026-06-01', { ...has, due: 5 }).length, 3);
});

test('planQuests rotates slots 2-3 by day, drops unavailable, never duplicates', () => {
  const has = { due: 0, hsCases: 9, quizQuestions: 20 };
  const a = planQuests('2026-06-01', has).slice(1);
  const b = planQuests('2026-06-02', has).slice(1);
  assert.notDeepEqual(a, b);
  assert.deepEqual(
    planQuests('2026-06-01', { due: 0, hsCases: 2, quizQuestions: 20 }).includes('hs3'),
    false,
  );
  assert.equal(planQuests('2026-06-01', { due: 0, hsCases: 2, quizQuestions: 8 }).length, 3);
  assert.equal(planQuests('2026-06-01', { due: 0, hsCases: 2, quizQuestions: 7 }).length, 2);
  const one = planQuests('2026-06-01', { due: 0, hsCases: 2, quizQuestions: 7 });
  assert.deepEqual(one, ['correct15', 'twoGames']);
  assert.equal(planQuests('2026-06-01', { due: 0, hsCases: 3, quizQuestions: 0 }).length, 3);
  for (const has2 of [
    has,
    { due: 5, hsCases: 0, quizQuestions: 20 },
    { due: 5, hsCases: 0, quizQuestions: 0 },
  ]) {
    for (let d = 1; d <= 30; d++) {
      const day = `2026-06-${String(d).padStart(2, '0')}`;
      const plan = planQuests(day, has2);
      assert.equal(new Set(plan).size, plan.length, day);
    }
  }
});

test('planQuests with a list of one gives one entry', () => {
  // Only twoGames remains; slot 1 plus that one.
  assert.deepEqual(planQuests('2026-06-05', { due: 0, hsCases: 0, quizQuestions: 0 }), [
    'correct15',
    'twoGames',
  ]);
});

const target = (code: QuestCode, rows: DailyRow[]) => questProgress(code, rows);

test('review5 counts first-attempt review rows only', () => {
  const rev = (n: number, over: Partial<DailyRow> = {}) =>
    many(n, () => ({ isReview: true, mode: 'review', ...over }));
  assert.deepEqual(target('review5', rev(4)), { done: 4, target: 5 });
  assert.deepEqual(target('review5', rev(5)), { done: 5, target: 5 });
  assert.deepEqual(target('review5', rev(9)), { done: 5, target: 5 });
  // retries and skipped rows do not count
  assert.equal(
    target('review5', [...rev(4), row({ questionId: 'q0', isReview: true, attemptNumber: 2 })])
      .done,
    4,
  );
  assert.equal(
    target('review5', [...rev(4), row({ questionId: 'x', isReview: true, skipped: true })]).done,
    4,
  );
  // non-review rows do not count
  assert.equal(
    target(
      'review5',
      many(5, () => ({})),
    ).done,
    0,
  );
  // every pair of a match counts, though they share one question id
  const match = Array.from({ length: 5 }, () => row({ questionId: 'm1', isReview: true }));
  assert.equal(target('review5', match).done, 5);
  assert.equal(target('review5', match.slice(0, 3)).done, 3);
});

test('correct15 ignores self-rated, wrong and skipped', () => {
  assert.deepEqual(
    target(
      'correct15',
      many(14, () => ({})),
    ),
    { done: 14, target: 15 },
  );
  assert.deepEqual(
    target(
      'correct15',
      many(15, () => ({})),
    ),
    { done: 15, target: 15 },
  );
  assert.equal(
    target(
      'correct15',
      many(20, () => ({})),
    ).done,
    15,
  );
  const noise = [
    ...many(3, () => ({ selfRated: true })),
    ...many(3, () => ({ correct: false })),
    ...many(3, () => ({ skipped: true })),
  ];
  assert.equal(target('correct15', noise).done, 0);
});

test('twoGames needs 3 rows per mode and ignores reviews', () => {
  const g = (mode: string, n: number, over: Partial<DailyRow> = {}) =>
    many(n, () => ({ mode, ...over }));
  assert.deepEqual(target('twoGames', [...g('image', 3), ...g('listening', 2)]), {
    done: 1,
    target: 2,
  });
  assert.deepEqual(target('twoGames', [...g('image', 3), ...g('listening', 3)]), {
    done: 2,
    target: 2,
  });
  assert.equal(
    target('twoGames', [...g('image', 3), ...g('review', 5, { isReview: true })]).done,
    1,
  );
  assert.equal(target('twoGames', [...g('image', 3), ...g('x', 3, { skipped: true })]).done, 1);
  assert.equal(target('twoGames', [...g('image', 3), ...g('a', 3), ...g('b', 3)]).done, 2);
});

test('goodRound uses the best single session', () => {
  const s = (id: string, n: number, over: Partial<DailyRow> = {}) =>
    many(n, () => ({ sessionId: id, ...over }));
  assert.deepEqual(target('goodRound', [...s('a', 7), ...s('b', 7)]), { done: 7, target: 8 });
  assert.deepEqual(target('goodRound', [...s('a', 7), ...s('b', 8)]), { done: 8, target: 8 });
  assert.equal(target('goodRound', s('a', 12)).done, 8);
  assert.equal(target('goodRound', s('a', 8, { selfRated: true })).done, 0);
  assert.equal(target('goodRound', []).done, 0);
});

test('hs3 counts distinct HS cases, rounds and reviews alike', () => {
  const hs = (n: number, over: Partial<DailyRow> = {}) =>
    many(n, (i) => ({ skill: 'hs', questionId: `h${i}`, mode: 'hs', ...over }));
  assert.deepEqual(target('hs3', hs(2)), { done: 2, target: 3 });
  assert.deepEqual(target('hs3', hs(3)), { done: 3, target: 3 });
  assert.equal(target('hs3', [...hs(2), ...hs(2, { isReview: true })]).done, 2);
  assert.equal(
    target('hs3', [...hs(2), row({ questionId: 'h9', skill: 'hs', isReview: true })]).done,
    3,
  );
  assert.equal(target('hs3', [...hs(2), row({ skill: 'image' })]).done, 2);
  assert.equal(target('hs3', hs(3, { skipped: true })).done, 0);
  // Codes by product form have the same skill.
  const codes = hs(3, { targetId: 'item-1/hs/0304.87', mode: 'hsform' });
  assert.equal(target('hs3', codes).done, 0);
  assert.equal(
    target(
      'hs3',
      codes.map((r) => ({ ...r, mode: 'review', isReview: true })),
    ).done,
    0,
  );
});

const mark = (over: Partial<MarkRow> = {}): MarkRow => ({
  day: '2026-06-01',
  code: 'correct15',
  doneAt: '2026-06-01T04:00:00Z',
  sessionId: 's1',
  points: 30,
  ...over,
});

test('roundView reports the round, its quest and a level up', () => {
  const old = many(188, (i) => ({
    sessionId: 'old',
    questionId: `e${i}`,
    at: '2026-05-30T03:00:00Z',
  })); // 1 880 before
  const round = [
    ...many(12, (i) => ({ questionId: `r${i}`, at: '2026-06-01T03:00:00Z' })), // 120
    row({ questionId: 'a', speedPoints: 9, at: '2026-06-01T03:00:00Z' }), // 19
  ];
  const view = roundView('s1', [...old, ...round], [mark({ doneAt: '2026-06-01T03:00:00Z' })]);
  assert.deepEqual(view, {
    points: 139,
    goalReached: false,
    goalDay: null,
    quests: [{ code: 'correct15', points: 30 }],
    levelUp: 'Thủy thủ trưởng',
    day: '2026-06-01',
  });
});

test('roundView is null for a session without rows', () => {
  assert.equal(roundView('nope', [row()], []), null);
});

test('roundView credits only its own session when two interleave', () => {
  const rows = [
    row({ sessionId: 'A', questionId: 'a1', at: '2026-06-01T03:00:00Z' }),
    row({ sessionId: 'B', questionId: 'b1', at: '2026-06-01T03:01:00Z' }),
    row({ sessionId: 'A', questionId: 'a2', at: '2026-06-01T03:02:00Z' }),
    row({ sessionId: 'B', questionId: 'b2', at: '2026-06-01T03:03:00Z' }),
  ];
  const marks = [
    mark({ sessionId: 'A', doneAt: '2026-06-01T03:02:00Z', code: 'review5' }),
    mark({ sessionId: 'B', doneAt: '2026-06-01T03:03:00Z', code: 'hs3' }),
    mark({ sessionId: 'B', doneAt: '2026-06-01T03:03:00Z', code: 'goal', points: 0 }),
  ];
  const a = roundView('A', rows, marks)!;
  assert.equal(a.points, 20);
  assert.deepEqual(a.quests, [{ code: 'review5', points: 30 }]);
  assert.equal(a.goalReached, false);
  const b = roundView('B', rows, marks)!;
  assert.equal(b.points, 20);
  assert.deepEqual(b.quests, [{ code: 'hs3', points: 30 }]);
  assert.equal(b.goalReached, true);
});

test('roundView across midnight keeps the goal mark of the first day', () => {
  const rows = [
    row({ questionId: 'a', at: '2026-06-01T16:59:00Z' }), // 23:59 +7
    row({ questionId: 'b', at: '2026-06-01T17:01:00Z' }), // 00:01 +7 next day
  ];
  const marks = [
    mark({ code: 'goal', day: '2026-06-01', doneAt: '2026-06-01T16:59:00Z', points: 0 }),
  ];
  const v = roundView('s1', rows, marks)!;
  assert.equal(v.goalReached, true);
  assert.equal(v.goalDay, '2026-06-01');
  assert.equal(v.day, '2026-06-02');
});

test('roundView names the latest day whose goal the round reached, and only its own', () => {
  const rows = [
    row({ questionId: 'a', at: '2026-06-01T16:59:00Z' }),
    row({ questionId: 'b', at: '2026-06-01T17:01:00Z' }),
  ];
  const goal = (day: string, doneAt: string | null, sessionId: string | null = 's1') =>
    mark({ code: 'goal', day, doneAt, sessionId, points: 0 });
  const second = goal('2026-06-02', '2026-06-01T17:01:00Z');
  const first = goal('2026-06-01', '2026-06-01T16:59:00Z');
  assert.equal(roundView('s1', rows, [second, first])!.goalDay, '2026-06-02');
  const others = [goal('2026-06-02', '2026-06-01T17:01:00Z', 'o'), first];
  assert.equal(roundView('s1', rows, others)!.goalDay, '2026-06-01');
});

test('roundView credits a level to the round whose answer or quest crossed it', () => {
  // 495 points before: 49 correct answers and one card.
  const old = [
    ...many(49, (i) => ({ sessionId: 'old', questionId: `e${i}`, at: '2026-05-30T03:00:00Z' })),
    row({ sessionId: 'old', questionId: 'card', selfRated: true, at: '2026-05-30T03:00:00Z' }),
  ];
  const at = (s: number) => `2026-06-01T03:00:0${s}Z`;
  const own = (sessionId: string, s: number) =>
    row({ sessionId, questionId: sessionId + s, at: at(s) });
  const up = (rows: DailyRow[], marks: MarkRow[] = []) =>
    ['A', 'B'].map((s) => roundView(s, [...old, ...rows], marks)!.levelUp);
  // A +10 (505), B +100, A +10: A crossed first although B also ends past 500.
  const b = many(10, (i) => ({ sessionId: 'B', questionId: `b${i}`, at: at(2) }));
  assert.deepEqual(up([own('A', 1), ...b, own('A', 3)]), ['Thuyền viên', null]);
  // Small steps (the rules have none this small, so they are bare marks): only B crosses 500.
  const step = (sessionId: string, s: number, points: number) =>
    mark({ sessionId, code: 'q' + s, doneAt: at(s), points });
  const wrong = (sessionId: string, s: number) => ({ ...own(sessionId, s), correct: false });
  const rows = [wrong('A', 1), wrong('B', 2), wrong('A', 3)];
  const marks = [step('A', 3, 2), step('B', 2, 4), step('A', 1, 2)];
  assert.deepEqual(up(rows, marks), [null, 'Thuyền viên']);
});

test('roundView day skips skipped rows unless all are skipped', () => {
  const rows = [
    row({ questionId: 'a', at: '2026-06-01T16:59:00Z' }),
    row({ questionId: 'b', skipped: true, at: '2026-06-01T17:01:00Z' }),
  ];
  assert.equal(roundView('s1', rows, [])!.day, '2026-06-01');
  const all = rows.map((r) => ({ ...r, skipped: true }));
  assert.equal(roundView('s1', all, [])!.day, '2026-06-02');
});

test('roundView includes rows and marks at the last instant, ignores later ones', () => {
  const rows = [
    row({ sessionId: 'A', questionId: 'a', at: '2026-06-01T03:00:00Z' }),
    row({ sessionId: 'o', questionId: 'o1', at: '2026-06-01T03:00:00Z' }),
    row({ sessionId: 'o', questionId: 'o2', at: '2026-06-01T05:00:00Z' }),
  ];
  const marks = [mark({ sessionId: 'o', doneAt: '2026-06-01T03:00:00Z', code: 'hs3' })];
  const v = roundView('A', rows, marks)!;
  assert.equal(v.points, 10);
  assert.equal(v.levelUp, null);
});

test('roundView level up counts marks at the same instant', () => {
  const rows = [
    ...many(48, (i) => ({ sessionId: 'old', questionId: `e${i}`, at: '2026-05-30T03:00:00Z' })), // 480
    row({ sessionId: 'A', questionId: 'a', at: '2026-06-01T03:00:00Z' }), // +10 = 490 before
  ];
  const marks = [mark({ sessionId: 'A', code: 'correct15', doneAt: '2026-06-01T03:00:00Z' })];
  const v = roundView('A', rows, marks)!;
  assert.equal(v.levelUp, 'Thuyền viên'); // 490 -> 520 incl. quest
});

test('lastDays lists seven Vietnam days, oldest first', () => {
  const rows = [
    row({ at: '2026-06-01T16:59:00Z' }), // 06-01 23:59
    row({ at: '2026-06-01T17:01:00Z' }), // 06-02 00:01
    row({ at: '2026-06-01T17:02:00Z', skipped: true }),
    row({ at: '2026-06-01T17:03:00Z' }),
  ];
  const out = lastDays(rows, Date.parse('2026-06-02T10:00:00Z'));
  assert.equal(out.length, 7);
  assert.deepEqual(out[6], { day: '2026-06-02', answered: 2 });
  assert.deepEqual(out[5], { day: '2026-06-01', answered: 1 });
  assert.equal(out[0]!.day, '2026-05-27');
  assert.equal(out[0]!.answered, 0);
  // 23:59 and 00:01 Vietnam time are different "today"
  assert.equal(lastDays(rows, Date.parse('2026-06-01T16:59:30Z'))[6]!.day, '2026-06-01');
  assert.equal(lastDays(rows, Date.parse('2026-06-01T17:01:30Z'))[6]!.day, '2026-06-02');
  assert.equal(lastDays(rows, Date.parse('2026-06-02T10:00:00Z'), 3).length, 3);
});

test('planQuests gives exact consecutive pairs, also before 1970', () => {
  const has = { due: 0, hsCases: 9, quizQuestions: 20 };
  const slots = (day: string) => planQuests(day, has);
  assert.deepEqual(slots('2026-06-01'), ['correct15', 'goodRound', 'hs3']);
  assert.deepEqual(slots('2026-06-02'), ['correct15', 'hs3', 'twoGames']);
  assert.deepEqual(slots('2026-06-03'), ['correct15', 'twoGames', 'goodRound']);
  assert.deepEqual(slots('1969-12-30'), ['correct15', 'goodRound', 'hs3']);
  assert.deepEqual(slots('1969-12-31'), ['correct15', 'hs3', 'twoGames']);
});

test("roundView always counts the session's own quest mark, even if stamped after its last row", () => {
  const rows = [
    ...many(48, (i) => ({ sessionId: 'old', questionId: `e${i}`, at: '2026-05-30T03:00:00Z' })), // 480
    row({ sessionId: 'A', questionId: 'a', at: '2026-06-01T03:00:00Z' }), // 490
  ];
  const marks = [
    mark({ sessionId: 'A', code: 'correct15', doneAt: '2026-06-01T03:00:02Z' }),
    // another session's mark after the cut is still ignored
    mark({ sessionId: 'o', code: 'hs3', doneAt: '2026-06-01T03:00:02Z' }),
  ];
  const v = roundView('A', rows, marks)!;
  assert.deepEqual(v.quests, [{ code: 'correct15', points: 30 }]);
  assert.equal(v.levelUp, 'Thuyền viên'); // 490 before, 520 after
});

test("roundView counts another session's row at the same instant as the last row", () => {
  const rows = [
    ...many(48, (i) => ({ sessionId: 'old', questionId: `e${i}`, at: '2026-05-30T03:00:00Z' })), // 480
    row({ sessionId: 'o', questionId: 'o1', at: '2026-06-01T03:00:00Z' }), // 490
    row({ sessionId: 'A', questionId: 'a', at: '2026-06-01T03:00:00Z' }), // 500
  ];
  // before = 490, after = 500 only when the tied row of 'o' is in `after`
  assert.equal(roundView('A', rows, [])!.levelUp, 'Thuyền viên');
});
