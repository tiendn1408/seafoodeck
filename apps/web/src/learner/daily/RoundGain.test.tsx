// What a round earned, on the summary screen of every mode.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, StrictMode, useState } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ApiQuestion, Game, MeDaily, Score } from '../../pilot/api';
import { Study } from '../study/Study';
import { disposeAll } from '../study/submitQueues';
import { RoundGain } from './RoundGain';
import { clearMe, useMe } from '../meStore';
import { button, click, mount, unmountAll } from '../testDom';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
type Round = NonNullable<MeDaily['round']>;
const round = (extra: Partial<Round> = {}): Round => ({
  points: 139,
  goalReached: false,
  goalDay: null,
  goalIsToday: false,
  quests: [],
  levelUp: null,
  day: '2026-12-25',
  isToday: true,
  answered: 7,
  goal: 10,
  ...extra,
});
const daily = (r: MeDaily['round'] = round()): MeDaily => ({
  goal: 10,
  answeredToday: 7,
  points: 2049,
  level: { name: 'Thủy thủ trưởng', from: 2000, next: { name: 'Thuyền phó', from: 6000 } },
  days: [],
  quests: [],
  round: r,
});
const everything = round({
  goalReached: true,
  goalDay: '2026-12-25',
  goalIsToday: true,
  answered: 10,
  quests: [
    { code: 'review5', label: 'Ôn tập 5 câu', points: 30 },
    { code: 'goodRound', label: 'Đúng 8 câu trong một lượt', points: 30 },
  ],
  levelUp: 'Thủy thủ trưởng',
});

const score = (questionId: string, selfRated: boolean): Score => ({
  answered: true,
  skipped: false,
  correct: true,
  selfRated,
  questionId,
  targetId: 't-' + questionId,
  targetLabel: 'Cá tuyết',
  skill: 'name:en',
  contentVersion: 'rel-1',
  explanation: '',
  points: { base: 10, speed: 4 },
  progress: [],
});
const card = (id: string, done = false): ApiQuestion => ({
  id,
  type: 'flashcard',
  prompt: 'Tên tiếng Anh',
  front: 'Cá tuyết',
  unavailable: false,
  ...(done ? { result: score(id, true) } : {}),
});
const quick = (id: string, done = false): ApiQuestion => ({
  id,
  type: 'image',
  prompt: 'Nhìn hình, chọn đúng loài',
  options: [
    { id: 'o1', label: 'Cá tuyết' },
    { id: 'o2', label: 'Cá hồi' },
  ],
  quick: { limitMs: 10000, remainingMs: 10000 },
  unavailable: false,
  ...(done ? { result: score(id, false) } : {}),
});
const game = (mode: string, questions: ApiQuestion[]): Game => ({
  id: 'g1',
  releaseId: 'rel-1',
  internal: true,
  mode,
  expiresAt: '2030-01-01T00:00:00.000Z',
  questions,
});
const doneCards = () => game('flashcard', [card('q1', true), card('q2', true)]);
const doneQuick = () => game('image', [quick('q1', true), quick('q2', true)]);

const PATH = 'GET /me/daily?session=g1';
let calls: string[];
let reply: () => Promise<Response>;
let attempts: ((r: Response) => void)[];
const asked = () => calls.filter((c) => c.includes('/me')).length;
beforeEach(() => {
  clearMe();
  calls = [];
  attempts = [];
  reply = () => Promise.resolve(json(daily()));
  localStorage.clear();
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push(key);
      if (key === PATH) return reply();
      if (key.endsWith('/attempts')) return new Promise<Response>((r) => attempts.push(r));
      if (key.endsWith('/reveal'))
        return Promise.resolve(
          json({ label: 'Cod', pronunciation: null, source: '', audio: null }),
        );
      return Promise.resolve(json({ message: 'unrouted ' + key }, 404));
    }),
  );
});
afterEach(() => {
  unmountAll();
  disposeAll();
  vi.unstubAllGlobals();
  localStorage.clear();
});
const tick = (ms = 150) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
let replays: number;
function Host({ initial, kind }: { initial: Game; kind: 'student' | 'trial' }) {
  const [g, setG] = useState(initial);
  return (
    <Study
      game={g}
      userKind={kind}
      userId={kind === 'student' ? 'u1' : undefined}
      onChange={setG}
      onRetry={() => {}}
      onReplay={() => void replays++}
      pending={false}
    />
  );
}
async function open(g: Game, kind: 'student' | 'trial' = 'student') {
  replays = 0;
  const host = mount(<Host initial={g} kind={kind} />);
  await tick();
  return host;
}
const gain = (host: HTMLElement) => host.querySelector<HTMLElement>('.round-gain');
const lines = (host: HTMLElement) =>
  [...host.querySelectorAll('.round-gain li')].map((x) => x.textContent!.trim());

describe('RoundGain: figures', () => {
  it.each([
    ['a flashcard round', doneCards],
    ['a quick round', doneQuick],
  ])('%s shows points, total and the day towards the goal', async (_, make) => {
    const host = await open(make());
    expect(host.querySelector('.round-gain-points')!.textContent).toBe('+139 điểm · tổng 2.049');
    expect(host.querySelector('.goal-bar')!.textContent).toBe('Hôm nay 7/10 câu');
    expect(lines(host)).toEqual([]);
    // Directly under the session figures, above the actions.
    expect(gain(host)!.previousElementSibling!.className).toBe('haul-figures');
    const actions = host.querySelector('.haul-actions')!;
    expect(gain(host)!.compareDocumentPosition(actions) & 4).toBe(4);
  });
  it('a round without points shows the total only', async () => {
    reply = () => Promise.resolve(json(daily(round({ points: 0 }))));
    const host = await open(doneQuick());
    expect(host.querySelector('.round-gain-points')!.textContent).toBe('Tổng 2.049 điểm');
    expect(gain(host)!.textContent).not.toContain('+0');
  });
  it('the large quick score stays the round’s own points', async () => {
    reply = () => Promise.resolve(json(daily(everything)));
    const host = await open(doneQuick());
    expect(host.querySelector('.haul-points')!.textContent).toBe('28 điểm');
  });
});

describe('RoundGain: achievements', () => {
  it('has one line with an icon for the goal, each quest and the level', async () => {
    reply = () => Promise.resolve(json(daily(everything)));
    const host = await open(doneQuick());
    expect(lines(host)).toEqual([
      'Đạt mục tiêu hôm nay',
      'Ôn tập 5 câu +30',
      'Đúng 8 câu trong một lượt +30',
      'Lên cấp Thủy thủ trưởng',
    ]);
    for (const li of host.querySelectorAll('.round-gain li'))
      expect(li.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelectorAll('.round-gain [data-level]')).toHaveLength(1);
  });
  it('a round of another day is labelled by its date, whatever the device time zone', async () => {
    reply = () =>
      Promise.resolve(json(daily({ ...everything, isToday: false, goalIsToday: false })));
    const host = await open(doneCards());
    expect(host.querySelector('.goal-bar')!.textContent).toBe('Ngày 25/12 10/10 câu');
    expect(lines(host)[0]).toBe('Đạt mục tiêu ngày 25/12');
    expect(gain(host)!.textContent!.toLowerCase()).not.toContain('hôm nay');
  });
  it('a goal reached before midnight is dated, beside the new day’s bar', async () => {
    const mix = { ...everything, day: '2026-12-26', answered: 2, goalIsToday: false };
    reply = () => Promise.resolve(json(daily(mix)));
    const host = await open(doneQuick());
    expect(host.querySelector('.goal-bar')!.textContent).toBe('Hôm nay 2/10 câu');
    expect(lines(host)[0]).toBe('Đạt mục tiêu ngày 25/12');
  });
  it('the level effect lasts at most a second and is off under reduced motion', () => {
    const css = readFileSync(resolve(__dirname, 'daily.css'), 'utf8');
    const ms = [...css.matchAll(/animation:[^;]*?(\d+)ms/g)].map((m) => +m[1]);
    expect(ms.length).toBeGreaterThan(0);
    expect(Math.max(...ms)).toBeLessThanOrEqual(1000);
    const reduced = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));
    expect(reduced).toMatch(/\.round-gain \[data-level\][^{]*\{\s*animation: none/);
  });
});

describe('RoundGain: loading', () => {
  it('asks once, also in StrictMode, and never through the /me/daily path', async () => {
    mount(
      <StrictMode>
        <Host initial={doneCards()} kind="student" />
      </StrictMode>,
    );
    await tick();
    expect(calls.filter((c) => c.includes('/me'))).toEqual([PATH]);
  });
  it('holds the space while loading and never blocks "Chơi lại"', async () => {
    let release!: (r: Response) => void;
    reply = () => new Promise((r) => (release = r));
    const host = await open(doneQuick());
    const box = gain(host)!;
    expect(box.hasAttribute('data-reserved')).toBe(true);
    expect(box.getAttribute('role')).toBe('status');
    expect(box.textContent).toBe('');
    expect(button(host, 'Chơi lại').disabled).toBe(false);
    await click(button(host, 'Chơi lại'));
    expect(replays).toBe(1);
    release(json(daily()));
    await tick();
    // The same live region, filled once.
    expect(gain(host)).toBe(box);
    expect(box.textContent).toContain('+139 điểm');
  });
  describe('with fake timers', () => {
    beforeEach(() => void vi.useFakeTimers());
    afterEach(() => void vi.useRealTimers());
    const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
    it.each([
      ['takes its real height when the answer comes within a second', 990, false],
      ['keeps the reserved height when it comes later', 1010, true],
    ])('%s', async (_, ms, kept) => {
      function Late() {
        const [here, setHere] = useState(false);
        return (
          <>
            <button onClick={() => setHere(true)}>đến</button>
            <RoundGain gain={here ? daily() : 'loading'} />
          </>
        );
      }
      const host = mount(<Late />);
      const late = gain(host)!;
      expect(late.hasAttribute('data-reserved')).toBe(true);
      await pass(ms);
      act(() => button(host, 'đến').click());
      expect(late.textContent).toContain('+139 điểm');
      expect(late.hasAttribute('data-reserved')).toBe(kept);
      await pass(3000);
      expect(late.hasAttribute('data-reserved')).toBe(kept);
    });
    it('reveals an answer that was already there only after the region exists', async () => {
      const host = mount(<RoundGain gain={daily()} />);
      const body = host.querySelector('.round-gain-body')!;
      expect(body.hasAttribute('data-live')).toBe(false);
      await pass(99);
      expect(body.hasAttribute('data-live')).toBe(false);
      await pass(1);
      expect(body.hasAttribute('data-live')).toBe(true);
    });
  });
  it.each([
    ['a failure', () => Promise.resolve(json({ message: 'Lỗi' }, 500))],
    ['no such round', () => Promise.resolve(json(daily(null)))],
  ])('%s hides the block and keeps the rest', async (_, answer) => {
    reply = answer;
    const host = await open(doneQuick());
    expect(asked()).toBe(1);
    expect(gain(host)).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(button(host, 'Chơi lại').disabled).toBe(false);
    expect(host.querySelector('.haul-figures')).not.toBeNull();
  });
  it('a trial learner asks nothing and sees nothing', async () => {
    for (const g of [doneCards(), doneQuick()]) {
      const host = await open(g, 'trial');
      expect(gain(host)).toBeNull();
    }
    expect(asked()).toBe(0);
  });
  it('a quick round asks only after the last answer is stored, and is ready for the summary', async () => {
    const host = await open(game('image', [quick('q1', true), quick('q2')]));
    await tick(350);
    await click(button(host, 'Cá tuyết'));
    await tick();
    expect(attempts).toHaveLength(1);
    expect(asked()).toBe(0);
    attempts[0](json(score('q2', false)));
    await tick();
    expect(asked()).toBe(1);
    await tick(1300);
    // Known before the summary opened: its real height from the start, nothing reserved.
    expect(gain(host)!.hasAttribute('data-reserved')).toBe(false);
    expect(gain(host)!.textContent).toContain('+139 điểm');
    expect(asked()).toBe(1);
  });
  it('a flashcard round asks only once every rating is saved', async () => {
    const host = await open(game('flashcard', [card('q1', true), card('q2')]));
    await click(button(host, 'Chạm để lật thẻ'));
    await tick();
    await click(button(host, 'Đã nhớ'));
    await click(button(host, 'Xem tổng kết'));
    await tick();
    expect(host.textContent).toContain('Đang lưu…');
    expect(asked()).toBe(0);
    attempts[0](json(score('q2', true)));
    await tick();
    expect(asked()).toBe(1);
    expect(gain(host)!.textContent).toContain('+139 điểm');
  });
});

describe('RoundGain: the shared /me/daily figures', () => {
  function Total({ userId }: { userId: string }) {
    const { data } = useMe<MeDaily>('/me/daily', userId);
    return <output>{JSON.stringify(data)}</output>;
  }
  const seen = (host: HTMLElement) => JSON.parse(host.querySelector('output')!.textContent!);
  it('Home starts from the summary’s total, without `round`, for that student only', async () => {
    await open(doneQuick());
    unmountAll();
    // Home's own request has not answered yet: 404 here, so only the cache can speak.
    const mine = mount(<Total userId="u1" />);
    const own = daily();
    delete own.round;
    expect(seen(mine)).toEqual(own);
    expect(seen(mount(<Total userId="u2" />))).toBeNull();
  });
});
