import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { Account } from './Account';
import { TrialNudge } from './TrialNudge';
import { Today } from './daily/Today';
import { clearMe } from './meStore';
import PilotApp from '../pilot/PilotApp';
import { setAuthRequiredHandler, setCsrf } from '../pilot/api';
import { disposeAll, sessionQueue } from './study/submitQueues';
import { button, click, field, mount, setValue, submit, unmountAll } from './testDom';

vi.mock('./meStore', async (original) => {
  const actual = await original<typeof import('./meStore')>();
  return { ...actual, clearMe: vi.fn(actual.clearMe) };
});

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
let routes: Record<string, (init?: RequestInit) => Promise<Response>>;
let calls: { key: string; body?: string; headers?: HeadersInit }[];
beforeEach(() => {
  clearMe();
  vi.mocked(clearMe).mockClear();
  setAuthRequiredHandler(null);
  location.hash = '#account';
  calls = [];
  routes = {
    'GET /me': () =>
      json({
        username: 'lan.nguyen',
        displayName: 'Lan',
        role: 'student',
        mustChangePassword: false,
      }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push({ key, body: init?.body as string | undefined, headers: init?.headers });
      const r = routes[key];
      return r ? r(init) : json({ message: 'unrouted ' + key }, 404);
    }),
  );
});
afterEach(() => {
  disposeAll();
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const csrfOfLast = (key: string) => {
  const c = calls.filter((x) => x.key === key).at(-1);
  return (c?.headers as Record<string, string> | undefined)?.['X-CSRF-Token'];
};
const patches = () => calls.filter((c) => c.key === 'PATCH /me');

async function account(props: Partial<Parameters<typeof Account>[0]> = {}) {
  const host = mount(
    <Account role="student" userId="u1" onLogout={() => {}} onSaved={() => {}} {...props} />,
  );
  await tick();
  return host;
}

describe('Account', () => {
  it('shows the username read-only and the display name for editing', async () => {
    const host = await account();
    expect(host.textContent).toContain('lan.nguyen');
    expect(host.querySelectorAll('input:not([readonly])')).toHaveLength(1);
    expect(field(host, 'Tên hiển thị').value).toBe('Lan');
    expect(field(host, 'Tên hiển thị').maxLength).toBe(80);
  });

  it('saving sends PATCH /me with the trimmed name and confirms', async () => {
    routes['PATCH /me'] = () =>
      json({ username: 'lan.nguyen', displayName: 'Lan Anh', role: 'student' });
    const onSaved = vi.fn();
    const host = await account({ onSaved });
    setValue(field(host, 'Tên hiển thị'), '  Lan Anh  ');
    await submit(host);
    expect(patches()).toHaveLength(1);
    expect(JSON.parse(patches()[0].body!)).toEqual({ displayName: 'Lan Anh' });
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đã lưu');
    expect(onSaved).toHaveBeenCalledWith('Lan Anh');
  });

  it('a cleared name is sent as null', async () => {
    routes['PATCH /me'] = () => json({ username: 'lan.nguyen', displayName: null });
    const onSaved = vi.fn();
    const host = await account({ onSaved });
    setValue(field(host, 'Tên hiển thị'), '   ');
    await submit(host);
    expect(JSON.parse(patches()[0].body!)).toEqual({ displayName: null });
    expect(onSaved).toHaveBeenCalledWith(null);
  });

  it('blocks names longer than 80 characters without calling the API', async () => {
    const host = await account();
    setValue(field(host, 'Tên hiển thị'), 'a'.repeat(81));
    await submit(host);
    expect(patches()).toHaveLength(0);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('80');
  });

  it('never says that managers can see the learner’s progress', async () => {
    const host = await account();
    expect(host.textContent).not.toMatch(/quản lý|manager/i);
  });

  it('opens the optional password change; cancel closes, success confirms', async () => {
    routes['POST /me/password'] = () =>
      json({ role: 'student', internal: false, csrf: 'c-new', expiresAt: 'later', changed: true });
    const host = await account();
    await click(button(host, 'Đổi mật khẩu'));
    expect(host.textContent).toContain('Mật khẩu hiện tại');
    expect(host.textContent).not.toContain('Bạn cần đặt mật khẩu mới');
    await click(button(host, 'Hủy'));
    expect(host.textContent).not.toContain('Mật khẩu hiện tại');
    await click(button(host, 'Đổi mật khẩu'));
    setValue(field(host, 'Mật khẩu hiện tại'), 'dummy-old-pass');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass1');
    setValue(field(host, 'Nhập lại mật khẩu mới'), 'dummy-new-pass1');
    await submit(host);
    expect(host.textContent).not.toContain('Mật khẩu hiện tại');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đã đổi mật khẩu');
  });

  async function openChange(host: HTMLElement) {
    await click(button(host, 'Đổi mật khẩu'));
    setValue(field(host, 'Mật khẩu hiện tại'), 'dummy-old-pass');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass1');
    setValue(field(host, 'Nhập lại mật khẩu mới'), 'dummy-new-pass1');
  }
  const attempt = 'POST /learning/sessions/g1/questions/q1/attempts';
  const rating = { gameId: 'g1', questionId: 'q1', key: 'k1', answer: { rating: 'known' } };
  const sentPassword = () => calls.filter((c) => c.key === 'POST /me/password').length;

  it('a password change sends the new csrf with the next mutation and reports the new session', async () => {
    const onPasswordChanged = vi.fn();
    routes['POST /me/password'] = () =>
      json({
        role: 'student',
        internal: false,
        csrf: 'c-new',
        expiresAt: 'later',
        displayName: 'Lan',
      });
    routes['PATCH /me'] = () =>
      json({
        username: 'lan.nguyen',
        displayName: 'Lan',
        role: 'student',
        mustChangePassword: false,
      });
    const host = await account({ onPasswordChanged });
    await openChange(host);
    await submit(host);
    expect(onPasswordChanged).toHaveBeenCalledWith(
      expect.objectContaining({ csrf: 'c-new', expiresAt: 'later', displayName: 'Lan' }),
    );
    await submit(host);
    await tick();
    expect(patches()).toHaveLength(1);
    expect(csrfOfLast('PATCH /me')).toBe('c-new');
  });

  it('waits for queued answers to be saved before changing the password', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    routes[attempt] = () => gate.then(() => json({ answered: true, questionId: 'q1' }));
    routes['POST /me/password'] = () => json({ role: 'student', csrf: 'c2' });
    const host = await account();
    sessionQueue('g1', () => {}).enqueue(rating);
    await openChange(host);
    await submit(host);
    expect(sentPassword()).toBe(0);
    release();
    await tick();
    await tick();
    expect(sentPassword()).toBe(1);
    disposeAll();
  });

  it('asks before changing the password while an answer could not be saved', async () => {
    routes[attempt] = () => json({ message: 'hỏng' }, 400);
    routes['POST /me/password'] = () => json({ role: 'student', csrf: 'c2' });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const host = await account();
    const q = sessionQueue('g1', () => {}, { retryMs: [] });
    q.enqueue(rating);
    await q.flush();
    await openChange(host);
    await submit(host);
    await tick();
    expect(confirm).toHaveBeenCalledOnce();
    expect(sentPassword()).toBe(0);
    expect(host.textContent).toContain('Mật khẩu hiện tại');
    confirm.mockReturnValue(true);
    await submit(host);
    await tick();
    expect(sentPassword()).toBe(1);
    disposeAll();
  });

  it('Đăng xuất calls onLogout', async () => {
    const onLogout = vi.fn();
    const host = await account({ onLogout });
    await click(button(host, 'Đăng xuất'));
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it('in the app, logging out from the account page clears the /me cache first', async () => {
    let auth = { role: 'student', internal: false, csrf: 'c', expiresAt: 'x', userId: 'u1' };
    routes['GET /auth/me'] = () => json(auth);
    routes['POST /auth/logout'] = () => {
      auth = { ...auth, role: 'guest', userId: undefined as unknown as string };
      return json(auth);
    };
    const host = mount(<PilotApp />);
    await tick();
    expect(host.textContent).toContain('lan.nguyen');
    vi.mocked(clearMe).mockClear();
    await click(button(host.querySelector('.account')!, 'Đăng xuất'));
    await tick();
    expect(clearMe).toHaveBeenCalled();
    expect(host.textContent).toContain('Học thử bằng mã mời');
  });
});

describe('Account: daily goal', () => {
  const LABELS = ['10 câu', '20 câu', '30 câu'];
  const me = (extra: object = {}) => ({
    username: 'lan.nguyen',
    displayName: 'Lan',
    role: 'student',
    mustChangePassword: false,
    dailyGoal: 10,
    ...extra,
  });
  const chosen = (host: HTMLElement) => LABELS.filter((l) => field(host, l).checked);
  const goals = () => patches().map((c) => JSON.parse(c.body!));
  const dailyReads = () => calls.filter((c) => c.key === 'GET /me/daily').length;
  /** PATCH answers held until released, one by one. */
  function heldPatches() {
    const held: ((r: Response) => void)[] = [];
    routes['PATCH /me'] = () => new Promise<Response>((r) => held.push(r));
    return async (status = 200, body: unknown = me()) => {
      held.shift()!(new Response(JSON.stringify(body), { status }));
      await tick();
    };
  }
  beforeEach(() => {
    let saved = 10;
    routes['GET /me'] = () => json(me({ dailyGoal: saved }));
    routes['PATCH /me'] = (init) => {
      const body = JSON.parse(init!.body as string) as { dailyGoal?: number };
      saved = body.dailyGoal ?? saved;
      return json(me({ dailyGoal: saved }));
    };
  });

  it('offers 10, 20 and 30 as one named radio group with the saved goal chosen', async () => {
    const host = await account();
    const group = host.querySelector('fieldset')!;
    expect(group.querySelector('legend')?.textContent).toBe('Mục tiêu mỗi ngày');
    const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.closest('label')!.textContent)).toEqual(LABELS);
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    expect(chosen(host)).toEqual(['10 câu']);
  });

  it('saves on change, confirms, and refreshes /me/daily', async () => {
    const host = await account();
    const before = dailyReads();
    await click(field(host, '20 câu'));
    await tick();
    expect(goals()).toEqual([{ dailyGoal: 20 }]);
    expect(chosen(host)).toEqual(['20 câu']);
    expect(host.textContent).toContain('Đã lưu mục tiêu.');
    expect(dailyReads()).toBe(before + 1);
  });

  it('a failed save brings the previous choice back with the error note', async () => {
    const host = await account();
    await click(field(host, '20 câu'));
    await tick();
    routes['PATCH /me'] = () => json({ message: 'Mất kết nối' }, 500);
    await click(field(host, '30 câu'));
    await tick();
    expect(chosen(host)).toEqual(['20 câu']);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Mất kết nối');
    expect(host.textContent).not.toContain('Đã lưu mục tiêu.');
  });

  it('quick changes are sent one at a time and end on the last choice', async () => {
    const release = heldPatches();
    const host = await account();
    await click(field(host, '20 câu'));
    await click(field(host, '30 câu'));
    await click(field(host, '10 câu'));
    expect(goals()).toEqual([{ dailyGoal: 20 }]);
    await release();
    expect(host.textContent).not.toContain('Đã lưu mục tiêu.');
    expect(goals()).toEqual([{ dailyGoal: 20 }, { dailyGoal: 10 }]);
    expect(chosen(host)).toEqual(['10 câu']);
    await release();
    expect(goals()).toHaveLength(2);
    expect(chosen(host)).toEqual(['10 câu']);
    expect(host.textContent).toContain('Đã lưu mục tiêu.');
  });

  it('a failure of an overtaken change does not undo the newer one', async () => {
    const release = heldPatches();
    const host = await account();
    await click(field(host, '20 câu'));
    await click(field(host, '30 câu'));
    await release(500, { message: 'Mất kết nối' });
    expect(chosen(host)).toEqual(['30 câu']);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    await release();
    expect(goals().at(-1)).toEqual({ dailyGoal: 30 });
    expect(chosen(host)).toEqual(['30 câu']);
  });

  it('an overtaken save that succeeded is what a later failure falls back to', async () => {
    const release = heldPatches();
    const host = await account();
    await click(field(host, '20 câu'));
    await click(field(host, '30 câu'));
    // The server took 20; its answer to the refetch is held to see the fallback itself.
    await release();
    let answer!: (r: Response) => void;
    routes['GET /me'] = () => new Promise<Response>((r) => (answer = r));
    const before = dailyReads();
    await release(500, { message: 'Mất kết nối' });
    expect(chosen(host)).toEqual(['20 câu']);
    expect(dailyReads()).toBe(before + 1);
    answer(new Response(JSON.stringify(me({ dailyGoal: 20 }))));
    await tick();
    expect(chosen(host)).toEqual(['20 câu']);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Mất kết nối');
  });

  it('a save whose answer was lost ends on the value the server holds', async () => {
    const host = await account();
    await click(field(host, '20 câu'));
    await tick();
    let onServer = 20;
    routes['GET /me'] = () => json(me({ dailyGoal: onServer }));
    routes['PATCH /me'] = () => {
      onServer = 30;
      return Promise.reject(new TypeError('network'));
    };
    const before = dailyReads();
    await click(field(host, '30 câu'));
    await tick();
    expect(chosen(host)).toEqual(['30 câu']);
    expect(dailyReads()).toBe(before + 1);
    // From here on that value is the previous choice.
    routes['PATCH /me'] = () => json({ message: 'hỏng' }, 500);
    routes['GET /me'] = () => json({ message: 'hỏng' }, 500);
    await click(field(host, '10 câu'));
    await tick();
    expect(chosen(host)).toEqual(['30 câu']);
  });

  it('a save that ends after leaving the page refreshes the screen now open', async () => {
    const release = heldPatches();
    let goal = 10;
    routes['GET /me/daily'] = () =>
      json({
        goal,
        answeredToday: 7,
        points: 0,
        level: { name: 'Tập sự', from: 0, next: null },
        days: [],
        quests: [],
      });
    const host = await account();
    await click(field(host, '20 câu'));
    unmountAll();
    const home = mount(<Today userId="u1" />);
    await tick();
    expect(home.textContent).toContain('7/10 câu');
    goal = 20;
    await release();
    await tick();
    expect(home.textContent).toContain('7/20 câu');
  });

  it('a choice still waiting is never sent with the next user’s session', async () => {
    const release = heldPatches();
    const host = await account();
    await click(field(host, '20 câu'));
    await click(field(host, '30 câu'));
    unmountAll();
    setCsrf('next-user');
    await release();
    expect(goals()).toEqual([{ dailyGoal: 20 }]);
    setCsrf('');
  });

  it('keeps an unsaved name through a goal save, and the goal through a name save', async () => {
    const host = await account();
    setValue(field(host, 'Tên hiển thị'), 'Lan chưa lưu');
    await click(field(host, '30 câu'));
    await tick();
    expect(field(host, 'Tên hiển thị').value).toBe('Lan chưa lưu');
    await submit(host);
    await tick();
    expect(goals()).toEqual([{ dailyGoal: 30 }, { displayName: 'Lan chưa lưu' }]);
    expect(chosen(host)).toEqual(['30 câu']);
  });

  it('managers and admins see no goal and never read /me/daily', async () => {
    for (const role of ['manager', 'admin']) {
      clearMe();
      routes['GET /me'] = () => json(me({ role, dailyGoal: undefined }));
      const host = await account({ role });
      expect(host.querySelector('fieldset, input[type="radio"]')).toBeNull();
      expect(host.textContent).not.toContain('Mục tiêu');
      unmountAll();
    }
    expect(dailyReads()).toBe(0);
  });
});

describe('TrialNudge', () => {
  it('invites the trial learner to sign in and calls onSignIn', async () => {
    const onSignIn = vi.fn();
    const host = mount(<TrialNudge onSignIn={onSignIn} />);
    expect(host.textContent).toContain('Đăng nhập để lưu tiến độ');
    await click(button(host, 'Đăng nhập'));
    expect(onSignIn).toHaveBeenCalledOnce();
  });
});
