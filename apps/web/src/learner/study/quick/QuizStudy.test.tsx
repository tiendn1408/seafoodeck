// "Đố nhanh": photo and name questions in one quick round, asked and answered in several languages.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import type { ApiQuestion, Game, RoundSetup, Score } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { setFeedbackOpen } from '../../feedbackContext';
import { button, mount, unmountAll } from '../../testDom';
import { resetServerClockForTests } from '../serverClock';
import { Study } from '../Study';
import { timeoutKey } from '../sessionTimer';
import { disposeAll } from '../submitQueues';

vi.mock('../../sound/sfx', () => ({
  playSfx: vi.fn(() => true),
  installSoundUnlock: vi.fn(() => () => {}),
  soundSupported: vi.fn(() => false),
}));
vi.mock('../../sound/haptics', () => ({ buzz: vi.fn() }));

type Lang = 'vi' | 'en' | 'ja' | 'scientific';
type Names = Record<Lang, string>;
const DECK: Names[] = [
  { vi: 'Tôm sú', en: 'Black tiger shrimp', ja: 'ウシエビ', scientific: 'Penaeus monodon' },
  {
    vi: 'Cá hồi hồng',
    en: 'Pink salmon',
    ja: 'カラフトマス',
    scientific: 'Oncorhynchus gorbuscha',
  },
  { vi: 'Cá hồi chum', en: 'Chum salmon', ja: 'シロザケ', scientific: 'Oncorhynchus keta' },
  { vi: 'Mực nang', en: 'Cuttlefish', ja: 'コウイカ', scientific: 'Sepia officinalis' },
];
const SETUP: RoundSetup = { ask: 'mix', group: 'fish' };
/** Option ids are `o0`.. in deck order. */
const optionsIn = (lang: Lang) => DECK.map((n, i) => ({ id: 'o' + i, label: n[lang] }));

function asked(id: string, target: number, lang: Exclude<Lang, 'vi'>): ApiQuestion {
  const text = DECK[target][lang];
  return {
    id,
    type: 'name',
    prompt: `“${text}” là loài nào?`,
    options: optionsIn('vi'),
    asked: { text, lang },
    answerLang: 'vi',
    quick: { limitMs: 10000, remainingMs: 10000 },
    setup: SETUP,
    unavailable: false,
  };
}
function photo(id: string, answerLang: Lang): ApiQuestion {
  return {
    id,
    type: 'image',
    prompt: answerLang === 'vi' ? 'Nhìn hình, chọn đúng loài' : 'Nhìn hình, chọn tên tiếng Anh',
    options: optionsIn(answerLang),
    image: { url: `https://example.invalid/${id}.jpg`, expiresIn: 120 },
    answerLang,
    quick: { limitMs: 10000, remainingMs: 10000 },
    setup: SETUP,
    unavailable: false,
  };
}
/** The server's score for an answer to a question about species `target`. */
function grade(q: ApiQuestion, target: number, answer: Record<string, unknown>): Score {
  const skipped = answer.skip === true;
  const correct = answer.optionId === 'o' + target;
  const others = (['vi', 'en', 'ja', 'scientific'] as const).filter((l) => l !== q.answerLang);
  return {
    answered: !skipped,
    skipped,
    correct,
    selfRated: false,
    questionId: q.id,
    targetId: 'item-' + target,
    targetLabel: DECK[target].vi,
    skill: 'match:ja',
    contentVersion: 'rel-1',
    explanation: 'Dấu hiệu nhận biết.',
    ...(answer.timeout ? { timedOut: true } : {}),
    points: correct ? { base: 10, speed: 5 } : { base: 0, speed: 0 },
    ...(skipped
      ? {}
      : {
          correctOption: 'o' + target,
          optionNames: Object.fromEntries(
            DECK.map((n, i) => ['o' + i, Object.fromEntries(others.map((l) => [l, n[l]]))]),
          ),
        }),
  };
}
const gameOf = (questions: ApiQuestion[]): Game => ({
  id: 'g1',
  releaseId: 'rel-1',
  internal: true,
  mode: 'quiz',
  expiresAt: '2026-12-25T10:00:00.000Z',
  questions,
});

let targets: Record<string, number>;
let posts: { qid: string; answer: Record<string, unknown> }[];
let keys: string[];
/** What happens to the next answers instead of being graded. */
let trouble: ('lost' | 'refused')[];
/** Server time left in a refused timeout and in `shown` answers. */
let left: number;
let shown: string[];
let replays: RoundSetup[];
let initial: Game;
function Host() {
  const [g, setG] = useState(initial);
  return (
    <Study
      game={g}
      userKind="trial"
      onChange={setG}
      onRetry={() => {}}
      onReplay={(setup) => void replays.push(setup)}
      pending={false}
    />
  );
}
const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
async function open(...questions: ApiQuestion[]) {
  initial = gameOf(questions);
  const host = mount(<Host />);
  await tick();
  return host;
}
const tap = async (el: HTMLElement) => {
  act(() => el.click());
  await tick();
};
const sheet = (host: HTMLElement) => host.querySelector<HTMLElement>('.quick-sheet')!;
const seconds = (host: HTMLElement) => host.querySelector('.study-timer-text')!.textContent;
const labels = (host: HTMLElement) => [
  ...host.querySelectorAll<HTMLElement>('.quick-option .study-option-label > span'),
];

beforeEach(() => {
  targets = { q1: 0, q2: 1, q3: 2 };
  posts = [];
  keys = [];
  trouble = [];
  left = 10000;
  shown = [];
  replays = [];
  localStorage.clear();
  resetServerClockForTests();
  vi.useFakeTimers();
  vi.stubGlobal('scrollTo', () => {});
  vi.stubGlobal('scrollBy', () => {});
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const reply = (body: unknown, status = 200) =>
    Promise.resolve(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const path = String(url).replace('/api/v1', '');
      if (path === '/catalog/overview')
        return reply({
          releaseId: 'rel-1',
          items: DECK.map((n, i) => ({
            revisionId: 'r' + i,
            vi: n.vi,
            taxonomicGroup: (['crustacean', 'fish', 'fish', 'mollusc'] as const)[i],
          })),
        });
      const [, qid, what] = /questions\/(\w+)\/(\w+)$/.exec(path) ?? [];
      if (what === 'shown') {
        shown.push(qid);
        return reply({ budgetMs: 10000, usedMs: 10000 - left, remainingMs: left });
      }
      if (what !== 'attempts') return reply({ message: 'none' }, 404);
      const { answer, key } = JSON.parse(String(init?.body));
      posts.push({ qid, answer });
      keys.push(key);
      const how = trouble.shift();
      if (how === 'lost') return Promise.reject(new TypeError('Failed to fetch'));
      if (how === 'refused')
        return reply({ message: 'Đồng hồ vẫn còn giờ.', remainingMs: left }, 409);
      return reply(
        grade(
          initial.questions.find((q) => q.id === qid)!,
          targets[qid],
          answer,
        ),
      );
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

describe('a name question', () => {
  it.each([
    ['en', 'en', 'Tiếng Anh'],
    ['ja', 'ja', 'Tiếng Nhật'],
    ['scientific', 'la', 'Tên khoa học'],
  ] as const)('%s: one heading with language, name and question', async (kind, lang, label) => {
    const host = await open(asked('q1', 0, kind), asked('q2', 1, 'ja'));
    const headings = host.querySelectorAll('h1');
    expect(headings).toHaveLength(1);
    const name = headings[0].querySelector('[lang]')!;
    expect(name.textContent).toBe(DECK[0][kind]);
    expect(name.getAttribute('lang')).toBe(lang);
    expect(headings[0].textContent).toBe(`${label} ${DECK[0][kind]} Đây là loài nào?`);
    // Said once: the prompt, which repeats the name, is nowhere else.
    expect(host.innerHTML.split(DECK[0][kind])).toHaveLength(2);
    expect(host.querySelector('.quick-voice, .quick-photo, img')).toBeNull();
  });
  it('is on the clock as soon as it is on screen, and only the one on screen', async () => {
    const host = await open(asked('q1', 0, 'ja'), asked('q2', 1, 'en'));
    expect(shown).toEqual(['q1']);
    await tick(3000);
    expect(seconds(host)).toBe('7 giây');
    await tap(button(host, 'Tôm sú'));
    await tick(1199);
    expect(shown).toEqual(['q1']);
    await tick(1);
    expect(shown).toEqual(['q1', 'q2']);
  });
  it('a photo before it still waits to load, and does not start it', async () => {
    const host = await open(photo('q1', 'vi'), asked('q2', 1, 'en'));
    await tick(5000);
    expect(shown).toEqual([]);
    act(() => void host.querySelector('img')!.dispatchEvent(new Event('load')));
    await tick();
    expect(shown).toEqual(['q1']);
  });
  it('times out by itself', async () => {
    const host = await open(asked('q1', 0, 'ja'), asked('q2', 1, 'en'));
    await tick(10_250);
    expect(posts).toEqual([{ qid: 'q1', answer: { timeout: true } }]);
    expect(sheet(host).textContent).toContain('Hết giờ');
    expect(sheet(host).textContent).toContain('Đáp án: Tôm sú');
  });
  it('a refused timeout gives the time back, and the next one is sent', async () => {
    trouble = ['refused'];
    const host = await open(asked('q1', 0, 'ja'), asked('q2', 1, 'en'));
    left = 5000;
    await tick(10_000);
    expect(posts).toHaveLength(1);
    expect(seconds(host)).toBe('5 giây');
    expect(button(host, 'Tôm sú').disabled).toBe(false);
    await tick(5000);
    expect(posts).toEqual(Array(2).fill({ qid: 'q1', answer: { timeout: true } }));
    expect(sheet(host).textContent).toContain('Hết giờ');
  });
  it('a lost answer is sent again as it was, with no timeout on top', async () => {
    trouble = ['lost', 'lost'];
    const host = await open(asked('q1', 0, 'ja'), asked('q2', 1, 'en'));
    await tick(9000);
    await tap(button(host, 'Mực nang'));
    // The question's time runs out while the resends wait.
    await tick(2000);
    expect(posts).toEqual(Array(3).fill({ qid: 'q1', answer: { optionId: 'o3' } }));
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).not.toBe(timeoutKey('g1', 'q1'));
    await tick(20_000);
    expect(posts).toHaveLength(3);
    expect(sheet(host).textContent).toContain('Đáp án: Tôm sú');
  });
  it('a round opened again goes on with the time the server left', async () => {
    left = 4000;
    const first = asked('q1', 0, 'ja');
    first.result = grade(first, 0, { optionId: 'o0' });
    const host = await open(first, {
      ...asked('q2', 1, 'en'),
      quick: { limitMs: 10000, remainingMs: 4000 },
    });
    expect(seconds(host)).toBe('4 giây');
    await tick(4250);
    expect(posts).toEqual([{ qid: 'q2', answer: { timeout: true } }]);
  });
  it('takes the focus when the round moves on to it, so its name is read out', async () => {
    const host = await open(photo('q1', 'vi'), asked('q2', 1, 'en'), asked('q3', 2, 'ja'));
    const focused = () => document.activeElement!;
    await tap(button(host, 'Tôm sú'));
    await tick(1200);
    expect(focused().tagName).toBe('H1');
    expect(focused().textContent).toContain('Pink salmon');
    expect(focused().closest('section')!.getAttribute('aria-label')).toBe('Câu 2 / 3');
    expect(host.querySelectorAll('[data-focus-target]')).toHaveLength(1);
    await tick(300);
    await tap(button(host, 'Cá hồi hồng'));
    await tick(1200);
    expect(focused().tagName).toBe('H1');
    expect(focused().textContent).toContain('シロザケ');
  });
  it('untimed: no clock and no report', async () => {
    const q = asked('q1', 0, 'ja');
    q.quick = { limitMs: null, remainingMs: null };
    const host = await open(q);
    await tick(30_000);
    expect(shown).toEqual([]);
    expect(posts).toEqual([]);
    expect(host.querySelector('.study-timer')).toBeNull();
  });
  it('shows the names in the other languages, scientific too, only after the answer', async () => {
    const host = await open(asked('q1', 0, 'ja'), asked('q2', 1, 'en'));
    for (const hidden of ['Black tiger shrimp', 'Penaeus monodon', 'Sepia officinalis'])
      expect(host.innerHTML).not.toContain(hidden);
    expect(labels(host).every((x) => !x.hasAttribute('lang'))).toBe(true);
    await tap(button(host, 'Mực nang'));
    expect(posts).toEqual([{ qid: 'q1', answer: { optionId: 'o3' } }]);
    const names = button(host, 'Tôm sú').querySelector('.quick-names')!;
    expect(names.textContent).toBe('Black tiger shrimp · ウシエビ · Penaeus monodon');
    expect(names.querySelector('[lang="la"]')!.textContent).toBe('Penaeus monodon');
    expect(sheet(host).textContent).toContain('Đáp án: Tôm sú');
  });
  it('without its name (never sent so) still shows the prompt', async () => {
    const q = asked('q1', 0, 'ja');
    delete q.asked;
    const host = await open(q);
    expect(host.querySelector('h1')!.textContent).toBe(q.prompt);
    expect(host.querySelector('.quick-voice')).toBeNull();
  });
});

describe('a photo question answered in another language', () => {
  it.each([
    ['en', 'en'],
    ['ja', 'ja'],
    ['scientific', 'la'],
  ] as const)('%s: the options carry lang="%s"', async (kind, lang) => {
    const host = await open(photo('q1', kind), asked('q2', 1, 'en'));
    expect(labels(host).map((x) => x.getAttribute('lang'))).toEqual(Array(4).fill(lang));
    expect(host.innerHTML).not.toContain('Tôm sú');
  });
  it('the sheet gives the right option in its language, and the species in Vietnamese', async () => {
    const host = await open(photo('q1', 'en'), asked('q2', 1, 'en'));
    await tap(button(host, 'Cuttlefish'));
    expect(sheet(host).textContent).toContain('Đáp án: Black tiger shrimp');
    expect(sheet(host).querySelector('[lang="en"]')!.textContent).toBe('Black tiger shrimp');
    expect(sheet(host).textContent).toContain('Tôm sú');
  });
});

describe('the round', () => {
  const answered = (q: ApiQuestion, answer: Record<string, unknown>) => ({
    ...q,
    result: grade(q, targets[q.id], answer),
  });

  it('is titled "Đố nhanh"; other quick rounds stay without a title', async () => {
    const host = await open(asked('q1', 0, 'ja'));
    expect(host.querySelector('.quick-title')!.textContent).toBe('Đố nhanh');
    unmountAll();
    initial = { ...gameOf([photo('q1', 'vi')]), mode: 'image' };
    const old = mount(<Host />);
    await tick();
    expect(old.querySelector('.quick-title')).toBeNull();
  });
  it('the rope takes the group colour of the species, whatever the answer language', async () => {
    const host = await open(
      answered(photo('q1', 'en'), { optionId: 'o0' }),
      answered(asked('q2', 1, 'ja'), { optionId: 'o1' }),
      asked('q3', 2, 'en'),
    );
    const fills = [...host.querySelectorAll<HTMLElement>('.float.caught')].map((x) =>
      x.style.getPropertyValue('--float-fill'),
    );
    expect(fills).toEqual(['var(--group-crustacean)', 'var(--group-fish)']);
  });
  it('the retry phase asks a name again, without clock or report', async () => {
    const host = await open(
      answered(asked('q1', 0, 'ja'), { optionId: 'o3' }),
      asked('q2', 1, 'en'),
    );
    shown = [];
    await tap(button(host, 'Cá hồi hồng'));
    await tick(1200);
    await tick(300);
    expect(host.querySelector('h2')!.textContent).toBe('Làm lại câu sai');
    expect(host.querySelector('h1 [lang="ja"]')!.textContent).toBe('ウシエビ');
    expect(document.activeElement).toBe(host.querySelector('h1'));
    expect(host.querySelector('.quick-names')).toBeNull();
    await tick(20_000);
    expect(shown).toEqual([]);
    expect(posts).toHaveLength(1);
  });
  it('the retry phase names the species in Vietnamese after a photo to English miss', async () => {
    const host = await open(answered(photo('q1', 'en'), { optionId: 'o3' }), asked('q2', 1, 'en'));
    await tap(button(host, 'Cá hồi hồng'));
    await tick(1200);
    await tick(300);
    expect(host.innerHTML).not.toContain('Tôm sú');
    await tap(button(host, 'Cuttlefish'));
    expect(sheet(host).textContent).toContain('Tôm sú');
  });
  it('the summary names every species in Vietnamese and gives the answer in its language', async () => {
    const host = await open(
      answered(photo('q1', 'en'), { optionId: 'o0' }),
      answered(photo('q2', 'scientific'), { skip: true }),
      answered(asked('q3', 2, 'ja'), { optionId: 'o0' }),
    );
    expect([...host.querySelectorAll('.haul-names strong')].map((x) => x.textContent)).toEqual([
      'Tôm sú',
      'Cá hồi hồng',
      'Cá hồi chum',
    ]);
    const heads = [...host.querySelectorAll('.quick-review summary strong')];
    expect(heads.map((x) => x.textContent)).toEqual(['Cá hồi chum', 'Cá hồi hồng', 'Tôm sú']);
    expect(heads.every((x) => !x.hasAttribute('lang'))).toBe(true);
    const bodies = [...host.querySelectorAll('.quick-review-body')];
    // Skipped: only the Vietnamese name is known, so it is not marked as Latin.
    expect(bodies[1].querySelector('[lang]')).toBeNull();
    expect(bodies[1].textContent).toContain('Loài: Cá hồi hồng');
    expect(bodies[1].textContent).not.toContain('Đáp án');
    // A name question says which name was asked.
    expect(bodies[0].textContent).toContain('Tên đã hỏi: シロザケ');
    expect(bodies[0].querySelector('p:first-child [lang="ja"]')!.textContent).toBe('シロザケ');
    expect(bodies[0].textContent).toContain('Đáp án: Cá hồi chum');
    expect(bodies[2].textContent).not.toContain('Tên đã hỏi');
    expect(bodies[2].querySelector('strong [lang="en"]')!.textContent).toBe('Black tiger shrimp');
    expect(bodies[2].textContent).toContain('Tôm sú · ウシエビ · Penaeus monodon');
  });
  it('"Chơi lại" hands back the round\'s own setup', async () => {
    const host = await open(answered(asked('q1', 0, 'ja'), { optionId: 'o0' }));
    await tap(button(host, 'Chơi lại'));
    expect(replays).toEqual([SETUP]);
  });
});
