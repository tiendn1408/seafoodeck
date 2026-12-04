import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DAY, effectiveDueAt, scheduleReview } from './progress-review';
import type { ReviewAttempt, ReviewRow } from './progress-review';

interface Vector {
  name: string;
  steps: ReviewAttempt[];
  expected: Omit<ReviewRow, 'lastAttemptAt'>[];
}
const vectors = JSON.parse(
  readFileSync(join(__dirname, '../src/progress-review.vectors.json'), 'utf8'),
) as Vector[];

test('vectors cover the handwritten and 200 random cases', () => {
  assert.ok(vectors.length >= 208);
});

for (const v of vectors) {
  test(`parity vector: ${v.name}`, () => {
    let prev: ReviewRow | undefined;
    v.steps.forEach((s, i) => {
      prev = scheduleReview(prev, s);
      assert.deepEqual(prev, { ...v.expected[i], lastAttemptAt: s.at });
    });
  });
}

test('effectiveDueAt honours the latest attempt over a stale dueAt', () => {
  const t0 = Date.parse('2026-01-01T00:00:00.000Z');
  const at = (d: number) => new Date(t0 + d * DAY).toISOString();
  const base: ReviewAttempt = {
    sessionId: 's1',
    targetId: 't',
    skill: 'name',
    contentVersion: 'v1',
    attemptNumber: 1,
    correct: true,
    selfRated: false,
    isReview: false,
    at: at(0),
  };
  const first = scheduleReview(undefined, base);
  const second = scheduleReview(first, {
    ...base,
    sessionId: 's2',
    selfRated: true,
    isReview: true,
    at: at(2),
  });
  assert.equal(second.stage, 0);
  assert.equal(second.dueAt, at(1));
  assert.equal(effectiveDueAt(second), at(3));
});

const ladderBase: ReviewAttempt = {
  sessionId: 's0',
  targetId: 't',
  skill: 'name',
  contentVersion: 'v1',
  attemptNumber: 1,
  correct: true,
  selfRated: false,
  isReview: false,
  at: '2026-01-01T00:00:00.000Z',
};
function climb(steps: number): ReviewRow {
  let row = scheduleReview(undefined, ladderBase);
  for (let i = 0; i < steps; i++) {
    row = scheduleReview(row, {
      ...ladderBase,
      sessionId: `s${i + 1}`,
      isReview: true,
      at: row.dueAt,
    });
  }
  return row;
}

test('a correct review at stage 3 moves to stage 4 with a 30-day due date', () => {
  const at = climb(3);
  assert.equal(at.stage, 3);
  const next = scheduleReview(at, { ...ladderBase, sessionId: 'x', isReview: true, at: at.dueAt });
  assert.equal(next.stage, 4);
  assert.equal(next.dueAt, new Date(Date.parse(at.dueAt) + 30 * DAY).toISOString());
});

test('stage 5 stays at 5 and the due date is 60 days out', () => {
  const at = climb(5);
  assert.equal(at.stage, 5);
  const next = scheduleReview(at, { ...ladderBase, sessionId: 'x', isReview: true, at: at.dueAt });
  assert.equal(next.stage, 5);
  assert.equal(next.dueAt, new Date(Date.parse(at.dueAt) + 60 * DAY).toISOString());
});

test('a wrong answer at stage 5 resets to stage 0 and due in 1 day', () => {
  const at = climb(5);
  const next = scheduleReview(at, {
    ...ladderBase,
    sessionId: 'x',
    isReview: true,
    correct: false,
    at: at.dueAt,
  });
  assert.equal(next.stage, 0);
  assert.equal(next.dueAt, new Date(Date.parse(at.dueAt) + DAY).toISOString());
});
