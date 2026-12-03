import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, MIN_ATTEMPTS, MIN_LEARNERS, windowStart, type ReportRow } from './report';

const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const DAY = 86_400_000;
const iso = (msAgo: number) => new Date(NOW - msAgo).toISOString();
let seq = 0;
const row = (over: Partial<ReportRow> = {}): ReportRow => ({
  userId: 'u1',
  sessionId: 's' + seq++,
  targetId: 't1',
  skill: 'name:vi',
  mode: 'flashcard',
  attemptNumber: 1,
  correct: false,
  skipped: false,
  selfRated: false,
  label: 'Cá ngừ',
  at: iso(DAY),
  ...over,
});
/** n rows of one target spread over the given learners (round robin). */
const rows = (n: number, learners: string[], over: Partial<ReportRow> = {}) =>
  Array.from({ length: n }, (_, i) => row({ userId: learners[i % learners.length], ...over }));

test('thresholds are 3 attempts and 2 learners', () => {
  assert.equal(MIN_ATTEMPTS, 3);
  assert.equal(MIN_LEARNERS, 2);
  assert.deepEqual(buildReport(rows(2, ['u1', 'u2']), NOW, '30').weakest, []);
  assert.deepEqual(buildReport(rows(5, ['u1']), NOW, '30').weakest, []);
  const r = buildReport(rows(3, ['u1', 'u2']), NOW, '30');
  assert.deepEqual(r.weakest, [
    {
      targetId: 't1',
      skill: 'name:vi',
      label: 'Cá ngừ',
      learners: 2,
      attempts: 3,
      wrong: 3,
      wrongRate: 1,
    },
  ]);
});

test('retries, skipped and self-rated rows never count', () => {
  const base = rows(2, ['u1', 'u2']);
  for (const extra of [{ attemptNumber: 2 }, { skipped: true }, { selfRated: true }]) {
    const r = buildReport([...base, row({ userId: 'u3', ...extra })], NOW, '30');
    assert.deepEqual(r.weakest, [], JSON.stringify(extra));
    assert.equal(r.summary.accuracyBySkill[0].attempts, 2, JSON.stringify(extra));
  }
});

test('the same learner is counted once in learners', () => {
  const r = buildReport(rows(4, ['u1', 'u2', 'u1', 'u1']), NOW, '30');
  assert.equal(r.weakest[0].learners, 2);
  assert.equal(r.weakest[0].attempts, 4);
});

test('wrongRate is wrong / attempts rounded to 3 decimals', () => {
  const r = buildReport(
    [...rows(2, ['u1', 'u2'], { correct: true }), row({ userId: 'u3' })],
    NOW,
    '30',
  );
  assert.equal(r.weakest[0].wrong, 1);
  assert.equal(r.weakest[0].wrongRate, 0.333);
  const twoThirds = buildReport(
    [...rows(2, ['u1', 'u2']), row({ userId: 'u3', correct: true })],
    NOW,
    '30',
  );
  assert.equal(twoThirds.weakest[0].wrongRate, 0.667);
});

test('ordering: rate desc, then attempts desc, then label asc (Vietnamese collation)', () => {
  const t = (targetId: string, label: string, n: number, wrong: number) =>
    Array.from({ length: n }, (_, i) =>
      row({ targetId, label, userId: 'u' + (i % 2), correct: i >= wrong }),
    );
  const r = buildReport(
    [
      ...t('half', 'Mực', 4, 2), // 0.5
      ...t('all3', 'Tôm', 3, 3), // 1, 3 attempts
      ...t('all4', 'Ốc', 4, 4), // 1, 4 attempts
      ...t('d', 'Đuối', 3, 3), // 1, 3 attempts; Đ after C, before T in Vietnamese
      ...t('c', 'Cua', 3, 3), // 1, 3 attempts
    ],
    NOW,
    '30',
  );
  assert.deepEqual(
    r.weakest.map((w) => w.targetId),
    ['all4', 'c', 'd', 'all3', 'half'],
  );
});

test('a target and skill pair is one row; its label is the label of its latest row', () => {
  const r = buildReport(
    [
      row({ userId: 'u1', label: 'Tên cũ', at: iso(3 * DAY) }),
      row({ userId: 'u2', label: 'Tên mới', at: iso(1 * DAY) }),
      row({ userId: 'u1', label: 'Tên giữa', at: iso(2 * DAY) }),
      ...rows(3, ['u1', 'u2'], { skill: 'name:en', label: 'Other skill' }),
    ],
    NOW,
    '30',
  );
  const vi = r.weakest.find((w) => w.skill === 'name:vi');
  assert.equal(vi?.label, 'Tên mới');
  assert.equal(r.weakest.length, 2);
});

test('at most 50 rows', () => {
  const many: ReportRow[] = [];
  for (let i = 0; i < 60; i++)
    many.push(...rows(3, ['u1', 'u2'], { targetId: 't' + String(i).padStart(2, '0') }));
  const r = buildReport(many, NOW, '30');
  assert.equal(r.weakest.length, 50);
  assert.equal(r.weakest[49].targetId, 't49'); // same rate and attempts: label tie, then id
});

// NOW is 19:00 on 30/11 in Vietnam (UTC+7). "7 days" = 24/11 to 30/11 in Vietnam, starting at
// 24/11 00:00 VN = 23/11 17:00 UTC; "30 days" = 01/11 to 30/11, starting at 31/10 17:00 UTC.
const VN7 = Date.parse('2026-11-23T17:00:00.000Z');
const VN30 = Date.parse('2026-10-31T17:00:00.000Z');
const atMs = (ms: number) => new Date(ms).toISOString();

test('windowStart: Vietnam midnight starting 7 or 30 calendar days including today; all is null', () => {
  assert.equal(windowStart(NOW, '7'), VN7);
  assert.equal(windowStart(NOW, '30'), VN30);
  assert.equal(windowStart(NOW, 'all'), null);
  // 23:59 VN on 30/11 and 00:00 VN on 01/12: the window moves at Vietnam midnight, not UTC.
  assert.equal(windowStart(Date.parse('2026-11-30T16:59:59.999Z'), '7'), VN7);
  assert.equal(windowStart(Date.parse('2026-11-30T17:00:00.000Z'), '7'), VN7 + DAY);
});

test('window: 7 and 30 Vietnam calendar days by `at` (midnight edge inside), all keeps everything', () => {
  const edge7 = rows(3, ['u1', 'u2'], { targetId: 'edge7', at: atMs(VN7) });
  const out7 = rows(3, ['u1', 'u2'], { targetId: 'out7', at: atMs(VN7 - 1) });
  const old = rows(3, ['u1', 'u2'], { targetId: 'old', at: atMs(VN30 - 1) });
  const all = [...edge7, ...out7, ...old];
  const ids = (days: '7' | '30' | 'all') =>
    buildReport(all, NOW, days)
      .weakest.map((w) => w.targetId)
      .sort();
  assert.deepEqual(ids('7'), ['edge7']);
  assert.deepEqual(ids('30'), ['edge7', 'out7']);
  assert.deepEqual(ids('all'), ['edge7', 'old', 'out7']);
  assert.equal(buildReport(all, NOW, '7').days, '7');
});

test('activeLearners7d: 7 Vietnam calendar days including today, like the learner table', () => {
  const data = [
    row({ userId: 'u1', at: atMs(VN7) }), // 24/11 00:00 VN: inside
    row({ userId: 'u2', at: atMs(VN7 - 1) }), // 23/11 23:59:59.999 VN: outside
    row({ userId: 'u3', at: iso(0) }),
  ];
  for (const days of ['7', '30', 'all'] as const)
    assert.equal(buildReport(data, NOW, days).summary.activeLearners7d, 2, days);
});

test('summary: active learners over 7 days whatever the window; sessions and accuracy in window', () => {
  const data = [
    row({ userId: 'u1', sessionId: 'a', skill: 'name:vi', correct: true, at: iso(DAY) }),
    row({ userId: 'u1', sessionId: 'a', skill: 'name:en', correct: false, at: iso(DAY) }),
    row({ userId: 'u2', sessionId: 'b', skill: 'name:vi', correct: false, at: iso(6 * DAY) }),
    row({ userId: 'u3', sessionId: 'c', skill: 'name:vi', correct: true, at: iso(20 * DAY) }),
    row({ userId: 'u4', sessionId: 'd', skill: 'image', correct: true, at: iso(40 * DAY) }),
  ];
  const r7 = buildReport(data, NOW, '7');
  assert.equal(r7.summary.activeLearners7d, 2);
  assert.equal(r7.summary.sessions, 2);
  assert.deepEqual(r7.summary.accuracyBySkill, [
    { skill: 'name:en', attempts: 1, correct: 0 },
    { skill: 'name:vi', attempts: 2, correct: 1 },
  ]);
  const r30 = buildReport(data, NOW, '30');
  assert.equal(r30.summary.activeLearners7d, 2);
  assert.equal(r30.summary.sessions, 3);
  const all = buildReport(data, NOW, 'all');
  assert.equal(all.summary.activeLearners7d, 2);
  assert.equal(all.summary.sessions, 4);
  assert.deepEqual(all.summary.accuracyBySkill, [
    { skill: 'image', attempts: 1, correct: 1 },
    { skill: 'name:en', attempts: 1, correct: 0 },
    { skill: 'name:vi', attempts: 3, correct: 2 },
  ]);
  assert.equal(all.generatedAt, new Date(NOW).toISOString());
});

test('empty input: zeros and an empty list', () => {
  assert.deepEqual(buildReport([], NOW, 'all'), {
    days: 'all',
    generatedAt: new Date(NOW).toISOString(),
    summary: { activeLearners7d: 0, sessions: 0, accuracyBySkill: [] },
    weakest: [],
  });
});

test('no learner identity in the report', () => {
  const r = buildReport(rows(6, ['learner-secret-1', 'learner-secret-2']), NOW, 'all');
  assert.ok(!/learner-secret/.test(JSON.stringify(r)));
});
