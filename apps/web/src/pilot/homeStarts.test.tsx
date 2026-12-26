// The whole app around Home: what starts send, where a refusal is shown, how long a choice lives.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import PilotApp from './PilotApp';
import { clearMe } from '../learner/meStore';
import { resetPracticeChoice } from '../learner/practiceChoice';
import { setTimerOn } from '../learner/study/timerSetting';
import { button, click, mount, unmountAll } from '../learner/testDom';

const listening = {
  en: { count: 5, voice: 'recording' },
  ja: { count: 5, voice: 'recording' },
  scientific: { count: 5, voice: 'recording' },
};
const scope = (group: string | null) => ({
  group,
  species: 4,
  flashcard: 9,
  match: 4,
  quiz: { mix: 4, photo: 4, name: 4, mixPhotos: 2 },
  lookalike: 4,
  hs: 3,
  codes: 5,
  listening,
});
const overview = {
  releaseId: 'rel1',
  internal: false,
  learnable: 1,
  groups: { fish: 4, crustacean: 0, mollusc: 0, other: 0, none: 0 },
  hsCases: 3,
  items: [
    {
      revisionId: 'r1',
      itemId: 'i1',
      vi: 'Cá tuyết',
      scientific: 'Gadus',
      taxonomicGroup: 'fish',
      imageId: null,
    },
  ],
  practice: [scope(null), scope('fish')],
};
const review = { kind: 'review', targets: [{ targetId: 'i1', skill: 'en' }] };
let cast: object, status: number, message: string, role: string, active: string | null;
let bodies: Record<string, unknown>[];
let scrolls: { el: Element; how: ScrollIntoViewOptions }[];
let reduced: boolean;
beforeEach(() => {
  clearMe();
  resetPracticeChoice();
  localStorage.clear();
  sessionStorage.clear();
  location.hash = '#home';
  [cast, status, message, role] = [review, 400, 'Nhóm này không còn đủ loài.', 'student'];
  [bodies, scrolls, reduced, active] = [[], [], false, null];
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: reduced && query.includes('reduced-motion'),
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollIntoView = function (how) {
    scrolls.push({ el: this, how: how as ScrollIntoViewOptions });
  };
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/v1', '');
      const json = (body: unknown, code = 200) =>
        Promise.resolve(new Response(JSON.stringify(body), { status: code }));
      const me = { internal: false, csrf: 'c', expiresAt: 'x' };
      if (path === '/auth/me') return json({ ...me, role, userId: 'u1' });
      if (path === '/auth/logout') return json({ ...me, role: 'guest' });
      if (path === '/auth/login') return json({ ...me, role, userId: 'u2' });
      if (path === '/catalog/overview') return json(overview);
      if (path === '/me/review') {
        const entry = { targetId: 'i1', itemId: 'i1', label: 'Cá tuyết', skill: 'en', stage: 1 };
        return json({ due: [{ ...entry, dueAt: '2026-01-01T00:00:00Z' }], scheduled: [] });
      }
      if (path === '/me/home')
        return json({
          releaseId: 'rel1',
          internal: false,
          learnable: 1,
          haul: [],
          cast,
          due: 0,
          skills: [],
          activeSessionId: active,
        });
      if (path === '/learning/sessions') {
        bodies.push(JSON.parse(String(init!.body)));
        return json({ message }, status);
      }
      return json({ message: 'none' }, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  delete (Element.prototype as Partial<Element>).scrollIntoView;
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
async function app() {
  const host = mount(<PilotApp />);
  await tick();
  await tick();
  return host;
}
const select = (host: HTMLElement) =>
  host.querySelector<HTMLSelectElement>('.home-pickers select')!;
const chosen = (host: HTMLElement) => select(host).selectedOptions[0].textContent;
const chooseFish = (host: HTMLElement) =>
  act(async () => {
    select(host).value = 'group:fish';
    select(host).dispatchEvent(new Event('change', { bubbles: true }));
  });
async function go(hash: string) {
  await act(async () => {
    location.hash = hash;
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await tick();
}

it.each([
  ['a tile, refused', 'Đố nhanh', review, 400],
  ['a tile, failed', 'Đố nhanh', review, 503],
  ['"Thả lưới", refused', 'Thả lưới', review, 400],
  ['"Thả lưới", failed', 'Thả lưới', { kind: 'flashcard', revisionId: 'r1' }, 503],
  ['"Luyện ghép tên", refused', 'Luyện ghép tên', { kind: 'done' }, 400],
  ['"Luyện ghép tên", failed', 'Luyện ghép tên', { kind: 'done' }, 503],
])('%s: the note comes into view and takes the focus', async (_, label, plan, code) => {
  [cast, status] = [plan, code];
  const host = await app();
  for (let times = 1; times <= 2; times++) {
    await click(button(host, label));
    await tick();
    const note = host.querySelector('.home-stage > .pilot-error')!;
    expect(note.textContent).toContain(message);
    // Compared here: a matcher would walk the whole tree behind the element.
    expect(document.activeElement === note).toBe(true);
    expect(scrolls.length).toBe(times);
    expect(scrolls.at(-1)!.el === note).toBe(true);
    expect(scrolls.at(-1)!.how.behavior).toBe('smooth');
  }
});

it('"Tiếp tục phiên học" that fails: the note comes into view and takes the focus', async () => {
  active = 's1';
  const host = await app();
  await click(button(host, 'Tiếp tục phiên học'));
  await tick();
  const note = host.querySelector('.home-stage > .pilot-error')!;
  expect(document.activeElement === note).toBe(true);
  expect(scrolls.map((s) => s.el === note)).toEqual([true]);
});

it('jumps to the note without motion when motion is reduced', async () => {
  reduced = true;
  const host = await app();
  await click(button(host, 'Đố nhanh'));
  await tick();
  expect(scrolls[0].how.behavior).toBe('auto');
});

it('"Thả lưới" never follows the chosen group; the tiles do', async () => {
  const host = await app();
  await chooseFish(host);
  await click(button(host, 'Thả lưới'));
  await tick();
  await click(button(host, 'Dễ nhầm'));
  expect(bodies[0]).toEqual({ mode: 'review', kind: 'en', board: true });
  expect(bodies[1]).toMatchObject({ mode: 'lookalike', group: 'fish' });
  unmountAll();
  cast = { kind: 'flashcard', revisionId: 'r1' };
  clearMe();
  const again = await app();
  expect(chosen(again)).toBe('Cá (4)');
  await click(button(again, 'Thả lưới'));
  expect(bodies[2]).toEqual({ mode: 'flashcard', kind: 'en', revisionId: 'r1', speciesCount: 3 });
});

it('"Đoán mã HS" never asks for a clock, whatever "Tính giờ" says', async () => {
  setTimerOn(true);
  const host = await app();
  await chooseFish(host);
  await click(button(host, 'Đoán mã HS'));
  await tick();
  await click(button(host, 'Dễ nhầm'));
  expect(bodies[0]).toEqual({ mode: 'hsform', kind: 'en', group: 'fish' });
  expect(bodies[1]).toMatchObject({ mode: 'lookalike', timed: true });
});

it('Ôn tập does not follow the chosen group', async () => {
  const host = await app();
  await chooseFish(host);
  await go('#review');
  await click(host.querySelector<HTMLButtonElement>('button.ice-primary')!);
  await tick();
  expect(bodies).toHaveLength(1);
  expect(bodies[0].mode).toBe('review');
  expect(bodies[0]).not.toHaveProperty('group');
  // Only Home brings the note into view.
  expect(scrolls).toEqual([]);
});

it('the choice survives another screen, not a sign-out', async () => {
  role = 'learner';
  const host = await app();
  await chooseFish(host);
  await go('#library');
  expect(select(host)).toBeNull();
  await go('#home');
  expect(chosen(host)).toBe('Cá (4)');
  await click(button(host, 'Đăng xuất'));
  await tick();
  expect(select(host)).toBeNull();
  unmountAll();
  expect(chosen(await app())).toBe('Để app chọn');
});
