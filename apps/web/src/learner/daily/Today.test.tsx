import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GoalBar } from './GoalBar';
import { Today } from './Today';
import { clearMe, refreshMe } from '../meStore';
import { button, click, mount, unmountAll } from '../testDom';
import type { MeDaily, MeProgress } from '../../pilot/api';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const quest = (code: string, label: string, done: number, target: number, completed = false) => ({
  code,
  label,
  done,
  target,
  points: 30,
  completed,
});
const daily = (extra: Partial<MeDaily> = {}): MeDaily => ({
  goal: 10,
  answeredToday: 7,
  points: 1240,
  level: { name: 'Thuyền viên', from: 500, next: { name: 'Thủy thủ trưởng', from: 2000 } },
  days: [],
  quests: [
    quest('review5', 'Ôn tập 5 câu', 3, 5),
    quest('twoGames', 'Chơi 2 kiểu bài khác nhau', 2, 2, true),
    // Never read the tick from the numbers: only `completed` says so.
    quest('goodRound', 'Đúng 8 câu trong một lượt', 8, 8),
  ],
  ...extra,
});
const progress = (current: number, studiedToday: boolean) =>
  ({
    achievements: { streak: { current, longest: current, studiedToday }, badges: [] },
  }) as unknown as MeProgress;

let routes: Record<string, () => Promise<Response>>;
beforeEach(() => {
  clearMe();
  routes = {
    'GET /me/progress': () => json(progress(4, true)),
    'GET /me/daily': () => json(daily()),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      return routes[key]?.() ?? json({ message: 'unrouted ' + key }, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
async function today(data?: MeDaily) {
  if (data) routes['GET /me/daily'] = () => json(data);
  const host = mount(<Today userId="u1" />);
  await tick();
  return host;
}
const text = (host: HTMLElement, selector: string) => host.querySelector(selector)?.textContent;
const fill = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('.goal-bar-gauge')!.style.getPropertyValue('--fill');

describe('Today: streak and level line', () => {
  it('shows the streak and the level with points in Vietnamese format', async () => {
    const host = await today();
    expect(text(host, '.today-streak')).toContain('Chuỗi 4 ngày');
    expect(text(host, '.today-streak')).toContain('Hôm nay đã học');
    expect(text(host, '.today-level')).toBe('Thuyền viên · 1.240 điểm');
  });
});

describe('Today: goal bar', () => {
  it('nothing answered yet invites, without scolding', async () => {
    const host = await today(daily({ answeredToday: 0 }));
    expect(text(host, '.goal-bar')).toContain('0/10 câu');
    expect(fill(host)).toBe('0');
    expect(text(host, '.today-note')).toBe('Học 10 câu hôm nay');
  });
  it('in progress says how many are left', async () => {
    const host = await today();
    expect(text(host, '.goal-bar')).toContain('Hôm nay');
    expect(text(host, '.goal-bar')).toContain('7/10 câu');
    expect(fill(host)).toBe('0.7');
    expect(text(host, '.today-note')).toBe('Còn 3 câu là đạt mục tiêu');
    expect(host.querySelector('.today-note svg')).toBeNull();
  });
  it('exactly on the goal is reached, with a check icon', async () => {
    const host = await today(daily({ answeredToday: 20, goal: 20 }));
    expect(text(host, '.today-note')).toBe('Đã đạt mục tiêu hôm nay');
    expect(host.querySelector('.today-note svg')?.getAttribute('aria-hidden')).toBe('true');
  });
  it('past the goal keeps counting with a full bar', async () => {
    const host = await today(daily({ answeredToday: 14 }));
    expect(text(host, '.goal-bar')).toContain('14/10 câu');
    expect(fill(host)).toBe('1');
    expect(text(host, '.today-note')).toBe('Đã đạt mục tiêu hôm nay');
  });
  it('GoalBar says its value once: visible text, the drawn bar hidden', () => {
    const host = mount(<GoalBar answered={7} goal={10} label="25/12" />);
    expect(text(host, '.goal-bar')).toBe('25/12 7/10 câu');
    expect(host.querySelector('.goal-bar-gauge')?.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('[role], [aria-label], [aria-live]')).toBeNull();
  });
  it('GoalBar has no colours tied to the deep surface', () => {
    const css = readFileSync(resolve(__dirname, 'daily.css'), 'utf8');
    const rules = [...css.matchAll(/\.goal-bar[^{]*\{[^}]*\}/g)].map((m) => m[0]);
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r).not.toMatch(/--deep-|#[0-9a-f]{3,6}|rgb\(/i);
  });
});

describe('Today: bonus quests', () => {
  it('are closed by default, counted by `completed`', async () => {
    const host = await today();
    expect(host.querySelector('details')!.open).toBe(false);
    const summary = text(host, 'details > summary')!;
    expect(summary).toContain('Thưởng thêm hôm nay');
    expect(summary).toContain('1/3');
  });
  it('list progress and reward, or a check with "Xong"', async () => {
    const host = await today();
    const rows = [...host.querySelectorAll('details li')];
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('Ôn tập 5 câu');
    expect(rows[0].textContent).toContain('3/5');
    expect(rows[0].textContent).toContain('+30');
    expect(rows[0].querySelector('svg')).toBeNull();
    expect(rows[1].textContent).toContain('Xong');
    expect(rows[1].textContent).toContain('+30');
    expect(rows[1].textContent).not.toContain('2/2');
    expect(rows[1].querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(rows[2].textContent).toContain('8/8');
    expect(rows[2].textContent).not.toContain('Xong');
  });
  it('are hidden when there are none', async () => {
    const host = await today(daily({ quests: [] }));
    expect(host.querySelector('details')).toBeNull();
    expect(text(host, '.goal-bar')).toContain('7/10 câu');
  });
  it('stay as the learner left them when the data refreshes', async () => {
    const host = await today();
    const details = host.querySelector('details')!;
    act(() => void (details.open = true));
    routes['GET /me/daily'] = () => json(daily({ answeredToday: 9 }));
    await act(async () => refreshMe('/me/daily'));
    await tick();
    expect(text(host, '.goal-bar')).toContain('9/10 câu');
    expect(host.querySelector('details')).toBe(details);
    expect(details.open).toBe(true);
    act(() => void (details.open = false));
    await act(async () => refreshMe());
    await tick();
    expect(details.open).toBe(false);
  });
});

describe('Today: left open overnight', () => {
  const week = (last: string) => daily({ days: [{ day: last, answered: 7 }] });
  const reads = () => vi.mocked(fetch).mock.calls.map((c) => String(c[0]).replace('/api/v1', ''));
  let visibility: DocumentVisibilityState;
  const turn = async (to: DocumentVisibilityState) => {
    visibility = to;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await tick();
  };
  beforeEach(() => {
    visibility = 'visible';
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
    // 23:59 in Vietnam on the 25th.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-25T16:59:00Z') });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  it('refreshes both parts when seen again on a new Vietnam day, quests left open', async () => {
    const host = await today(week('2026-12-25'));
    act(() => void (host.querySelector('details')!.open = true));
    await turn('hidden');
    vi.setSystemTime(Date.parse('2026-12-25T17:00:00Z'));
    routes['GET /me/daily'] = () =>
      json(daily({ answeredToday: 0, days: [{ day: '2026-12-26', answered: 0 }] }));
    vi.mocked(fetch).mockClear();
    await turn('visible');
    expect(reads().sort()).toEqual(['/me/daily', '/me/progress']);
    expect(text(host, '.goal-bar')).toContain('0/10 câu');
    expect(host.querySelector('details')!.open).toBe(true);
    // Now up to date: seen again, nothing more to ask.
    await turn('visible');
    expect(reads()).toHaveLength(2);
  });
  it('asks nothing on the same day, while hidden, or after Home closed', async () => {
    await today(week('2026-12-25'));
    vi.mocked(fetch).mockClear();
    await turn('hidden');
    await turn('visible');
    vi.setSystemTime(Date.parse('2026-12-25T17:00:00Z'));
    await turn('hidden');
    const removed = vi.spyOn(document, 'removeEventListener');
    unmountAll();
    expect(removed.mock.calls.map((c) => c[0])).toContain('visibilitychange');
    await turn('visible');
    expect(reads()).toEqual([]);
  });
});

describe('Today: partial data and other users', () => {
  it('without /me/daily only the streak is shown', async () => {
    routes['GET /me/daily'] = () => json({ message: 'Lỗi' }, 500);
    const host = await today();
    expect(text(host, '.today-streak')).toContain('Chuỗi 4 ngày');
    expect(host.querySelector('.today-level, .goal-bar, .today-note, details')).toBeNull();
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });
  it('without /me/progress only the streak is missing', async () => {
    routes['GET /me/progress'] = () => json({ message: 'Lỗi' }, 500);
    const host = await today();
    expect(host.querySelector('.today-streak')).toBeNull();
    expect(text(host, '.today-level')).toBe('Thuyền viên · 1.240 điểm');
    expect(text(host, '.goal-bar')).toContain('7/10 câu');
  });
  it('shows nothing at all when both fail', async () => {
    routes['GET /me/progress'] = routes['GET /me/daily'] = () => json({ message: 'Lỗi' }, 500);
    const host = await today();
    expect(host.querySelector('.today')).toBeNull();
  });
  it('never shows the previous user’s points after switching', async () => {
    function Switch() {
      const [id, setId] = useState('u1');
      return (
        <>
          <button onClick={() => setId('u2')}>đổi</button>
          <Today userId={id} />
        </>
      );
    }
    const host = mount(<Switch />);
    await tick();
    expect(host.textContent).toContain('1.240 điểm');
    routes['GET /me/progress'] = routes['GET /me/daily'] = () => new Promise(() => {});
    await click(button(host, 'đổi'));
    await tick();
    expect(host.querySelector('.today')).toBeNull();
    expect(host.textContent).not.toContain('điểm');
  });
});
