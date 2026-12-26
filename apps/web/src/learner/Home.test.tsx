import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Home } from './Home';
import { clearMe } from './meStore';
import { button, click, mount, unmountAll } from './testDom';
import type { CatalogOverview, MeHome, MeProgress, StartSession } from '../pilot/api';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const species = (n: number) => ({
  revisionId: 'r' + n,
  itemId: 'i' + n,
  vi: 'Loài ' + n,
  scientific: 'Species ' + n,
  taxonomicGroup: 'fish',
  imageId: null,
});
const overview: CatalogOverview = {
  releaseId: 'rel1',
  internal: false,
  learnable: 4,
  groups: { fish: 4, crustacean: 0, mollusc: 0, other: 0, none: 0 },
  hsCases: 0,
  items: [1, 2, 3, 4].map((n) => ({ ...species(n), taxonomicGroup: 'fish' as const })),
};
const meHome = (extra: Partial<MeHome> = {}): MeHome => ({
  releaseId: 'rel1',
  internal: false,
  learnable: 4,
  haul: [species(1), species(2), species(3)],
  cast: {
    kind: 'review',
    targets: [
      { targetId: 'i1', skill: 'en' },
      { targetId: 'i2', skill: 'ja' },
    ],
  },
  due: 2,
  skills: [
    { key: 'en', label: 'Tên Anh', done: 1, total: 4 },
    { key: 'ja', label: 'Tên Nhật', done: 0, total: 4 },
    { key: 'scientific', label: 'Tên khoa học', done: 0, total: 4 },
    { key: 'hs', label: 'Mã HS', done: 0, total: 0 },
  ],
  activeSessionId: null,
  ...extra,
});

/** reviewOf, reviewTargets and limit, which a practice start leaves out. */

let routes: Record<string, () => Promise<Response>>;
let calls: string[];
beforeEach(() => {
  clearMe();
  calls = [];
  routes = {
    'GET /catalog/overview': () => json(overview),
    'GET /catalog/items?learnable=true&limit=50': () =>
      json({ releaseId: 'rel1', internal: false, page: 1, limit: 50, total: 0, items: [] }),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push(key);
      const r = routes[key];
      return r ? r() : json({ message: 'unrouted ' + key }, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
const meCalls = () =>
  calls.filter((c) => {
    const p = c.split(' ')[1].split('?')[0];
    return p === '/me' || p.startsWith('/me/');
  });

async function student(home: MeHome, props: Partial<Parameters<typeof Home>[0]> = {}) {
  routes['GET /me/home'] = () => json(home);
  const host = mount(
    <Home
      kind="student"
      userId="u1"
      pending={false}
      onStart={async () => {}}
      onSignIn={() => {}}
      onOpenLibrary={() => {}}
      {...props}
    />,
  );
  await tick();
  await tick();
  return host;
}

describe('Home loading state', () => {
  it('names the hero region with a (visually hidden) heading', () => {
    const host = document.createElement('div');
    host.innerHTML = renderToString(
      <Home
        kind="student"
        userId="u1"
        pending={false}
        onStart={async () => {}}
        onSignIn={() => {}}
        onOpenLibrary={() => {}}
      />,
    );
    const hero = host.querySelector('[aria-labelledby="home-title"]')!;
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đang tải');
    const title = host.querySelector('#home-title');
    expect(title?.tagName).toBe('H1');
    expect(hero.contains(title)).toBe(true);
  });
});

describe('Home for students (/me/home)', () => {
  it('shows today’s haul from the server with the right species count', async () => {
    const host = await student(meHome());
    expect(calls).toContain('GET /me/home');
    expect(host.querySelector('#home-title')?.textContent).toContain('3 loài');
    expect(host.querySelectorAll('.home-catch > *').length).toBe(2);
    expect(host.textContent).toContain('Bốn kỹ năng của bạn');
    expect(host.textContent).toContain('1 / 4 loài');
    // A species counts once it passed its first review (stage >= 1): say so by the gauges.
    expect(host.querySelector('.home-skills-note')?.textContent).toBe(
      'Mỗi thanh đếm loài (hoặc mục HS) đã lên mốc 3 ngày.',
    );
    // The student hero keeps its full layout (catch, rope, action).
    expect(host.querySelector('.home-hero')!.classList.contains('home-hero--plain')).toBe(false);
  });

  it('a review cast opens a review session without reviewTargets (server chooses)', async () => {
    const onStart = vi.fn(async () => {});
    const host = await student(meHome(), { onStart });
    await click(button(host, 'Thả lưới'));
    expect(onStart).toHaveBeenCalledWith('review');
  });

  it('a flashcard cast opens the flashcard for its revision', async () => {
    const onStart = vi.fn(async () => {});
    const host = await student(meHome({ cast: { kind: 'flashcard', revisionId: 'r2' } }), {
      onStart,
    });
    expect(host.textContent).toContain('Bắt đầu với Loài 2');
    await click(button(host, 'Thả lưới'));
    expect(onStart).toHaveBeenCalledWith('flashcard', { revisionId: 'r2', speciesCount: 3 });
  });

  it('a done cast shows the finished state', async () => {
    const host = await student(meHome({ haul: [], cast: { kind: 'done' } }));
    expect(host.querySelector('#home-title')?.textContent).toContain('Mẻ hôm nay đã xong');
    const casts = [...host.querySelectorAll('button')].filter((b) =>
      b.textContent?.includes('Thả lưới'),
    );
    expect(casts).toEqual([]);
  });

  it('a done cast offers "Luyện ghép tên" with species the app picks', async () => {
    const onStart = vi.fn(async () => {});
    const host = await student(meHome({ haul: [], cast: { kind: 'done' } }), { onStart });
    await click(button(host, 'Luyện ghép tên'));
    expect(onStart).toHaveBeenCalledExactlyOnceWith('match');
  });

  it('an active session shows "Tiếp tục" that resumes the server session id', async () => {
    routes['GET /learning/sessions/s9'] = () =>
      json({ id: 's9', mode: 'flashcard', questions: [] });
    const onResume = vi.fn(async () => {});
    const host = await student(meHome({ activeSessionId: 's9' }), { onResume });
    expect(calls).toContain('GET /learning/sessions/s9');
    await click(button(host, 'Tiếp tục'));
    expect(onResume).toHaveBeenCalledWith('s9');
  });

  it('no active session means no "Tiếp tục" button and no session fetch', async () => {
    const host = await student(meHome(), { onResume: async () => {} });
    expect(host.textContent).not.toContain('Tiếp tục');
    expect(calls.some((c) => c.includes('/learning/sessions/'))).toBe(false);
  });

  it('a first-load error offers retry; a later refresh error keeps the content', async () => {
    routes['GET /me/home'] = () => json({ message: 'Mất kết nối' }, 500);
    const host = mount(
      <Home
        kind="student"
        userId="u1"
        pending={false}
        onStart={async () => {}}
        onSignIn={() => {}}
        onOpenLibrary={() => {}}
      />,
    );
    await tick();
    expect(host.querySelector('#home-title')?.textContent).toContain('Chưa kéo được');
    routes['GET /me/home'] = () => json(meHome());
    await click(button(host, 'Thử lại'));
    await tick();
    expect(host.querySelector('#home-title')?.textContent).toContain('3 loài');
    // Refresh fails: content stays, a small alert appears.
    routes['GET /me/home'] = () => json({ message: 'Mất kết nối' }, 500);
    const { refreshMe } = await import('./meStore');
    await act(async () => refreshMe('/me/home'));
    await tick();
    expect(host.querySelector('#home-title')?.textContent).toContain('3 loài');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Mất kết nối');
  });
});

describe('Home streak line (/me/progress)', () => {
  const progress = (current: number, studiedToday: boolean) =>
    ({
      achievements: { streak: { current, longest: current, studiedToday }, badges: [] },
    }) as unknown as MeProgress;
  const line = (host: HTMLElement) => host.querySelector('.today-streak');

  it('shows the streak and that today has not been studied yet', async () => {
    routes['GET /me/progress'] = () => json(progress(3, false));
    const host = await student(meHome());
    expect(line(host)?.textContent).toContain('Chuỗi 3 ngày');
    expect(line(host)?.textContent).toContain('Hôm nay chưa học');
    expect(line(host)?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says so when today has been studied', async () => {
    routes['GET /me/progress'] = () => json(progress(3, true));
    const host = await student(meHome());
    expect(line(host)?.textContent).toContain('Hôm nay đã học');
    expect(line(host)?.textContent).not.toContain('chưa học');
  });

  it('invites the learner to start a streak when it is zero', async () => {
    routes['GET /me/progress'] = () => json(progress(0, false));
    const host = await student(meHome());
    expect(line(host)?.textContent).toBe('Học hôm nay để bắt đầu chuỗi ngày');
  });

  it('is hidden when the progress request fails, and Home still renders', async () => {
    routes['GET /me/progress'] = () => json({ message: 'Lỗi' }, 500);
    const host = await student(meHome());
    expect(line(host)).toBeNull();
    expect(host.querySelector('#home-title')?.textContent).toContain('3 loài');
  });

  it('sits after the hero, so loading it never moves the main button', async () => {
    routes['GET /me/progress'] = () => json(progress(3, true));
    const host = await student(meHome());
    expect(calls).toContain('GET /me/daily');
    expect(host.querySelector('.today')!.previousElementSibling).toBe(
      host.querySelector('.home-hero'),
    );
  });

  it('is hidden for trial learners, who never call /me/*', async () => {
    const host = mount(
      <Home
        kind="trial"
        pending={false}
        onStart={async () => {}}
        onSignIn={() => {}}
        onOpenLibrary={() => {}}
      />,
    );
    await tick();
    expect(host.querySelector('.today')).toBeNull();
    expect(meCalls()).toEqual([]);
  });
});

describe('Home for trial (invite-code) learners', () => {
  async function trial(onSignIn = () => {}) {
    const host = mount(
      <Home
        kind="trial"
        pending={false}
        onStart={async () => {}}
        onSignIn={onSignIn}
        onOpenLibrary={() => {}}
      />,
    );
    await tick();
    await tick();
    return host;
  }

  it('never calls /me/*, and shows only the practice picker plus the sign-in nudge', async () => {
    const host = await trial();
    expect(meCalls()).toEqual([]);
    expect(calls).toContain('GET /catalog/overview');
    expect(host.textContent).toContain('Đăng nhập để lưu tiến độ');
    expect(host.textContent).toContain('Luyện nghiệp vụ');
    expect(host.textContent).toContain('Flashcard tên loài');
    expect(host.querySelector('.home-cast')).toBeNull();
    expect(host.querySelector('.home-rope')).toBeNull();
    expect(host.textContent).not.toContain('Bốn kỹ năng của bạn');
    expect(host.textContent).not.toContain('Tiếp tục');
    expect(host.querySelector('.home-catch')).toBeNull();
    // Only the title and nudge: a single-row hero, without the student's empty rows.
    expect(host.querySelector('.home-hero')!.classList.contains('home-hero--plain')).toBe(true);
  });

  it('the plain hero uses a single title row at every width', () => {
    const css = readFileSync(resolve(__dirname, 'home.css'), 'utf8');
    const rules = [...css.matchAll(/\.home-hero--plain \{([^}]*)\}/g)].map((m) => m[1]);
    expect(rules.length).toBeGreaterThanOrEqual(2); // base and the >= 900px override
    for (const r of rules) {
      expect(r).toMatch(/grid-template-areas:\s*'title';/);
      expect(r).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/);
    }
  });

  it('the nudge calls onSignIn', async () => {
    const onSignIn = vi.fn();
    const host = await trial(onSignIn);
    await click(button(host, 'Đăng nhập'));
    expect(onSignIn).toHaveBeenCalledTimes(1);
  });

  it('starts a practice mode with the species left to the app', async () => {
    const onStart = vi.fn(async () => {});
    const host = mount(
      <Home
        kind="trial"
        pending={false}
        onStart={onStart}
        onSignIn={() => {}}
        onOpenLibrary={() => {}}
      />,
    );
    await tick();
    await click(button(host, 'Flashcard tên loài'));
    expect(onStart).toHaveBeenCalledWith('flashcard', { speciesCount: 3 });
  });

  it('a group chip with no species is disabled but keeps its label; others open the library', async () => {
    const onOpenLibrary = vi.fn();
    const host = await student(meHome(), { onOpenLibrary });
    const chips = [...host.querySelectorAll<HTMLButtonElement>('.group-entry')];
    const empty = chips.filter((c) => c.hasAttribute('data-empty'));
    expect(chips.length).toBe(4);
    expect(empty.length).toBe(3);
    for (const c of empty) {
      expect(c.disabled).toBe(true);
      expect(c.textContent).toContain('0 loài');
      c.click();
    }
    expect(onOpenLibrary).not.toHaveBeenCalled();
    const live = chips.find((c) => !c.hasAttribute('data-empty'))!;
    expect(live.disabled).toBe(false);
    await click(live);
    expect(onOpenLibrary).toHaveBeenCalledWith('fish');
  });

  it('when every group is empty only the ungrouped line is shown', async () => {
    routes['GET /catalog/overview'] = () =>
      json({
        ...overview,
        groups: { fish: 0, crustacean: 0, mollusc: 0, other: 0, none: 4 },
        items: overview.items.map((i) => ({ ...i, taxonomicGroup: 'none' })),
      });
    const host = await student(meHome());
    expect(host.querySelector('.group-entry')).toBeNull();
    expect(host.querySelector('.home-groups .home-muted')!.textContent).toContain(
      'Loài chưa gắn nhóm: 4',
    );
  });
});

describe('learner CSS polish (tokens, clamp, status pill)', () => {
  const read = (f: string) =>
    readFileSync(resolve(__dirname, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('uses the --ice-cap and --shadow-buoy tokens, not hard-coded values', () => {
    for (const f of ['library.css', 'home.css', 'float-rope.css'])
      expect(read(f), f).not.toMatch(/#f4f8f9/i);
    const lib = read('library.css');
    expect(lib).toMatch(/var\(--ice-cap\)/);
    expect(lib).toMatch(/box-shadow:\s*var\(--shadow-buoy\)/);
    expect(lib).not.toMatch(/rgb\(11 34 48 \/ 0\.18\)/);
  });
  it('colours each practice port per mode from the tokens', () => {
    const css = read('home.css');
    const want: Record<string, [string, string]> = {
      flashcard: ['--deep-accent', '--deep-950'],
      match: ['--group-mollusc', '--group-mollusc-ink'],
      image: ['--group-crustacean', '--group-crustacean-ink'],
      lookalike: ['--group-fish', '--group-fish-ink'],
      hs: ['--action', '--action-ink'],
      hsform: ['--action', '--action-ink'],
      listening: ['--group-other', '--group-other-ink'],
    };
    for (const [mode, [bg, ink]] of Object.entries(want)) {
      const rule = css.match(
        new RegExp(`\\.home-mode-port\\[data-mode='${mode}'\\] \\{[^}]*\\}`),
      )![0];
      expect(rule, mode).toMatch(new RegExp(`background:\\s*var\\(${bg}\\)`));
      expect(rule, mode).toMatch(new RegExp(`color:\\s*var\\(${ink}\\)`));
    }
    expect(css).not.toMatch(/\.home-mode-port img|pilot-media-placeholder/);
  });
  it('clamps porthole names to two lines instead of one cut line', () => {
    const rule = read('library.css').match(/\.ice-porthole-name \{[^}]*\}/)![0];
    expect(rule).toMatch(/-webkit-line-clamp:\s*2/);
    expect(rule).not.toMatch(/white-space:\s*nowrap/);
  });
  it('saved self-rating status has no border or button background', () => {
    const rule = read('study/study.css').match(
      /\.study-feedback\[data-tone='self'\] \{[^}]*\}/,
    )![0];
    expect(rule).toMatch(/border:\s*0/);
    expect(rule).toMatch(/background:\s*none/);
  });
  it('dims an empty group chip by its outline and mark, never the label text', () => {
    const css = read('home.css');
    // No whole-button opacity: the label must keep full contrast.
    expect(css).not.toMatch(/\.group-entry\[data-empty\] \{[^}]*opacity/);
    expect(css).toMatch(/\.group-entry\[data-empty\] \{[^}]*border-style:\s*dashed/);
    expect(css).toMatch(/\.group-entry\[data-empty\] \.group-entry-mark[^{]*\{[^}]*opacity/);
  });
});

it('keeps name practice available and disables modes whose content is missing', async () => {
  routes['GET /catalog/overview'] = () => json({ ...overview, imageQuizAvailable: false });
  const start = vi.fn(async () => {});
  const host = await student(meHome(), { onStart: start });
  expect(host.querySelector('.home-mode:disabled')?.textContent).toContain(
    'Cần thêm ảnh nhận diện để mở lượt.',
  );
  expect([...host.querySelectorAll('.home-mode:disabled')].map((el) => el.textContent)).toEqual([
    expect.stringContaining('Đoán hình'),
    expect.stringContaining('Dễ nhầm'),
    expect.stringContaining('Cần thêm hồ sơ HS'),
    expect.stringContaining('Nghe và chọn tên'),
  ]);
  (host.querySelector('.home-mode:not(:disabled)') as HTMLButtonElement).click();
  expect(start).toHaveBeenCalledWith('flashcard', { speciesCount: 3 });
});

it('Home lists the "Dễ nhầm" mode next to "Đoán hình" and starts it', async () => {
  const start = vi.fn(async () => {});
  const host = await student(meHome(), { onStart: start });
  const labels = [...host.querySelectorAll('.home-mode')].map((el) => el.textContent ?? '');
  const image = labels.findIndex((t) => t.includes('Đoán hình'));
  expect(labels[image + 1]).toContain('Dễ nhầm');
  expect(labels[image + 1]).toContain('Đáp án đều là loài họ hàng.');
  expect(labels[image + 1]).toContain('Tối đa 10 câu');
  const tile = [...host.querySelectorAll<HTMLButtonElement>('.home-mode')][image + 1];
  tile.click();
  expect(start).toHaveBeenLastCalledWith('lookalike', {});
});

const modeButton = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('.home-mode')].find((el) =>
    el.textContent?.includes(label),
  )!;

const picker = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll('.home-pickers label')]
    .find((l) => l.querySelector('span')!.textContent === label)!
    .querySelector('select')!;
const choose = (select: HTMLSelectElement, value: string) =>
  act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    set.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });

describe('Home pickers', () => {
  const MODES = ['Flashcard', 'Ghép tên', 'Đoán hình', 'Dễ nhầm', 'HS theo', 'Nghe và chọn'];
  async function ready() {
    routes['GET /catalog/overview'] = () =>
      json({ ...overview, hsCases: 3, imageQuizAvailable: true, lookalikeAvailable: true });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => ['en-US', 'ja-JP'].map((lang) => ({ name: 'V ' + lang, lang })),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    const onStart = vi.fn<StartSession>(async () => {});
    return { host: await student(meHome(), { onStart }), onStart };
  }
  async function startAll(host: HTMLElement) {
    for (const mode of MODES) await click(modeButton(host, mode));
  }

  it('ask in plain words, with "Để app chọn" first and chosen', async () => {
    const { host } = await ready();
    const species = picker(host, 'Học loài nào?');
    expect(species.value).toBe('');
    expect(species.options[0].textContent).toBe('Để app chọn');
    expect(species.options).toHaveLength(5);
    const texts = [...picker(host, 'Bài Nghe đọc tiếng gì?').options].map((o) => o.textContent);
    expect(texts).toEqual(['Tiếng Anh', 'Tiếng Nhật', 'Tên khoa học']);
  });

  it('say which modes the species is for, as a description of that select only', async () => {
    const { host } = await ready();
    const species = picker(host, 'Học loài nào?');
    const hint = host.querySelector('#' + species.getAttribute('aria-describedby'))!;
    expect(hint.textContent).toBe('Dùng cho Ghép tên và Flashcard.');
    // Not part of the select's name.
    expect(hint.closest('label')).toBeNull();
    const language = picker(host, 'Bài Nghe đọc tiếng gì?');
    expect(language.hasAttribute('aria-describedby')).toBe(false);
  });

  it('send no species in any mode until one is chosen', async () => {
    const { host, onStart } = await ready();
    await startAll(host);
    expect(onStart.mock.calls.map((c) => [c[0], c[1]?.revisionId])).toEqual(
      ['flashcard', 'match', 'image', 'lookalike', 'hs', 'listening'].map((m) => [m, undefined]),
    );
    onStart.mockClear();
    await choose(picker(host, 'Học loài nào?'), 'r3');
    await startAll(host);
    expect(onStart.mock.calls.map((c) => c[1]?.revisionId)).toEqual(Array(6).fill('r3'));
    await choose(picker(host, 'Học loài nào?'), '');
    onStart.mockClear();
    await click(modeButton(host, 'Ghép tên'));
    expect(onStart.mock.calls[0][1]?.revisionId).toBeUndefined();
  });

  it('use the language for listening only, and ask for three species of flashcards only', async () => {
    const { host, onStart } = await ready();
    await choose(picker(host, 'Bài Nghe đọc tiếng gì?'), 'ja');
    await startAll(host);
    expect(onStart.mock.calls.map((c) => c[1]?.kind)).toEqual([...Array(5).fill(undefined), 'ja']);
    expect(onStart.mock.calls.map((c) => c[1]?.speciesCount)).toEqual([
      3,
      ...Array(5).fill(undefined),
    ]);
  });
});

it('names the legs of an open match round, not questions', async () => {
  const leg = (id: string, done: boolean) => ({
    id,
    type: 'match',
    prompt: '',
    unavailable: false,
    board: { kind: 'en', solved: {}, picks: [] },
    ...(done ? { result: { targetId: 'matching', correct: true, skipped: false } } : {}),
  });
  routes['GET /learning/sessions/s9'] = () =>
    json({
      id: 's9',
      mode: 'match',
      questions: [leg('a', true), leg('b', false), leg('c', false)],
    });
  const host = await student(meHome({ activeSessionId: 's9' }));
  expect(host.querySelector('.home-rope-caption')!.textContent).toBe(
    'Mẻ đang kéo · đã làm 1 / 3 chặng',
  );
});

it('colours the float of a code question by its species, and counts the HS gauge in "mục"', async () => {
  const code = (id: string) => ({ id, type: 'code', prompt: '', unavailable: false });
  const result = { targetId: 'i1/hs/0304.87', correct: true, skipped: false };
  routes['GET /learning/sessions/s9'] = () =>
    json({ id: 's9', mode: 'hsform', questions: [{ ...code('a'), result }, code('b')] });
  const skills = [{ key: 'hs' as const, label: 'HS', done: 2, total: 9 }];
  const host = await student(meHome({ activeSessionId: 's9', skills }));
  const float = host.querySelector<HTMLElement>('.home-rope .float.caught')!;
  expect(float.style.getPropertyValue('--float-fill')).toBe('var(--group-fish)');
  expect(host.querySelector('.home-skill-count')!.textContent).toBe('2 / 9 mục');
});

it('enables Đoán hình but disables Dễ nhầm when no family-mates', async () => {
  routes['GET /catalog/overview'] = () =>
    json({ ...overview, imageQuizAvailable: true, lookalikeAvailable: false });
  const host = await student(meHome(), { onStart: vi.fn(async () => {}) });
  expect(modeButton(host, 'Đoán hình').disabled).toBe(false);
  const lookalike = modeButton(host, 'Dễ nhầm');
  expect(lookalike.disabled).toBe(true);
  expect(lookalike.textContent).toContain(
    'Cần 3 loài có ảnh nhận diện, mỗi loài có 2 loài cùng họ.',
  );
  expect(lookalike.textContent).toContain('Chưa mở');
});

it('enables Dễ nhầm when the API says so', async () => {
  routes['GET /catalog/overview'] = () =>
    json({ ...overview, imageQuizAvailable: true, lookalikeAvailable: true });
  const start = vi.fn(async () => {});
  const host = await student(meHome(), { onStart: start });
  const lookalike = modeButton(host, 'Dễ nhầm');
  expect(lookalike.disabled).toBe(false);
  lookalike.click();
  expect(start).toHaveBeenLastCalledWith('lookalike', {});
});

it('older API without lookalikeAvailable keeps Dễ nhầm enabled', async () => {
  routes['GET /catalog/overview'] = () => json({ ...overview, imageQuizAvailable: true });
  const host = await student(meHome(), { onStart: vi.fn(async () => {}) });
  expect(modeButton(host, 'Dễ nhầm').disabled).toBe(false);
});

it('practice cards show a game icon, never a species photo, and what a round holds', async () => {
  routes['GET /catalog/overview'] = () =>
    json({
      ...overview,
      items: overview.items.map((i) => ({ ...i, imageId: 'img-' + i.revisionId })),
    });
  const host = await student(meHome());
  const ports = [...host.querySelectorAll('.home-mode-port')];
  expect(ports.map((p) => p.getAttribute('data-mode'))).toEqual([
    'flashcard',
    'match',
    'image',
    'lookalike',
    'hs',
    'listening',
  ]);
  for (const p of ports) {
    expect(p.querySelector('img')).toBeNull();
    expect(p.querySelector('svg')).not.toBeNull();
  }
  const text = host.querySelector('.home-modes')!.textContent!;
  for (const s of [
    'Tên Anh, Nhật và khoa học.',
    '3 loài, 9 thẻ',
    'Nối đủ 4 tên của 5 loài.',
    '3 chặng',
    'Ảnh khác gốc. Có thể bỏ qua ảnh lỗi.',
    'Đáp án đều là loài họ hàng.',
    'Tối đa 10 câu',
  ])
    expect(text).toContain(s);
  expect(text).not.toContain('3–5 ảnh');
});

describe('Nghe và chọn tên card', () => {
  function speech(langs: string[]) {
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => langs.map((lang) => ({ name: 'V ' + lang, lang })),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
  }
  afterEach(() => vi.unstubAllGlobals());
  it('is enabled for en with a device voice, disabled for ja without one', async () => {
    speech(['en-US']);
    const onStart = vi.fn(async () => {});
    const host = await student(meHome(), { onStart });
    expect(modeButton(host, 'Nghe và chọn tên').disabled).toBe(false);
    expect(host.querySelector('.home-secondary[disabled], button.home-secondary')).toBeNull();
    expect(host.textContent).not.toContain('Thiết bị chưa có giọng đọc cho ngôn ngữ này.');
    await choose(picker(host, 'Bài Nghe đọc tiếng gì?'), 'ja');
    expect(modeButton(host, 'Nghe và chọn tên').disabled).toBe(true);
    expect(host.textContent).toContain('Thiết bị chưa có giọng đọc cho ngôn ngữ này.');
  });
  it('needs three species', async () => {
    speech(['en-US']);
    routes['GET /catalog/overview'] = () =>
      json({ ...overview, items: overview.items.slice(0, 2) });
    const host = await student(meHome());
    expect(modeButton(host, 'Nghe và chọn tên').disabled).toBe(true);
    expect(host.textContent).toContain('Cần ít nhất 3 loài để mở lượt.');
  });
  it('enables the card when voices arrive after mount', async () => {
    let voices: { name: string; lang: string }[] = [];
    const listeners: (() => void)[] = [];
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      addEventListener: (_: string, f: () => void) => listeners.push(f),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal('SpeechSynthesisUtterance', class {});
    const host = await student(meHome());
    expect(modeButton(host, 'Nghe và chọn tên').disabled).toBe(true);
    voices = [{ name: 'Samantha', lang: 'en-US' }];
    await act(async () => listeners.forEach((f) => f()));
    expect(modeButton(host, 'Nghe và chọn tên').disabled).toBe(false);
  });
});
