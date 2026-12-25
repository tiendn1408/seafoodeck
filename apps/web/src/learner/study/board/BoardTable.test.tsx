// The end of a match round, and the figures of a review with boards.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import type { ApiQuestion, Game, MatchKind, RoundSetup, Score } from '../../../pilot/api';
import { button, click, mount, unmountAll } from '../../testDom';
import { Study } from '../Study';
import { disposeAll } from '../submitQueues';

const VI: Record<string, string> = {
  a: 'Tôm sú',
  b: 'Mực ống',
  c: 'Bạch tuộc',
  d: 'Cá hồi',
  e: 'Cầu gai',
};
const FIVE = ['a', 'b', 'c', 'd', 'e'];
const AT = '2026-12-25T08:00:00.000Z';
const name = (kind: MatchKind, id: string) => `${kind} ${id}`;

/** A closed board; the listed species were missed once before they were found. */
function board(kind: MatchKind, lefts: string[], missed: string[] = [], student = true) {
  const id = 'q-' + kind;
  const result: Score = {
    answered: true,
    skipped: false,
    correct: !missed.length,
    selfRated: false,
    questionId: id,
    targetId: 'matching',
    skill: 'match:' + kind,
    contentVersion: 'rel-1',
    explanation: '',
    at: AT,
    items: lefts.map((x) => ({ targetId: 't-' + x, label: VI[x], correct: !missed.includes(x) })),
    ...(student
      ? {
          progress: lefts.map((x) => ({
            targetId: 't-' + x,
            skill: 'match:' + kind,
            stage: 0,
            dueAt: new Date(Date.parse(AT) + 86_400_000).toISOString(),
            level: 1 as const,
          })),
        }
      : {}),
  };
  return {
    id,
    type: 'match',
    prompt: 'Ghép tên',
    left: lefts.map((x) => ({ id: x, label: VI[x] })),
    right: [...lefts, 'z'].map((x) => ({ id: `${id}-${x}`, label: name(kind, x) })),
    unavailable: false,
    board: {
      kind,
      solved: Object.fromEntries(lefts.map((x) => [x, `${id}-${x}`])),
      picks: [
        ...missed.map((left) => ({ left, correct: false })),
        ...lefts.map((left) => ({ left, correct: true })),
      ],
    },
    result,
  } satisfies ApiQuestion;
}
const single = (id: string, type: 'flashcard' | 'image', target: string, correct: boolean) =>
  ({
    id,
    type,
    prompt: 'Tên tiếng Anh',
    ...(type === 'flashcard' ? { front: VI[target] } : {}),
    unavailable: false,
    result: {
      answered: true,
      skipped: false,
      correct,
      selfRated: type === 'flashcard',
      questionId: id,
      targetId: 't-' + target,
      targetLabel: VI[target],
      skill: type === 'flashcard' ? 'name:en' : 'image',
      contentVersion: 'rel-1',
      explanation: '',
    },
  }) satisfies ApiQuestion;
const game = (questions: ApiQuestion[], mode = 'match'): Game => ({
  id: 'g1',
  releaseId: 'rel-1',
  internal: false,
  mode,
  expiresAt: AT,
  questions,
});
/** 13 of 15 pairs: squid missed in English, urchin in the scientific leg. */
const thirteen = (student = true) =>
  game([
    board('en', FIVE, ['b'], student),
    board('ja', FIVE, [], student),
    board('scientific', FIVE, ['e'], student),
  ]);

let wide: boolean;
let calls: string[];
let replays: RoundSetup[];
let retries: number;
beforeEach(() => {
  wide = false;
  calls = [];
  replays = [];
  retries = 0;
  vi.stubGlobal('scrollTo', vi.fn());
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query === '(min-width: 900px)',
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      calls.push(String(url).replace('/api/v1', ''));
      return new Response(JSON.stringify({ message: 'none' }), { status: 404 });
    }),
  );
});
afterEach(() => {
  unmountAll();
  disposeAll();
  vi.unstubAllGlobals();
});
async function open(g: Game, userKind: 'student' | 'trial' = 'student') {
  const host = mount(
    <Study
      game={g}
      userKind={userKind}
      userId={userKind === 'student' ? 'u1' : undefined}
      onChange={() => {}}
      onRetry={() => void retries++}
      onReplay={(setup) => void replays.push(setup)}
      pending={false}
    />,
  );
  await act(async () => void (await new Promise((r) => setTimeout(r, 5))));
  return host;
}
const has = (host: HTMLElement, text: string) =>
  [...host.querySelectorAll('button')].some((b) => b.textContent!.includes(text));
const figures = (host: HTMLElement) =>
  Object.fromEntries(
    [...host.querySelectorAll('.haul-figures > div')].map((d) => [
      d.querySelector('dt')!.textContent,
      d.querySelector('dd')!.textContent,
    ]),
  );

describe('the four-name table', () => {
  it('is a real table on wide screens, marked by the first picks', async () => {
    wide = true;
    const host = await open(thirteen());
    const table = host.querySelector('table')!;
    expect([...table.querySelectorAll('thead th')].map((x) => x.textContent)).toEqual([
      'Tên Việt',
      'Tiếng Anh',
      'Tiếng Nhật',
      'Tên khoa học',
    ]);
    const rows = [...table.querySelectorAll('tbody tr')];
    expect(rows.map((r) => r.querySelector('th[scope="row"] strong')!.textContent)).toEqual(
      FIVE.map((x) => VI[x]),
    );
    const cells = (i: number) => [...rows[i].querySelectorAll('td')].map((x) => x.textContent);
    expect(cells(0)).toEqual([
      'en a, đúng lần đầu',
      'ja a, đúng lần đầu',
      'scientific a, đúng lần đầu',
    ]);
    expect(cells(1)[0]).toBe('en b, chưa đúng lần đầu');
    expect(cells(1)[1]).toBe('ja b, đúng lần đầu');
    expect(cells(4)[2]).toBe('scientific e, chưa đúng lần đầu');
    expect(table.querySelectorAll('[data-missed]')).toHaveLength(2);
    // An icon with every mark, not only a colour; each name in its own language.
    expect(table.querySelectorAll('td svg[aria-hidden="true"]')).toHaveLength(15);
    expect([...rows[0].querySelectorAll('td [lang]')].map((x) => x.getAttribute('lang'))).toEqual([
      'en',
      'ja',
      'la',
    ]);
    expect(host.querySelector('.haul-list')).toBeNull();
  });

  it('is one block per species below 900 px, each name with its language', async () => {
    const host = await open(thirteen());
    expect(host.querySelector('table')).toBeNull();
    const blocks = [...host.querySelectorAll('.name-blocks > li')];
    expect(blocks).toHaveLength(5);
    expect([...blocks[1].querySelectorAll('dt')].map((x) => x.textContent)).toEqual([
      'Anh',
      'Nhật',
      'Khoa học',
    ]);
    expect(blocks[1].querySelector('dd')!.textContent).toBe('en b, chưa đúng lần đầu');
  });

  it.each([true, false])('says when each species comes back (wide: %s)', async (w) => {
    wide = w;
    const host = await open(thirteen());
    expect([...host.querySelectorAll('.name-note')].map((x) => x.textContent)).toEqual([
      'ôn lại sau 1 ngày',
      'Sổng lưới · ôn lại ngày mai',
      'ôn lại sau 1 ngày',
      'ôn lại sau 1 ngày',
      'Sổng lưới · ôn lại ngày mai',
    ]);
  });

  it('promises a trial learner no date', async () => {
    const host = await open(thirteen(false), 'trial');
    expect([...host.querySelectorAll('.name-note')].map((x) => x.textContent)).toEqual([
      'Đã vào lưới',
      'Sổng lưới',
      'Đã vào lưới',
      'Đã vào lưới',
      'Sổng lưới',
    ]);
    expect(host.querySelector('.haul-lede')!.textContent).toBe('2 loài sổng lưới.');
    expect(host.textContent).not.toContain('ôn lại');
  });
});

describe('the summary of a match round', () => {
  it('counts pairs, and a species only when all its legs were right first time', async () => {
    const host = await open(thirteen());
    expect(host.querySelector('#haul-title')!.textContent).toBe('3 / 5 loài vào lưới');
    expect(figures(host)).toEqual({ 'Cặp được chấm': '15', 'Đúng lần đầu': '87%' });
    expect(host.querySelector('.haul-points')!.textContent).toBe('130 điểm');
    expect(host.textContent).not.toContain('thẻ tự đánh giá');
  });

  it('has "Chơi lại" first and "Ôn lỗi" second', async () => {
    const host = await open(thirteen());
    expect(button(host, 'Chơi lại').className).toContain('primary');
    expect(button(host, 'Ôn lỗi').textContent).toBe('Ôn lỗi');
    expect(button(host, 'Ôn lỗi').className).toContain('secondary');
    await click(button(host, 'Chơi lại'));
    expect(replays).toEqual([{}]);
    await click(button(host, 'Ôn lỗi'));
    expect(retries).toBe(1);
  });

  it('has nothing to retry after a perfect round, also with three species', async () => {
    const three = ['a', 'b', 'c'];
    const host = await open(
      game([board('en', three), board('ja', three), board('scientific', three)]),
    );
    expect(host.querySelector('#haul-title')!.textContent).toBe('3 / 3 loài vào lưới');
    expect(figures(host)).toEqual({ 'Cặp được chấm': '9', 'Đúng lần đầu': '100%' });
    expect(host.querySelector('.haul-points')!.textContent).toBe('90 điểm');
    expect(has(host, 'Ôn lỗi')).toBe(false);
    // Nothing was missed: no legend for a mark that is not there.
    expect(host.querySelector('.name-legend')).toBeNull();
  });

  it('shows a trial learner the same round without asking /me', async () => {
    const host = await open(thirteen(false), 'trial');
    expect(host.querySelectorAll('.name-blocks > li')).toHaveLength(5);
    expect(host.querySelector('.name-note')!.textContent).toBe('Đã vào lưới');
    expect(host.querySelector('.round-gain')).toBeNull();
    expect(calls.filter((c) => c.startsWith('/me'))).toEqual([]);
  });
});

describe('a review with boards', () => {
  it('keeps the species list after "Ôn lỗi", without the table or "Chơi lại"', async () => {
    const host = await open(
      game([board('en', ['b'], ['b']), board('scientific', ['e'])], 'review'),
    );
    expect(host.querySelector('#haul-title')!.textContent).toBe('1 / 2 loài vào lưới');
    expect(host.querySelectorAll('.haul-list > li')).toHaveLength(2);
    expect(host.querySelector('.name-blocks, table')).toBeNull();
    expect(has(host, 'Chơi lại')).toBe(false);
    expect(host.querySelector('.haul-points')).toBeNull();
    expect(figures(host)).toMatchObject({ 'Câu được chấm': '2', 'Đúng lần đầu': '50%' });
  });

  it('counts each pair as one question among the others', async () => {
    const host = await open(
      game(
        [
          single('q1', 'image', 'd', true),
          board('en', ['a', 'b', 'c'], ['b']),
          single('q3', 'flashcard', 'a', true),
          single('q4', 'image', 'e', true),
        ],
        'review',
      ),
    );
    // Two photos and three pairs; the self-rated card stays apart.
    expect(figures(host)).toEqual({
      'Câu được chấm': '5',
      'Đúng lần đầu': '80%',
      'Câu bỏ qua': '0',
    });
    expect(host.querySelector('#haul-title')!.textContent).toBe('4 / 5 loài vào lưới');
    expect(host.textContent).toContain('1 thẻ tự đánh giá');
    // d, then b missed, then a, b (late, does not count), c, then e.
    expect(host.textContent).toContain('Combo cao nhất: ×3');
    expect(has(host, 'Ôn lỗi và câu bỏ qua')).toBe(true);
  });
});
