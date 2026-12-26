import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { Admin } from './Admin';
import { button, click, field, mount, setValue, unmountAll } from '@web/learner/testDom';
import { confirmLeave, leaveGuarded } from '@web/pilot/leaveGuard';

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const overview = {
  revisionTotal: 0,
  revisions: [],
  tariffs: [],
  scenarios: [],
  audit: [],
  releases: [
    { id: 'aaaaaaaa-new', internal: true, current: false, items: [{ revisionId: 'r1' }] },
    { id: 'bbbbbbbb-old', internal: true, current: true, items: [{ revisionId: 'r1' }] },
  ],
};
let calls: string[];
beforeEach(() => {
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      const key = `${init?.method ?? 'GET'} ${String(url).replace('/api/v1', '')}`;
      calls.push(key);
      return key.startsWith('GET /admin/overview') ? json(overview) : json({}, 404);
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const tick = (ms = 10) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));

it('loads the overview once on mount and searches only on submit', async () => {
  const host = mount(<Admin />);
  await tick();
  expect(calls).toEqual(['GET /admin/overview?q=']);
  setValue(field(host, 'Tìm revision theo ID hoặc tên'), 'tuna');
  await tick();
  expect(calls).toEqual(['GET /admin/overview?q=']);
  const form = field(host, 'Tìm revision theo ID hoặc tên').closest('form')!;
  act(() => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await tick();
  expect(calls).toEqual(['GET /admin/overview?q=', 'GET /admin/overview?q=tuna']);
});

it('marks the release learners are served in the release history', async () => {
  const host = mount(<Admin />);
  await tick();
  const rows = [...host.querySelectorAll('p')].filter((p) =>
    p.textContent?.includes('Quay về bộ này'),
  );
  expect(rows.map((p) => p.textContent?.replace('Quay về bộ này', '').trim())).toEqual([
    'aaaaaaaa · Nội bộ · 1 mục',
    'bbbbbbbb · Nội bộ · 1 mục · Hiện hành',
  ]);
});

describe('editing a species', () => {
  const row = { form: 'Phi lê đông lạnh', hs6: '0304.87', source: 'HS 2022, 0304.87' };
  const cites = { status: 'listed', appendix: 'II', source: 'Species+', checkedAt: '2026-12-05' };
  const tuna = {
    externalId: 'yellowfin',
    vi: 'Cá ngừ vây vàng',
    en: 'Yellowfin tuna',
    ja: 'キハダ',
    scientific: 'Thunnus albacares',
    pronunciation: { en: 'x', ja: 'kihada' },
    unknownKey: { kept: true },
  };
  const revision = (id: string, version: number, status: string, data: object) => ({
    id,
    version,
    status,
    data,
    names: [],
    media: [],
  });
  type Rev = ReturnType<typeof revision>;
  let revisions: Rev[];
  let scenarios: object[];
  let sent: { path: string; body: Record<string, unknown> }[];
  let post: (path: string, body: Record<string, unknown>) => Promise<Response>;
  let load: (query: string) => Promise<Response>;
  beforeEach(() => {
    revisions = [
      revision('r2', 2, 'draft', tuna),
      revision('c1', 1, 'review', { ...tuna, externalId: 'cod', vi: 'Cá tuyết', hsForms: [row] }),
    ];
    scenarios = [];
    sent = [];
    post = () => json({ id: 'r3', unchanged: false, dropped: [] }, 201);
    load = () => json({ ...overview, revisions, scenarios });
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const path = String(url).replace('/api/v1', '');
        if (!init?.method || init.method === 'GET')
          return load(decodeURIComponent(path.split('q=')[1] ?? ''));
        const body = JSON.parse(String(init.body));
        sent.push({ path, body });
        return post(path, body);
      }),
    );
  });
  const select = (host: HTMLElement) =>
    [...host.querySelectorAll('label')]
      .find((l) => l.textContent?.startsWith('Chọn revision'))!
      .querySelector('select')!;
  function pick(el: HTMLSelectElement, value: string) {
    act(() => {
      el.value = value;
      el.dispatchEvent(new Event('change', { bubbles: true }));
    });
  }
  async function open(id = 'r2') {
    const host = mount(<Admin />);
    await tick();
    pick(select(host), id);
    return host;
  }
  const saveButton = (host: HTMLElement) => button(host, 'Lưu revision nháp mới');
  async function save(host: HTMLElement) {
    await click(saveButton(host));
    await tick();
  }
  const note = (host: HTMLElement) => host.querySelector('.save-note')?.textContent ?? '';
  const UNSAVED = 'Có thay đổi chưa lưu.';
  const ASK = 'Bạn có thay đổi chưa lưu. Bỏ các thay đổi này?';
  const cloneButton = (host: HTMLElement) => button(host, 'Tạo nháp mới');
  /** Answers the question about unsaved changes. */
  function answerWith(yes: boolean) {
    const ask = vi.fn<(question: string) => boolean>(() => yes);
    vi.stubGlobal('confirm', ask);
    return ask;
  }
  async function search(host: HTMLElement) {
    const form = field(host, 'Tìm revision theo ID hoặc tên').closest('form')!;
    act(() => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await tick();
  }

  it('saves on the open revision, leaves the rest of the data alone and opens the new one', async () => {
    const host = await open();
    setValue(field(host, 'Tên thương mại Nhật'), ' キハダマグロ ');
    post = (_, body) => {
      revisions = [revision('r3', 3, 'draft', body.item as object), ...revisions];
      return json({ id: 'r3', unchanged: false, dropped: [] }, 201);
    };
    await save(host);
    expect(sent).toEqual([
      {
        path: '/admin/items',
        body: { item: { ...tuna, jaTrade: 'キハダマグロ' }, fromRevisionId: 'r2' },
      },
    ]);
    expect(select(host).value).toBe('r3');
    expect(field(host, 'Tên thương mại Nhật').value).toBe('キハダマグロ');
    expect(note(host)).toBe('Đã lưu.');
    // The next save goes on from there.
    await save(host);
    expect(sent[1].body.fromRevisionId).toBe('r3');
  });

  it('sends one request however often the button is clicked', async () => {
    const host = await open();
    let answer!: (r: Response) => void;
    post = () => new Promise((done) => (answer = done));
    const b = saveButton(host);
    act(() => {
      b.click();
      b.click();
    });
    act(() => b.click());
    expect(sent).toHaveLength(1);
    expect(b.disabled).toBe(true);
    answer(new Response(JSON.stringify({ id: 'r2', unchanged: true, dropped: [] })));
    await tick();
    expect(note(host)).toBe('Không có gì thay đổi.');
    expect(select(host).value).toBe('r2');
    expect(saveButton(host).disabled).toBe(false);
  });

  it('keeps what is typed while the save is on its way', async () => {
    const host = await open();
    let answer!: (r: Response) => void;
    post = () => new Promise((done) => (answer = done));
    act(() => saveButton(host).click());
    setValue(field(host, 'Tên Anh'), 'Yellowfin');
    answer(new Response(JSON.stringify({ id: 'r3', unchanged: false, dropped: [] })));
    await tick();
    expect(select(host).value).toBe('r3');
    expect(field(host, 'Tên Anh').value).toBe('Yellowfin');
  });

  it.each([
    ['the list cannot be loaded again', () => json({ message: 'Hỏng.' }, 500)],
    ['the search no longer finds it', () => json({ ...overview, revisions: [] })],
  ])('shows the new revision when %s', async (_, answer) => {
    const host = await open();
    setValue(field(host, 'Tên Việt'), 'Cá mới');
    load = answer;
    await save(host);
    expect(select(host).value).toBe('r3');
    expect(select(host).selectedOptions[0].textContent).toBe('Cá mới · v3 · draft');
    expect(field(host, 'Tên Việt').value).toBe('Cá mới');
    expect(note(host)).toContain('Đã lưu.');
  });

  it('says in plain words what was dropped, once each, and why', async () => {
    const host = await open();
    setValue(field(host, 'Tên Nhật'), 'キハダマグロ');
    setValue(field(host, 'Hướng dẫn đọc Anh'), '');
    post = () =>
      json({
        id: 'r3',
        unchanged: false,
        dropped: [
          { kind: 'audio', nameKind: 'ja' },
          { kind: 'audio', nameKind: 'en' },
          { kind: 'photo', nameKind: null },
          { kind: 'photo', nameKind: null },
        ],
      });
    await save(host);
    expect([...host.querySelectorAll('.save-note p')].map((p) => p.textContent)).toEqual([
      'Đã lưu.',
      'Đã bỏ bản thu tiếng Nhật vì tên đổi. Tải bản thu mới nếu cần.',
      'Đã bỏ bản thu tiếng Anh vì ô hướng dẫn đọc đang trống. Điền ô đó rồi tải bản thu mới nếu cần.',
      'Đã bỏ ảnh nhận diện vì tên khoa học đổi. Tải ảnh mới nếu cần.',
    ]);
  });

  it('says that copied HS cases need approval again, only for a species that has some', async () => {
    const again = 'Hồ sơ HS của loài này cần duyệt lại.';
    scenarios = [{ id: 's1', revisionId: 'c1', status: 'approved', data: {}, tariffId: null }];
    const host = await open('c1');
    await save(host);
    expect(note(host)).toContain(again);
    pick(select(host), 'r2');
    expect(note(host)).toBe('');
    await save(host);
    expect(note(host)).not.toContain(again);
  });

  it('shows a refusal as it comes and keeps what was typed', async () => {
    const host = await open();
    const newer = 'Loài này đã có bản mới hơn. Mở bản mới nhất rồi sửa tiếp.';
    setValue(field(host, 'Tên Anh'), 'Yellowfin');
    post = () => {
      revisions = [revision('r3', 3, 'draft', tuna), ...revisions];
      return json({ message: newer }, 409);
    };
    await save(host);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(newer);
    expect(select(host).value).toBe('r2');
    expect(field(host, 'Tên Anh').value).toBe('Yellowfin');
    // The newer one can be opened.
    expect([...select(host).options].map((o) => o.value)).toContain('r3');
  });

  describe('unsaved changes', () => {
    it.each([
      ['the select', async (host: HTMLElement) => pick(select(host), 'c1'), 'c1'],
      ['a search', search, ''],
      [
        'a new draft',
        async (host: HTMLElement) => {
          await click(cloneButton(host));
          await tick();
        },
        'r3',
      ],
    ])('are given up by %s only after a yes', async (_, leave, opened) => {
      post = () => {
        revisions = [revision('r3', 3, 'draft', tuna), ...revisions];
        return json({ id: 'r3', status: 'draft' }, 201);
      };
      const host = await open();
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      const no = answerWith(false);
      await leave(host);
      expect(no.mock.calls).toEqual([[ASK]]);
      expect(sent).toEqual([]);
      expect(select(host).value).toBe('r2');
      expect(field(host, 'Tên Anh').value).toBe('Yellowfin');
      const yes = answerWith(true);
      await leave(host);
      expect(yes).toHaveBeenCalledTimes(1);
      expect(select(host).value).toBe(opened);
      if (opened) expect(field(host, 'Tên Anh').value).toBe(tuna.en);
      expect(host.textContent).not.toContain(UNSAVED);
    });
    it('guard the page while there are any: closing the tab, other screens, sign-out', async () => {
      const closing = () => {
        const e = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
      };
      const host = await open();
      expect([closing(), leaveGuarded()]).toEqual([false, false]);
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      expect([closing(), leaveGuarded()]).toEqual([true, true]);
      const no = answerWith(false);
      expect(confirmLeave()).toBe(false);
      expect(no.mock.calls).toEqual([[ASK]]);
      setValue(field(host, 'Tên Anh'), tuna.en);
      expect([closing(), leaveGuarded()]).toEqual([false, false]);
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      unmountAll();
      expect([closing(), leaveGuarded()]).toEqual([false, false]);
    });
    it('count in the CSV and upload forms too', async () => {
      const host = await open();
      const csv = [...host.querySelectorAll('textarea')].find((t) =>
        t.closest('label')?.textContent?.startsWith('Nội dung CSV'),
      )!;
      setValue(csv, 'a,b');
      expect(leaveGuarded()).toBe(true);
      setValue(csv, '');
      expect(leaveGuarded()).toBe(false);
      const text = host.querySelector<HTMLInputElement>(
        '.pilot-upload input:not([type="file"]):not([type="checkbox"]), .pilot-upload textarea',
      )!;
      setValue(text, 'FAO');
      expect(leaveGuarded()).toBe(true);
      // A search closes the revision and the form with it; another revision keeps the text.
      const no = answerWith(false);
      await search(host);
      expect(no).toHaveBeenCalledTimes(1);
      expect(text.isConnected).toBe(true);
      pick(select(host), 'c1');
      expect(no).toHaveBeenCalledTimes(1);
      expect(text.value).toBe('FAO');
      setValue(text, '');
      expect(leaveGuarded()).toBe(false);
    });
    it('are asked about after a refused save too', async () => {
      const host = await open();
      await click(button(host, 'Thêm dạng hàng'));
      setValue(host.querySelector<HTMLInputElement>('.trade-row input')!, 'Tươi');
      post = () => {
        revisions = [revision('r3', 3, 'draft', tuna), ...revisions];
        return json({ message: 'Loài này đã có bản mới hơn.' }, 409);
      };
      await save(host);
      const rows = () =>
        [...host.querySelectorAll<HTMLInputElement>('.trade-row input[list]')].map((i) => i.value);
      answerWith(false);
      pick(select(host), 'r3');
      expect(select(host).value).toBe('r2');
      expect(rows()).toEqual(['Tươi']);
      expect(host.querySelector('[role="alert"]')).not.toBeNull();
      answerWith(true);
      pick(select(host), 'r3');
      expect(select(host).value).toBe('r3');
      expect(rows()).toEqual([]);
    });
    it('are not there when nothing differs: no question', async () => {
      const ask = answerWith(false);
      const host = await open();
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      expect(note(host)).toBe(UNSAVED);
      setValue(field(host, 'Tên Anh'), tuna.en);
      // An empty row holds nothing to lose.
      await click(button(host, 'Thêm dạng hàng'));
      expect(note(host)).toBe('');
      pick(select(host), 'c1');
      expect(select(host).value).toBe('c1');
      expect(ask).not.toHaveBeenCalled();
    });
    it('keep the revision from being sent or approved', async () => {
      const host = await open();
      expect(button(host, 'Gửi duyệt').disabled).toBe(false);
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      expect(button(host, 'Gửi duyệt').disabled).toBe(true);
      answerWith(true);
      pick(select(host), 'c1');
      const tick = () => field(host, 'Tôi đã đối chiếu mã HS và CITES với nguồn');
      await click(tick());
      expect(button(host, 'Duyệt nội dung').disabled).toBe(false);
      setValue(field(host, 'Tên Anh'), 'Cod');
      expect(tick().disabled).toBe(true);
      expect(button(host, 'Duyệt nội dung').disabled).toBe(true);
    });
    it('typed during a save: it does not say "Đã lưu." beside them', async () => {
      const host = await open();
      let answer!: (r: Response) => void;
      post = () => new Promise((done) => (answer = done));
      act(() => saveButton(host).click());
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      const dropped = [{ kind: 'photo', nameKind: null }];
      answer(new Response(JSON.stringify({ id: 'r3', unchanged: false, dropped })));
      await tick();
      expect([...host.querySelectorAll('.save-note p')].map((p) => p.textContent)).toEqual([
        UNSAVED,
        'Đã bỏ ảnh nhận diện vì tên khoa học đổi. Tải ảnh mới nếu cần.',
      ]);
    });
    it('typed while a new draft is made go with it', async () => {
      const host = await open();
      let answer!: (r: Response) => void;
      post = () => new Promise((done) => (answer = done));
      act(() => cloneButton(host).click());
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      answer(new Response(JSON.stringify({ id: 'r3', status: 'draft' })));
      await tick();
      expect(select(host).value).toBe('r3');
      expect(field(host, 'Tên Anh').value).toBe('Yellowfin');
      expect(note(host)).toBe(UNSAVED);
    });
    it('are not claimed when the API stores less than it was sent', async () => {
      const host = await open();
      setValue(field(host, 'Tên Anh'), 'Yellowfin');
      post = () => {
        const stored: Partial<typeof tuna> = { ...tuna };
        delete stored.unknownKey;
        revisions = [revision('r3', 3, 'draft', { ...stored, en: 'Yellowfin' }), ...revisions];
        return json({ id: 'r3', unchanged: false, dropped: [] }, 201);
      };
      await save(host);
      expect(note(host)).toBe('Đã lưu.');
    });
  });

  it('says how sending for review went beside the button', async () => {
    const host = await open();
    const beside = () => host.querySelector('.review-note')!;
    expect(beside().getAttribute('role')).toBe('status');
    post = () => json({ message: 'Chỉ gửi duyệt revision nháp.' }, 409);
    await click(button(host, 'Gửi duyệt'));
    await tick();
    const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Chỉ gửi duyệt revision nháp.');
    expect(alert.nextElementSibling).toBe(beside());
    post = () => {
      revisions = [{ ...revisions[0], status: 'review' }, revisions[1]];
      return json({ id: 'r2', status: 'review' });
    };
    await click(button(host, 'Gửi duyệt'));
    await tick();
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(beside().textContent).toBe('Đã gửi duyệt.');
    await click(button(host, 'Duyệt nội dung'));
    await tick();
    expect(beside().textContent).toBe('Đã duyệt nội dung.');
  });

  it('says why a new draft was refused beside the button', async () => {
    const host = await open();
    post = () => json({ message: 'Đã có revision nháp mới hơn.' }, 409);
    await click(cloneButton(host));
    await tick();
    const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toBe('Đã có revision nháp mới hơn.');
    expect(alert.nextElementSibling!.className).toContain('clone-note');
    expect(select(host).value).toBe('r2');
  });

  it('an upload that ends later keeps the revision opened meanwhile', async () => {
    const host = await open();
    const file = [
      ...host.querySelectorAll<HTMLInputElement>('.pilot-upload input[type="file"]'),
    ][0];
    Object.defineProperty(file, 'files', { value: [new File(['x'], 'a.png')] });
    act(() => void file.dispatchEvent(new Event('change', { bubbles: true })));
    let answer!: (r: Response) => void;
    const plain = fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.body instanceof FormData
        ? new Promise<Response>((done) => (answer = done))
        : plain(url, init),
    );
    const form = host.querySelector('.pilot-upload')!;
    act(() => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    pick(select(host), 'c1');
    load = () => json({ ...overview, revisions: [] });
    answer(new Response('{}'));
    await tick();
    expect(select(host).value).toBe('c1');
    expect(field(host, 'Tên Việt').value).toBe('Cá tuyết');
  });

  it('an upload refused for a newer revision lists it', async () => {
    const host = await open();
    const file = host.querySelector<HTMLInputElement>('.pilot-upload input[type="file"]')!;
    Object.defineProperty(file, 'files', { value: [new File(['x'], 'a.png')] });
    act(() => void file.dispatchEvent(new Event('change', { bubbles: true })));
    const plain = fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) =>
      init?.body instanceof FormData
        ? json({ message: 'Đã có bản mới hơn.' }, 409)
        : plain(url, init),
    );
    revisions = [revision('r3', 3, 'draft', tuna), ...revisions];
    const form = host.querySelector('.pilot-upload')!;
    act(() => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
    await tick();
    expect(form.textContent).toContain('Đã có bản mới hơn.');
    expect(select(host).value).toBe('r2');
    expect([...select(host).options].map((o) => o.value)).toContain('r3');
  });

  it('refuses with the row number on screen: blank rows are gone, half-filled ones stay', async () => {
    const host = await open();
    await click(button(host, 'Thêm dạng hàng'));
    await click(button(host, 'Thêm dạng hàng'));
    const forms = () =>
      [...host.querySelectorAll<HTMLInputElement>('.trade-row input')].filter((i) =>
        i.getAttribute('list'),
      );
    setValue(forms()[1], 'Tươi');
    const message = 'Mã HS theo dạng hàng không hợp lệ: dòng 1 cần mã 6 số viết như 0304.87.';
    post = () => json({ message }, 400);
    await save(host);
    expect((sent[0].body.item as { hsForms: unknown }).hsForms).toEqual([
      { form: 'Tươi', hs6: '', source: '' },
    ]);
    expect(host.querySelector('[role="alert"]')!.textContent).toBe(message);
    expect(forms().map((i) => i.value)).toEqual(['Tươi']);
  });

  it('shows each editable value once', async () => {
    revisions = [revision('r2', 2, 'draft', { ...tuna, jaTrade: 'キハダマグロ' })];
    const host = await open();
    expect(field(host, 'Tên thương mại Nhật').value).toBe('キハダマグロ');
    expect(host.querySelector('.pilot-extra-fields')).toBeNull();
  });

  describe('approval', () => {
    const CONFIRM = 'Tôi đã đối chiếu mã HS và CITES với nguồn';
    const approve = (host: HTMLElement) => button(host, 'Duyệt nội dung');
    const tradeOf = (host: HTMLElement) => host.querySelector('.trade-approval');
    beforeEach(() => {
      revisions = [
        revision('a', 1, 'review', { ...tuna, hsForms: [row], cites }),
        revision('b', 1, 'review', { ...tuna, hsForms: [], cites }),
        revision('n', 1, 'review', tuna),
        revision('d', 1, 'draft', { ...tuna, hsForms: [row] }),
      ];
    });
    it('of codes and CITES lists them and needs the tick', async () => {
      const host = await open('a');
      const text = tradeOf(host)!.textContent!;
      for (const part of [row.form, row.hs6, row.source, 'Phụ lục II', 'Species+', '5/12/2026'])
        expect(text).toContain(part);
      expect(approve(host).disabled).toBe(true);
      await click(field(host, CONFIRM));
      expect(approve(host).disabled).toBe(false);
      await click(approve(host));
      expect(sent).toEqual([
        { path: '/admin/revisions/a/approve', body: { tradeConfirmed: true } },
      ]);
    });
    it('lists what is stored, not what is being typed', async () => {
      const host = await open('a');
      const code = host.querySelector<HTMLInputElement>('.trade-row input[autocomplete]')!;
      setValue(code, '0303.42');
      expect(tradeOf(host)!.textContent).toContain('0304.87');
      expect(tradeOf(host)!.textContent).not.toContain('0303.42');
    });
    it('forgets the tick when another revision is opened', async () => {
      const host = await open('a');
      await click(field(host, CONFIRM));
      pick(select(host), 'b');
      expect(field(host, CONFIRM).checked).toBe(false);
      await click(field(host, CONFIRM));
      pick(select(host), 'a');
      expect(field(host, CONFIRM).checked).toBe(false);
    });
    it('without trade data stays as it was', async () => {
      const host = await open('n');
      expect(tradeOf(host)).toBeNull();
      await click(approve(host));
      expect(sent).toEqual([{ path: '/admin/revisions/n/approve', body: {} }]);
    });
    it('is not asked for before the revision is sent for review', async () => {
      const host = await open('d');
      expect(tradeOf(host)).toBeNull();
      expect(approve(host).disabled).toBe(true);
    });
  });
});
