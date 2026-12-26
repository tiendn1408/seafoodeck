import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { SessionLogTable, formatDuration } from './SessionLogTable';
import { mount, unmountAll } from '@web/learner/testDom';
import type { ClientEvent, LearnerSession } from '../api';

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
const event = (extra: Partial<ClientEvent> = {}): ClientEvent => ({
  id: 'e1',
  kind: 'error',
  message: 'TypeError: x is undefined @ /assets/index.js:3:14',
  page: '/study',
  at: '2026-11-19T18:32:00.000Z',
  sessionId: null,
  device: 'Safari · iPhone',
  ...extra,
});
/** `handler` answers /sessions; `events` answers /client-events (empty list by default). */
async function open(
  handler: () => Promise<Response>,
  events: () => Promise<Response> = () => json({ events: [] }),
) {
  const fetchMock = vi.fn((url: string) =>
    String(url).endsWith('/client-events') ? events() : handler(),
  );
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
  it('names a round of codes', async () => {
    const { host } = await open(() => json({ sessions: [row({ mode: 'hsform' })] }));
    expect(host.querySelector('tbody th')!.textContent).toBe('Đoán mã HS');
  });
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

describe('SessionLogTable browser errors', () => {
  const sessions = [
    row({ id: 'gs-a' }),
    row({
      id: 'gs-b',
      startedAt: '2026-11-20T02:00:00.000Z',
      lastActivityAt: '2026-11-20T02:10:00.000Z',
      endedAt: null,
      endReason: null,
      status: 'abandoned',
    }),
  ];
  const errorCell = (host: HTMLElement, i: number) =>
    host.querySelectorAll('.manager-sessions tbody tr')[i].querySelectorAll('td')[7].textContent;

  it('the Lỗi column counts events of the session id or, without one, of its time span', async () => {
    const { host, fetchMock } = await open(
      () => json({ sessions }),
      () =>
        json({
          events: [
            event({ id: 'by-id', sessionId: 'gs-a', at: '2026-11-25T00:00:00.000Z' }),
            event({ id: 'in-span', at: '2026-11-19T18:33:00.000Z' }),
            event({ id: 'edge', at: '2026-11-19T18:30:00.000Z' }),
            event({ id: 'other-id', sessionId: 'gs-b', at: '2026-11-19T18:31:00.000Z' }),
            event({ id: 'outside', at: '2026-11-19T19:00:00.000Z' }),
          ],
        }),
    );
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual([
      '/api/v1/manager/learners/lan/sessions',
      '/api/v1/manager/learners/lan/client-events',
    ]);
    const heads = [...host.querySelectorAll('.manager-sessions thead th')].map(
      (h) => h.textContent,
    );
    expect(heads).toContain('Lỗi');
    expect(errorCell(host, 0)).toBe('3');
    expect(errorCell(host, 1)).toBe('1');
  });

  it('lists the recent errors in Vietnam time with kind, message and page, as text', async () => {
    const { host } = await open(
      () => json({ sessions }),
      () =>
        json({
          events: [
            event(),
            event({ id: 'e2', kind: 'unhandledrejection', message: '<b>boom</b>', page: null }),
            event({ id: 'e3', kind: 'api', message: 'POST /learning/sessions 503' }),
          ],
        }),
    );
    const section = [...host.querySelectorAll('section')].find((s) =>
      s.textContent!.includes('Lỗi trình duyệt gần đây'),
    )!;
    expect(section).toBeTruthy();
    for (const h of ['Giờ', 'Loại', 'Thông điệp', 'Trang'])
      expect(section.textContent).toContain(h);
    const rows = section.querySelectorAll('tbody tr');
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain('20/11/2026');
    expect(rows[0].textContent).toContain('01:32');
    expect(rows[0].textContent).toContain('Lỗi chưa bắt');
    expect(rows[0].textContent).toContain('TypeError: x is undefined');
    expect(rows[0].textContent).toContain('/study');
    expect(rows[1].textContent).toContain('Từ chối chưa xử lý');
    expect(rows[1].textContent).toContain('<b>boom</b>');
    expect(rows[1].querySelector('b')).toBeNull();
    expect(rows[1].querySelectorAll('td')[2].textContent).toBe('—');
    expect(rows[2].textContent).toContain('Lỗi gọi API');
  });

  it('no errors: zero counts and an empty note', async () => {
    const { host } = await open(() => json({ sessions }));
    expect(errorCell(host, 0)).toBe('0');
    expect(host.textContent).toContain('Chưa ghi nhận lỗi trình duyệt nào.');
  });

  it('an error list that fails keeps the sessions table and offers a retry', async () => {
    let fail = true;
    const { host } = await open(
      () => json({ sessions }),
      () => (fail ? json({ message: 'Không tải được lỗi' }, 500) : json({ events: [event()] })),
    );
    expect(host.textContent).toContain('Hoàn thành');
    expect(errorCell(host, 0)).toBe('—');
    const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain('Không tải được lỗi');
    fail = false;
    act(() => alert.querySelector<HTMLButtonElement>('button')!.click());
    await tick();
    await tick();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(errorCell(host, 0)).toBe('1');
  });

  it('a session list that fails still shows the error list', async () => {
    const { host } = await open(
      () => json({ message: 'Máy chủ lỗi' }, 500),
      () => json({ events: [event()] }),
    );
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Máy chủ lỗi');
    expect(host.textContent).toContain('TypeError: x is undefined');
  });
});
