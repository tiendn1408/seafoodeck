import { afterEach, describe, expect, it } from 'vitest';
import { LevelCard } from './LevelCard';
import { WeekBars } from './WeekBars';
import { mount, unmountAll } from '../testDom';

afterEach(unmountAll);
const next = { name: 'Thủy thủ trưởng', from: 2000 };

describe('LevelCard', () => {
  it('shows the level, the total and what is left to the next one', () => {
    const host = mount(
      <LevelCard points={1240} level={{ name: 'Thuyền viên', from: 500, next }} />,
    );
    expect(host.textContent).toContain('Thuyền viên');
    expect(host.textContent).toContain('1.240 điểm');
    expect(host.textContent).toContain('còn 760 điểm');
    const bar = host.querySelector<HTMLElement>('.ice-gauge')!;
    expect(+bar.style.getPropertyValue('--fill')).toBeCloseTo(740 / 1500);
    expect(bar.getAttribute('aria-hidden')).toBe('true');
  });
  it('has only the total at the top level', () => {
    const host = mount(
      <LevelCard points={15300} level={{ name: 'Thuyền trưởng', from: 15000, next: null }} />,
    );
    expect(host.textContent).toContain('15.300 điểm');
    expect(host.textContent).not.toContain('còn');
    expect(host.querySelector('.ice-gauge')).toBeNull();
  });
});

describe('WeekBars', () => {
  const days = [12, 0, 6, 0, 0, 3, 24].map((answered, i) => ({
    // 24/12/2026 is a Thursday.
    day:
      ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29'][i] ??
      '2026-12-30',
    answered,
  }));
  const fills = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLElement>('.week-bar')].map((b) =>
      Number(b.style.getPropertyValue('--fill')),
    );
  it('is a list with weekday, date and count, scaled to the highest day', () => {
    const host = mount(<WeekBars days={days} />);
    expect(host.querySelector('h2')!.textContent).toBe('7 ngày gần nhất');
    expect([...host.querySelectorAll('li .cover-sr')].map((x) => x.textContent)).toEqual([
      'T5 24/12: 12 câu',
      'T6 25/12: 0 câu',
      'T7 26/12: 6 câu',
      'CN 27/12: 0 câu',
      'T2 28/12: 0 câu',
      'T3 29/12: 3 câu',
      'T4 30/12: 24 câu',
    ]);
    expect(fills(host)).toEqual([0.5, 0, 0.25, 0, 0, 0.125, 1]);
    // Every visible piece repeats the text above, so it is hidden from screen readers.
    for (const li of host.querySelectorAll('li'))
      for (const c of [...li.children].filter((x) => !x.classList.contains('cover-sr')))
        expect(c.getAttribute('aria-hidden')).toBe('true');
    expect(host.textContent).not.toMatch(/mục tiêu|bỏ lỡ/i);
  });
  it('an empty week draws no bar', () => {
    const host = mount(<WeekBars days={days.map((d) => ({ ...d, answered: 0 }))} />);
    expect(fills(host)).toEqual([0, 0, 0, 0, 0, 0, 0]);
  });
});
