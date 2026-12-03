import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { SessionLogTable, formatDuration } from './SessionLogTable';
import { mount, unmountAll } from '@web/learner/testDom';
import type { LearnerSession } from '../api';

const row = (extra: Partial<LearnerSession> = {}): LearnerSession => ({
  id: 's1',
  mode: 'image',
  startedAt: '2026-11-19T18:30:00.000Z',
  lastActivityAt: '2026-11-19T18:34:12.000Z',
  endedAt: '2026-11-19T18:34:12.000Z',
  endReason: 'completed',
  status: 'completed',
  answered: 10,
  total: 10,
  timedOut: 0,
  timed: true,
  device: 'Safari · iPhone',
  ...extra,
});
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
async function open(handler: () => Promise<Response>) {
  const fetchMock = vi.fn(handler);
  vi.stubGlobal('fetch', fetchMock);
  const host = mount(<SessionLogTable base="/manager/learners/lan" />);
  await tick();
  await tick();
  return { host, fetchMock };
}
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

describe('formatDuration', () => {
  it('words minutes and seconds', () => {
    expect(formatDuration(252000)).toBe('4 phút 12 giây');
    expect(formatDuration(60000)).toBe('1 phút');
    expect(formatDuration(45000)).toBe('45 giây');
    expect(formatDuration(0)).toBe('0 giây');
    expect(formatDuration(3_725_000)).toBe('1 giờ 2 phút 5 giây');
  });
});

describe('SessionLogTable', () => {
  it('renders a completed row in Vietnam time with duration and counts', async () => {
    const { host } = await open(() => json({ sessions: [row()] }));
    const text = host.textContent!;
    expect(text).toContain('Phiên gần đây');
    for (const h of [
      'Chế độ',
      'Bắt đầu',
      'Hoạt động cuối',
      'Kết thúc',
      'Thời lượng',
      'Trạng thái',
      'Câu',
      'Thiết bị',
    ])
      expect(text).toContain(h);
    expect(text).toContain('Đoán hình');
    expect(text).toContain('20/11/2026');
    expect(text).toContain('01:30');
    expect(text).toContain('4 phút 12 giây');
    expect(text).toContain('Hoàn thành');
    expect(text).toContain('10/10');
    expect(text).not.toContain('hết giờ');
    expect(text).toContain('Safari · iPhone');
  });

  it('shows Hết giờ with the timed-out count', async () => {
    const { host } = await open(() =>
      json({
        sessions: [row({ status: 'timeout', endReason: 'timeout', answered: 10, timedOut: 3 })],
      }),
    );
    expect(host.textContent).toContain('Hết giờ');
    expect(host.textContent).toContain('10/10');
    expect(host.textContent).toContain('3 hết giờ');
  });

  it('shows open sessions as Đang học and Bỏ dở with no end or duration', async () => {
    const { host } = await open(() =>
      json({
        sessions: [
          row({ id: 'a', status: 'active', endedAt: null, endReason: null, answered: 2 }),
          row({ id: 'b', status: 'abandoned', endedAt: null, endReason: null, answered: 4 }),
        ],
      }),
    );
    expect(host.textContent).toContain('Đang học');
    expect(host.textContent).toContain('Bỏ dở');
    const cells = host.querySelectorAll('tbody tr')[0].querySelectorAll('td');
    expect(cells[2].textContent).toBe('—');
    expect(cells[3].textContent).toBe('—');
  });

  it('empty state', async () => {
    const { host } = await open(() => json({ sessions: [] }));
    expect(host.textContent).toContain('Chưa có phiên nào.');
    expect(host.querySelector('table')).toBeNull();
  });

  it('load error shows a retry note, and retry loads the table', async () => {
    let fail = true;
    const { host } = await open(() =>
      fail ? json({ message: 'Máy chủ lỗi' }, 500) : json({ sessions: [row()] }),
    );
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Máy chủ lỗi');
    fail = false;
    act(() => host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    await tick();
    await tick();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain('Hoàn thành');
  });

  it('scrolls inside its own focusable frame', async () => {
    const { host } = await open(() => json({ sessions: [row()] }));
    const frame = host.querySelector('.manager-scroll')!;
    expect(frame.getAttribute('role')).toBe('region');
    expect(frame.getAttribute('tabindex')).toBe('0');
    expect(frame.querySelector('table')).not.toBeNull();
  });
});
