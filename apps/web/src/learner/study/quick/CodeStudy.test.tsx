// "Đoán mã HS": the HS code of a species in one product form, as a quick round and in a review.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import type { ApiQuestion, Game, RoundSetup, Score } from '../../../pilot/api';
import { stopAudio } from '../../../pilot/Media';
import { getFeedbackContext, setFeedbackOpen } from '../../feedbackContext';
import { button, mount, unmountAll } from '../../testDom';
import { resetServerClockForTests } from '../serverClock';
import { Study } from '../Study';
import { disposeAll } from '../submitQueues';

vi.mock('../../sound/sfx', () => ({
  playSfx: vi.fn(() => true),
  installSoundUnlock: vi.fn(() => () => {}),
  soundSupported: vi.fn(() => false),
}));
vi.mock('../../sound/haptics', () => ({ buzz: vi.fn() }));

const NOTICE = 'Mã để học, không dùng khai báo.';
const DRAFT = 'Nháp, chưa duyệt';
type Goods = NonNullable<ApiQuestion['goods']>;
const TUNA: Goods = {
  vi: 'Cá ngừ vây vàng',
  scientific: 'Thunnus albacares',
  form: 'Phi lê đông lạnh',
  reviewed: true,
};
const COD: Goods = {
  vi: 'Cá tuyết',
  scientific: 'Gadus morhua',
  form: 'Nguyên con đông lạnh',
  reviewed: true,
};
const CODES = ['0304.71', '0304.87', '0303.42', '0303.63'];
const USES = [
  'Cá tuyết · Phi lê đông lạnh',
  'Cá ngừ vây vàng · Phi lê đông lạnh',
  'Cá ngừ vây vàng · Nguyên con đông lạnh (nháp)',
  'Cá tuyết · Nguyên con đông lạnh',
];
const SOURCE = 'HS 2022 (WCO), 0304.87: Tunas';
const PHOTO = 'Ảnh An · CC BY\nhttps://example.org/tuna';
/** Which of `CODES` is right, by question. */
const RIGHT: Record<string, number> = { q1: 1, q2: 3, q3: 2 };
const TUNA_WHOLE = { ...TUNA, form: 'Nguyên con đông lạnh' };

/** A question view as the API sends it (Task 2 report). */
function code(id: string, goods: Goods, extra: Partial<ApiQuestion> = {}): ApiQuestion {
  return {
    id,
    type: 'code',
    prompt: `${goods.vi} · ${goods.form}`,
    options: CODES.map((label, i) => ({ id: 'o' + i, label })),
    quick: { limitMs: null, remainingMs: null },
    goods,
    unavailable: false,
    ...extra,
  };
}
const image = (id: string) => ({
  image: { url: `https://example.invalid/${id}.jpg`, expiresIn: 60 },
});
function grade(q: ApiQuestion, answer: Record<string, unknown>): Score {
  const skipped = answer.skip === true;
  const at = RIGHT[q.id];
  const correct = answer.optionId === 'o' + at;
  return {
    answered: !skipped,
    skipped,
    correct,
    selfRated: false,
    questionId: q.id,
    targetId: `item-${q.goods!.vi}/hs/${CODES[at]}`,
    targetLabel: skipped ? q.prompt : `${q.goods!.vi} · ${CODES[at]}`,
    skill: 'hs',
    contentVersion: 'rel-1',
    explanation: skipped
      ? 'Câu bỏ qua không tính đúng/sai hoặc tạo lịch ôn.'
      : 'Cùng loài này: dạng khác là 0302.32.',
    ...(q.quick ? { points: { base: correct ? 10 : 0, speed: 0 } } : {}),
    ...(skipped
      ? {}
      : {
          correctOption: 'o' + at,
          source: SOURCE,
          optionUses: Object.fromEntries(USES.map((use, i) => ['o' + i, use])),
          ...(q.image ? { photoSource: PHOTO } : {}),
        }),
  };
}
const answered = (q: ApiQuestion, answer: Record<string, unknown>) => ({
  ...q,
  result: grade(q, answer),
});

let initial: Game;
let posts: { qid: string; answer: Record<string, unknown>; key: string }[];
let calls: string[];
let lost: number;
/** What `GET /learning/sessions/g1` answers. */
let fresh: Game | null;
let replays: RoundSetup[];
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
async function open(questions: ApiQuestion[], mode = 'hsform') {
  initial = {
    id: 'g1',
    releaseId: 'rel-1',
    internal: true,
    mode,
    expiresAt: '2026-12-27T10:00:00.000Z',
    questions,
  };
  const host = mount(<Host />);
  await tick();
  return host;
}
const tap = async (el: HTMLElement) => {
  act(() => el.click());
  await tick();
};
const sheet = (host: HTMLElement) => host.querySelector<HTMLElement>('.quick-sheet')!;
const heading = (host: HTMLElement) => host.querySelector('h1')!;
const uses = (host: HTMLElement) =>
  [...host.querySelectorAll('.pilot-option .quick-names')].map((x) => x.textContent);

beforeEach(() => {
  posts = [];
  calls = [];
  lost = 0;
  fresh = null;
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
      calls.push(path);
      if (path === '/catalog/overview')
        return reply({
          releaseId: 'rel-1',
          items: [
            { revisionId: 'r-tuna', vi: TUNA.vi, taxonomicGroup: 'fish' },
            { revisionId: 'r-cod', vi: COD.vi, taxonomicGroup: 'other' },
          ],
        });
      if (path === '/learning/sessions/g1' && fresh) return reply(fresh);
      const qid = /questions\/(\w+)\/attempts$/.exec(path)?.[1];
      if (!qid) return reply({ message: 'none' }, 404);
      const { answer, key } = JSON.parse(String(init?.body));
      posts.push({ qid, answer, key });
      if (lost-- > 0) return Promise.reject(new TypeError('Failed to fetch'));
      return reply(
        grade(
          initial.questions.find((q) => q.id === qid)!,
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

describe('the question', () => {
  it('names the species, asks about the form, and gives nothing away', async () => {
    const host = await open([code('q1', TUNA), code('q2', COD)]);
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(heading(host).textContent).toBe('Phi lê đông lạnh vào mã nào?');
    const species = document.getElementById(heading(host).getAttribute('aria-describedby')!)!;
    expect(species.textContent).toBe('Cá ngừ vây vàng · Thunnus albacares');
    expect(species.querySelector('i[lang="la"]')!.textContent).toBe('Thunnus albacares');
    // The photo comes first, then the species, then the heading.
    expect(species.compareDocumentPosition(heading(host))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(host.querySelector('.quick-photo, .quick-voice, img')).toBeNull();
    expect(host.textContent).not.toContain(DRAFT);
    expect(host.textContent).not.toContain(NOTICE);
    expect(uses(host)).toEqual([]);
    expect(getFeedbackContext().targetLabel).toBe('Cá ngừ vây vàng · Phi lê đông lạnh');
  });
  it('says when the codes are a draft', async () => {
    const host = await open([code('q1', { ...TUNA, reviewed: false })]);
    expect(host.textContent).toContain(DRAFT);
    const described = heading(host).getAttribute('aria-describedby')!.split(' ');
    expect(described.map((id) => document.getElementById(id)!.textContent)).toEqual([
      'Cá ngừ vây vàng · Thunnus albacares',
      DRAFT,
    ]);
  });
  it('without its goods is no listening question', async () => {
    const host = await open([code('q1', TUNA, { goods: undefined })]);
    expect(host.querySelector('.quick-voice, .pilot-audio')).toBeNull();
    expect(heading(host).textContent).toBe('Cá ngừ vây vàng · Phi lê đông lạnh');
    expect(button(host, '0304.87').disabled).toBe(false);
  });
  it('has its title and no clock, not even the switch', async () => {
    const host = await open([code('q1', TUNA)]);
    expect(host.querySelector('.quick-title')!.textContent).toBe('Đoán mã HS');
    expect(host.querySelector('.study-timer, .study-timer-toggle, .study-timer-note')).toBeNull();
    await tick(60_000);
    expect(posts).toEqual([]);
    expect(calls.some((c) => c.endsWith('/shown'))).toBe(false);
  });
  it('takes the focus when the round moves on to it', async () => {
    const host = await open([code('q1', TUNA), code('q2', COD)]);
    await tap(button(host, '0304.87'));
    await tap(button(host, 'Tiếp'));
    expect(document.activeElement).toBe(heading(host));
    expect(heading(host).textContent).toBe('Nguyên con đông lạnh vào mã nào?');
    expect(host.querySelectorAll('[data-focus-target]')).toHaveLength(1);
  });
});

describe('the answer', () => {
  it.each([
    ['right', '0304.87', 'Chính xác!'],
    ['wrong', '0304.71', 'Đáp án: 0304.87'],
  ])('%s: explains and waits for "Tiếp"', async (_, pick, head) => {
    const host = await open([code('q1', TUNA), code('q2', COD)]);
    await tap(button(host, pick));
    const text = sheet(host).textContent!;
    expect(text).toContain(head);
    expect(text).toContain('Đáp án: 0304.87');
    expect(text).toContain('Cùng loài này: dạng khác là 0302.32.');
    expect(text).toContain(NOTICE);
    expect(uses(host)).toEqual(USES);
    await tick(60_000);
    expect(heading(host).textContent).toContain('Phi lê');
    expect(document.activeElement).toBe(button(host, 'Tiếp'));
    await tap(button(host, 'Tiếp'));
    expect(heading(host).textContent).toContain('Nguyên con');
  });
  it('a skip moves on by itself and tells no code', async () => {
    const host = await open([code('q1', TUNA), code('q2', COD)]);
    await tap(button(host, 'Bỏ qua'));
    expect(sheet(host).textContent).toBe('Đã bỏ qua');
    expect(uses(host)).toEqual([]);
    expect(host.querySelector('.is-right')).toBeNull();
    await tick(1200);
    expect(heading(host).textContent).toContain('Nguyên con');
  });
  it('one the network lost is sent again as it was', async () => {
    lost = 2;
    const host = await open([code('q1', TUNA), code('q2', COD)]);
    await tap(button(host, '0304.87'));
    await tick(2100);
    expect(posts.map((p) => p.answer)).toEqual(Array(3).fill({ optionId: 'o1' }));
    expect(new Set(posts.map((p) => p.key)).size).toBe(1);
    expect(sheet(host).textContent).toContain('Chính xác!');
  });
});

describe('the photo', () => {
  it('stands above the species; its credit comes with the answer', async () => {
    const host = await open([code('q1', TUNA, image('q1')), code('q2', COD)]);
    const photo = host.querySelector('.quick-photo')!;
    expect(photo.querySelector('img')!.alt).toBe('Cá ngừ vây vàng');
    expect(photo.compareDocumentPosition(host.querySelector('.quick-goods')!)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(photo.querySelector('figcaption')).toBeNull();
    await tap(button(host, '0304.87'));
    expect(photo.querySelector('figcaption')!.textContent).toContain('Ảnh An · CC BY');
    expect(photo.textContent).not.toContain('HS 2022');
  });
  it('withdrawn during the question: still answerable, no credit, and the layout stays', async () => {
    const host = await open([code('q1', TUNA, image('q1')), code('q2', COD)]);
    fresh = { ...initial, questions: [code('q1', TUNA), code('q2', COD)] };
    act(() => void host.querySelector('.quick-photo img')!.dispatchEvent(new Event('error')));
    await tick();
    expect(host.querySelector('.quick-photo img')).toBeNull();
    // The options must not move under a finger.
    expect(host.querySelector('.quick-photo')).not.toBeNull();
    await tap(button(host, '0304.87'));
    expect(sheet(host).textContent).toContain('Chính xác!');
    expect(host.querySelector('figcaption')).toBeNull();
  });
  it('that cannot be loaded at all does not block the question', async () => {
    const host = await open([code('q1', TUNA, image('q1')), code('q2', COD)]);
    act(() => void host.querySelector('.quick-photo img')!.dispatchEvent(new Event('error')));
    await tick();
    await tap(button(host, '0304.87'));
    expect(posts).toHaveLength(1);
    expect(sheet(host).textContent).toContain('Chính xác!');
  });
});

describe('the end of the round', () => {
  it('asks a miss again, and waits after a right retry too', async () => {
    const host = await open([
      answered(code('q1', TUNA, image('q1')), { optionId: 'o0' }),
      code('q2', COD),
    ]);
    await tap(button(host, '0303.63'));
    await tap(button(host, 'Tiếp'));
    await tick(300);
    expect(host.querySelector('h2')!.textContent).toBe('Làm lại câu sai');
    expect(document.activeElement).toBe(heading(host));
    expect(uses(host)).toEqual([]);
    expect(host.querySelector('figcaption')).toBeNull();
    await tap(button(host, '0304.87'));
    expect([...uses(host)].sort()).toEqual([...USES].sort());
    expect(sheet(host).textContent).toContain(NOTICE);
    await tick(60_000);
    expect(host.querySelector('h2')!.textContent).toBe('Làm lại câu sai');
    await tap(button(host, 'Tiếp'));
    expect(host.querySelector('#haul-title')).not.toBeNull();
    expect(posts).toHaveLength(1);
  });
  it('a reload goes on with the next open question', async () => {
    const host = await open([answered(code('q1', TUNA), { optionId: 'o1' }), code('q2', COD)]);
    expect(host.querySelector('.study-count')!.textContent).toBe('Câu 2 / 2');
    const caught = host.querySelector<HTMLElement>('.float.caught')!;
    expect(caught.style.getPropertyValue('--float-fill')).toBe('var(--group-fish)');
  });
  it('lists every code with its species, and both sources of each question', async () => {
    const host = await open([
      answered(code('q1', { ...TUNA, reviewed: false }, image('q1')), { optionId: 'o1' }),
      answered(code('q3', TUNA_WHOLE), { optionId: 'o0' }),
      answered(code('q2', COD, image('q2')), { skip: true }),
    ]);
    expect(host.querySelector('#haul-title')!.textContent).toBe('1 / 3 mục vào lưới');
    expect(host.querySelector('.haul-lede')!.textContent).not.toContain('loài');
    const rows = [...host.querySelectorAll<HTMLElement>('.haul-row')];
    expect(rows.map((r) => r.querySelector('strong')!.textContent)).toEqual([
      'Cá ngừ vây vàng · 0304.87',
      'Cá ngừ vây vàng · 0303.42',
      'Cá tuyết · Nguyên con đông lạnh',
    ]);
    expect(rows.every((r) => r.textContent!.includes('HS theo dạng hàng'))).toBe(true);
    expect(rows.map((r) => r.textContent!.includes(DRAFT))).toEqual([true, false, false]);
    expect(rows[0].style.getPropertyValue('--tone')).toBe('var(--group-fish)');

    const review = [...host.querySelectorAll('.quick-review li')];
    expect(review.map((r) => r.querySelector('summary strong')!.textContent)).toEqual([
      'Cá ngừ vây vàng · 0303.42',
      'Cá tuyết · Nguyên con đông lạnh',
      'Cá ngừ vây vàng · 0304.87',
    ]);
    const [missed, skipped, right] = review.map(
      (r) => r.querySelector('.quick-review-body')!.textContent!,
    );
    expect(missed).toContain('Đã hỏi: Cá ngừ vây vàng · Nguyên con đông lạnh');
    expect(missed).toContain('Đáp án: 0303.42');
    expect(missed).toContain(NOTICE);
    expect(missed).toContain(SOURCE);
    expect(missed).not.toContain('Ảnh An');
    expect(missed).not.toContain(DRAFT);
    expect(right).toContain(SOURCE);
    expect(right).toContain('Ảnh An · CC BY');
    expect(right).toContain(DRAFT);
    // A skip has no answer to show, and no code.
    expect(skipped).not.toContain('Đáp án');
    expect(review[1].textContent).not.toMatch(/\d{4}\.\d{2}/);
  });
  it('a skip without its goods shows no answer either', async () => {
    const q = answered(code('q1', TUNA), { skip: true });
    const host = await open([{ ...q, goods: undefined }]);
    const row = host.querySelector('.quick-review li')!;
    expect(row.querySelector('summary strong')!.textContent).toBe(
      'Cá ngừ vây vàng · Phi lê đông lạnh',
    );
    expect(row.textContent).not.toContain('Đáp án');
  });
  it('credits no photo the question no longer has', async () => {
    const q = answered(code('q1', TUNA, image('q1')), { optionId: 'o1' });
    delete q.image;
    const host = await open([q]);
    const body = host.querySelector('.quick-review-body')!.textContent!;
    expect(body).toContain(SOURCE);
    expect(body).not.toContain('Ảnh An');
  });
  it('"Chơi lại" keeps the group', async () => {
    const q = code('q1', TUNA, { setup: { group: 'fish' } });
    const host = await open([answered(q, { optionId: 'o1' })]);
    await tap(button(host, 'Chơi lại'));
    expect(replays).toEqual([{ group: 'fish' }]);
  });
});

describe('in a review', () => {
  const plain = (id: string, goods: Goods, extra: Partial<ApiQuestion> = {}) => {
    const q = code(id, goods, extra);
    delete q.quick;
    return q;
  };
  it('has the same content, is submitted, then explained', async () => {
    const host = await open(
      [plain('q1', { ...TUNA, reviewed: false }, image('q1')), plain('q2', COD)],
      'review',
    );
    expect(host.querySelector('.study-mode')!.textContent).toContain('Đoán mã HS');
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(heading(host).textContent).toBe('Phi lê đông lạnh vào mã nào?');
    expect(host.textContent).toContain('Cá ngừ vây vàng · Thunnus albacares');
    expect(host.textContent).toContain(DRAFT);
    expect(host.querySelector('.quick-photo img')).not.toBeNull();
    expect(host.textContent).not.toContain(NOTICE);
    expect(uses(host)).toEqual([]);
    // The profile of the species lists its codes.
    expect(calls.some((c) => c.startsWith('/catalog/items'))).toBe(false);
    expect(getFeedbackContext().targetLabel).toBe('Cá ngừ vây vàng · Phi lê đông lạnh');

    await tap(button(host, '0304.71'));
    await tap(button(host, 'Nộp câu trả lời'));
    expect(posts.map((p) => p.answer)).toEqual([{ optionId: 'o0' }]);
    const feedback = host.querySelector('.study-feedback')!.textContent!;
    expect(feedback).toContain('Cùng loài này: dạng khác là 0302.32.');
    expect(feedback).toContain('Đáp án: 0304.87');
    expect(feedback).toContain(NOTICE);
    expect(feedback).toContain(SOURCE);
    expect(uses(host)).toEqual(USES);
    expect(host.querySelector('.quick-photo figcaption')!.textContent).toContain('Ảnh An');

    await tap(button(host, 'Tiếp tục'));
    expect(document.activeElement).toBe(heading(host));
    expect(host.querySelector('.quick-photo')).toBeNull();
    expect(host.textContent).not.toContain(DRAFT);
  });
  it('can be skipped, which tells no code', async () => {
    const host = await open([plain('q1', TUNA), plain('q2', COD)], 'review');
    await tap(button(host, 'Bỏ qua câu'));
    expect(posts.map((p) => p.answer)).toEqual([{ skip: true }]);
    expect(host.querySelector('.study-feedback')!.textContent).not.toMatch(/\d{4}\.\d{2}/);
    expect(host.textContent).not.toContain(NOTICE);
  });
  it('a photo that fails does not block it', async () => {
    const host = await open([plain('q1', TUNA, image('q1'))], 'review');
    act(() => void host.querySelector('.quick-photo img')!.dispatchEvent(new Event('error')));
    await tick();
    await tap(button(host, '0304.87'));
    await tap(button(host, 'Nộp câu trả lời'));
    expect(host.querySelector('.study-feedback')!.textContent).toContain('Chính xác');
  });
});
