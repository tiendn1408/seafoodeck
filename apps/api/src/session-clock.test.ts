import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GRACE_MS,
  PER_QUESTION_MS,
  REJECT_TIMEOUT_MS,
  budgetFor,
  clockOf,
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
  assert.equal(usedMs(rows, T0 + 60_000), 10_000);
});

test('usedMs: time between questions (feedback, image load) is not counted', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(5_000) },
    // 55 s on the feedback screen and loading the next image
    { shownAt: at(60_000), answeredAt: at(63_000) },
  ];
  assert.equal(usedMs(rows, T0 + 120_000), 8_000);
});

test('usedMs: the open (shown, unanswered) question counts up to now', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(5_000) },
    { shownAt: at(10_000), answeredAt: null },
  ];
  assert.equal(usedMs(rows, T0 + 17_000), 12_000);
});

test('usedMs: a never-shown question is never charged, answered or not', () => {
  const rows = [
    { shownAt: null, answeredAt: at(50_000) },
    { shownAt: null, answeredAt: null },
  ];
  assert.equal(usedMs(rows, T0 + 100_000), 0);
});

test('usedMs: overlapping intervals (two tabs) are counted once', () => {
  const rows = [
    { shownAt: at(0), answeredAt: at(10_000) },
    { shownAt: at(5_000), answeredAt: at(12_000) },
  ];
  assert.equal(usedMs(rows, T0 + 20_000), 12_000);
});

test('usedMs: an answer before shownAt (clock skew) or a future shownAt adds nothing', () => {
  assert.equal(usedMs([{ shownAt: at(5_000), answeredAt: at(1_000) }], T0 + 9_000), 0);
  assert.equal(usedMs([{ shownAt: at(5_000), answeredAt: null }], T0 + 1_000), 0);
});

test('clockOf: remaining is budget minus used, never negative', () => {
  const rows = [{ shownAt: at(0), answeredAt: null }];
  assert.deepEqual(clockOf(30_000, rows, T0 + 10_000), {
    budgetMs: 30_000,
    usedMs: 10_000,
    remainingMs: 20_000,
  });
  assert.deepEqual(clockOf(30_000, rows, T0 + 45_000), {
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

test('verdict timeout on a never-shown question: accepted only once the clock is expired', () => {
  assert.equal(verdict(clock(45_000, 43_000), 'timeout', false), 'rejectTimeout');
  assert.equal(verdict(clock(45_000, 44_999), 'timeout', false), 'rejectTimeout');
  assert.equal(verdict(clock(45_000, 45_000), 'timeout', false), 'normal');
  // A never-shown answer is still forced once the whole session clock is past grace.
  assert.equal(verdict(clock(45_000, 10_000), 'answer', false), 'normal');
  assert.equal(verdict(clock(45_000, 48_000), 'answer', false), 'forceTimeout');
});

test('budgetFor: timed image sessions get 15 s per image question; anything else is untimed', () => {
  assert.equal(budgetFor('image', true, ['image', 'image', 'image']), 45_000);
  assert.equal(budgetFor('image', false, ['image', 'image', 'image']), null);
  assert.equal(budgetFor('review', true, ['image', 'flashcard']), null);
  assert.equal(budgetFor('match', true, ['match']), null);
  assert.equal(budgetFor('image', true, []), null);
});
