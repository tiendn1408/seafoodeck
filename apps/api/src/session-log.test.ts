import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_WINDOW_MS,
  MAX_USER_AGENT,
  afterAnswer,
  clipUserAgent,
  deviceLabel,
  sessionStatus,
} from './session-log';

const UA = {
  iphoneSafari:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  iphoneFirefox:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15',
  iphoneEdge:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.2903.68 Mobile/15E148 Safari/605.1.15',
  iphoneZalo:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Zalo iOS/24.11.1',
  ipadSafari:
    'Mozilla/5.0 (iPad; CPU OS 17_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1',
  androidChrome:
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  androidEdge:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
  macSafari:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macChrome:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macFirefox:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
  windowsEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  windowsChrome:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  windowsFirefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  linuxFirefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  linuxChrome:
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

test('deviceLabel: browser and platform from common User-Agents', () => {
  const table: [string, string][] = [
    [UA.iphoneSafari, 'Safari · iPhone'],
    [UA.iphoneChrome, 'Chrome · iPhone'],
    [UA.iphoneFirefox, 'Firefox · iPhone'],
    [UA.iphoneEdge, 'Edge · iPhone'],
    [UA.ipadSafari, 'Safari · iPad'],
    [UA.androidChrome, 'Chrome · Android'],
    [UA.androidEdge, 'Edge · Android'],
    [UA.androidFirefox, 'Firefox · Android'],
    [UA.macSafari, 'Safari · Mac'],
    [UA.macChrome, 'Chrome · Mac'],
    [UA.macFirefox, 'Firefox · Mac'],
    [UA.windowsEdge, 'Edge · Windows'],
    [UA.windowsChrome, 'Chrome · Windows'],
    [UA.windowsFirefox, 'Firefox · Windows'],
    [UA.linuxFirefox, 'Firefox · Linux'],
    [UA.linuxChrome, 'Chrome · Linux'],
  ];
  for (const [ua, label] of table) assert.equal(deviceLabel(ua), label, ua);
});

test('deviceLabel: only one side known shows that side; nothing known is "Không rõ"', () => {
  // An in-app browser (Zalo) names no known browser: the platform alone.
  assert.equal(deviceLabel(UA.iphoneZalo), 'iPhone');
  assert.equal(deviceLabel('SomeBot/1.0 Firefox/99'), 'Firefox');
  for (const ua of ['', '   ', 'curl/8.7.1', 'node', null, undefined])
    assert.equal(deviceLabel(ua), 'Không rõ', String(ua));
});

test('clipUserAgent: trimmed and cut to 200 characters; missing is empty', () => {
  assert.equal(MAX_USER_AGENT, 200);
  assert.equal(clipUserAgent('  ' + UA.macSafari + '  '), UA.macSafari);
  assert.equal(clipUserAgent('x'.repeat(500)).length, 200);
  assert.equal(clipUserAgent(undefined), '');
  // A repeated header arrives as an array: the first value is kept.
  assert.equal(clipUserAgent([UA.macSafari, 'other']), UA.macSafari);
});

const NOW = Date.parse('2026-12-03T10:00:00.000Z');
const ago = (ms: number) => new Date(NOW - ms);

test('sessionStatus: ended rows by reason; open rows by the 30 min activity window', () => {
  assert.equal(ACTIVE_WINDOW_MS, 30 * 60_000);
  const open = (idle: number) => ({ endedAt: null, endReason: null, lastActivityAt: ago(idle) });
  assert.equal(sessionStatus(open(0), NOW), 'active');
  assert.equal(sessionStatus(open(ACTIVE_WINDOW_MS), NOW), 'active');
  assert.equal(sessionStatus(open(ACTIVE_WINDOW_MS + 1), NOW), 'abandoned');
  const ended = (endReason: string) => ({
    endedAt: ago(2 * ACTIVE_WINDOW_MS),
    endReason,
    lastActivityAt: ago(2 * ACTIVE_WINDOW_MS),
  });
  assert.equal(sessionStatus(ended('completed'), NOW), 'completed');
  assert.equal(sessionStatus(ended('timeout'), NOW), 'timeout');
  // An ended session is never "active", even seconds after its last answer.
  assert.equal(
    sessionStatus({ endedAt: ago(0), endReason: 'completed', lastActivityAt: ago(0) }, NOW),
    'completed',
  );
});

test('afterAnswer: counts one answer, ends on the last one', () => {
  const at = new Date(NOW);
  const log = { questionCount: 3, answeredCount: 0, timedOutCount: 0, timed: false, endedAt: null };
  assert.deepEqual(afterAnswer(log, { timedOut: false, at }), {
    lastActivityAt: at,
    answeredCount: 1,
    timedOutCount: 0,
  });
  assert.deepEqual(afterAnswer({ ...log, answeredCount: 2 }, { timedOut: false, at }), {
    lastActivityAt: at,
    answeredCount: 3,
    timedOutCount: 0,
    endedAt: at,
    endReason: 'completed',
  });
});

test('afterAnswer: a timed session closed by a timed-out answer ends "timeout"', () => {
  const at = new Date(NOW);
  const timed = {
    questionCount: 3,
    answeredCount: 1,
    timedOutCount: 1,
    timed: true,
    endedAt: null,
  };
  // A timeout that is not the last answer only counts.
  assert.deepEqual(afterAnswer(timed, { timedOut: true, at }), {
    lastActivityAt: at,
    answeredCount: 2,
    timedOutCount: 2,
  });
  assert.equal(
    afterAnswer({ ...timed, answeredCount: 2 }, { timedOut: true, at }).endReason,
    'timeout',
  );
  // Last answer in time on a timed session (an earlier one timed out): completed.
  assert.equal(
    afterAnswer({ ...timed, answeredCount: 2 }, { timedOut: false, at }).endReason,
    'completed',
  );
  // Untimed (old web) client timeouts are counted but never end the session as "timeout".
  const untimed = { ...timed, timed: false, answeredCount: 2 };
  const r = afterAnswer(untimed, { timedOut: true, at });
  assert.equal(r.endReason, 'completed');
  assert.equal(r.timedOutCount, 2);
});

test('afterAnswer: a quick session ends "completed" even when its last answer timed out', () => {
  const at = new Date(NOW);
  const log = { questionCount: 3, answeredCount: 2, timedOutCount: 0, timed: true, endedAt: null };
  const r = afterAnswer(log, { timedOut: true, at, quick: true });
  assert.equal(r.endReason, 'completed');
  assert.equal(r.timedOutCount, 1);
  assert.equal(afterAnswer(log, { timedOut: true, at, quick: false }).endReason, 'timeout');
});

test('afterAnswer: an already ended log keeps its end', () => {
  const at = new Date(NOW);
  const r = afterAnswer(
    { questionCount: 1, answeredCount: 1, timedOutCount: 0, timed: false, endedAt: ago(5) },
    { timedOut: false, at },
  );
  assert.equal(r.endedAt, undefined);
  assert.equal(r.endReason, undefined);
});
