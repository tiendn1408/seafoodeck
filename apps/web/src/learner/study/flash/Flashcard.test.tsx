import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiQuestion, Game, Score } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { getFeedbackContext, setFeedbackOpen } from '../../feedbackContext';
import { button, mount, unmountAll } from '../../testDom';
import { Study } from '../Study';
import { disposeAll } from '../submitQueues';
import { resetFrontForTests, setFront } from './frontSetting';
import { resetRevealsForTests } from './useReveal';

vi.mock('../../sound/sfx', () => ({
  playSfx: vi.fn(() => true),
  installSoundUnlock: vi.fn(() => () => {}),
  soundSupported: vi.fn(() => false),
}));
import { playSfx } from '../../sound/sfx';
vi.mock('../../../pilot/Media', async (original) => {
  const real = await original<typeof import('../../../pilot/Media')>();
  return { ...real, stopAudio: vi.fn(real.stopAudio) };
});

const VI = { a: 'Tôm sú', b: 'Mực ống' };
const names: Record<string, string> = {
  q1: 'Black tiger shrimp',
  q2: 'ヤリイカ',
  q3: 'Penaeus monodon',
};
const card = (id: string, vi: string, prompt: string): ApiQuestion => ({
  id,
  type: 'flashcard',
  prompt,
  front: vi,
  unavailable: false,
});
const cards = () => [
  card('q1', VI.a, 'Tên tiếng Anh'),
  card('q2', VI.b, 'Tên tiếng Nhật'),
  card('q3', VI.a, 'Tên khoa học'),
];
const gameOf = (questions: ApiQuestion[], mode = 'flashcard'): Game => ({
  id: 'g1',
  releaseId: 'r1',
  internal: false,
  mode,
  expiresAt: '2030-01-01T00:00:00.000Z',
  questions,
});
const catalogItem = (x: 'a' | 'b') => ({
  revisionId: 'r-' + x,
  externalId: x,
  sku: VI[x],
  group: '',
  names: [{ kind: 'vi', label: VI[x], source: '', pronunciation: null }],
  forms: [],
  identification: '',
  note: '',
  media: x === 'a' ? [{ id: 'm-a', role: 'profile' }] : [],
  taxonomicGroup: 'crustacean',
  family: 'Penaeidae',
  familyVi: `họ ${VI[x]}`,
});
const scoreOf = (id: string, correct: boolean): Score => ({
  answered: true,
  skipped: false,
  correct,
  selfRated: true,
  questionId: id,
  targetId: 't',
  targetLabel: 'x',
  skill: 'name:en',
  contentVersion: 'r1',
  explanation: '',
  at: '2026-12-25T08:00:00.000Z',
  progress: [],
});

let reveals: string[];
let attempts: { id: string; body: { key: string; answer: unknown } }[];
/** Replies of the reveal endpoint: 'hold' keeps the request open until `release`. */
let revealPlan: Record<string, 'ok' | 'fail' | 'hold' | 'lost'>;
let held: Record<string, () => void>;
let saveStatus: number;
/** Set to keep the next saves open; call it to let them go. */
let saveGate: Promise<void> | null;
let itemPlan: 'ok' | 'hold';

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  resetFrontForTests();
  resetRevealsForTests();
  vi.mocked(playSfx).mockClear();
  vi.mocked(stopAudio).mockClear();
  reveals = [];
  attempts = [];
  revealPlan = {};
  held = {};
  saveStatus = 200;
  saveGate = null;
  itemPlan = 'ok';
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/v1', '');
      if (path === '/catalog/overview')
        return json({
          releaseId: 'r1',
          items: (['a', 'b'] as const).map((x) => ({
            revisionId: 'r-' + x,
            vi: VI[x],
            taxonomicGroup: 'crustacean',
          })),
        });
      if (path.startsWith('/catalog/items/')) {
        if (itemPlan === 'hold') return new Promise<Response>(() => {});
        return json(catalogItem(path.endsWith('a') ? 'a' : 'b'));
      }
      if (path.startsWith('/media/'))
        return json({
          url: 'https://img.invalid/opaque',
          credit: `Ảnh ${VI.a}`,
          rights: 'CC BY',
          source: 'https://example.invalid/tom-su',
        });
      const id = path.split('/questions/')[1]?.split('/')[0];
      if (path.endsWith('/reveal')) {
        reveals.push(id);
        const plan = revealPlan[id] ?? 'ok';
        if (plan === 'lost') throw new TypeError('offline');
        if (plan === 'fail') return json({ message: 'Mất kết nối.' }, 503);
        const reply = () =>
          json({
            label: names[id],
            pronunciation: 'đọc-' + id,
            source: '',
            audioAssetId: 'x',
            audio: { url: `https://audio.invalid/${id}.mp3?sig=1`, expiresIn: 120 },
          });
        if (plan === 'hold') return new Promise<Response>((r) => (held[id] = () => r(reply())));
        return reply();
      }
      if (path.endsWith('/attempts')) {
        const body = JSON.parse(String(init?.body));
        attempts.push({ id, body });
        await saveGate;
        return saveStatus === 200
          ? json(scoreOf(id, body.answer.rating === 'known'))
          : json({ message: 'Không hợp lệ.' }, saveStatus);
      }
      return json({ message: 'none' }, 404);
    }),
  );
});
afterEach(() => {
  setFeedbackOpen(false);
  unmountAll();
  disposeAll();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
let latest: Game;
function Host({ initial }: { initial: Game }) {
  const [g, setG] = useState(initial);
  const [shown, setShown] = useState(true);
  return (
    <>
      <button onClick={() => setShown(!shown)}>Ẩn hiện</button>
      {shown && (
        <Study
          game={g}
          userKind="trial"
          onChange={(f) =>
            setG((x) => {
              latest = f(x);
              return latest;
            })
          }
          onRetry={() => {}}
          onReplay={() => {}}
          pending={false}
        />
      )}
    </>
  );
}
/** A card on screen, past its first 300 ms. */
async function open(questions = cards(), wait = 350, mode?: string) {
  const host = mount(<Host initial={gameOf(questions, mode)} />);
  await tick();
  await tick(wait);
  return host;
}
const press = async (el: Element) => {
  act(() => (el as HTMLElement).click());
  await tick();
};
const flipped = (host: HTMLElement) =>
  [...host.querySelectorAll('button')].some((b) => b.textContent === 'Đã nhớ');
const flip = async (host: HTMLElement) => {
  await press(button(host, 'Chạm để lật thẻ'));
  await tick(350);
};
const rate = async (host: HTMLElement, label: 'Đã nhớ' | 'Chưa nhớ' = 'Đã nhớ') => {
  await press(button(host, label));
  await tick(350);
};
const pick = (host: HTMLElement, label: string) =>
  press(
    [...host.querySelectorAll('label')]
      .find((l) => l.textContent === label)!
      .querySelector('input')!,
  );
/** Everything a reader, a screen reader or "Góp ý" could get at. */
const everywhere = () =>
  document.documentElement.outerHTML + document.title + JSON.stringify(getFeedbackContext());
const count = (host: HTMLElement) => host.querySelector('.study-count')!.textContent;

describe('flipping', () => {
  it('a click on the photo flips the card', async () => {
    const host = await open();
    expect(flipped(host)).toBe(false);
    await press(host.querySelector('.cover-photo img')!);
    expect(flipped(host)).toBe(true);
    expect(host.textContent).toContain(names.q1);
    expect(host.textContent).toContain('đọc-q1');
  });

  it('a click on the photo credit link does not', async () => {
    const host = await open();
    await press(host.querySelector('.cover-credit a')!);
    expect(flipped(host)).toBe(false);
  });

  it('ignores a tap 200 ms after the card appeared, takes one at 350 ms', async () => {
    const host = await open(cards(), 200);
    await press(host.querySelector('.cover')!);
    await press(button(host, 'Chạm để lật thẻ'));
    expect(flipped(host)).toBe(false);
    await tick(150);
    await press(host.querySelector('.cover')!);
    expect(flipped(host)).toBe(true);
  });

  it('selecting text on the card does not flip it', async () => {
    const host = await open();
    const title = host.querySelector('.cover-title')!;
    getSelection()!.selectAllChildren(title);
    await press(title);
    expect(flipped(host)).toBe(false);
    getSelection()!.removeAllRanges();
    await press(title);
    expect(flipped(host)).toBe(true);
  });

  it('moves the focus to the back, which names both sides once', async () => {
    const host = await open();
    button(host, 'Chạm để lật thẻ').focus();
    await flip(host);
    const back = document.activeElement!;
    expect(back.getAttribute('role')).toBe('group');
    expect(back.getAttribute('aria-label')).toBe(
      'Tôm sú. Tên tiếng Anh: Black tiger shrimp. đọc-q1',
    );
    expect(host.querySelectorAll(`[aria-label*="${names.q1}"]`)).toHaveLength(1);
    for (const live of host.querySelectorAll('[role=status], [role=alert], [aria-live]'))
      expect(live.textContent).not.toContain(names.q1);
  });

  it('leaves the focus in "Góp ý" when the back arrives late', async () => {
    revealPlan.q1 = 'hold';
    const host = await open();
    await press(button(host, 'Chạm để lật thẻ'));
    const other = document.body.appendChild(document.createElement('textarea'));
    other.focus();
    await act(async () => held.q1());
    await tick();
    expect(flipped(host)).toBe(true);
    expect(document.activeElement).toBe(other);
  });

  it('two quick taps on a slow card ask once', async () => {
    revealPlan.q1 = 'hold';
    const host = await open();
    await press(host.querySelector('.cover')!);
    await press(host.querySelector('.cover')!);
    expect(reveals).toEqual(['q1']);
  });

  it('reports a failed flip and tries again', async () => {
    revealPlan.q1 = 'fail';
    const host = await open();
    await flip(host);
    expect(host.querySelector('[role=alert]')!.textContent).toContain('Mất kết nối.');
    revealPlan.q1 = 'ok';
    await press(button(host, 'Thử lại'));
    expect(flipped(host)).toBe(true);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('asks once more by itself when the network lost the request', async () => {
    revealPlan.q1 = 'lost';
    const host = await open();
    await press(button(host, 'Chạm để lật thẻ'));
    expect(host.querySelector('[role=alert]')).toBeNull();
    revealPlan.q1 = 'ok';
    await tick(500);
    expect(reveals).toEqual(['q1', 'q1']);
    expect(flipped(host)).toBe(true);
  });

  it('reports a request lost twice, and never repeats an error answer', async () => {
    revealPlan.q1 = 'lost';
    let host = await open();
    await press(button(host, 'Chạm để lật thẻ'));
    await tick(500);
    expect(button(host, 'Thử lại')).toBeTruthy();
    await tick(3000);
    expect(reveals).toEqual(['q1', 'q1']);
    unmountAll();
    revealPlan.q1 = 'fail';
    host = await open();
    await press(button(host, 'Chạm để lật thẻ'));
    await tick(3000);
    expect(reveals).toEqual(['q1', 'q1', 'q1']);
  });

  it('a flipped card whose name failed after a reload asks again on another front', async () => {
    let host = await open();
    await flip(host);
    unmountAll();
    resetRevealsForTests();
    revealPlan.q1 = 'fail';
    host = await open();
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    revealPlan.q1 = 'ok';
    await pick(host, 'Tên nước ngoài');
    expect(flipped(host)).toBe(true);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('a flipped card comes back flipped after a reload', async () => {
    let host = await open();
    await flip(host);
    unmountAll();
    resetRevealsForTests();
    host = await open();
    expect(flipped(host)).toBe(true);
  });
});

describe('a flip still loading', () => {
  it('says that it is working', async () => {
    revealPlan.q1 = 'hold';
    const host = await open();
    expect(host.querySelector('[aria-busy=true]')).toBeNull();
    await press(host.querySelector('.cover')!);
    expect(host.querySelector('.flash-card')!.getAttribute('aria-busy')).toBe('true');
    expect(host.querySelector('.flash-card [role=status]')!.textContent).toBe('Đang tải tên…');
    await act(async () => held.q1());
    await tick();
    expect(flipped(host)).toBe(true);
    expect(host.querySelector('[aria-busy=true]')).toBeNull();
    expect(host.textContent).not.toContain('Đang tải tên…');
  });

  it.each(['Chỉ ảnh', 'Tên nước ngoài'])('is dropped by choosing "%s"', async (label) => {
    revealPlan.q1 = 'hold';
    const host = await open();
    await press(host.querySelector('.cover')!);
    await pick(host, label);
    await act(async () => held.q1());
    await tick(350);
    expect(flipped(host)).toBe(false);
    expect(host.querySelector('[aria-busy=true]')).toBeNull();
    expect(everywhere()).not.toContain(VI.a);
    await press(host.querySelector('.cover')!);
    expect(flipped(host)).toBe(true);
  });

  it('is dropped by "Tạm dừng": the card comes back on its front', async () => {
    revealPlan.q1 = 'hold';
    const host = await open();
    await press(host.querySelector('.cover')!);
    await press(button(host, 'Ẩn hiện'));
    await act(async () => held.q1());
    await tick();
    await press(button(host, 'Ẩn hiện'));
    await tick(350);
    expect(flipped(host)).toBe(false);
    await press(host.querySelector('.cover')!);
    expect(flipped(host)).toBe(true);
    expect(reveals).toEqual(['q1']);
  });

  it('an old error goes when another front starts to load', async () => {
    revealPlan.q1 = 'fail';
    const host = await open();
    await press(host.querySelector('.cover')!);
    expect(host.querySelector('[role=alert]')).not.toBeNull();
    revealPlan.q1 = 'hold';
    await pick(host, 'Tên nước ngoài');
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(host.textContent).toContain('Đang tải tên…');
  });
});

describe('the question after', () => {
  beforeEach(() => vi.stubGlobal('matchMedia', () => ({ matches: false })));
  const image: ApiQuestion = {
    id: 'i1',
    type: 'image',
    prompt: 'Nhìn hình, chọn đúng loài',
    options: [{ id: 'o1', label: 'Cua' }],
    image: { url: 'https://img.invalid/i', expiresIn: 120 },
    unavailable: false,
  };
  const board: ApiQuestion = {
    id: 'b1',
    type: 'match',
    prompt: 'Ghép tên tiếng Anh',
    left: [{ id: 'l1', label: VI.a }],
    right: ['r1', 'r2', 'r3'].map((id) => ({ id, label: 'Name ' + id })),
    unavailable: false,
    board: { kind: 'en', solved: {}, picks: [] },
  };
  const cell = (host: HTMLElement) => host.querySelector('[data-cell=l1]')!;
  const sent = () => attempts.map((a) => a.id);

  it('a photo reached by a rating ignores options and "Bỏ qua" at first', async () => {
    const host = await open([cards()[0], image], 350, 'review');
    await flip(host);
    await press(button(host, 'Đã nhớ'));
    await press(button(host, 'Bỏ qua ảnh'));
    await press(button(host, 'Cua'));
    expect(sent()).toEqual(['q1']);
    expect(button(host, 'Cua').getAttribute('aria-pressed')).toBe('false');
    await tick(200);
    await press(button(host, 'Bỏ qua ảnh'));
    expect(sent()).toEqual(['q1']);
    await tick(150);
    await press(button(host, 'Bỏ qua ảnh'));
    expect(sent()).toEqual(['q1', 'i1']);
  });

  it('a board reached by a rating ignores its cells at first', async () => {
    const host = await open([cards()[0], board], 350, 'review');
    await flip(host);
    await press(button(host, 'Đã nhớ'));
    await press(cell(host));
    expect(cell(host).getAttribute('aria-pressed')).toBe('false');
    await tick(350);
    await press(cell(host));
    expect(cell(host).getAttribute('aria-pressed')).toBe('true');
  });

  it('so does a board reached by "Tiếp tục"; a question just opened takes the first tap', async () => {
    const host = await open([image, board], 0, 'review');
    await press(button(host, 'Bỏ qua ảnh'));
    expect(sent()).toEqual(['i1']);
    await press(button(host, 'Tiếp tục'));
    await press(cell(host));
    expect(cell(host).getAttribute('aria-pressed')).toBe('false');
    await tick(350);
    await press(cell(host));
    expect(cell(host).getAttribute('aria-pressed')).toBe('true');
  });
});

describe('rating', () => {
  it('opens the next card at once, with the focus on it, and sends the same job', async () => {
    const host = await open();
    await flip(host);
    vi.mocked(stopAudio).mockClear();
    act(() => button(host, 'Chưa nhớ').click());
    expect(count(host)).toBe('Câu 2 / 3');
    expect(host.textContent).not.toContain('Tiếp tục');
    expect(document.activeElement!.getAttribute('aria-label')).toBe('Câu 2 / 3');
    expect(stopAudio).toHaveBeenCalled();
    expect(playSfx).toHaveBeenCalledTimes(1);
    expect(playSfx).toHaveBeenCalledWith('neutral');
    await tick();
    expect(attempts).toEqual([
      {
        id: 'q1',
        body: {
          key: JSON.parse(localStorage.getItem('seafood-deck:draft:g1:q1:key')!),
          answer: { rating: 'again' },
        },
      },
    ]);
  });

  it('a double tap neither rates twice nor flips the next card', async () => {
    const host = await open();
    await flip(host);
    const known = button(host, 'Đã nhớ');
    act(() => {
      known.click();
      known.click();
    });
    await press(host.querySelector('.cover')!);
    expect(attempts.map((a) => a.id)).toEqual(['q1']);
    expect(count(host)).toBe('Câu 2 / 3');
    expect(flipped(host)).toBe(false);
  });

  it('a double tap on the card flips it without rating it', async () => {
    const host = await open();
    await press(host.querySelector('.cover')!);
    await press(button(host, 'Đã nhớ'));
    expect(attempts).toEqual([]);
    expect(count(host)).toBe('Câu 1 / 3');
  });

  it('the last card goes to the summary', async () => {
    const host = await open();
    for (let i = 0; i < 3; i++) {
      await flip(host);
      await rate(host);
    }
    expect(host.querySelector('#haul-title')).not.toBeNull();
    expect(attempts.map((a) => a.id)).toEqual(['q1', 'q2', 'q3']);
  });

  it('offers to send a failed rating again from the next card', async () => {
    saveStatus = 400;
    const host = await open();
    await flip(host);
    await rate(host);
    expect(count(host)).toBe('Câu 2 / 3');
    expect(host.querySelector('[role=alert]')!.textContent).toContain('Không hợp lệ.');
    saveStatus = 200;
    await press(button(host, 'Thử gửi lại'));
    await tick();
    expect(attempts.map((a) => a.body.key)).toEqual([attempts[0].body.key, attempts[0].body.key]);
    expect(host.querySelector('[role=alert]')).toBeNull();
  });

  it('a save that fails while a later card is open leaves that card alone', async () => {
    let release = () => {};
    saveGate = new Promise((r) => (release = r));
    saveStatus = 400;
    const host = await open();
    await flip(host);
    await rate(host);
    await flip(host);
    const at = document.activeElement;
    await act(async () => release());
    await tick();
    expect(count(host)).toBe('Câu 2 / 3');
    expect(flipped(host)).toBe(true);
    expect(document.activeElement).toBe(at);
    expect(host.querySelector('[role=alert]')!.textContent).toContain('Chưa lưu được 1 thẻ');
    saveStatus = 200;
    await press(button(host, 'Thử gửi lại'));
    await tick();
    expect(attempts.map((a) => a.id)).toEqual(['q1', 'q1']);
    expect(attempts[1].body).toEqual(attempts[0].body);
    expect(flipped(host)).toBe(true);
    await rate(host);
    expect(attempts.map((a) => a.id)).toEqual(['q1', 'q1', 'q2']);
  });

  it('passes over a card that already has its rating', async () => {
    const [q1, q2, q3] = cards();
    const host = await open([q1, { ...q2, result: scoreOf('q2', true) }, q3]);
    await flip(host);
    await rate(host);
    expect(count(host)).toBe('Câu 3 / 3');
  });
});

describe('fronts', () => {
  it('"Tên Việt và ảnh" shows the name and the photo, and asks for the other', async () => {
    const host = await open();
    expect(host.querySelector('h1')!.textContent).toBe(VI.a);
    expect(host.querySelector('.cover-photo img')).not.toBeNull();
    expect(everywhere()).not.toContain(names.q1);
    expect(reveals).toEqual([]);
  });

  it('"Chỉ ảnh" never carries the Vietnamese name before the flip', async () => {
    setFront('photo');
    const host = mount(<Host initial={gameOf([cards()[0]])} />);
    expect(everywhere()).not.toContain(VI.a);
    for (let i = 0; i < 5; i++) {
      await tick(100);
      expect(everywhere()).not.toContain(VI.a);
    }
    expect(host.querySelector('.cover-photo img')).not.toBeNull();
    expect(host.querySelector('h1')!.textContent).toBe('Tên tiếng Anh?');
    expect(everywhere()).not.toContain(names.q1);
    await press(host.querySelector('.cover-photo img')!);
    expect(host.querySelector('h1')!.textContent).toBe(VI.a);
    expect(host.textContent).toContain(names.q1);
    expect(host.querySelector('.cover-credit a')).not.toBeNull();
  });

  it('"Chỉ ảnh" holds the name back while the photo is still unknown', async () => {
    itemPlan = 'hold';
    setFront('photo');
    // A species no other test has loaded: catalogue entries are cached.
    vi.resetModules();
    const fresh = await import('../QuestionView');
    const q = cards()[0];
    const host = mount(
      <fresh.QuestionView
        game={gameOf([q])}
        q={q}
        index={0}
        species={{ revisionId: 'r-unseen', group: 'fish' }}
        speciesSettled
        onScore={() => {}}
        onNext={() => {}}
        onRefresh={async () => undefined}
      />,
    );
    await tick(400);
    expect(host.textContent).toContain('Đang tải ảnh…');
    expect(everywhere()).not.toContain(VI.a);
  });

  it('"Chỉ ảnh" on a card without a photo uses the Vietnamese name', async () => {
    setFront('photo');
    const host = await open([cards()[1]]);
    expect(host.querySelector('h1')!.textContent).toBe(VI.b);
    expect(host.textContent).toContain('Ảnh đang bổ sung');
  });

  it('"Tên nước ngoài" shows the asked name and its voice, not the species', async () => {
    setFront('foreign');
    const host = await open([cards()[0], cards()[2]]);
    expect(host.querySelector('h1')!.textContent).toBe(names.q1);
    expect(host.querySelector('h1')!.getAttribute('lang')).toBe('en');
    expect(button(host, 'Nghe')).toBeTruthy();
    expect(host.querySelector('img, .missing-photo')).toBeNull();
    expect(host.textContent).not.toContain('đọc-q1');
    // Nor does it say which earlier card asked the same species.
    expect(host.querySelector('.study-locked')).toBeNull();
    expect(everywhere()).not.toContain(VI.a);
    const listen = button(host, 'Nghe');
    await press(listen);
    expect(flipped(host)).toBe(false);
    await flip(host);
    expect(host.querySelector('h1')!.textContent).toBe(VI.a);
    expect(host.querySelector('.cover-photo img')).not.toBeNull();
    expect(host.textContent).toContain('đọc-q1');
    // The same player: a name being read out is not cut off by the flip.
    expect(button(host, 'Nghe')).toBe(listen);
  });

  it('"Tên nước ngoài" waits for the name, then guards it like a new card', async () => {
    revealPlan.q1 = 'hold';
    setFront('foreign');
    const host = await open();
    expect(host.textContent).toContain('Đang tải tên…');
    expect(everywhere()).not.toContain(VI.a);
    expect(() => button(host, 'Chạm để lật thẻ')).toThrow();
    await press(host.querySelector('.cover')!);
    await act(async () => held.q1());
    await tick();
    expect(flipped(host)).toBe(false);
    await press(host.querySelector('.cover')!);
    expect(flipped(host)).toBe(false);
    await tick(350);
    await press(host.querySelector('.cover')!);
    expect(flipped(host)).toBe(true);
  });

  it('"Tên nước ngoài" offers to load a failed name again', async () => {
    revealPlan.q1 = 'fail';
    setFront('foreign');
    const host = await open();
    expect(host.querySelector('[role=alert]')!.textContent).toContain('Mất kết nối.');
    expect(host.textContent).not.toContain('Đang tải tên…');
    expect(everywhere()).not.toContain(VI.a);
    revealPlan.q1 = 'ok';
    await press(button(host, 'Thử lại'));
    expect(host.querySelector('h1')!.textContent).toBe(names.q1);
    expect(host.querySelector('[role=alert]')).toBeNull();
    expect(flipped(host)).toBe(false);
  });

  it('"Tên nước ngoài" loads the next name ahead and shows it at once', async () => {
    setFront('foreign');
    const host = await open();
    expect(reveals).toEqual(['q1', 'q2']);
    await flip(host);
    act(() => button(host, 'Đã nhớ').click());
    expect(host.querySelector('h1')!.textContent).toBe(names.q2);
    expect(host.textContent).not.toContain(names.q1);
    expect(everywhere()).not.toContain(VI.b);
  });

  it('a name that failed to load ahead is asked for again on its card', async () => {
    revealPlan.q2 = 'fail';
    setFront('foreign');
    const host = await open();
    expect(host.querySelector('[role=alert]')).toBeNull();
    revealPlan.q2 = 'ok';
    await flip(host);
    await rate(host);
    expect(host.querySelector('h1')!.textContent).toBe(names.q2);
  });

  it('changes the card on screen and the next ones, and is remembered', async () => {
    const host = await open();
    await pick(host, 'Tên nước ngoài');
    expect(host.querySelector('h1')!.textContent).toBe(names.q1);
    expect(everywhere()).not.toContain(VI.a);
    await pick(host, 'Chỉ ảnh');
    expect(host.querySelector('h1')!.textContent).toBe('Tên tiếng Anh?');
    expect(flipped(host)).toBe(false);
    expect(localStorage.getItem('seafoodeck.flash.front.v1')).toBe('photo');
    await tick(350);
    await flip(host);
    const back = host.querySelector('.cover')!.textContent;
    await pick(host, 'Tên nước ngoài');
    expect(host.querySelector('.cover')!.textContent).toBe(back);
    await rate(host);
    expect(host.querySelector('h1')!.textContent).toBe(names.q2);
  });

  it('works the same in a review, and only flashcards have the choice', async () => {
    setFront('foreign');
    const image: ApiQuestion = {
      id: 'i1',
      type: 'image',
      prompt: 'Nhìn hình, chọn đúng loài',
      options: [{ id: 'o1', label: 'Cua' }],
      image: { url: 'https://img.invalid/i', expiresIn: 120 },
      unavailable: false,
    };
    const host = await open([cards()[0], image], 350, 'review');
    expect(host.querySelector('.flash-fronts')).not.toBeNull();
    await flip(host);
    await rate(host);
    expect(count(host)).toBe('Câu 2 / 2');
    expect(host.querySelector('.flash-fronts')).toBeNull();
    expect(latest.questions[0].result?.skill).toBe('name:en');
  });
});
