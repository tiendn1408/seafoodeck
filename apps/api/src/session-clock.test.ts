import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GRACE_MS,
  PER_QUESTION_MS,
  REJECT_TIMEOUT_MS,
  budgetFor,
  clockOf,
  questionClock,
  quickPoints,
  usedMs,
  verdict,
} from './session-clock';

const T0 = Date.parse('2026-12-03T03:00:00.000Z');
const at = (ms: number) => new Date(T0 + ms);

test('constants: 15 s per question, 2 s grace, 3 s reject margin', () => {
  assert.equal(PER_QUESTION_MS, 15_000);
  assert.equal(GRACE_MS, 2_000);
  assert.equal(REJECT_TIMEOUT_MS, 3_000);
});

test('usedMs: answered questions count from shownAt to the answer', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(4_000) },
    { shownAt: at(10_000), answeredAt: at(16_000) },
  ];
  assert.equal(usedMs(rows, T0 + 60_000, T0), 10_000);
});

test('usedMs: time between questions (feedback, image load) is not counted', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(5_000) },
    // 55 s on the feedback screen and loading the next image
    { shownAt: at(60_000), answeredAt: at(63_000) },
  ];
  assert.equal(usedMs(rows, T0 + 120_000, T0), 8_000);
});

test('usedMs: the open (shown, unanswered) question counts up to now', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(5_000) },
    { shownAt: at(10_000), answeredAt: null },
  ];
  assert.equal(usedMs(rows, T0 + 17_000, T0), 12_000);
});

test('usedMs: a never-shown open question is not charged', () => {
  assert.equal(usedMs([{ shownAt: null, answeredAt: null }], T0 + 100_000, T0), 0);
});

test('usedMs fallback: the first answer without shownAt is charged from session creation', () => {
  const rows = [
    { shownAt: null, answeredAt: at(50_000) },
    { shownAt: null, answeredAt: null },
  ];
  assert.equal(usedMs(rows, T0 + 100_000, T0), 50_000);
});

test('usedMs fallback: a later answer without shownAt is charged from the previous answer', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(4_000) },
    // never reported shown: charged from the previous answer (4 s) to its own (20 s)
    { shownAt: null, answeredAt: at(20_000) },
  ];
  assert.equal(usedMs(rows, T0 + 60_000, T0), 20_000);
});

test('usedMs fallback: "previous" is by answer time, not row order', () => {
  const rows = [
    { shownAt: null, answeredAt: at(30_000) },
    { shownAt: null, answeredAt: at(10_000) },
  ];
  // [0, 10 s] and [10 s, 30 s]
  assert.equal(usedMs(rows, T0 + 60_000, T0), 30_000);
});

test('usedMs fallback: overlap with a shown interval is counted once', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(10_000) },
    // fallback span [10 s, 25 s] overlaps the open question shown at 20 s
    { shownAt: null, answeredAt: at(25_000) },
    { shownAt: at(20_000), answeredAt: null },
  ];
  // union: [0, 10] + [10, 25] + [25, 30] = 30 s
  assert.equal(usedMs(rows, T0 + 30_000, T0), 30_000);
});

test('usedMs fallback: two answers at the same instant add nothing for the second', () => {
  const rows = [
    { shownAt: null, answeredAt: at(8_000) },
    { shownAt: null, answeredAt: at(8_000) },
  ];
  assert.equal(usedMs(rows, T0 + 20_000, T0), 8_000);
});

test('usedMs fallback: an answer before session creation (skew) adds nothing', () => {
  assert.equal(usedMs([{ shownAt: null, answeredAt: at(1_000) }], T0 + 9_000, T0 + 5_000), 0);
});

test('usedMs: overlapping intervals (two tabs) are counted once', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(10_000) },
    { shownAt: at(5_000), answeredAt: at(12_000) },
  ];
  assert.equal(usedMs(rows, T0 + 20_000, T0), 12_000);
});

test('usedMs: an answer before shownAt (clock skew) or a future shownAt adds nothing', () => {
  assert.equal(usedMs([{ shownAt: at(5_000), answeredAt: at(1_000) }], T0 + 9_000, T0), 0);
  assert.equal(usedMs([{ shownAt: at(5_000), answeredAt: null }], T0 + 1_000, T0), 0);
});

test('clockOf: remaining is budget minus used, never negative', () => {
  const rows = [{ shownAt: at(0), answeredAt: null }];
  assert.deepEqual(clockOf(30_000, rows, T0 + 10_000, T0), {
    budgetMs: 30_000,
    usedMs: 10_000,
    remainingMs: 20_000,
  });
  assert.deepEqual(clockOf(30_000, rows, T0 + 45_000, T0), {
    budgetMs: 30_000,
    usedMs: 45_000,
    remainingMs: 0,
  });
});

const clock = (budgetMs: number, used: number) => ({
  budgetMs,
  usedMs: used,
  remainingMs: Math.max(0, budgetMs - used),
});

test('verdict answer: within budget plus 2000 ms grace is normal; beyond is a forced timeout', () => {
  assert.equal(verdict(clock(45_000, 10_000), 'answer'), 'normal');
  assert.equal(verdict(clock(45_000, 46_000), 'answer'), 'normal');
  assert.equal(verdict(clock(45_000, 47_000), 'answer'), 'normal');
  assert.equal(verdict(clock(45_000, 47_001), 'answer'), 'forceTimeout');
  assert.equal(verdict(clock(45_000, 48_000), 'answer'), 'forceTimeout');
});

test('verdict timeout: rejected when more than 3000 ms remain; accepted at or under', () => {
  assert.equal(verdict(clock(45_000, 5_000), 'timeout'), 'rejectTimeout');
  assert.equal(verdict(clock(45_000, 41_999), 'timeout'), 'rejectTimeout');
  assert.equal(verdict(clock(45_000, 42_000), 'timeout'), 'normal');
  assert.equal(verdict(clock(45_000, 45_000), 'timeout'), 'normal');
  assert.equal(verdict(clock(45_000, 50_000), 'timeout'), 'normal');
});

test('verdict has no shown/never-shown distinction: one rule per kind', () => {
  // A never-shown question is charged by the fallback in usedMs; verdict has one rule per kind.
  assert.equal(verdict.length, 2);
  assert.equal(verdict(clock(45_000, 43_500), 'timeout'), 'normal'); // 1.5 s left: accepted
  assert.equal(verdict(clock(45_000, 10_000), 'answer'), 'normal');
  assert.equal(verdict(clock(45_000, 48_000), 'answer'), 'forceTimeout');
});

test('budgetFor: timed image sessions get 15 s per image question; anything else is untimed', () => {
  assert.equal(budgetFor('image', true, ['image', 'image', 'image']), 45_000);
  assert.equal(budgetFor('image', false, ['image', 'image', 'image']), null);
  assert.equal(budgetFor('review', true, ['image', 'flashcard']), null);
  assert.equal(budgetFor('match', true, ['match']), null);
  assert.equal(budgetFor('image', true, []), null);
  assert.equal(budgetFor('lookalike', true, ['image', 'image']), 2 * PER_QUESTION_MS);
  assert.equal(budgetFor('lookalike', true, ['image', 'image', 'image']), 3 * PER_QUESTION_MS);
  assert.equal(budgetFor('lookalike', false, ['image']), null);
  assert.equal(budgetFor('flashcard', true, ['image']), null);
});

test('questionClock: runs from shownAt; never shown has used nothing; a future shownAt neither', () => {
  assert.deepEqual(questionClock(10_000, at(0), T0 + 2_400), {
    budgetMs: 10_000,
    usedMs: 2_400,
    remainingMs: 7_600,
  });
  // Time used is not capped: the grace check needs it.
  assert.deepEqual(questionClock(10_000, at(0), T0 + 12_001), {
    budgetMs: 10_000,
    usedMs: 12_001,
    remainingMs: 0,
  });
  const untouched = { budgetMs: 10_000, usedMs: 0, remainingMs: 10_000 };
  assert.deepEqual(questionClock(10_000, null, T0 + 60_000), untouched);
  assert.deepEqual(questionClock(10_000, at(5_000), T0), untouched);
});

test('quickPoints: base 10 plus whole seconds left (0 to 9); nothing for a wrong answer', () => {
  const left = (used: number) => questionClock(10_000, at(0), T0 + used);
  assert.deepEqual(quickPoints(true, left(2_400), true), { base: 10, speed: 7 });
  assert.deepEqual(quickPoints(true, left(0), true), { base: 10, speed: 9 });
  assert.deepEqual(quickPoints(true, left(1), true), { base: 10, speed: 9 });
  assert.deepEqual(quickPoints(true, left(9_001), true), { base: 10, speed: 0 });
  assert.deepEqual(quickPoints(true, left(11_000), true), { base: 10, speed: 0 });
  assert.deepEqual(quickPoints(true, left(0), false), { base: 10, speed: 0 });
  assert.deepEqual(quickPoints(true, undefined, true), { base: 10, speed: 0 });
  assert.deepEqual(quickPoints(false, left(1), true), { base: 0, speed: 0 });
});
