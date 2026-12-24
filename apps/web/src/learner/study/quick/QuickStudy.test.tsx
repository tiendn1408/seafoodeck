import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useEffect, useState } from 'react';
import type { ApiQuestion, Game, Score } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { FeedbackButton } from '../../Feedback';
import { setFeedbackOpen } from '../../feedbackContext';
import { button, mount, unmountAll } from '../../testDom';
import { resetServerClockForTests } from '../serverClock';
import { timeoutKey } from '../sessionTimer';
import { Study } from '../Study';
import { disposeAll, SUBMIT_TIMEOUT_MS, withResult } from '../submitQueues';
import { resetTimerSettingForTests } from '../timerSetting';

vi.mock('../../sound/sfx', () => ({
  playSfx: vi.fn(() => true),
  installSoundUnlock: vi.fn(() => () => {}),
  soundSupported: vi.fn(() => false),
}));
vi.mock('../../sound/haptics', () => ({ buzz: vi.fn() }));
import { playSfx } from '../../sound/sfx';
import { buzz } from '../../sound/haptics';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
type How = 'network' | 'broken' | 'conflict' | 'refuse' | 'hold' | 'late';
type Post = { qid: string; key: string; answer: Record<string, unknown> };
let posts: Post[];
let shown: string[];
let plan: Record<string, How[]>;
let held: Array<() => void>;
let serverGame: Game | null;
/** Server time left in a refused timeout and in `shown` answers. */
let left: number;
/** How long the server takes to answer `shown`. */
let shownDelay: number;

const NAMES = {
  o1: { en: 'Coho salmon', ja: 'ギンザケ' },
  o2: { en: 'Sockeye salmon', ja: 'ベニザケ' },
  o3: { en: 'Chum salmon', ja: 'シロザケ' },
  o4: { en: 'Pink salmon', ja: 'カラフトマス' },
};
const VI = { o1: { vi: 'Tôm sú' }, o2: { vi: 'Tôm thẻ' }, o3: { vi: 'Mực' }, o4: { vi: 'Cua' } };
const LABELS: Record<string, string> = {
  o1: 'Cá hồi coho',
  o2: 'Cá hồi đỏ',
  o3: 'Cá hồi chum',
  o4: 'Cá hồi hồng',
};

function grade(qid: string, answer: Record<string, unknown>, listening = false): Score {
  const skipped = answer.skip === true;
  const timedOut = answer.timeout === true;
  const correct = answer.optionId === 'o1';
  return {
    answered: !skipped,
    skipped,
    correct,
    selfRated: false,
    questionId: qid,
    targetId: 'species-' + qid,
    targetLabel: 'Cá hồi coho',
    skill: 'image',
    contentVersion: 'rel-1',
    explanation: timedOut ? 'Hết giờ, tính là chưa chính xác. Lợi màu trắng.' : 'Lợi màu trắng.',
    ...(timedOut ? { timedOut } : {}),
    points: correct ? { base: 10, speed: 7 } : { base: 0, speed: 0 },
    ...(skipped ? {} : { correctOption: 'o1', optionNames: listening ? VI : NAMES }),
  };
}
const image = (id: string, extra: Partial<ApiQuestion> = {}): ApiQuestion => ({
  id,
  type: 'image',
  prompt: 'Nhìn hình, chọn đúng loài',
  options: Object.entries(LABELS).map(([oid, label]) => ({ id: oid, label })),
  image: { url: `https://example.invalid/${id}.jpg`, expiresIn: 120 },
  quick: { limitMs: 10000, remainingMs: 10000 },
  unavailable: false,
  ...extra,
});
const listening = (id: string, extra: Partial<ApiQuestion> = {}): ApiQuestion => {
  const q = image(id, {
    type: 'listening',
    prompt: 'Nghe giọng máy, chọn đúng tên',
    voice: { kind: 'en', text: 'Spoken secret ' + id },
    ...extra,
  });
  delete q.image;
  return q;
};
const gameOf = (questions: ApiQuestion[], mode = 'image'): Game => ({
  id: 'g1',
  releaseId: 'rel-1',
  internal: true,
  mode,
  expiresAt: '2026-12-24T10:00:00.000Z',
  questions,
});
const images = (n: number) => gameOf(Array.from({ length: n }, (_, i) => image('q' + (i + 1))));

let latest: Game;
/** Changes the parent's game from outside the screen. */
let push: (update: (g: Game) => Game) => void;
function Host({ initial }: { initial: Game }) {
  const [g, setG] = useState(initial);
  useEffect(() => void (push = setG), []);
  useEffect(() => void (latest = g), [g]);
  return (
    <Study
      game={g}
      userKind="trial"
      onChange={setG}
      onRetry={() => {}}
      onReplay={() => {}}
      pending={false}
    />
  );
}
const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function open(g: Game) {
  const host = mount(<Host initial={g} />);
  await tick();
  return host;
}
const load = async (host: HTMLElement, type = 'load') => {
  act(() => void host.querySelector('img')!.dispatchEvent(new Event(type)));
  await tick();
};
const option = (host: HTMLElement, id: string) => button(host, LABELS[id]);
/** Every quiet retry of an answer has been made. */
const retries = () => tick(2000);
const OFFLINE: How[] = ['network', 'network', 'network'];
const tap = async (el: HTMLElement) => {
  act(() => el.click());
  await tick();
};
const sheet = (host: HTMLElement) => host.querySelector<HTMLElement>('.quick-sheet')!;
const count = (host: HTMLElement) => host.querySelector('.study-count')!.textContent;
const clock = (host: HTMLElement) => host.querySelector('.study-timer-text')?.textContent ?? null;

beforeEach(() => {
  posts = [];
  shown = [];
  plan = {};
  held = [];
  serverGame = null;
  left = 10000;
  shownDelay = 0;
  localStorage.clear();
  resetTimerSettingForTests();
  resetServerClockForTests();
  vi.mocked(playSfx).mockClear();
  vi.mocked(buzz).mockClear();
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('scrollBy', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/v1', '');
      if (path === '/learning/sessions/g1' && serverGame) return Promise.resolve(json(serverGame));
      const sh = /questions\/(\w+)\/shown$/.exec(path);
      if (sh) {
        shown.push(sh[1]);
        const body = { budgetMs: 10000, usedMs: 10000 - left, remainingMs: left };
        if (shownDelay)
          return new Promise<Response>((r) => setTimeout(() => r(json(body)), shownDelay));
        return Promise.resolve(json(body));
      }
      const m = /questions\/(\w+)\/attempts$/.exec(path);
      if (!m) return Promise.resolve(json({ message: 'none' }, 404));
      const { key, answer } = JSON.parse(String(init?.body));
      posts.push({ qid: m[1], key, answer });
      const how = plan[m[1]]?.shift();
      const heard = latest?.questions.find((x) => x.id === m[1])?.type === 'listening';
      if (how === 'network') return Promise.reject(new TypeError('Failed to fetch'));
      if (how === 'broken') return Promise.resolve(json({ message: 'Máy chủ lỗi.' }, 500));
      if (how === 'conflict')
        return Promise.resolve(json({ message: 'Câu đã nộp; dùng lượt ôn riêng.' }, 409));
      if (how === 'refuse')
        return Promise.resolve(json({ message: 'Đồng hồ vẫn còn giờ.', remainingMs: left }, 409));
      if (how === 'late') return Promise.resolve(json(grade(m[1], { timeout: true })));
      if (how === 'hold')
        return new Promise<Response>((r) => held.push(() => r(json(grade(m[1], answer, heard)))));
      return Promise.resolve(json(grade(m[1], answer, heard)));
    }),
  );
});
afterEach(() => {
  act(() => setFeedbackOpen(false));
  unmountAll();
  stopAudio();
  disposeAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('hand-over', () => {
  it('keeps the old screen for a session without the quick marker', async () => {
    const g = images(3);
    for (const q of g.questions) delete q.quick;
    const host = await open(g);
    expect(host.querySelector('.quick')).toBeNull();
    expect(button(host, 'Nộp câu trả lời')).toBeTruthy();
  });
  it('shows the summary once every question has a result', async () => {
    const g = images(3);
    g.questions.forEach((q) => (q.result = grade(q.id, { optionId: 'o1' })));
    const host = await open(g);
    expect(host.querySelector('.haul')).not.toBeNull();
  });
});

describe('answering', () => {
  it('one tap posts the option once, with the stored key; more taps send nothing', async () => {
    localStorage.setItem('seafood-deck:draft:g1:q1:key', JSON.stringify('stored-key'));
    plan.q1 = ['hold'];
    const host = await open(images(3));
    await load(host);
    act(() => {
      option(host, 'o1').click();
      option(host, 'o1').click();
      option(host, 'o2').click();
    });
    await tap(option(host, 'o3'));
    await tap(button(host, 'Bỏ qua'));
    expect(posts).toEqual([{ qid: 'q1', key: 'stored-key', answer: { optionId: 'o1' } }]);
  });
  it('correct: sheet with the points, next question after exactly 1200 ms', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    expect(sheet(host).getAttribute('role')).toBe('status');
    expect(sheet(host).textContent).toContain('Chính xác!');
    expect(sheet(host).textContent).toContain('+17');
    expect(host.textContent).toContain('17 điểm');
    expect(playSfx).toHaveBeenCalledTimes(1);
    expect(playSfx).toHaveBeenCalledWith('correct');
    expect(vi.mocked(buzz).mock.calls).toEqual([['correct']]);
    await tick(1199);
    expect(count(host)).toBe('Câu 1 / 3');
    await tick(1);
    expect(count(host)).toBe('Câu 2 / 3');
    expect(sheet(host).textContent).toBe('');
    expect(playSfx).toHaveBeenCalledTimes(1);
  });
  it('wrong: answer, explanation and a focused "Tiếp"; never advances by itself', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    expect(sheet(host).textContent).toContain('Đáp án: Cá hồi coho');
    expect(sheet(host).textContent).toContain('Lợi màu trắng.');
    await tick();
    expect(document.activeElement).toBe(button(host, 'Tiếp'));
    expect(option(host, 'o1').className).toContain('is-right');
    expect(option(host, 'o2').className).toContain('is-wrong');
    expect(vi.mocked(buzz).mock.calls).toEqual([['wrong']]);
    await tick(60_000);
    expect(count(host)).toBe('Câu 1 / 3');
    await tap(button(host, 'Tiếp'));
    expect(count(host)).toBe('Câu 2 / 3');
  });
  it('skipped: "Đã bỏ qua", no secondary names, advances after 1200 ms', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(button(host, 'Bỏ qua'));
    expect(posts[0].answer).toEqual({ skip: true });
    expect(sheet(host).textContent).toContain('Đã bỏ qua');
    expect(host.querySelector('.quick-names')).toBeNull();
    expect(buzz).not.toHaveBeenCalled();
    await tick(1199);
    expect(count(host)).toBe('Câu 1 / 3');
    await tick(1);
    expect(count(host)).toBe('Câu 2 / 3');
  });
  it('shows en · ja on every option only after the answer', async () => {
    const host = await open(images(3));
    await load(host);
    expect(host.innerHTML).not.toContain('Coho salmon');
    await tap(option(host, 'o2'));
    const names = option(host, 'o3').querySelector('.quick-names')!;
    expect(names.textContent).toBe('Chum salmon · シロザケ');
    expect(names.querySelector('[lang="en"]')!.textContent).toBe('Chum salmon');
    expect(names.querySelector('[lang="ja"]')!.textContent).toBe('シロザケ');
    expect(host.querySelectorAll('.quick-names')).toHaveLength(4);
  });
  it('scrolls until the correct option is above the sheet', async () => {
    const scrollBy = vi.fn();
    vi.stubGlobal('scrollBy', scrollBy);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const sheetTop = this.className === 'quick-sheet';
      return { top: sheetTop ? 600 : 0, bottom: sheetTop ? 780 : 650 } as DOMRect;
    });
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    expect(scrollBy.mock.calls).toEqual([[{ top: 60, behavior: 'smooth' }]]);
    vi.restoreAllMocks();
  });
  it('ignores taps in the first 300 ms after an automatic and a manual advance', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    await tick(1200);
    await load(host);
    await tick(299);
    await tap(option(host, 'o2'));
    await tap(button(host, 'Bỏ qua'));
    expect(posts).toHaveLength(1);
    await tick(1);
    await tap(option(host, 'o2'));
    expect(posts).toHaveLength(2);
    await tap(button(host, 'Tiếp'));
    await tap(option(host, 'o1'));
    expect(posts).toHaveLength(2);
    await tick(300);
    await tap(option(host, 'o1'));
    expect(posts).toHaveLength(3);
  });
  it('failed submit: note, option still marked, "Gửi lại" resends the same thing', async () => {
    plan.q1 = [...OFFLINE];
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    await retries();
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    expect(option(host, 'o2').className).toContain('selected');
    await tap(option(host, 'o1'));
    expect(posts).toHaveLength(3);
    await tick(30_000);
    expect(count(host)).toBe('Câu 1 / 3');
    expect(posts).toHaveLength(3);
    await tap(button(host, 'Gửi lại'));
    expect(posts).toHaveLength(4);
    expect(posts[3]).toEqual(posts[0]);
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(sheet(host).textContent).toContain('Đáp án');
  });
  it('resends a lost answer quietly after 500 ms and 1500 ms, same body and key', async () => {
    plan.q1 = ['network', 'network'];
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    expect(host.querySelector('[role=alert]')).toBeNull();
    await tap(option(host, 'o2'));
    await tick(499);
    expect(posts).toHaveLength(1);
    await tick(1);
    expect(posts).toHaveLength(2);
    await tick(1499);
    expect(posts).toHaveLength(2);
    expect(host.querySelector('[role=alert]')).toBeNull();
    await tick(1);
    expect(posts).toHaveLength(3);
    expect(posts[1]).toEqual(posts[0]);
    expect(posts[2]).toEqual(posts[0]);
    expect(sheet(host).textContent).toContain('Chính xác!');
  });
  it('a request that never answers is reported when it times out, not resent quietly', async () => {
    const real = vi.mocked(fetch).getMockImplementation()!;
    let sent = 0;
    vi.mocked(fetch).mockImplementation((url, init) => {
      if (!String(url).endsWith('/attempts')) return real(url, init);
      sent++;
      return new Promise<Response>((_, no) =>
        init!.signal!.addEventListener('abort', () => no(new DOMException('', 'AbortError'))),
      );
    });
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    await tick(SUBMIT_TIMEOUT_MS - 1);
    expect(host.querySelector('[role=alert]')).toBeNull();
    await tick(1);
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    expect(button(host, 'Gửi lại')).toBeTruthy();
    await tick(10_000);
    expect(sent).toBe(1);
  });
  it('an HTTP error is not resent by itself', async () => {
    plan.q1 = ['broken'];
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    expect(host.querySelector('[role=alert]')!.textContent).toContain('Máy chủ lỗi.');
    await tick(30_000);
    expect(posts).toHaveLength(1);
  });
  it('a retry waiting, or a request failing, after unmount sends nothing more', async () => {
    plan.q1 = ['network'];
    const first = await open(images(3));
    await load(first);
    await tap(option(first, 'o1'));
    unmountAll();
    expect(vi.getTimerCount()).toBe(0);
    await tick(10_000);
    expect(posts).toHaveLength(1);
    const real = vi.mocked(fetch).getMockImplementation()!;
    let fail = () => {};
    vi.mocked(fetch).mockImplementation((url, init) =>
      String(url).endsWith('/attempts')
        ? (posts.push({ qid: 'q1', key: '', answer: {} }),
          new Promise<Response>((_, no) => (fail = () => no(new TypeError('Failed to fetch')))))
        : real(url, init),
    );
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    expect(posts).toHaveLength(2);
    unmountAll();
    fail();
    await tick(10_000);
    expect(posts).toHaveLength(2);
  });
  it('a final 409 reads the session back and shows the stored result', async () => {
    plan.q1 = ['conflict'];
    serverGame = images(3);
    serverGame.questions[0].result = grade('q1', { optionId: 'o1' });
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    expect(sheet(host).textContent).toContain('Chính xác!');
    expect(host.querySelector('.is-wrong')).toBeNull();
    expect(option(host, 'o1').className).toContain('is-right');
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(latest.questions[0].result?.correct).toBe(true);
  });
  it('a failed send focuses the note; a result that lands anyway replaces the note', async () => {
    plan.q1 = [...OFFLINE];
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    await retries();
    const note = host.querySelector('[role=alert]')!;
    expect(document.activeElement).toBe(note);
    // Another path (a refreshed view) brings the stored result while the note is up.
    act(() => push((g) => withResult(g, 'g1', 'q1', grade('q1', { optionId: 'o1' }))));
    await tick();
    expect(sheet(host).textContent).toContain('Chính xác!');
    expect(host.querySelector('[role=alert]')).toBeNull();
  });
  it('never shows secondary names for a skipped question, even if a result carries them', async () => {
    const host = await open(images(3));
    await load(host);
    act(() =>
      push((g) =>
        withResult(g, 'g1', 'q1', { ...grade('q1', { skip: true }), optionNames: NAMES }),
      ),
    );
    await tick();
    expect(sheet(host).textContent).toContain('Đã bỏ qua');
    expect(host.querySelector('.quick-names')).toBeNull();
  });
  it('"Tiếp" ignores the second tap of a double tap and a held Enter', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    const next = button(host, 'Tiếp');
    act(() => void next.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 })));
    await tick();
    expect(count(host)).toBe('Câu 1 / 3');
    const enter = (repeat: boolean) =>
      new KeyboardEvent('keydown', { key: 'Enter', repeat, bubbles: true, cancelable: true });
    const held = enter(true);
    const pressed = enter(false);
    act(() => void next.dispatchEvent(held));
    act(() => void next.dispatchEvent(pressed));
    // The browser turns an unprevented Enter into a click.
    expect(held.defaultPrevented).toBe(true);
    expect(pressed.defaultPrevented).toBe(false);
    act(() => void next.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 })));
    await tick();
    expect(count(host)).toBe('Câu 2 / 3');
  });
  it('a final 409 without a stored result keeps the option and offers "Gửi lại"', async () => {
    plan.q1 = ['conflict'];
    serverGame = images(3);
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o2'));
    expect(button(host, 'Gửi lại')).toBeTruthy();
    expect(option(host, 'o2').className).toContain('selected');
  });
});

describe('the clock', () => {
  it('expiry sends one timeout with its own key, then advances after 2500 ms', async () => {
    const host = await open(images(3));
    await load(host);
    await tick(10_000);
    expect(posts).toEqual([{ qid: 'q1', key: timeoutKey('g1', 'q1'), answer: { timeout: true } }]);
    expect(sheet(host).textContent).toContain('Hết giờ');
    expect(sheet(host).textContent).toContain('Cá hồi coho');
    expect(vi.mocked(playSfx).mock.calls).toEqual([['wrong']]);
    await tick(2499);
    expect(count(host)).toBe('Câu 1 / 3');
    await tick(1);
    expect(count(host)).toBe('Câu 2 / 3');
  });
  it('the second timeout in a row waits for "Tiếp"', async () => {
    const host = await open(images(3));
    await load(host);
    await tick(10_000);
    await tick(2500);
    await load(host);
    await tick(10_000);
    expect(sheet(host).textContent).toContain('Hết giờ');
    await tick(60_000);
    expect(count(host)).toBe('Câu 2 / 3');
    await tap(button(host, 'Tiếp'));
    expect(count(host)).toBe('Câu 3 / 3');
  });
  it('sends no timeout while an answer is in flight', async () => {
    plan.q1 = ['hold'];
    const host = await open(images(3));
    await load(host);
    await tick(9900);
    await tap(option(host, 'o1'));
    await tick(5000);
    expect(posts).toHaveLength(1);
    held[0]();
    await tick();
    expect(sheet(host).textContent).toContain('Chính xác!');
    expect(posts).toHaveLength(1);
  });
  it('a refused timeout continues from the server time, options open', async () => {
    plan.q1 = ['refuse'];
    const host = await open(images(3));
    await load(host);
    left = 5000;
    await tick(10_000);
    expect(posts).toHaveLength(1);
    expect(clock(host)).toBe('5 giây');
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(option(host, 'o1').disabled).toBe(false);
    await tick(5000);
    expect(posts).toHaveLength(2);
    expect(sheet(host).textContent).toContain('Hết giờ');
  });
  it('an answer the server found too late shows "Hết giờ"', async () => {
    plan.q1 = ['late'];
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    expect(sheet(host).textContent).toContain('Hết giờ');
  });
  it('a slow answer to shown does not give the time back', async () => {
    shownDelay = 4000;
    const host = await open(images(3));
    await load(host);
    await tick(3900);
    expect(clock(host)).toBe('7 giây');
    await tick(100);
    expect(clock(host)).toBe('6 giây');
  });
  it('stands still from the tap: while sending, after a failure, on resending and answered', async () => {
    plan.q1 = [...OFFLINE, 'hold'];
    const host = await open(images(3));
    await load(host);
    await tick(3000);
    expect(clock(host)).toBe('7 giây');
    await tap(option(host, 'o2'));
    await tick(1500);
    expect(clock(host)).toBe('7 giây');
    await tick(30_000);
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    expect(clock(host)).toBe('7 giây');
    await tap(button(host, 'Gửi lại'));
    await tick(1000);
    expect(clock(host)).toBe('7 giây');
    held[0]();
    await tick();
    expect(sheet(host).textContent).toContain('Đáp án');
    expect(clock(host)).toBe('7 giây');
    // The next question has its own time.
    await tap(button(host, 'Tiếp'));
    expect(clock(host)).toBe('10 giây');
  });
  it('starts only once the image has loaded', async () => {
    const host = await open(images(3));
    await tick(15_000);
    expect(shown).toEqual([]);
    expect(clock(host)).toBe('10 giây');
    await load(host);
    expect(shown).toEqual(['q1']);
    await tick(3000);
    expect(clock(host)).toBe('7 giây');
  });
  it('a broken image is never timed; answering and "Bỏ qua" still work', async () => {
    const host = await open(images(3));
    serverGame = images(3);
    await load(host, 'error');
    await load(host, 'error');
    expect(host.querySelector('img')).toBeNull();
    await tick(30_000);
    expect(shown).toEqual([]);
    expect(posts).toEqual([]);
    await tap(option(host, 'o1'));
    expect(sheet(host).textContent).toContain('Chính xác!');
    await tick(1200);
    await load(host, 'error');
    await load(host, 'error');
    await tick(300);
    await tap(button(host, 'Bỏ qua'));
    expect(sheet(host).textContent).toContain('Đã bỏ qua');
  });
  it('an image reloaded with no time left times out by itself once loaded', async () => {
    left = 0;
    const g = images(3);
    g.questions[0].quick = { limitMs: 10000, remainingMs: 0 };
    const host = await open(g);
    expect(posts).toEqual([]);
    await load(host);
    expect(posts.map((p) => p.answer)).toEqual([{ timeout: true }]);
  });
  it('an untimed round shows no clock and never times out', async () => {
    const g = images(3);
    for (const q of g.questions) q.quick = { limitMs: null, remainingMs: null };
    const host = await open(g);
    await load(host);
    await tick(60_000);
    expect(clock(host)).toBeNull();
    expect(shown).toEqual([]);
    expect(posts).toEqual([]);
  });
});

describe('the flow', () => {
  it('auto-advance pauses while "Góp ý" is open', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    await tick(600);
    act(() => setFeedbackOpen(true));
    await tick(30_000);
    expect(count(host)).toBe('Câu 1 / 3');
    act(() => setFeedbackOpen(false));
    await tick(1200);
    expect(count(host)).toBe('Câu 2 / 3');
  });
  it('leaves the focus in an open "Góp ý"; "Tiếp" takes it once the dialog closes', async () => {
    const bar = mount(<FeedbackButton />);
    const host = await open(images(3));
    await load(host);
    await tick(10_000);
    await tick(2500);
    await load(host);
    act(() => button(bar, 'Góp ý').click());
    const text = document.querySelector<HTMLTextAreaElement>('.feedback-text')!;
    text.focus();
    await tick(10_000);
    expect(sheet(host).textContent).toContain('Hết giờ');
    expect(button(host, 'Tiếp')).toBeTruthy();
    expect(document.activeElement).toBe(text);
    act(() => button(document.body, 'Hủy').click());
    await tick();
    expect(document.activeElement).toBe(button(host, 'Tiếp'));
  });
  it('nothing fires after unmount', async () => {
    const host = await open(images(3));
    await load(host);
    await tap(option(host, 'o1'));
    unmountAll();
    const n = vi.mocked(fetch).mock.calls.length;
    expect(vi.getTimerCount()).toBe(0);
    await tick(60_000);
    expect(vi.mocked(fetch).mock.calls).toHaveLength(n);
  });
  it('header: position, total and seconds left', async () => {
    const g = images(10);
    const points = [19, 17, 16];
    points.forEach((p, i) => {
      g.questions[i].result = {
        ...grade('q' + (i + 1), { optionId: 'o1' }),
        points: { base: 10, speed: p - 10 },
      };
    });
    const host = await open(g);
    expect(count(host)).toBe('Câu 4 / 10');
    expect(host.querySelector('.quick-points')!.textContent).toBe('52 điểm');
    await load(host);
    await tick(2600);
    expect(clock(host)).toBe('8 giây');
  });
  it('the last question leads to the summary after its feedback', async () => {
    const g = images(3);
    g.questions[0].result = grade('q1', { optionId: 'o1' });
    g.questions[1].result = grade('q2', { optionId: 'o1' });
    const host = await open(g);
    await load(host);
    await tap(option(host, 'o1'));
    expect(host.querySelector('.haul')).toBeNull();
    await tick(1200);
    expect(host.querySelector('.haul')).not.toBeNull();
  });
  it('the chip bursts when the combo reaches 3 and 5, for that question only', async () => {
    const host = await open(images(6));
    const seen: Array<[string, boolean]> = [];
    const chip = () => host.querySelector('.combo-chip');
    for (let i = 0; i < 5; i++) {
      await load(host);
      await tick(300);
      await tap(option(host, 'o1'));
      if (chip()) seen.push([chip()!.textContent!, chip()!.hasAttribute('data-burst')]);
      await tick(1200);
      if (chip()) expect(chip()!.hasAttribute('data-burst')).toBe(false);
    }
    expect(seen).toEqual([
      ['Combo ×2', false],
      ['Combo ×3', true],
      ['Combo ×4', false],
      ['Combo ×5', true],
    ]);
    // A skip keeps the run at 5 but reaches nothing.
    await load(host);
    await tick(300);
    await tap(button(host, 'Bỏ qua'));
    expect(chip()!.hasAttribute('data-burst')).toBe(false);
  });
});

describe('listening', () => {
  class FakeUtterance {
    onstart: (() => void) | null = null;
    onend: (() => void) | null = null;
    onerror: (() => void) | null = null;
    constructor(public text: string) {}
  }
  let spoken: FakeUtterance[];
  let cancel: ReturnType<typeof vi.fn>;
  const voices = (list: unknown[]) => {
    spoken = [];
    cancel = vi.fn();
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => list,
      speak: (u: FakeUtterance) => void (u.text.trim() && spoken.push(u)),
      cancel,
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  };
  const english = [{ name: 'Samantha', lang: 'en-US', voiceURI: 's' }];
  const round = () =>
    gameOf(
      ['q1', 'q2', 'q3'].map((id) => listening(id)),
      'listening',
    );
  const begin = async (i: number) => {
    act(() => spoken[i].onstart?.());
    await tick();
  };

  it('the first question waits for "Nghe"; later ones speak by themselves', async () => {
    voices(english);
    const host = await open(round());
    await tick(5000);
    expect(spoken).toHaveLength(0);
    await tap(button(host, 'Nghe'));
    expect(shown).toEqual([]);
    expect(clock(host)).toBe('10 giây');
    await begin(0);
    expect(shown).toEqual(['q1']);
    await tick(2000);
    expect(clock(host)).toBe('8 giây');
    cancel.mockClear();
    act(() => option(host, 'o1').click());
    expect(cancel).toHaveBeenCalled();
    await tick();
    await tick(1200);
    await tick();
    expect(spoken.map((u) => u.text)).toEqual(['Spoken secret q1', 'Spoken secret q2']);
    await begin(1);
    expect(shown).toEqual(['q1', 'q2']);
  });
  it('a reload mid-round does not speak by itself, and a running clock keeps running', async () => {
    voices(english);
    left = 6000;
    const g = round();
    g.questions[0].result = grade('q1', { optionId: 'o1' }, true);
    g.questions[1].quick = { limitMs: 10000, remainingMs: 6000 };
    const host = await open(g);
    await tick(1000);
    expect(spoken).toHaveLength(0);
    expect(clock(host)).toBe('5 giây');
    await tick(5000);
    expect(posts.map((p) => [p.qid, p.answer])).toEqual([['q2', { timeout: true }]]);
  });
  it('without a voice the question is not timed and can be answered or skipped', async () => {
    voices([]);
    const host = await open(round());
    await tick(30_000);
    expect(shown).toEqual([]);
    expect(posts).toEqual([]);
    await tap(option(host, 'o1'));
    expect(sheet(host).textContent).toContain('Chính xác!');
    await tick(1200);
    await tick(300);
    await tap(button(host, 'Bỏ qua'));
    expect(sheet(host).textContent).toContain('Đã bỏ qua');
  });
  it('never renders the spoken text; Vietnamese names appear after the answer', async () => {
    voices(english);
    const host = await open(round());
    await tap(button(host, 'Nghe'));
    await begin(0);
    expect(host.innerHTML).not.toContain('Spoken secret');
    expect(host.innerHTML).not.toContain('Tôm sú');
    await tap(option(host, 'o2'));
    const names = option(host, 'o1').querySelector('.quick-names')!;
    expect(names.textContent).toBe('Tôm sú');
    expect(names.querySelector('[lang="vi"]')).not.toBeNull();
  });
  it('answering before an automatic voice starts keeps it silent and untimed', async () => {
    voices(english);
    const host = await open(round());
    await tap(option(host, 'o1'));
    await tick(1200);
    await tick(300);
    expect(spoken).toHaveLength(1);
    plan.q2 = ['hold'];
    await tap(option(host, 'o2'));
    await begin(0);
    expect(shown).toEqual([]);
  });
});
