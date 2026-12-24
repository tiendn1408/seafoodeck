import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import type { ApiQuestion } from '../../../pilot/api';
import { mount, unmountAll } from '../../testDom';
import { adoptServerTime, resetServerClockForTests } from '../serverClock';
import { questionClockKey, useQuestionClock } from './useQuestionClock';

let shown: string[];
let left: number;
beforeEach(() => {
  shown = [];
  left = 9000;
  resetServerClockForTests();
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      shown.push(String(url));
      return Promise.resolve(
        new Response(JSON.stringify({ budgetMs: 10000, usedMs: 10000 - left, remainingMs: left })),
      );
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetServerClockForTests();
});

const question = (
  id: string,
  quick: ApiQuestion['quick'],
  extra: Partial<ApiQuestion> = {},
): ApiQuestion => ({ id, type: 'image', prompt: 'p', unavailable: false, quick, ...extra });

let view: { remainingMs: number | null; expired: boolean };
function Probe({ q, ready }: { q: ApiQuestion; ready: boolean }) {
  const v = useQuestionClock('g1', q, ready);
  return <output data-left={String(v.remainingMs)} data-out={String(v.expired)} />;
}
function start(q: ApiQuestion, ready: boolean) {
  const host = mount(<Probe q={q} ready={ready} />);
  const read = () => {
    const o = host.querySelector('output')!;
    view = {
      remainingMs: o.dataset.left === 'null' ? null : Number(o.dataset.left),
      expired: o.dataset.out === 'true',
    };
    return view;
  };
  return read;
}
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

describe('useQuestionClock', () => {
  it('waits for ready, then reports shown once and follows the server', async () => {
    const q = question('a', { limitMs: 10000, remainingMs: 10000 });
    const waiting = start(q, false);
    await tick(5000);
    expect(waiting()).toEqual({ remainingMs: 10000, expired: false });
    expect(shown).toEqual([]);
    unmountAll();
    const read = start(q, true);
    await tick(0);
    expect(shown).toEqual(['/api/v1/learning/sessions/g1/questions/a/shown']);
    expect(read().remainingMs).toBe(9000);
    await tick(4000);
    expect(read().remainingMs).toBe(5000);
    await tick(5000);
    expect(read()).toEqual({ remainingMs: 0, expired: true });
    expect(shown).toHaveLength(1);
  });
  it('is null and silent while untimed', async () => {
    const read = start(question('a', { limitMs: null, remainingMs: null }), true);
    await tick(20000);
    expect(read()).toEqual({ remainingMs: null, expired: false });
    expect(shown).toEqual([]);
  });
  it('keeps each question on its own clock', async () => {
    const a = start(question('a', { limitMs: 10000, remainingMs: 10000 }), true);
    await tick(4000);
    const b = start(question('b', { limitMs: 10000, remainingMs: 10000 }), false);
    expect(a().remainingMs).toBe(5000);
    expect(b().remainingMs).toBe(10000);
    act(() => adoptServerTime(questionClockKey('g1', 'a'), 3000));
    expect(a().remainingMs).toBe(3000);
    expect(b().remainingMs).toBe(10000);
  });
  it('an image reloaded with no time left expires only once it is ready', async () => {
    left = 0;
    const q = question('a', { limitMs: 10000, remainingMs: 0 });
    const waiting = start(q, false);
    await tick(1000);
    expect(waiting().expired).toBe(false);
    unmountAll();
    expect(start(q, true)().expired).toBe(true);
  });
  it('a listening question already on the server clock runs without being ready', async () => {
    left = 4000;
    const q = question('a', { limitMs: 10000, remainingMs: 4000 }, { type: 'listening' });
    const read = start(q, false);
    await tick(1000);
    expect(read().remainingMs).toBe(3000);
    await tick(3000);
    expect(read().expired).toBe(true);
  });
  it('leaving and coming back continues the same clock', async () => {
    left = 10000;
    const q = question('a', { limitMs: 10000, remainingMs: 10000 }, { type: 'listening' });
    start(q, true);
    await tick(2000);
    unmountAll();
    await tick(3000);
    const back = start(q, false);
    expect(back().remainingMs).toBe(5000);
    await tick(5000);
    expect(back().expired).toBe(true);
  });
  it('stops at the answer and never expires after it', async () => {
    const q = question('a', { limitMs: 10000, remainingMs: 10000 });
    let set: (x: ApiQuestion) => void = () => {};
    function Harness() {
      const [x, setX] = useState(q);
      useEffect(() => void (set = setX), []);
      return <Probe q={x} ready />;
    }
    const host = mount(<Harness />);
    await tick(2000);
    act(() => set({ ...q, result: {} as ApiQuestion['result'] }));
    await tick(20000);
    expect(host.querySelector('output')!.dataset).toMatchObject({ left: '7000', out: 'false' });
  });
});
