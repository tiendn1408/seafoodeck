import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reportShown, resetServerClockForTests, SHOWN_RETRY_MS } from './serverClock';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
let calls: string[];
let answers: Array<() => Promise<Response>>;

beforeEach(() => {
  calls = [];
  answers = [];
  resetServerClockForTests();
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      calls.push(`${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`);
      const next = answers.shift();
      return next
        ? next()
        : Promise.resolve(json({ budgetMs: 45000, usedMs: 0, remainingMs: 45000 }));
    }),
  );
});
afterEach(() => {
  resetServerClockForTests();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = () => vi.advanceTimersByTimeAsync(0);
const offline = () => Promise.reject(new TypeError('Failed to fetch'));
const SHOWN = 'POST /learning/sessions/g1/questions/a/shown';

describe('reportShown', () => {
  it('posts once per question, even when asked again', async () => {
    reportShown('g1', 'a')();
    await settle();
    reportShown('g1', 'a')();
    await settle();
    expect(calls).toEqual([SHOWN]);
  });

  it('two callers at once share one request', async () => {
    const one = reportShown('g1', 'a');
    one();
    const two = reportShown('g1', 'a');
    await settle();
    two();
    expect(calls).toEqual([SHOWN]);
  });

  it('retries a network failure quietly, with growing delays, until it lands', async () => {
    answers.push(offline, offline);
    const release = reportShown('g1', 'a');
    await settle();
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SHOWN_RETRY_MS[0] - 1);
    expect(calls).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(SHOWN_RETRY_MS[1]);
    expect(calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(3);
    release();
  });

  it('stops retrying once nobody wants it (the question was answered)', async () => {
    answers.push(offline);
    const release = reportShown('g1', 'a');
    await settle();
    release();
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(1);
  });

  it('a 4xx is not retried', async () => {
    answers.push(() => Promise.resolve(json({ message: 'Lượt học này không tính giờ.' }, 400)));
    const release = reportShown('g1', 'a');
    await vi.advanceTimersByTimeAsync(60000);
    expect(calls).toHaveLength(1);
    release();
  });
});
