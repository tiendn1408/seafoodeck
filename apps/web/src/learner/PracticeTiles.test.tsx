// Home with `practice` in the overview: one picker for groups and species, tiles from the counts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { Home } from './Home';
import { clearMe } from './meStore';
import { resetPracticeChoice } from './practiceChoice';
import { click, mount, unmountAll } from './testDom';
import type { CatalogOverview, Scope, StartOutcome, StartSession } from '../pilot/api';

const heard = (count: number, voice: 'recording' | 'device' = 'device') => ({ count, voice });
const scope = (group: string | null, extra: Partial<Scope> = {}): Scope => ({
  group,
  species: 7,
  flashcard: 9,
  match: 5,
  quiz: { mix: 8, photo: 6, name: 7, mixPhotos: 4 },
  lookalike: 4,
  hs: 3,
  listening: { en: heard(8), ja: heard(7), scientific: heard(6) },
  ...extra,
});
const small = scope('crustacean', {
  species: 2,
  flashcard: 6,
  match: 0,
  quiz: { mix: 0, photo: 0, name: 0, mixPhotos: 0 },
  lookalike: 0,
  hs: 0,
  listening: { en: heard(0), ja: heard(0), scientific: heard(0) },
});
const base: CatalogOverview = {
  releaseId: 'rel1',
  internal: false,
  learnable: 3,
  groups: { fish: 2, crustacean: 1, mollusc: 0, other: 0, none: 0 },
  // The counts below win over these.
  hsCases: 0,
  imageQuizAvailable: false,
  lookalikeAvailable: false,
  items: [1, 2, 3].map((n) => ({
    revisionId: 'r' + n,
    itemId: 'i' + n,
    vi: 'Loài ' + n,
    scientific: 'Species ' + n,
    taxonomicGroup: 'fish',
    imageId: null,
  })),
  practice: [scope(null), scope('fish'), small],
};
let overview: CatalogOverview | null;
let calls: string[];
const voices = (...langs: string[]) => {
  vi.stubGlobal('speechSynthesis', {
    getVoices: () => langs.map((lang) => ({ name: 'V ' + lang, lang })),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
};
beforeEach(() => {
  clearMe();
  resetPracticeChoice();
  localStorage.clear();
  calls = [];
  overview = base;
  voices('en-US', 'ja-JP');
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      const path = String(url).replace('/api/v1', '');
      calls.push(path);
      const body = path === '/catalog/overview' ? overview : null;
      return Promise.resolve(
        new Response(JSON.stringify(body ?? { message: 'Lỗi' }), { status: body ? 200 : 500 }),
      );
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = () => act(async () => void (await new Promise((r) => setTimeout(r, 10))));
async function home(outcome: StartOutcome = 'opened') {
  const onStart = vi.fn<StartSession>(async () => outcome);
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
  return { host, onStart };
}
const picker = (host: HTMLElement) =>
  host.querySelector<HTMLSelectElement>('.home-pickers select')!;
const choose = (host: HTMLElement, label: string) =>
  act(async () => {
    const select = picker(host);
    const option = [...select.options].find((o) => o.textContent === label)!;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(
      select,
      option.value,
    );
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
const tile = (host: HTMLElement, label: string) =>
  [...host.querySelectorAll<HTMLButtonElement>('.home-mode')].find(
    (b) => b.querySelector('.home-mode-name')!.textContent === label,
  )!;
const TILES = [
  'Flashcard tên loài',
  'Ghép tên thương mại',
  'Đố nhanh',
  'Dễ nhầm',
  'HS theo dạng hàng',
  'Nghe và chọn tên',
];
/** The radio group with this visible name. */
const row = (host: HTMLElement, name: string) =>
  [...host.querySelectorAll<HTMLElement>('[role="radiogroup"]')].find(
    (g) => document.getElementById(g.getAttribute('aria-labelledby')!)!.textContent === name,
  );
const radios = (group?: HTMLElement) =>
  [...(group?.querySelectorAll('label') ?? [])].map((l) => {
    const input = l.querySelector('input')!;
    return `${input.checked ? '*' : ''}${l.textContent}${input.disabled ? ' (tắt)' : ''}`;
  });
const pick = (group: HTMLElement, label: string) =>
  click(
    [...group.querySelectorAll('label')]
      .find((l) => l.textContent === label)!
      .querySelector('input')!,
  );

describe('the picker', () => {
  it('lists the groups of the data with their counts, then the species', async () => {
    const { host } = await home();
    const select = picker(host);
    expect(select.closest('label')!.textContent).toContain('Học loài nào?');
    expect(select.options[0].textContent).toBe('Để app chọn');
    expect(select.value).toBe('');
    const groups = [...select.querySelectorAll('optgroup')].map((g) => [
      g.label,
      [...g.children].map((o) => o.textContent),
    ]);
    expect(groups).toEqual([
      ['Cả nhóm', ['Cá (7)', 'Giáp xác (2)']],
      ['Từng loài', ['Loài 1', 'Loài 2', 'Loài 3']],
    ]);
    expect(host.querySelectorAll('.home-pickers select')).toHaveLength(1);
  });

  it('has no "Cả nhóm" when no species has a group', async () => {
    overview = { ...base, practice: [scope(null)] };
    const { host } = await home();
    expect([...picker(host).querySelectorAll('optgroup')].map((g) => g.label)).toEqual([
      'Từng loài',
    ]);
  });

  it('takes a group this version has never heard of, in the order of the data', async () => {
    overview = {
      ...base,
      practice: [scope(null), scope('seaweed', { species: 5 }), scope('fish')],
    };
    const { host, onStart } = await home();
    expect([...picker(host).querySelector('optgroup')!.children].map((o) => o.textContent)).toEqual(
      ['Nhóm khác (5)', 'Cá (7)'],
    );
    await choose(host, 'Nhóm khác (5)');
    await click(tile(host, 'Ghép tên thương mại'));
    expect(onStart).toHaveBeenCalledWith('match', { group: 'seaweed' });
  });

  it('shows the hint, as a description, only while one species is chosen', async () => {
    const { host } = await home();
    const hint = () => {
      const id = picker(host).getAttribute('aria-describedby');
      return id && document.getElementById(id)!.textContent;
    };
    const text = 'Dùng cho Ghép tên và Flashcard.';
    expect(host.textContent).not.toContain(text);
    await choose(host, 'Cá (7)');
    expect(hint()).toBeNull();
    expect(host.textContent).not.toContain(text);
    await choose(host, 'Loài 2');
    expect(hint()).toBe(text);
  });
});

describe('the tiles', () => {
  it('keep their order and show the counts of the data, whatever the old fields say', async () => {
    const { host } = await home();
    expect(
      [...host.querySelectorAll('.home-mode')].map((b) => [
        b.querySelector('.home-mode-name')!.textContent,
        b.querySelector('.home-mode-count')!.textContent,
      ]),
    ).toEqual(
      TILES.map((t, i) => [t, ['9 thẻ', '5 loài', '8 câu', '4 câu', '3 hồ sơ', '8 câu'][i]]),
    );
    expect(calls.filter((c) => c.startsWith('/catalog/items'))).toEqual([]);
    expect(calls.filter((c) => c.startsWith('/me'))).toEqual([]);
  });

  async function startAll(host: HTMLElement, onStart: ReturnType<typeof vi.fn>) {
    for (const t of TILES) await click(tile(host, t));
    return onStart.mock.calls.map(([mode, options]) => [
      mode,
      JSON.parse(JSON.stringify(options ?? {})),
    ]);
  }

  it('send nothing about species while the app chooses', async () => {
    const { host, onStart } = await home();
    expect(await startAll(host, onStart)).toEqual([
      ['flashcard', { speciesCount: 3 }],
      ['match', {}],
      ['quiz', { ask: 'mix' }],
      ['lookalike', {}],
      ['hs', {}],
      ['listening', { kind: 'en' }],
    ]);
  });

  it('all follow the group', async () => {
    const { host, onStart } = await home();
    await choose(host, 'Cá (7)');
    expect(await startAll(host, onStart)).toEqual([
      ['flashcard', { group: 'fish', speciesCount: 3 }],
      ['match', { group: 'fish' }],
      ['quiz', { group: 'fish', ask: 'mix' }],
      ['lookalike', { group: 'fish' }],
      ['hs', { group: 'fish' }],
      ['listening', { group: 'fish', kind: 'en' }],
    ]);
  });

  it('a species is for Flashcard and Ghép tên; the others use the whole deck', async () => {
    const { host, onStart } = await home();
    await choose(host, 'Loài 3');
    expect(await startAll(host, onStart)).toEqual([
      ['flashcard', { revisionId: 'r3', speciesCount: 3 }],
      ['match', { revisionId: 'r3' }],
      ['quiz', { ask: 'mix' }],
      ['lookalike', {}],
      ['hs', {}],
      ['listening', { kind: 'en' }],
    ]);
  });

  it('a group of two opens Flashcard only, and says why', async () => {
    const { host } = await home();
    await choose(host, 'Giáp xác (2)');
    expect(TILES.map((t) => tile(host, t).disabled)).toEqual([false, true, true, true, true, true]);
    expect(tile(host, 'Flashcard tên loài').textContent).toContain('6 thẻ');
    expect(tile(host, 'Đố nhanh').textContent).toContain('Nhóm này chưa đủ loài.');
    expect(tile(host, 'Đố nhanh').textContent).toContain('Chưa mở');
    expect(host.querySelector('[role="radiogroup"]')).toBeNull();
  });
});

describe('Đoán mã HS', () => {
  const NAME = 'Đoán mã HS';
  it('comes right after "HS theo dạng hàng" and follows the group, not the species', async () => {
    overview = {
      ...base,
      practice: [scope(null, { codes: 10 }), scope('fish', { codes: 6 })],
    };
    const { host, onStart } = await home();
    expect(
      [...host.querySelectorAll('.home-mode-name')].map((x) => x.textContent).slice(4, 6),
    ).toEqual(['HS theo dạng hàng', NAME]);
    expect(tile(host, NAME).textContent).toContain('10 câu');
    await choose(host, 'Loài 3');
    await click(tile(host, NAME));
    expect(onStart).toHaveBeenLastCalledWith('hsform', {});
    await choose(host, 'Cá (7)');
    expect(tile(host, NAME).textContent).toContain('6 câu');
    await click(tile(host, NAME));
    expect(onStart).toHaveBeenLastCalledWith('hsform', { group: 'fish' });
  });
  it('is closed with its reason without codes, and absent with an older API', async () => {
    overview = { ...base, practice: [scope(null, { codes: 0 })] };
    const { host } = await home();
    expect(tile(host, NAME).disabled).toBe(true);
    expect(tile(host, NAME).textContent).toContain('Bộ nội dung này chưa đủ mã HS.');
    unmountAll();
    overview = base;
    expect(tile((await home()).host, NAME)).toBeUndefined();
  });
});

describe('Kiểu câu', () => {
  it('stands right after its tile; the start sends the style on screen, and it is remembered', async () => {
    const first = await home();
    const styles = row(first.host, 'Kiểu câu')!;
    expect(tile(first.host, 'Đố nhanh').nextElementSibling).toBe(styles);
    expect(radios(styles)).toEqual(['*Trộn', 'Nhìn hình', 'Nhìn tên']);
    await pick(styles, 'Nhìn tên');
    expect(tile(first.host, 'Đố nhanh').textContent).toContain('7 câu');
    await click(tile(first.host, 'Đố nhanh'));
    expect(first.onStart).toHaveBeenLastCalledWith('quiz', { ask: 'name' });
    unmountAll();
    const again = await home();
    expect(radios(row(again.host, 'Kiểu câu'))).toEqual(['Trộn', 'Nhìn hình', '*Nhìn tên']);
  });

  const noPhotos = { quiz: { mix: 5, photo: 0, name: 5, mixPhotos: 0 } };
  it.each(['Nhìn hình', 'Nhìn tên'])(
    '%s remembered: a group without photos has no row and sends Trộn; the deck has it again',
    async (style) => {
      overview = { ...base, practice: [scope(null), scope('fish', noPhotos)] };
      const { host, onStart } = await home();
      await pick(row(host, 'Kiểu câu')!, style);
      await choose(host, 'Cá (7)');
      expect(row(host, 'Kiểu câu')).toBeUndefined();
      await click(tile(host, 'Đố nhanh'));
      expect(onStart).toHaveBeenLastCalledWith('quiz', { group: 'fish', ask: 'mix' });
      // The fallback did not overwrite the memory, on this page or the next.
      unmountAll();
      const again = (await home()).host;
      expect(row(again, 'Kiểu câu')).toBeUndefined();
      await choose(again, 'Để app chọn');
      expect(radios(row(again, 'Kiểu câu'))).toContain('*' + style);
    },
  );

  it('photos without names: no row, Trộn is sent', async () => {
    overview = {
      ...base,
      practice: [scope(null, { quiz: { mix: 4, photo: 4, name: 0, mixPhotos: 1 } })],
    };
    const { host, onStart } = await home();
    expect(row(host, 'Kiểu câu')).toBeUndefined();
    await click(tile(host, 'Đố nhanh'));
    expect(onStart).toHaveBeenLastCalledWith('quiz', { ask: 'mix' });
  });
});

describe('Đọc tiếng', () => {
  it('stands right after its tile and picks the language', async () => {
    const { host, onStart } = await home();
    const languages = row(host, 'Đọc tiếng')!;
    expect(tile(host, 'Nghe và chọn tên').nextElementSibling).toBe(languages);
    expect(radios(languages)).toEqual(['*Anh', 'Nhật', 'Khoa học']);
    await pick(languages, 'Khoa học');
    expect(tile(host, 'Nghe và chọn tên').textContent).toContain('6 câu');
    await click(tile(host, 'Nghe và chọn tên'));
    expect(onStart).toHaveBeenLastCalledWith('listening', { kind: 'scientific' });
  });

  it('switches off a language without species or voice, and moves to one that plays', async () => {
    voices('ja-JP');
    overview = {
      ...base,
      practice: [scope(null, { listening: { en: heard(8), ja: heard(7), scientific: heard(0) } })],
    };
    const { host, onStart } = await home();
    expect(radios(row(host, 'Đọc tiếng'))).toEqual(['Anh (tắt)', '*Nhật', 'Khoa học (tắt)']);
    await click(tile(host, 'Nghe và chọn tên'));
    expect(onStart).toHaveBeenLastCalledWith('listening', { kind: 'ja' });
  });

  it('a recording needs no device voice', async () => {
    voices();
    overview = {
      ...base,
      practice: [
        scope(null, {
          listening: { en: heard(8, 'recording'), ja: heard(7), scientific: heard(6) },
        }),
      ],
    };
    const { host } = await home();
    expect(tile(host, 'Nghe và chọn tên').disabled).toBe(false);
  });

  it('closes the tile for the voice when no language can be heard; the row stays in place', async () => {
    voices();
    const { host } = await home();
    const t = tile(host, 'Nghe và chọn tên');
    expect(t.disabled).toBe(true);
    expect(t.textContent).toContain('Thiết bị chưa có giọng đọc cho ngôn ngữ này.');
    // Voices arrive late in some browsers: the row must not push the page then.
    expect(radios(row(host, 'Đọc tiếng')).every((r) => r.endsWith('(tắt)'))).toBe(true);
  });
});

it('keeps the group and the language while the app is open, outside the storage', async () => {
  const first = await home();
  await choose(first.host, 'Cá (7)');
  await pick(row(first.host, 'Đọc tiếng')!, 'Nhật');
  unmountAll();
  const again = await home();
  expect(picker(again.host).selectedOptions[0].textContent).toBe('Cá (7)');
  expect(radios(row(again.host, 'Đọc tiếng'))).toEqual(['Anh', '*Nhật', 'Khoa học']);
  expect(localStorage).toHaveLength(0);
  expect(sessionStorage).toHaveLength(0);
});

describe('the data changes after the page was read', () => {
  const reads = () => calls.filter((c) => c === '/catalog/overview').length;
  it('a refused start reads the overview again; a group that is gone gives way to the app', async () => {
    const { host, onStart } = await home('refused');
    await choose(host, 'Giáp xác (2)');
    overview = { ...base, practice: [scope(null), scope('fish')] };
    await click(tile(host, 'Flashcard tên loài'));
    await tick();
    expect(reads()).toBe(2);
    expect(picker(host).value).toBe('');
    expect(tile(host, 'Ghép tên thương mại').disabled).toBe(false);
    await click(tile(host, 'Ghép tên thương mại'));
    expect(onStart).toHaveBeenLastCalledWith('match', {});
  });
  it.each([
    ['group', 'Giáp xác (2)', { practice: [scope(null), scope('fish')] }],
    ['species', 'Loài 3', { items: base.items.slice(0, 2) }],
    ['group of a deck that emptied', 'Cá (7)', { items: [], practice: [scope(null)] }],
  ])('a %s that is gone does not come back by itself', async (_, label, without) => {
    const { host } = await home('refused');
    await choose(host, label);
    overview = { ...base, ...without };
    await click(tile(host, 'Flashcard tên loài'));
    await tick();
    overview = base;
    unmountAll();
    const again = await home();
    expect(picker(again.host).value).toBe('');
  });

  it('a second read that fails says so above the tiles, which stay', async () => {
    const { host } = await home('refused');
    overview = null;
    await click(tile(host, 'Ghép tên thương mại'));
    await tick();
    const note = host.querySelector('.home-practice [role="alert"]')!;
    expect(note.textContent).toContain('Lỗi');
    expect(note.nextElementSibling).toBe(host.querySelector('.home-modes'));
    overview = base;
    await click(note.querySelector('button')!);
    await tick();
    expect(host.querySelector('.home-practice [role="alert"]')).toBeNull();
    expect(reads()).toBe(3);
  });

  it.each(['opened', 'failed'] as const)('%s: no second read', async (outcome) => {
    const { host } = await home(outcome);
    await click(tile(host, 'Ghép tên thương mại'));
    await tick();
    expect(reads()).toBe(1);
  });
});

it('an overview without `practice` keeps the old tile and pickers', async () => {
  overview = { ...base, practice: undefined, imageQuizAvailable: true };
  const { host, onStart } = await home();
  expect(tile(host, 'Đố nhanh')).toBeUndefined();
  expect(host.querySelector('optgroup, [role="radiogroup"]')).toBeNull();
  await click(tile(host, 'Đoán hình nguyên liệu'));
  expect(onStart).toHaveBeenCalledWith('image', {});
});
