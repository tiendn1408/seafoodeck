import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import PilotApp, { TRIAL_SESSION_KEY } from './PilotApp';
import { api, setAuthRequiredHandler, type AuthView } from './api';
import { clearMe } from '../learner/meStore';
import { kindOf, routeAllowed, routesFor } from '../learner/role';
import { disposeAll, pendingTotal, sessionQueue } from '../learner/study/submitQueues';
import { resetTimerSettingForTests } from '../learner/study/timerSetting';
import { button, click, field, mount, setValue, submit, unmountAll } from '../learner/testDom';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const view = (role: string, extra: object = {}) => ({
  role,
  internal: false,
  csrf: 'c-' + role,
  expiresAt: 'x',
  userId: 'u-' + role,
  ...extra,
});
// POST /auth/login answers exactly like GET /auth/me for an account session.
const realLogin = (role: string) => view(role, { displayName: 'An', mustChangePassword: false });
const profileItem = {
  revisionId: 'r1',
  externalId: 'blue-mussel',
  sku: 'MUS-01',
  group: 'Nhuyễn thể',
  names: [{ kind: 'vi', label: 'Vẹm xanh', source: 'src', pronunciation: null }],
  forms: [],
  identification: '',
  note: '',
  media: [],
  taxonomicGroup: 'mollusc',
};
const MUST = { message: 'Cần đổi mật khẩu trước.', code: 'MUST_CHANGE_PASSWORD' };
const meHome = (activeSessionId: string | null) => ({
  releaseId: 'rel1',
  internal: false,
  learnable: 1,
  haul: [],
  cast: { kind: 'done' },
  due: 0,
  skills: [],
  activeSessionId,
});
const studyGame = (id: string) => ({
  id,
  releaseId: 'rel1',
  internal: false,
  mode: 'flashcard',
  expiresAt: '2026-11-20T10:00:00.000Z',
  questions: [
    { id: 'q1', type: 'flashcard', prompt: 'Tên tiếng Anh', front: 'Vẹm xanh', unavailable: false },
  ],
});
const overview = {
  releaseId: 'rel1',
  internal: false,
  learnable: 1,
  groups: { fish: 0, crustacean: 0, mollusc: 1, other: 0, none: 0 },
  hsCases: 0,
  items: [
    {
      revisionId: 'r1',
      itemId: 'i1',
      vi: 'Vẹm xanh',
      scientific: 'Perna viridis',
      taxonomicGroup: 'mollusc',
      imageId: null,
    },
  ],
};
let routes: Record<string, () => Promise<Response>>;
let calls: string[];
let inits: (RequestInit | undefined)[];
beforeEach(() => {
  clearMe();
  setAuthRequiredHandler(null);
  location.hash = '#home';
  calls = [];
  inits = [];
  routes = {};
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push(key);
      inits.push(init);
      const r = routes[key];
      return r ? r() : json({ message: 'unrouted ' + key }, 404);
    }),
  );
});
afterEach(() => {
  disposeAll();
  localStorage.clear();
  sessionStorage.clear();
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const tone = (h: HTMLElement) => h.querySelector('.shell')?.getAttribute('data-tone');
const navCount = (h: HTMLElement) => h.querySelectorAll('nav a, .shell-tabs a').length;

describe('PilotApp forced password flow', () => {
  it('guest login screens use deep tone even on ice routes', async () => {
    routes['GET /auth/me'] = () => json(view('guest'));
    for (const hash of ['#library', '#progress', '#home']) {
      location.hash = hash;
      const host = mount(<PilotApp />);
      await tick();
      expect(host.textContent).toContain('Học thử bằng mã mời');
      expect(tone(host)).toBe('deep');
      unmountAll();
    }
  });

  it('mustChangePassword shows the forced screen only, deep tone, no nav', async () => {
    location.hash = '#progress';
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    const host = mount(<PilotApp />);
    await tick();
    expect(host.textContent).toContain('Bạn cần đặt mật khẩu mới');
    expect(tone(host)).toBe('deep');
    expect(navCount(host)).toBe(0);
    expect(host.textContent).not.toContain('Hủy');
  });

  it('the forced screen sits in the plain content wrapper on every route, never a stage', async () => {
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    for (const hash of ['#progress', '#library', '#home', '#review']) {
      location.hash = hash;
      const host = mount(<PilotApp />);
      await tick();
      const screen = host.querySelector('.change-password');
      expect(screen, hash).not.toBeNull();
      expect(screen!.parentElement!.className, hash).toBe('content home-content');
      expect(
        host.querySelector('.ice-stage, .home-stage, .profile-stage, .study-stage'),
      ).toBeNull();
      expect(tone(host), hash).toBe('deep');
      unmountAll();
    }
  });

  it('the plain content wrapper keeps a side gutter of at least 16px at 390px', () => {
    // Walk every `.content` rule in source order; the last padding that applies at 390px wins.
    const css = readFileSync(resolve(__dirname, '../styles.css'), 'utf8');
    let gutter = 0;
    const re = /(@media \(max-width: (\d+)px\) \{)|\n\s*\.content \{([^}]*)\}/g;
    let max: number | null = null;
    for (const m of css.matchAll(re)) {
      if (m[1]) {
        max = Number(m[2]);
        continue;
      }
      const indented = m[0].startsWith('\n  ');
      if (indented && max !== null && max < 390) continue;
      const pad = m[3]
        .match(/padding:\s*([^;]+);/)?.[1]
        .trim()
        .split(/\s+/);
      if (pad) gutter = parseFloat(pad.length === 1 ? pad[0] : pad[1]);
      const left = m[3].match(/padding-left:\s*(\d+)px/);
      if (left) gutter = Number(left[1]);
    }
    expect(gutter).toBeGreaterThanOrEqual(16);
  });

  it('a MUST_CHANGE_PASSWORD 403 flips to forced; no restore fetch while forced', async () => {
    location.hash = '#study';
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome('s1'));
    routes['GET /learning/sessions/s1'] = () => json(MUST, 403);
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(host.textContent).toContain('Bạn cần đặt mật khẩu mới');
    expect(host.querySelector('.pilot-error')).toBeNull();
    const n = calls.filter((c) => c.includes('/learning/')).length;
    await tick();
    expect(calls.filter((c) => c.includes('/learning/')).length).toBe(n);
  });

  it('forced user on #study with an active session never requests /learning/', async () => {
    location.hash = '#study';
    sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s1'));
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    routes['GET /me/home'] = () => json(meHome('s1'));
    routes['GET /learning/sessions/s1'] = () => json(MUST, 403);
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(host.textContent).toContain('Bạn cần đặt mật khẩu mới');
    expect(host.querySelector('.pilot-error')).toBeNull();
    expect(calls.filter((c) => c.includes('/learning/'))).toEqual([]);
  });

  it('after a successful change it refetches /auth/me and shows normal content', async () => {
    let me = view('student', { mustChangePassword: true });
    routes['GET /auth/me'] = () => json(me);
    routes['POST /me/password'] = () => {
      me = view('student');
      return json({
        ...view('student', { mustChangePassword: false }),
        csrf: 'c-new',
        changed: true,
      });
    };
    const host = mount(<PilotApp />);
    await tick();
    setValue(field(host, 'Mật khẩu hiện tại'), 'dummy-old-pass');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass1');
    setValue(field(host, 'Nhập lại mật khẩu mới'), 'dummy-new-pass1');
    await submit(host);
    await tick();
    // The response is the new session view: no second /auth/me round trip.
    expect(calls.filter((c) => c === 'GET /auth/me').length).toBe(1);
    expect(host.textContent).not.toContain('Bạn cần đặt mật khẩu mới');
  });

  const headerOf = (key: string) =>
    (inits[calls.lastIndexOf(key)]?.headers as Record<string, string>)['X-CSRF-Token'];

  it('forced change adopts the new csrf: the next mutating request sends it', async () => {
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    routes['POST /me/password'] = () =>
      json({ ...view('student'), csrf: 'c-new', displayName: 'Lan', mustChangePassword: false });
    routes['POST /auth/logout'] = () => json(view('guest'));
    const host = mount(<PilotApp />);
    await tick();
    setValue(field(host, 'Mật khẩu hiện tại'), 'dummy-old-pass');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass1');
    setValue(field(host, 'Nhập lại mật khẩu mới'), 'dummy-new-pass1');
    await submit(host);
    await tick();
    expect(headerOf('POST /me/password')).toBe('c-student');
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(headerOf('POST /auth/logout')).toBe('c-new');
  });

  it('voluntary change from the account page adopts csrf and display name too', async () => {
    location.hash = '#account';
    routes['GET /auth/me'] = () => json(view('student', { displayName: 'An' }));
    routes['GET /me'] = () =>
      json({ username: 'an', displayName: 'An', role: 'student', mustChangePassword: false });
    routes['POST /me/password'] = () =>
      json({ ...view('student'), csrf: 'c-new2', displayName: 'An', mustChangePassword: false });
    routes['PATCH /me'] = () =>
      json({ username: 'an', displayName: 'Bình', role: 'student', mustChangePassword: false });
    const host = mount(<PilotApp />);
    await tick();
    await click(button(host, 'Đổi mật khẩu'));
    setValue(field(host, 'Mật khẩu hiện tại'), 'dummy-old-pass');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass1');
    setValue(field(host, 'Nhập lại mật khẩu mới'), 'dummy-new-pass1');
    await submit(host);
    await tick();
    expect(host.textContent).toContain('Đã đổi mật khẩu');
    setValue(field(host, 'Tên hiển thị'), 'Bình');
    await submit(host);
    await tick();
    expect(headerOf('PATCH /me')).toBe('c-new2');
  });

  it('forced screen: logout waits for queued saves, says so, and ignores a second click', async () => {
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    routes['POST /auth/logout'] = () => json(view('guest'));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    routes['POST /learning/sessions/g1/questions/q1/attempts'] = () =>
      gate.then(() => json({ answered: true, questionId: 'q1' }));
    const host = mount(<PilotApp />);
    await tick();
    sessionQueue('g1', () => {}).enqueue({
      gameId: 'g1',
      questionId: 'q1',
      key: 'k',
      answer: { rating: 'known' },
    });
    await click(button(host, 'Đăng xuất'));
    expect(host.textContent).toContain('Đang lưu tiến độ…');
    expect(button(host, 'Đăng xuất').disabled).toBe(true);
    release();
    await tick();
    await tick();
    expect(calls.filter((c) => c === 'POST /auth/logout')).toHaveLength(1);
  });

  it('logout then login as another user leaves no forced state behind', async () => {
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    routes['POST /auth/logout'] = () => json(view('guest'));
    routes['POST /auth/login'] = () => json(realLogin('student'));
    const host = mount(<PilotApp />);
    await tick();
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(host.textContent).toContain('Học thử bằng mã mời');
    setValue(field(host, 'Email hoặc tên đăng nhập'), 'khac');
    setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
    await submit(host);
    await tick();
    expect(host.textContent).not.toContain('Bạn cần đặt mật khẩu mới');
    expect(host.textContent).not.toContain('Đổi mật khẩu');
  });

  it('a flag raised while guest does not stick to the next login', async () => {
    routes['GET /auth/me'] = () => json(view('guest'));
    routes['POST /auth/login'] = () => json(realLogin('student'));
    const host = mount(<PilotApp />);
    await tick();
    const { api } = await import('./api');
    routes['GET /x'] = () => json(MUST, 403);
    await act(async () => void (await api('/x').catch(() => null)));
    expect(host.textContent).toContain('Học thử bằng mã mời');
    setValue(field(host, 'Email hoặc tên đăng nhập'), 'a');
    setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
    await submit(host);
    await tick();
    expect(host.textContent).not.toContain('Bạn cần đặt mật khẩu mới');
  });
});

describe('PilotApp email signup links', () => {
  const headerOf = (key: string) =>
    (inits[calls.lastIndexOf(key)]?.headers as Record<string, string>)['X-CSRF-Token'];
  it('shows "Tạo tài khoản" only when /auth/me reports signupEnabled', async () => {
    routes['GET /auth/me'] = () => json(view('guest'));
    let host = mount(<PilotApp />);
    await tick();
    expect(host.textContent).not.toContain('Tạo tài khoản');
    expect(host.textContent).not.toContain('Quên mật khẩu?');
    unmountAll();
    routes['GET /auth/me'] = () => json(view('guest', { signupEnabled: true }));
    host = mount(<PilotApp />);
    await tick();
    expect(host.textContent).toContain('Tạo tài khoản');
    expect(host.textContent).toContain('Quên mật khẩu?');
    expect(host.textContent).toContain('Học thử bằng mã mời');
  });
  it('signup verify signs in with the guest csrf and adopts the new session', async () => {
    routes['GET /auth/me'] = () => json(view('guest', { signupEnabled: true }));
    routes['POST /auth/signup/request'] = () => json({ ok: true }, 202);
    routes['POST /auth/signup/verify'] = () => json(realLogin('student'));
    routes['POST /auth/logout'] = () => json(view('guest'));
    const host = mount(<PilotApp />);
    await tick();
    await click(button(host, 'Tạo tài khoản'));
    setValue(field(host, 'Email'), 'an@example.com');
    setValue(field(host, 'Tên hiển thị'), 'An');
    setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
    await submit(host);
    setValue(field(host, 'Mã 6 số'), '123456');
    await submit(host);
    await tick();
    expect(headerOf('POST /auth/signup/verify')).toBe('c-guest');
    expect(host.textContent).not.toContain('Mã 6 số');
    // The logout view carries no signupEnabled: the links stay as /auth/me reported them.
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(headerOf('POST /auth/logout')).toBe('c-student');
    expect(host.textContent).toContain('Tạo tài khoản');
  });
});

describe('PilotApp role-aware routes', () => {
  it('trial sessions never request /me*; a student reads only its own learner views', async () => {
    // Every allowed route comes from the route table, so new routes are covered automatically.
    const views: [string, AuthView][] = [
      ['trial', view('learner')],
      ['trial (no userId)', { ...view('learner'), userId: undefined }], // real invite sessions
      ['student', view('student')],
    ];
    const isMe = (c: string) => {
      const p = c.split(' ')[1].split('?')[0];
      return p === '/me' || p.startsWith('/me/');
    };
    /** `/me*` calls per session label, then per route visited. */
    const meCalls: Record<string, Record<string, string[]>> = {};
    for (const [label, v] of views) {
      const kind = kindOf(v);
      const hashes = [...routesFor(kind), 'profile/x'].filter((r) => routeAllowed(kind, r));
      expect(hashes.length).toBeGreaterThan(1);
      routes['GET /auth/me'] = () => json(v);
      routes['GET /catalog/items/x'] = () => json(profileItem);
      routes['GET /me'] = () =>
        json({ username: 'an', displayName: null, role: 'student', mustChangePassword: false });
      meCalls[label] = {};
      for (const hash of hashes) {
        location.hash = '#' + hash;
        const before = calls.length;
        const host = mount(<PilotApp />);
        await tick();
        await tick();
        expect(location.hash, `${label} ${hash}`).toBe('#' + hash);
        expect(host.querySelector('.shell')).not.toBeNull();
        unmountAll();
        meCalls[label][hash] = calls.slice(before).filter(isMe);
      }
    }
    const flat = (label: string) => Object.values(meCalls[label]).flat();
    for (const label of ['trial', 'trial (no userId)']) expect(flat(label), label).toEqual([]);
    // A student reads only the learner's own views and account, never another path under /me.
    const own = [
      'GET /me',
      'GET /me/home',
      'GET /me/review',
      'GET /me/progress',
      'GET /me/mastery',
      'GET /me/daily',
    ];
    for (const c of flat('student')) expect(own, c).toContain(c);
    expect(meCalls.student.account).toContain('GET /me');
  });
  it('routes not allowed for the kind go back to home', async () => {
    const cases: [string, string][] = [
      ['learner', '#review'],
      ['learner', '#progress'],
      ['learner', '#account'],
      ['learner', '#manager'],
      ['learner', '#admin'],
      ['learner', '#admin/users'],
      ['student', '#manager'],
      ['student', '#manager/learner/x'],
      ['student', '#admin'],
      ['student', '#admin/users'],
      ['student', '#nowhere'],
    ];
    for (const [role, hash] of cases) {
      routes['GET /auth/me'] = () => json(view(role));
      location.hash = hash;
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      expect(location.hash, `${role} ${hash}`).toBe('#home');
      expect(host.querySelector('.home-stage'), `${role} ${hash}`).not.toBeNull();
      expect(host.querySelector('#account-title, .ice-stage')).toBeNull();
      unmountAll();
    }
  });
  it('student home resumes the server session id; a legacy local key is ignored', async () => {
    localStorage.setItem(
      'seafood-deck:pilot:v1',
      JSON.stringify({ sessionId: 'poisoned', attempts: [], reviews: {} }),
    );
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome('s9'));
    routes['GET /learning/sessions/s9'] = () => json(studyGame('s9'));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(calls).toContain('GET /me/home');
    await click(button(host, 'Tiếp tục'));
    await tick();
    expect(location.hash).toBe('#study');
    expect(calls).toContain('GET /learning/sessions/s9');
    expect(calls.filter((c) => c.includes('poisoned'))).toEqual([]);
    // A student's tab remembers the opened session like a trial tab does.
    expect(JSON.parse(sessionStorage.getItem(TRIAL_SESSION_KEY)!)).toBe('s9');
    expect(host.querySelector('.study, .haul')).not.toBeNull();
    expect(host.textContent).not.toContain('Trình duyệt không lưu được tiến độ');
  });

  it('a form login as a student opens Home from /me/home at once, without a reload', async () => {
    routes['GET /auth/me'] = () => json(view('guest', { userId: undefined }));
    routes['POST /auth/login'] = () => json(realLogin('student'));
    routes['GET /me/home'] = () => json(meHome(null));
    const host = mount(<PilotApp />);
    await tick();
    setValue(field(host, 'Email hoặc tên đăng nhập'), 'an');
    setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
    await submit(host);
    await tick();
    await tick();
    expect(calls).toContain('GET /me/home');
    expect(calls.filter((c) => c === 'GET /auth/me')).toHaveLength(1);
  });

  it('a student reload on #study reopens the session from /me/home, not local storage', async () => {
    location.hash = '#study';
    localStorage.setItem(
      'seafood-deck:pilot:v1',
      JSON.stringify({ sessionId: 'poisoned', attempts: [], reviews: {} }),
    );
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome('s9'));
    routes['GET /learning/sessions/s9'] = () => json(studyGame('s9'));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    await tick();
    expect(calls.filter((c) => c === 'GET /me/home')).toHaveLength(1);
    expect(calls).toContain('GET /learning/sessions/s9');
    expect(calls.filter((c) => c.includes('poisoned'))).toEqual([]);
    expect(host.querySelector('.study')).not.toBeNull();
  });

  describe('a student remembers the opened session for a #study reload', () => {
    it('tries the remembered id first and leaves /me/home alone when it opens', async () => {
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s5'));
      routes['GET /auth/me'] = () => json(view('student'));
      routes['GET /me/home'] = () => json(meHome('s9'));
      routes['GET /learning/sessions/s5'] = () => json(studyGame('s5'));
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      await tick();
      expect(calls).toContain('GET /learning/sessions/s5');
      expect(calls).not.toContain('GET /learning/sessions/s9');
      expect(host.querySelector('.study')).not.toBeNull();
    });
    it.each([403, 404, 410])(
      'drops the id on a %i and falls back to activeSessionId with no error note',
      async (status) => {
        location.hash = '#study';
        sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('gone'));
        routes['GET /auth/me'] = () => json(view('student'));
        routes['GET /me/home'] = () => json(meHome('s9'));
        routes['GET /learning/sessions/gone'] = () => json({ message: 'no' }, status);
        routes['GET /learning/sessions/s9'] = () => json(studyGame('s9'));
        const host = mount(<PilotApp />);
        await tick();
        await tick();
        await tick();
        await tick();
        expect(calls.indexOf('GET /learning/sessions/gone')).toBeLessThan(
          calls.indexOf('GET /me/home'),
        );
        expect(calls).toContain('GET /learning/sessions/s9');
        expect(host.querySelector('.pilot-error')).toBeNull();
        expect(host.querySelector('.study')).not.toBeNull();
        expect(JSON.parse(sessionStorage.getItem(TRIAL_SESSION_KEY)!)).toBe('s9');
      },
    );
    it('a dropped id with no active session asks to start one, without an error', async () => {
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('gone'));
      routes['GET /auth/me'] = () => json(view('student'));
      routes['GET /me/home'] = () => json(meHome(null));
      routes['GET /learning/sessions/gone'] = () => json({ message: 'no' }, 404);
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      await tick();
      expect(host.querySelector('.pilot-error')).toBeNull();
      expect(host.textContent).toContain('Mở lượt mới từ trang Học.');
      expect(sessionStorage.getItem(TRIAL_SESSION_KEY)).toBeNull();
    });
    it('a finished remembered session reopens', async () => {
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s5'));
      routes['GET /auth/me'] = () => json(view('student'));
      const done = studyGame('s5');
      routes['GET /learning/sessions/s5'] = () =>
        json({
          ...done,
          questions: [
            {
              ...done.questions[0],
              result: {
                answered: true,
                skipped: false,
                correct: true,
                selfRated: true,
                questionId: 'q1',
                targetId: 't1',
                skill: 'en',
                contentVersion: 'v1',
                explanation: '',
              },
            },
          ],
        });
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      await tick();
      expect(calls).toContain('GET /learning/sessions/s5');
      expect(calls).not.toContain('GET /me/home');
      expect(host.textContent).not.toContain('Mở lượt mới từ trang Học.');
      expect(host.querySelector('.study, .haul')).not.toBeNull();
    });
    it('logout clears it', async () => {
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('old'));
      routes['GET /auth/me'] = () => json(view('student'));
      routes['POST /auth/logout'] = () => json(view('guest'));
      routes['GET /me/home'] = () => json(meHome(null));
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      await click(button(host, 'Đăng xuất'));
      await tick();
      expect(sessionStorage.getItem(TRIAL_SESSION_KEY)).toBeNull();
    });
    it('keeps the id on a 500, so another reload can still open it', async () => {
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s5'));
      routes['GET /auth/me'] = () => json(view('student'));
      routes['GET /me/home'] = () => json(meHome('s9'));
      routes['GET /learning/sessions/s5'] = () => json({ message: 'Máy chủ lỗi.' }, 500);
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      expect(host.querySelector('.pilot-error')!.textContent).toContain('Máy chủ lỗi.');
      expect(calls).not.toContain('GET /learning/sessions/s9');
      expect(JSON.parse(sessionStorage.getItem(TRIAL_SESSION_KEY)!)).toBe('s5');
    });
    it('a restore still in flight at logout never opens the game', async () => {
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s5'));
      routes['GET /auth/me'] = () => json(view('student'));
      routes['GET /me/home'] = () => json(meHome(null));
      routes['POST /auth/logout'] = () => json(view('guest', { userId: undefined }));
      routes['POST /auth/login'] = () => json(realLogin('student'));
      let answer!: () => void;
      const gate = new Promise<void>((r) => (answer = r));
      routes['GET /learning/sessions/s5'] = () => gate.then(() => json(studyGame('s5')));
      const host = mount(<PilotApp />);
      await tick();
      expect(calls).toContain('GET /learning/sessions/s5');
      await click(button(host, 'Đăng xuất'));
      await tick();
      answer();
      await tick();
      expect(sessionStorage.getItem(TRIAL_SESSION_KEY)).toBeNull();
      // Nor for whoever signs in next in this tab.
      setValue(field(host, 'Email hoặc tên đăng nhập'), 'khac');
      setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
      await submit(host);
      await tick();
      location.hash = '#study';
      await tick();
      await tick();
      expect(host.querySelector('.study')).toBeNull();
      expect(host.textContent).toContain('Mở lượt mới từ trang Học.');
    });
    it('a form sign-in drops an id left by someone else in the tab', async () => {
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('old'));
      routes['GET /auth/me'] = () => json(view('guest', { userId: undefined }));
      routes['POST /auth/login'] = () => json(realLogin('student'));
      routes['GET /me/home'] = () => json(meHome(null));
      const host = mount(<PilotApp />);
      await tick();
      setValue(field(host, 'Email hoặc tên đăng nhập'), 'an');
      setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
      await submit(host);
      await tick();
      location.hash = '#study';
      await tick();
      await tick();
      expect(calls.filter((c) => c.includes('/old'))).toEqual([]);
      expect(sessionStorage.getItem(TRIAL_SESSION_KEY)).toBeNull();
    });
  });

  it('a student reload on #study without an active session asks to start one', async () => {
    location.hash = '#study';
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome(null));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(calls.filter((c) => c.startsWith('GET /learning/'))).toEqual([]);
    expect(host.textContent).toContain('Mở lượt mới từ trang Học.');
  });

  it('starting a session refreshes the daily figures on the mounted Home', async () => {
    location.hash = '#home';
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome(null));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['POST /learning/sessions'] = () => json(studyGame('s1'));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    const reads = () => calls.filter((c) => c === 'GET /me/daily').length;
    expect(reads()).toBe(1);
    await click(host.querySelector<HTMLButtonElement>('.home-mode')!);
    await tick();
    expect(reads()).toBe(2);
  });

  it('Home opens on the total the finished round showed, before its own request answers', async () => {
    location.hash = '#study';
    const done = studyGame('s1');
    const result = {
      answered: true,
      skipped: false,
      correct: true,
      selfRated: true,
      questionId: 'q1',
      targetId: 'i1',
      targetLabel: 'Vẹm xanh',
      skill: 'name:en',
      contentVersion: 'rel1',
      explanation: '',
    };
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome('s1'));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['GET /learning/sessions/s1'] = () =>
      json({ ...done, questions: [{ ...done.questions[0], result }] });
    routes['GET /me/daily'] = () => new Promise(() => {});
    routes['GET /me/daily?session=s1'] = () =>
      json({
        goal: 10,
        answeredToday: 1,
        points: 505,
        level: { name: 'Thuyền viên', from: 500, next: { name: 'Thủy thủ trưởng', from: 2000 } },
        days: [{ day: '2026-12-25', answered: 1 }],
        quests: [],
        round: null,
      });
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(calls).toContain('GET /me/daily?session=s1');
    await act(async () => {
      location.hash = '#home';
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await tick();
    expect(host.querySelector('.today-level')?.textContent).toBe('Thuyền viên · 505 điểm');
  });

  it('a trial reload on #study reopens the tab session and never calls /me', async () => {
    location.hash = '#study';
    sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('t5'));
    routes['GET /auth/me'] = () => json(view('learner', { userId: undefined }));
    routes['GET /learning/sessions/t5'] = () => json(studyGame('t5'));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(calls).toContain('GET /learning/sessions/t5');
    expect(calls.filter((c) => c.includes(' /me'))).toEqual([]);
    expect(host.querySelector('.study')).not.toBeNull();
  });

  it('a trial session start keeps its id in sessionStorage; logout clears it', async () => {
    routes['GET /auth/me'] = () => json(view('learner', { userId: undefined }));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['POST /learning/sessions'] = () => json(studyGame('t7'));
    routes['POST /auth/logout'] = () => json(view('guest'));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    const cast = host.querySelector<HTMLButtonElement>('.home-mode');
    expect(cast).not.toBeNull();
    await click(cast!);
    await tick();
    expect(location.hash).toBe('#study');
    expect(JSON.parse(sessionStorage.getItem(TRIAL_SESSION_KEY)!)).toBe('t7');
    expect(localStorage.getItem('seafood-deck:pilot:v1')).toBeNull();
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(sessionStorage.getItem(TRIAL_SESSION_KEY)).toBeNull();
  });

  it('"Chơi lại" starts the same mode and kind; a failed start keeps the summary', async () => {
    location.hash = '#study';
    sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s8'));
    const heard = (id: string, answered: boolean) => ({
      ...studyGame(id),
      mode: 'listening',
      questions: [
        {
          id: 'q1',
          type: 'listening',
          prompt: 'Nghe và chọn tên',
          options: [
            { id: 'o1', label: 'ミドリイガイ' },
            { id: 'o2', label: 'マダラ' },
          ],
          voice: { kind: 'ja', text: 'ミドリイガイ' },
          quick: { limitMs: 10000, remainingMs: 10000 },
          unavailable: false,
          ...(answered
            ? {
                result: {
                  answered: true,
                  skipped: false,
                  correct: true,
                  selfRated: false,
                  questionId: 'q1',
                  targetId: 'i1/listening/ja',
                  targetLabel: 'ミドリイガイ',
                  skill: 'listening',
                  contentVersion: 'rel1',
                  explanation: '',
                  correctOption: 'o1',
                  points: { base: 10, speed: 3 },
                },
              }
            : {}),
        },
      ],
    });
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /learning/sessions/s8'] = () => json(heard('s8', true));
    routes['POST /learning/sessions'] = () => json({ message: 'Máy chủ đang bận.' }, 503);
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    const speak = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Kyoko', lang: 'ja-JP', voiceURI: 'k' }],
      speak,
      cancel: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    });
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(host.textContent).toContain('13 điểm');
    // Reopening a session moves no focus.
    expect(document.activeElement).toBe(document.body);
    scrollTo.mockClear();
    await click(button(host, 'Chơi lại'));
    await tick();
    expect(host.querySelector('.pilot-error')!.textContent).toContain('Máy chủ đang bận.');
    expect(host.querySelector('.pilot-error button')!.textContent).toBe('Thử lại');
    expect(host.textContent).toContain('13 điểm');
    expect(button(host, 'Chơi lại').disabled).toBe(false);
    // The button is far below the note on a phone.
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    routes['POST /learning/sessions'] = () => json(heard('s9', false));
    scrollTo.mockClear();
    await click(button(host, 'Chơi lại'));
    await tick();
    const sent = inits
      .filter((_, i) => calls[i] === 'POST /learning/sessions')
      .map((x) => JSON.parse(String(x!.body)));
    expect(sent).toHaveLength(2);
    for (const body of sent) expect(body).toMatchObject({ mode: 'listening', kind: 'ja' });
    expect(host.querySelector('.pilot-error')).toBeNull();
    expect(host.textContent).toContain('Câu 1 / 1');
    expect(scrollTo).toHaveBeenCalledWith(0, 0);
    // The button is gone: the focus is on the new question, whose voice still waits for a tap.
    expect(document.activeElement).toBe(host.querySelector('.quick-question'));
    await tick();
    expect(button(host, 'Nghe')).toBeTruthy();
    expect(speak).not.toHaveBeenCalled();
  });

  it('"Chơi lại" after a match round lets the app pick the species', async () => {
    location.hash = '#study';
    sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('m1'));
    const leg = (id: string, kind: string, done: boolean) => ({
      id,
      type: 'match',
      prompt: 'Ghép tên',
      left: [{ id: 'a', label: 'Vẹm xanh' }],
      right: [{ id: id + 'a', label: 'Green mussel' }],
      unavailable: false,
      board: {
        kind,
        solved: done ? { a: id + 'a' } : {},
        picks: done ? [{ left: 'a', correct: true }] : [],
      },
      ...(done
        ? {
            result: {
              answered: true,
              skipped: false,
              correct: true,
              selfRated: false,
              questionId: id,
              targetId: 'matching',
              skill: 'match:' + kind,
              contentVersion: 'rel1',
              explanation: '',
              items: [{ targetId: 'i1', label: 'Vẹm xanh', correct: true }],
            },
          }
        : {}),
    });
    const round = (id: string, done: boolean) => ({
      ...studyGame(id),
      mode: 'match',
      questions: ['en', 'ja', 'scientific'].map((k) => leg(id + k, k, done)),
    });
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /learning/sessions/m1'] = () => json(round('m1', true));
    routes['POST /learning/sessions'] = () => json(round('m2', false));
    vi.stubGlobal('scrollTo', vi.fn());
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    await click(button(host, 'Chơi lại'));
    await tick();
    const body = JSON.parse(String(inits[calls.indexOf('POST /learning/sessions')]!.body));
    expect(body).toEqual({ mode: 'match', board: true });
    expect(host.textContent).toContain('Chặng 1/3');
    // The button is gone: the focus is on the new board.
    expect(document.activeElement).toBe(host.querySelector('.board-play'));
  });

  describe('"Chơi lại" sends the round\'s own setup, also after a reload', () => {
    const NAMES = ['Vẹm xanh', 'Nghêu', 'Sò huyết'];
    /** One finished question, as `GET /learning/sessions/:id` gives it back. */
    const finished = (id: string, mode: string, extra: object) => ({
      ...studyGame(id),
      mode,
      questions: [
        {
          id: 'q1',
          type: 'image',
          prompt: 'Nhìn hình, chọn đúng loài',
          options: NAMES.map((label, i) => ({ id: 'o' + i, label })),
          quick: { limitMs: null, remainingMs: null },
          unavailable: false,
          result: {
            answered: true,
            skipped: false,
            correct: true,
            selfRated: false,
            questionId: 'q1',
            targetId: 'i1',
            targetLabel: 'Vẹm xanh',
            skill: 'image',
            contentVersion: 'rel1',
            explanation: '',
            correctOption: 'o0',
          },
          ...extra,
        },
      ],
    });
    const board = { kind: 'en', solved: { a: 'b' }, picks: [{ left: 'a', correct: true }] };
    const pair = {
      type: 'match',
      left: [{ id: 'a', label: 'Vẹm xanh' }],
      right: [{ id: 'b', label: 'Green mussel' }],
      quick: undefined,
      board,
    };
    it.each([
      ['quiz', { setup: { ask: 'name', group: 'fish' } }, { ask: 'name', group: 'fish' }],
      ['quiz', { setup: { ask: 'mix' } }, { ask: 'mix' }],
      ['image', { setup: { group: 'mollusc' } }, { kind: 'en', group: 'mollusc' }],
      ['image', {}, { kind: 'en' }],
      ['lookalike', { setup: { group: 'fish' } }, { kind: 'en', group: 'fish' }],
      [
        'listening',
        { type: 'listening', setup: { kind: 'ja', group: 'fish' } },
        { kind: 'ja', group: 'fish' },
      ],
      ['match', { ...pair, setup: { group: 'fish' } }, { board: true, group: 'fish' }],
      ['match', pair, { board: true }],
    ])('%s %#', async (mode, extra, body) => {
      localStorage.setItem('seafoodeck.timer.on.v1', 'false');
      resetTimerSettingForTests();
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s1'));
      routes['GET /auth/me'] = () => json(view('student'));
      routes['GET /learning/sessions/s1'] = () => json(finished('s1', mode, extra));
      routes['POST /learning/sessions'] = () => json({ message: 'Nhóm này chưa đủ dữ liệu.' }, 400);
      vi.stubGlobal('scrollTo', vi.fn());
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      await click(button(host, 'Chơi lại'));
      await tick();
      const sent = JSON.parse(String(inits[calls.indexOf('POST /learning/sessions')]!.body));
      expect(sent).toEqual({ mode, ...body });
      // Refused because the data changed: the note says why, the summary stays.
      expect(host.querySelector('.pilot-error')!.textContent).toContain('chưa đủ dữ liệu');
      expect(button(host, 'Chơi lại').disabled).toBe(false);
      // Reloading would not change the answer.
      expect(host.querySelector('.pilot-error button')).toBeNull();
      resetTimerSettingForTests();
    });
    it('a quiz is timed when "Tính giờ" is on, and opens on the new round', async () => {
      localStorage.setItem('seafoodeck.timer.on.v1', 'true');
      resetTimerSettingForTests();
      location.hash = '#study';
      sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('s1'));
      const setup = { ask: 'mix' };
      routes['GET /auth/me'] = () => json(view('student'));
      routes['GET /learning/sessions/s1'] = () => json(finished('s1', 'quiz', { setup }));
      routes['POST /learning/sessions'] = () =>
        json(
          finished('s2', 'quiz', {
            type: 'name',
            prompt: '“Green mussel” là loài nào?',
            asked: { text: 'Green mussel', lang: 'en' },
            answerLang: 'vi',
            setup,
            result: undefined,
          }),
        );
      vi.stubGlobal('scrollTo', vi.fn());
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      await click(button(host, 'Chơi lại'));
      await tick();
      const sent = JSON.parse(String(inits[calls.indexOf('POST /learning/sessions')]!.body));
      expect(sent).toEqual({ mode: 'quiz', ask: 'mix', timed: true });
      expect(document.activeElement).toBe(host.querySelector('h1'));
      expect(document.activeElement!.textContent).toContain('Green mussel');
      resetTimerSettingForTests();
    });
  });

  it('resuming with an older reply keeps the pairs this tab has matched', async () => {
    location.hash = '#study';
    sessionStorage.setItem(TRIAL_SESSION_KEY, JSON.stringify('m1'));
    const leg = {
      id: 'q1',
      type: 'match',
      prompt: 'Ghép tên',
      left: ['a', 'b'].map((id) => ({ id, label: 'Loài ' + id })),
      right: ['a', 'b'].map((id) => ({ id: 'r' + id, label: 'Name ' + id })),
      unavailable: false,
      board: { kind: 'en', solved: {}, picks: [] },
    };
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome('m1'));
    routes['GET /learning/sessions/m1'] = () =>
      json({ ...studyGame('m1'), mode: 'match', questions: [leg] });
    routes['POST /learning/sessions/m1/questions/q1/pairs'] = () =>
      json({
        left: 'a',
        right: 'ra',
        correct: true,
        board: { kind: 'en', solved: { a: 'ra' }, picks: [{ left: 'a', correct: true }] },
        allSolved: false,
      });
    vi.stubGlobal('scrollTo', vi.fn());
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    const solved = () => host.querySelector<HTMLElement>('[data-cell="a"]')?.dataset.state;
    await click(host.querySelector('[data-cell="a"]')!);
    await click(host.querySelector('[data-cell="ra"]')!);
    await tick();
    expect(solved()).toBe('solved');
    location.hash = '#home';
    await tick();
    await tick();
    await click(button(host, 'Tiếp tục phiên học'));
    await tick();
    expect(solved()).toBe('solved');
  });

  it('image, lookalike and listening starts ask for a timed session when "Tính giờ" is on; other modes never do', async () => {
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => [{ name: 'Samantha', lang: 'en-US' }],
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    const item = (n: number) => ({ ...overview.items[0], revisionId: 'r' + n, itemId: 'i' + n });
    routes['GET /auth/me'] = () => json(view('learner', { userId: undefined }));
    routes['GET /catalog/overview'] = () =>
      json({ ...overview, hsCases: 3, items: [item(1), item(2), item(3)] });
    routes['POST /learning/sessions'] = () => json(studyGame('t8'));
    const bodies = async (timerOn: boolean) => {
      localStorage.setItem('seafoodeck.timer.on.v1', String(timerOn));
      resetTimerSettingForTests();
      location.hash = '#home';
      const host = mount(<PilotApp />);
      await tick();
      await tick();
      for (const label of [
        'Đoán hình nguyên liệu',
        'Dễ nhầm',
        'Nghe và chọn tên',
        'Flashcard tên loài',
        'Ghép tên thương mại',
        'HS theo dạng hàng',
      ]) {
        location.hash = '#home';
        await tick();
        await click(button(host, label));
        await tick();
      }
      const sent = inits
        .filter((_, i) => calls[i] === 'POST /learning/sessions')
        .map((x) => JSON.parse(String(x!.body)));
      unmountAll();
      calls.length = 0;
      inits.length = 0;
      return sent;
    };
    const on = await bodies(true);
    expect(on[0]).toMatchObject({ mode: 'image', timed: true });
    expect(on[1]).toMatchObject({ mode: 'lookalike', timed: true });
    expect(on[2]).toMatchObject({ mode: 'listening', timed: true });
    for (const other of on.slice(3)) expect(other).not.toHaveProperty('timed');
    expect(on.slice(3).map((b) => b.mode)).toEqual(['flashcard', 'match', 'hs']);
    // Only name matching (and reviews) ask for boards.
    expect(on.map((b) => b.board)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      true,
      undefined,
    ]);
    // Species and languages are the app's choice; flashcards ask for a round of three species.
    for (const b of on) expect(b).not.toHaveProperty('revisionId');
    expect(on[4]).toEqual({ mode: 'match', board: true });
    expect(on.map((b) => b.speciesCount)).toEqual([
      undefined,
      undefined,
      undefined,
      3,
      undefined,
      undefined,
    ]);
    const off = await bodies(false);
    expect(off[0]).toMatchObject({ mode: 'image' });
    expect(off[0]).not.toHaveProperty('timed');
    expect(off[1]).toMatchObject({ mode: 'lookalike' });
    expect(off[1]).not.toHaveProperty('timed');
    expect(off[2]).toMatchObject({ mode: 'listening' });
    for (const b of off) expect(b).not.toHaveProperty('timed');
    resetTimerSettingForTests();
  });

  it('student reaches the account page; shell gets the display name', async () => {
    location.hash = '#account';
    routes['GET /auth/me'] = () => json(view('student', { displayName: 'Lan' }));
    routes['GET /me'] = () =>
      json({ username: 'lan', displayName: 'Lan', role: 'student', mustChangePassword: false });
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    expect(location.hash).toBe('#account');
    expect(host.querySelector('.account h1')?.textContent).toBe('Tài khoản');
    expect(tone(host)).toBe('deep');
    expect(host.querySelector('.shell-actions a[href="#account"]')).not.toBeNull();
  });
});

describe('PilotApp logout keeps unsaved self-ratings in mind', () => {
  const attempt = 'POST /learning/sessions/g1/questions/q1/attempts';
  const rating = { gameId: 'g1', questionId: 'q1', key: 'k1', answer: { rating: 'known' } };
  const score = {
    answered: true,
    skipped: false,
    correct: true,
    selfRated: true,
    questionId: 'q1',
  };
  async function signedIn() {
    location.hash = '#library';
    routes['GET /auth/me'] = () => json(view('learner', { userId: undefined }));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['POST /auth/logout'] = () => json(view('guest', { userId: undefined }));
    const host = mount(<PilotApp />);
    await tick();
    return host;
  }
  const loggedOut = () => calls.filter((c) => c === 'POST /auth/logout').length;

  it('waits for pending saves, saying so, then logs out', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    routes[attempt] = () => gate.then(() => new Response(JSON.stringify(score)));
    const host = await signedIn();
    sessionQueue('g1', () => {}).enqueue(rating);
    await click(button(host, 'Đăng xuất'));
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đang lưu tiến độ…');
    expect(loggedOut()).toBe(0);
    release();
    await tick();
    await tick();
    expect(calls).toContain(attempt);
    expect(loggedOut()).toBe(1);
    expect(host.textContent).toContain('Học thử bằng mã mời');
    expect(host.textContent).not.toContain('Đang lưu tiến độ…');
  });

  it('a save that failed for good asks first; cancel keeps the session', async () => {
    routes[attempt] = () => json({ message: 'hỏng' }, 400);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const host = await signedIn();
    const q = sessionQueue('g1', () => {}, { retryMs: [] });
    q.enqueue(rating);
    await q.flush();
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(confirm).toHaveBeenCalledWith(
      'Còn câu chưa lưu được. Đăng xuất sẽ mất các câu này. Vẫn đăng xuất?',
    );
    expect(loggedOut()).toBe(0);
    expect(pendingTotal()).toBe(1);
    expect(host.textContent).not.toContain('Học thử bằng mã mời');
  });

  it('confirming logs out and drops the unsaved answers', async () => {
    routes[attempt] = () => json({ message: 'hỏng' }, 400);
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    );
    const host = await signedIn();
    const q = sessionQueue('g1', () => {}, { retryMs: [] });
    q.enqueue(rating);
    await q.flush();
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(loggedOut()).toBe(1);
    expect(pendingTotal()).toBe(0);
    expect(host.textContent).toContain('Học thử bằng mã mời');
  });

  it('a normal logout disposes every queue: nothing is sent or guarded afterwards', async () => {
    routes[attempt] = () => json(score);
    const confirm = vi.fn(() => true);
    vi.stubGlobal('confirm', confirm);
    const host = await signedIn();
    const q = sessionQueue('g1', () => {});
    await click(button(host, 'Đăng xuất'));
    await tick();
    expect(loggedOut()).toBe(1);
    expect(confirm).not.toHaveBeenCalled();
    q.enqueue(rating);
    await tick();
    expect(calls).not.toContain(attempt);
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(sessionQueue('g1', () => {})).not.toBe(q);
  });
});

describe('PilotApp sign-out edge cases', () => {
  const attempt = 'POST /learning/sessions/g1/questions/q1/attempts';
  const rating = { gameId: 'g1', questionId: 'q1', key: 'k1', answer: { rating: 'known' } };
  async function signedIn() {
    location.hash = '#library';
    routes['GET /auth/me'] = () => json(view('learner', { userId: undefined }));
    routes['GET /catalog/overview'] = () => json(overview);
    const host = mount(<PilotApp />);
    await tick();
    return host;
  }
  const loggedOut = () => calls.filter((c) => c === 'POST /auth/logout').length;

  it('a second click while the logout request is in flight sends nothing more', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    routes['POST /auth/logout'] = () => gate.then(() => json(view('guest', { userId: undefined })));
    const host = await signedIn();
    await click(button(host, 'Đăng xuất'));
    await click(button(host, 'Đăng xuất'));
    await click(button(host, 'Đăng xuất'));
    expect(loggedOut()).toBe(1);
    release();
    await tick();
    expect(loggedOut()).toBe(1);
    expect(host.textContent).toContain('Học thử bằng mã mời');
  });

  it('the guard drops after a failed logout request, so it can be tried again', async () => {
    routes['POST /auth/logout'] = () => json({ message: 'hỏng' }, 500);
    const host = await signedIn();
    await click(button(host, 'Đăng xuất'));
    await tick();
    await click(button(host, 'Đăng xuất'));
    expect(loggedOut()).toBe(2);
  });

  it('a final 409 whose server result is being adopted shows no confirm box', async () => {
    routes['POST /auth/logout'] = () => json(view('guest', { userId: undefined }));
    routes[attempt] = () => json({ message: 'Câu đã nộp.' }, 409);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    routes['GET /learning/sessions/g1'] = () =>
      gate.then(() =>
        json({
          ...studyGame('g1'),
          questions: [
            {
              ...studyGame('g1').questions[0],
              result: { answered: true, questionId: 'q1', targetId: 't' },
            },
          ],
        }),
      );
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const host = await signedIn();
    sessionQueue('g1', () => {}).enqueue(rating);
    await tick();
    await click(button(host, 'Đăng xuất'));
    expect(confirm).not.toHaveBeenCalled();
    expect(loggedOut()).toBe(0);
    release();
    await tick();
    await tick();
    expect(confirm).not.toHaveBeenCalled();
    expect(loggedOut()).toBe(1);
  });
});

describe('PilotApp 401 on a signed-in route', () => {
  const attempt = 'POST /learning/sessions/g1/questions/q1/attempts';
  const lockedOut = () => json({ message: 'Phiên không hợp lệ.' }, 401);
  const reviewEntry = {
    targetId: 'i1',
    itemId: 'i1',
    label: 'Vẹm xanh',
    skill: 'name:en',
    stage: 0,
    dueAt: '2026-11-20T00:00:00.000Z',
  };
  async function lockedStudent() {
    location.hash = '#review';
    let locked = false;
    routes['GET /auth/me'] = () => json(locked ? view('guest') : view('student'));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['GET /me/mastery'] = () => json({});
    routes['GET /me/review'] = () => json({ due: [reviewEntry], scheduled: [] });
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    locked = true; // the manager locked the account: the server deleted the session
    return host;
  }

  it('a request answered 401 returns to the login screen with no generic error', async () => {
    routes['POST /learning/sessions'] = lockedOut;
    const host = await lockedStudent();
    await click(button(host, 'Ôn 1 mục đến hạn'));
    await tick();
    await tick();
    expect(host.textContent).toContain('Học thử bằng mã mời');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).not.toContain('Phiên không hợp lệ');
    expect(calls.filter((c) => c === 'GET /auth/me')).toHaveLength(2);
  });

  it('a queued answer answered 401 is not retried and the queues are disposed', async () => {
    routes[attempt] = lockedOut;
    const host = await lockedStudent();
    const q = sessionQueue('g1', () => {}, { retryMs: [5, 5] });
    q.enqueue({ gameId: 'g1', questionId: 'q1', key: 'k', answer: { rating: 'known' } });
    await tick();
    await tick();
    await tick();
    expect(calls.filter((c) => c === attempt)).toHaveLength(1);
    expect(pendingTotal()).toBe(0);
    expect(host.textContent).toContain('Học thử bằng mã mời');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('a wrong-password 401 on the login form is not a session loss', async () => {
    routes['GET /auth/me'] = () => json(view('guest'));
    routes['POST /auth/login'] = () => json({ message: 'Sai thông tin.' }, 401);
    const host = mount(<PilotApp />);
    await tick();
    const before = calls.filter((c) => c === 'GET /auth/me').length;
    const [user, secret] = host.querySelectorAll<HTMLInputElement>('input');
    setValue(user, 'lan');
    setValue(secret, 'xxxxxxxxxx');
    await submit(host);
    await tick();
    expect(calls).toContain('POST /auth/login');
    expect(calls.filter((c) => c === 'GET /auth/me').length).toBe(before);
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('chưa đúng');
  });

  const pendingAttempt = 'POST /learning/sessions/g9/questions/q1/attempts';
  const queued = { gameId: 'g9', questionId: 'q1', key: 'k9', answer: { rating: 'known' } };
  const stray401 = () => api('/me/stray').catch(() => {});

  it('a stray 401 while the same user is still signed in keeps queues and screen, adopts the csrf', async () => {
    routes['GET /me/stray'] = lockedOut;
    routes[pendingAttempt] = () => new Promise<Response>(() => {});
    location.hash = '#review';
    let me = 0;
    routes['GET /auth/me'] = () => json(view('student', me++ === 0 ? {} : { csrf: 'c-fresh' }));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['GET /me/mastery'] = () => json({});
    routes['GET /me/review'] = () => json({ due: [reviewEntry], scheduled: [] });
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    sessionQueue('g9', () => {}).enqueue(queued);
    await tick();
    expect(pendingTotal()).toBe(1);
    const heading = host.querySelector('h1')?.textContent;
    expect(heading).toBeTruthy();
    await act(async () => void (await stray401()));
    await tick();
    expect(calls.filter((c) => c === 'GET /auth/me')).toHaveLength(2);
    // Same user, live session: nothing is thrown away and the learner stays where they were.
    expect(pendingTotal()).toBe(1);
    expect(host.textContent).not.toContain('Học thử bằng mã mời');
    expect(host.querySelector('h1')?.textContent).toBe(heading);
    // The fresh csrf is used from now on.
    routes['POST /me/probe'] = () => json({});
    await act(async () => void (await api('/me/probe', {})));
    const sent = inits[calls.lastIndexOf('POST /me/probe')]!.headers as Record<string, string>;
    expect(sent['X-CSRF-Token']).toBe('c-fresh');
  });

  it('a 401 after which another user is signed in resets everything', async () => {
    routes['GET /me/stray'] = lockedOut;
    routes[pendingAttempt] = () => new Promise<Response>(() => {});
    location.hash = '#review';
    let me = 0;
    routes['GET /auth/me'] = () =>
      json(me++ === 0 ? view('student') : view('student', { userId: 'u-other', csrf: 'c-o' }));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['GET /me/mastery'] = () => json({});
    routes['GET /me/review'] = () => json({ due: [reviewEntry], scheduled: [] });
    mount(<PilotApp />);
    await tick();
    await tick();
    sessionQueue('g9', () => {}).enqueue(queued);
    await act(async () => void (await stray401()));
    await tick();
    expect(pendingTotal()).toBe(0);
  });

  it('two 401s at once recover once; a 401 during the logout flush ends on the sign-in', async () => {
    routes['GET /me/stray'] = lockedOut;
    const host = await lockedStudent();
    // Two requests refused together: one /auth/me, one reset.
    await act(async () => void (await Promise.all([stray401(), stray401()])));
    await tick();
    expect(calls.filter((c) => c === 'GET /auth/me')).toHaveLength(2);
    expect(host.textContent).toContain('Học thử bằng mã mời');
    expect(host.querySelector('[role="alert"]')).toBeNull();
  });

  it('a 401 while logout waits for queued saves: one sign-in screen, no error, no hang', async () => {
    routes['GET /me/stray'] = lockedOut;
    routes[pendingAttempt] = () => new Promise<Response>(() => {});
    routes['POST /auth/logout'] = () => json(view('guest'));
    const host = await lockedStudent();
    sessionQueue('g9', () => {}).enqueue(queued);
    await tick();
    await click(button(host, 'Đăng xuất'));
    expect(host.textContent).toContain('Đang lưu tiến độ…');
    await act(async () => void (await stray401()));
    await tick();
    await tick();
    expect(host.textContent).toContain('Học thử bằng mã mời');
    expect(host.textContent).not.toContain('Đang lưu tiến độ…');
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(pendingTotal()).toBe(0);
    expect(calls.filter((c) => c === 'POST /auth/logout').length).toBeLessThanOrEqual(1);
  });

  it('a review start asks for boards and sends limit only when set', async () => {
    routes['POST /learning/sessions'] = () => json(studyGame('g2'));
    const host = await lockedStudent();
    await click(button(host, 'Ôn 1 mục đến hạn'));
    await tick();
    const body = JSON.parse(String(inits[calls.indexOf('POST /learning/sessions')]!.body));
    expect(body).toEqual({ mode: 'review', kind: 'en', limit: 1, board: true });
  });
});

describe('PilotApp browser error log', () => {
  const reject = (message: string) => {
    const e = new Event('unhandledrejection');
    Object.defineProperty(e, 'reason', { get: () => new Error(message) });
    window.dispatchEvent(e);
  };
  const reported = () =>
    inits
      .filter((_, i) => calls[i] === 'POST /client-events')
      .map((init) => ({
        body: JSON.parse(String(init!.body)),
        csrf: (init!.headers as Record<string, string>)['X-CSRF-Token'],
      }));

  it('a student session reports uncaught rejections with its csrf; logout stops it', async () => {
    routes['GET /auth/me'] = () => json(view('student'));
    routes['GET /me/home'] = () => json(meHome(null));
    routes['GET /catalog/overview'] = () => json(overview);
    routes['POST /client-events'] = () => Promise.resolve(new Response(null, { status: 204 }));
    routes['POST /auth/logout'] = () => json(view('guest'));
    const host = mount(<PilotApp />);
    await tick();
    await tick();
    reject('student boom');
    await tick();
    expect(reported()).toEqual([
      {
        body: { kind: 'unhandledrejection', message: 'Error: student boom', page: '/home' },
        csrf: 'c-student',
      },
    ]);
    await click(button(host, 'Đăng xuất'));
    await tick();
    reject('after logout');
    await tick();
    expect(reported()).toHaveLength(1);
  });

  it('trial and forced-password sessions never report', async () => {
    routes['GET /auth/me'] = () => json(view('learner', { userId: undefined }));
    routes['GET /catalog/overview'] = () => json(overview);
    mount(<PilotApp />);
    await tick();
    await tick();
    reject('trial boom');
    await tick();
    unmountAll();
    routes['GET /auth/me'] = () => json(view('student', { mustChangePassword: true }));
    mount(<PilotApp />);
    await tick();
    await tick();
    reject('forced boom');
    await tick();
    expect(calls).not.toContain('POST /client-events');
  });
});
