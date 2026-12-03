import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { FeedbackInbox } from './FeedbackInbox';
import { button, click, mount, unmountAll } from '@web/learner/testDom';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
interface Item {
  id: string;
  kind: 'bug' | 'content' | 'idea';
  message: string;
  page: string;
  context: Record<string, string>;
  createdAt: string;
  seen: boolean;
  seenAt: string | null;
  sender: { type: 'student' | 'trial'; username?: string; displayName?: string | null };
}
const item = (id: string, extra: Partial<Item> = {}): Item => ({
  id,
  kind: 'bug',
  message: 'Tin ' + id,
  page: '#home',
  context: {},
  createdAt: '2026-11-29T08:00:00.000Z',
  seen: false,
  seenAt: null,
  sender: { type: 'trial' },
  ...extra,
});

let store: Item[];
let calls: string[];
let bodies: Record<string, unknown>[];
let list: (key: string) => Promise<Response>;
let mark: (key: string) => Promise<Response>;
/** The fake inbox: filters the store by status and pages it like the API (newest first). */
function serve(key: string) {
  const q = new URLSearchParams(key.split('?')[1]);
  const status = q.get('status');
  const page = Number(q.get('page'));
  const limit = Number(q.get('limit'));
  const rows = store.filter((i) => status === 'all' || (status === 'seen') === i.seen);
  return json({
    items: rows.slice((page - 1) * limit, page * limit),
    total: rows.length,
    page,
    limit,
  });
}
beforeEach(() => {
  calls = [];
  bodies = [];
  store = [
    item('f1', {
      kind: 'bug',
      message: '<b>x</b>',
      page: '#study',
      createdAt: '2026-11-29T10:00:00.000Z',
      context: {
        userAgent: IPHONE,
        viewport: '390x844',
        sessionId: 's-1',
        questionId: 'q-7',
        targetLabel: 'Tôm sú',
      },
      sender: { type: 'student', username: 'lan', displayName: 'Lan Nguyễn' },
    }),
    item('f2', {
      kind: 'content',
      message: 'Ảnh sai',
      createdAt: '2026-11-29T09:00:00.000Z',
      context: { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', viewport: '412x915' },
    }),
    item('f3', {
      kind: 'idea',
      createdAt: '2026-11-29T08:00:00.000Z',
      sender: { type: 'student', username: 'binh', displayName: null },
    }),
    item('f9', {
      seen: true,
      seenAt: '2026-11-29T11:00:00.000Z',
      createdAt: '2026-11-28T08:00:00.000Z',
      sender: { type: 'student', username: 'cuc', displayName: 'Cúc' },
    }),
  ];
  list = serve;
  mark = (key) => {
    const id = key.split('/')[3];
    const seen = (bodies[bodies.length - 1] as { seen: boolean }).seen;
    const row = store.find((i) => i.id === id)!;
    row.seen = seen;
    row.seenAt = seen ? '2026-11-30T00:00:00.000Z' : null;
    return json({ id, seen }, 201);
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push(key);
      if (init?.body) bodies.push(JSON.parse(String(init.body)));
      if (key.startsWith('GET /manager/feedback?')) return list(key);
      if (/^POST \/manager\/feedback\/[^/]+\/seen$/.test(key)) return mark(key);
      return json({ message: 'unrouted ' + key }, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = (ms = 10) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const lists = () => calls.filter((c) => c.startsWith('GET /manager/feedback?'));
const last = () => lists()[lists().length - 1];
const rows = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLElement>('[data-feedback]')].map((r) => r.dataset.feedback);
const row = (host: HTMLElement, id: string) =>
  host.querySelector<HTMLElement>(`[data-feedback="${id}"]`)!;
const chip = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('.manager-filters button')].find(
    (b) => b.textContent === label,
  )!;
async function open() {
  const host = mount(<FeedbackInbox />);
  await tick();
  return host;
}

describe('FeedbackInbox list', () => {
  it('loads the new feedback first and lists it newest first', async () => {
    const host = await open();
    expect(lists()).toEqual(['GET /manager/feedback?status=new&page=1&limit=20']);
    expect(host.querySelector('h1')?.textContent).toBe('Góp ý');
    expect(rows(host)).toEqual(['f1', 'f2', 'f3']);
    expect(host.textContent).toContain('3 góp ý');
  });

  it('shows the sender: a student by display name or username, a trial guest as Khách thử', async () => {
    const host = await open();
    expect(row(host, 'f1').textContent).toContain('Lan Nguyễn');
    expect(row(host, 'f2').textContent).toContain('Khách thử');
    expect(row(host, 'f3').textContent).toContain('binh');
  });

  it('shows the kind label, the page and the time it was sent', async () => {
    const host = await open();
    expect(row(host, 'f1').textContent).toContain('Lỗi');
    expect(row(host, 'f2').textContent).toContain('Nội dung sai');
    expect(row(host, 'f3').textContent).toContain('Ý kiến');
    expect(row(host, 'f1').textContent).toContain('#study');
    const time = row(host, 'f1').querySelector('time')!;
    expect(time.getAttribute('dateTime')).toBe('2026-11-29T10:00:00.000Z');
    expect(time.textContent).toMatch(/\d/);
  });

  it('renders the message as plain text: markup appears literally, no element is created', async () => {
    const host = await open();
    const message = row(host, 'f1').querySelector('.manager-feedback-message')!;
    expect(message.textContent).toBe('<b>x</b>');
    expect(row(host, 'f1').querySelector('b')).toBeNull();
  });

  it('shows the context lines that were sent: device, viewport, session, question and target', async () => {
    const host = await open();
    const f1 = row(host, 'f1').textContent!;
    for (const part of [
      'Thiết bị',
      'iPhone',
      'Màn hình',
      '390x844',
      'Phiên',
      's-1',
      'Câu hỏi',
      'q-7',
      'Mục',
      'Tôm sú',
    ])
      expect(f1, part).toContain(part);
    const f2 = row(host, 'f2').textContent!;
    expect(f2).toContain('Android');
    expect(f2).toContain('412x915');
    for (const absent of ['Phiên', 'Câu hỏi', 'Mục']) expect(f2, absent).not.toContain(absent);
  });

  it('names the item by the server-derived itemLabel with its targetId in a muted line', async () => {
    store[0].context = {
      sessionId: 's-1',
      questionId: 'q-7',
      targetLabel: 'Ảnh này là loài nào?',
      itemLabel: 'Cá ngừ vây vàng',
      targetId: 'item-42',
    };
    const host = await open();
    const lines = [...row(host, 'f1').querySelectorAll('.manager-feedback-context > div')].map(
      (d) => [d.querySelector('dt')!.textContent, d.querySelector('dd')!.textContent],
    );
    expect(lines).toContainEqual(['Mục', 'Cá ngừ vây vàng' + 'item-42']);
    expect(lines).toContainEqual(['Đề bài', 'Ảnh này là loài nào?']);
    const id = row(host, 'f1').querySelector('.manager-feedback-id')!;
    expect(id.textContent).toBe('item-42');
    expect(id.classList.contains('users-muted')).toBe(true);
  });

  it('the filters Mới, Đã xem and Tất cả reload with the matching status, one pressed at a time', async () => {
    const host = await open();
    expect(chip(host, 'Mới').getAttribute('aria-pressed')).toBe('true');
    await click(chip(host, 'Đã xem'));
    expect(last()).toBe('GET /manager/feedback?status=seen&page=1&limit=20');
    expect(chip(host, 'Đã xem').getAttribute('aria-pressed')).toBe('true');
    expect(chip(host, 'Mới').getAttribute('aria-pressed')).toBe('false');
    expect(rows(host)).toEqual(['f9']);
    await click(chip(host, 'Tất cả'));
    expect(last()).toBe('GET /manager/feedback?status=all&page=1&limit=20');
    expect(rows(host)).toEqual(['f1', 'f2', 'f3', 'f9']);
    await click(chip(host, 'Mới'));
    expect(last()).toBe('GET /manager/feedback?status=new&page=1&limit=20');
  });

  it('"Đã xem" posts seen: true and the row leaves the Mới list', async () => {
    const host = await open();
    await click(button(row(host, 'f1'), 'Đã xem'));
    await tick();
    expect(calls).toContain('POST /manager/feedback/f1/seen');
    expect(bodies).toEqual([{ seen: true }]);
    expect(rows(host)).toEqual(['f2', 'f3']);
  });

  it('"Bỏ đánh dấu" on a seen row posts seen: false', async () => {
    const host = await open();
    await click(chip(host, 'Tất cả'));
    const seen = row(host, 'f9');
    expect(seen.textContent).toContain('Đã xem');
    // The status is also announced in words, not only shown by the badge style.
    expect(seen.querySelector('[aria-label="Trạng thái: Đã xem"]')).not.toBeNull();
    expect(row(host, 'f1').querySelector('[aria-label="Trạng thái: Đã xem"]')).toBeNull();
    expect(row(host, 'f1').textContent).not.toContain('Bỏ đánh dấu');
    await click(button(seen, 'Bỏ đánh dấu'));
    await tick();
    expect(calls).toContain('POST /manager/feedback/f9/seen');
    expect(bodies).toEqual([{ seen: false }]);
    expect(button(row(host, 'f9'), 'Đã xem')).toBeTruthy();
    expect(row(host, 'f9').textContent).not.toContain('Bỏ đánh dấu');
  });

  it('a failed mark keeps the row and says why', async () => {
    mark = () => json({ message: 'Không tìm thấy góp ý.' }, 404);
    const host = await open();
    await click(button(row(host, 'f1'), 'Đã xem'));
    await tick();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Không tìm thấy góp ý.');
    expect(rows(host)).toEqual(['f1', 'f2', 'f3']);
  });

  it('empty state', async () => {
    store = [];
    const host = await open();
    expect(host.querySelector('.users-empty')?.textContent).toBe('Chưa có góp ý.');
  });

  it('a load error shows the message with a retry', async () => {
    let fail = true;
    list = (key) => (fail ? json({ message: 'Lỗi máy chủ' }, 500) : serve(key));
    const host = await open();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Lỗi máy chủ');
    fail = false;
    await click(button(host, 'Thử lại'));
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(rows(host)).toEqual(['f1', 'f2', 'f3']);
  });

  it('paginates when total is above the limit', async () => {
    store = Array.from({ length: 45 }, (_, i) =>
      item('n' + i, { createdAt: new Date(Date.UTC(2026, 10, 29, 0, 45 - i)).toISOString() }),
    );
    const host = await open();
    expect(host.textContent).toContain('Trang 1/3');
    expect(rows(host)).toHaveLength(20);
    await click(button(host, 'Trang sau'));
    expect(last()).toBe('GET /manager/feedback?status=new&page=2&limit=20');
    expect(host.textContent).toContain('Trang 2/3');
    expect(rows(host)[0]).toBe('n20');
    await click(button(host, 'Trang trước'));
    expect(last()).toContain('page=1');
  });

  it('no pagination when everything fits on one page', async () => {
    const host = await open();
    expect(host.querySelector('nav[aria-label="Phân trang"]')).toBeNull();
  });

  it('shows the loading state before the first answer', () => {
    list = () => new Promise(() => {});
    const host = mount(<FeedbackInbox />);
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đang tải');
  });
});
