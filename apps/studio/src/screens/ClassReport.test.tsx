import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { ClassReport } from './ClassReport';
import { button, click, mount, unmountAll } from '@web/learner/testDom';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const weak = (targetId: string, skill: string, extra: object = {}) => ({
  targetId,
  skill,
  label: 'Mục ' + targetId,
  learners: 2,
  attempts: 3,
  wrong: 1,
  wrongRate: 0.333,
  ...extra,
});
const report = (days: string, extra: object = {}) => ({
  days,
  generatedAt: '2026-11-30T03:00:00.000Z',
  summary: {
    activeLearners7d: 4,
    sessions: 12,
    accuracyBySkill: [
      { skill: 'hs', attempts: 3, correct: 2 },
      { skill: 'name:en', attempts: 0, correct: 0 },
      { skill: 'mystery', attempts: 4, correct: 4 },
    ],
  },
  weakest: [
    weak('t1', 'name:en', {
      label: '<i>Tôm</i> sú',
      learners: 3,
      attempts: 6,
      wrong: 4,
      wrongRate: 0.667,
    }),
    weak('t2', 'mystery'),
  ],
  ...extra,
});

let calls: string[];
let load: (key: string) => Promise<Response>;
beforeEach(() => {
  calls = [];
  load = (key) => json(report(new URLSearchParams(key.split('?')[1]).get('days')!));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push(key);
      if (key.startsWith('GET /manager/report?')) return load(key);
      return json({ message: 'unrouted ' + key }, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = (ms = 10) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const loads = () => calls.filter((c) => c.startsWith('GET /manager/report?'));
const last = () => loads()[loads().length - 1];
const range = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('.manager-filters button')].find(
    (b) => b.textContent === label,
  )!;
const csv = (host: HTMLElement) => host.querySelector<HTMLAnchorElement>('a[href*="report.csv"]')!;
async function open() {
  const host = mount(<ClassReport />);
  await tick();
  return host;
}

describe('ClassReport', () => {
  it('loads the last 30 days by default', async () => {
    const host = await open();
    expect(loads()).toEqual(['GET /manager/report?days=30']);
    expect(host.querySelector('h1')?.textContent).toBe('Báo cáo');
    expect(range(host, '30 ngày').getAttribute('aria-pressed')).toBe('true');
  });

  it('the range buttons reload with 7, 30 and all, one pressed at a time', async () => {
    const host = await open();
    await click(range(host, '7 ngày'));
    expect(last()).toBe('GET /manager/report?days=7');
    expect(range(host, '7 ngày').getAttribute('aria-pressed')).toBe('true');
    expect(range(host, '30 ngày').getAttribute('aria-pressed')).toBe('false');
    await click(range(host, 'Tất cả'));
    expect(last()).toBe('GET /manager/report?days=all');
    await click(range(host, '30 ngày'));
    expect(last()).toBe('GET /manager/report?days=30');
  });

  it('the summary shows active learners, sessions and accuracy per skill in percent', async () => {
    const host = await open();
    const strip = host.querySelector<HTMLElement>('.manager-report-summary')!;
    expect(strip.textContent).toContain('Học viên có học trong 7 ngày');
    expect(strip.textContent).toContain('4');
    expect(strip.textContent).toContain('Số phiên');
    expect(strip.textContent).toContain('12');
    const hs = strip.querySelector<HTMLElement>('[data-skill="hs"]')!;
    expect(hs.textContent).toContain('HS theo dạng hàng');
    expect(hs.textContent).toContain('66,7%');
    // No attempts: a dash, never NaN or 0%.
    const en = strip.querySelector<HTMLElement>('[data-skill="name:en"]')!;
    expect(en.textContent).toContain('Tên tiếng Anh');
    expect(en.textContent).toContain('—');
    expect(strip.textContent).not.toContain('NaN');
    expect(en.textContent).not.toContain('%');
    // A skill the learner labels do not know is shown as sent.
    expect(strip.querySelector('[data-skill="mystery"]')?.textContent).toContain('mystery');
    expect(strip.querySelector('[data-skill="mystery"]')?.textContent).toContain('100%');
  });

  it('names an HS code by its species and code', async () => {
    const code = weak('i1/hs/0304.87', 'hs', { label: 'Cá ngừ vây vàng · 0304.87' });
    load = () => json(report('30', { weakest: [code] }));
    const cells = [...(await open()).querySelectorAll('tbody th, tbody td')];
    expect(cells.slice(0, 2).map((c) => c.textContent)).toEqual([
      'Cá ngừ vây vàng · 0304.87',
      'HS theo dạng hàng',
    ]);
  });

  it('the weakest table shows item, skill, learners, attempts, wrong and wrong rate', async () => {
    const host = await open();
    const heads = [...host.querySelectorAll('thead th')].map((th) => th.textContent);
    expect(heads).toEqual(['Mục', 'Kỹ năng', 'Số học viên', 'Số lượt', 'Số sai', 'Tỉ lệ sai']);
    const t1 = host.querySelector<HTMLElement>('tr[data-target="t1"]')!;
    const cells = [...t1.querySelectorAll('th, td')].map((c) => c.textContent);
    expect(cells).toEqual(['<i>Tôm</i> sú', 'Tên tiếng Anh', '3', '6', '4', '66,7%']);
    // Labels are plain text: no element is created from them.
    expect(t1.querySelector('i')).toBeNull();
    expect(host.querySelector('tr[data-target="t2"]')?.textContent).toContain('mystery');
    expect(host.querySelector('tr[data-target="t2"]')?.textContent).toContain('33,3%');
    // The table scrolls inside its own wrapper, never the page.
    expect(host.querySelector('table')?.closest('.manager-scroll')).not.toBeNull();
  });

  it('an empty list says why', async () => {
    load = () => json(report('30', { weakest: [] }));
    const host = await open();
    expect(host.querySelector('table')).toBeNull();
    expect(host.querySelector('.users-empty')?.textContent).toBe(
      'Chưa đủ dữ liệu: cần ít nhất 3 lượt từ 2 học viên cho mỗi mục.',
    );
  });

  it('Xuất CSV links to the CSV of the current range as a same-origin GET', async () => {
    const host = await open();
    expect(csv(host).textContent).toContain('Xuất CSV');
    expect(csv(host).getAttribute('href')).toBe('/api/v1/manager/report.csv?days=30');
    await click(range(host, '7 ngày'));
    expect(csv(host).getAttribute('href')).toBe('/api/v1/manager/report.csv?days=7');
    await click(range(host, 'Tất cả'));
    expect(csv(host).getAttribute('href')).toBe('/api/v1/manager/report.csv?days=all');
  });

  it('a load error shows the message with a retry', async () => {
    let fail = true;
    load = () => (fail ? json({ message: 'Lỗi máy chủ' }, 500) : json(report('30')));
    const host = await open();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Lỗi máy chủ');
    fail = false;
    await click(button(host, 'Thử lại'));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('tr[data-target="t1"]')).not.toBeNull();
  });

  it('shows the loading state before the first answer', () => {
    load = () => new Promise(() => {});
    const host = mount(<ClassReport />);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đang tải');
  });

  it('says which answers count', async () => {
    const host = await open();
    const text = host.textContent!;
    expect(text).toContain('câu trả lời đầu tiên cho mỗi mục trong một phiên học thường');
    expect(text).toContain('không tính phiên làm lại câu sai, câu bỏ qua và thẻ tự đánh giá');
    expect(text).toContain('mỗi phiên tính một lượt; Ghép tên tính từng cặp');
    expect(text).toContain('kể cả làm lại và thẻ) trong 168 giờ');
    expect(text).toContain('Khách dùng thử');
    expect(text).not.toContain('lượt làm lại.');
  });
});
