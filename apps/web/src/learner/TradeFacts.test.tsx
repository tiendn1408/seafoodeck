import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { renderToString } from 'react-dom/server';
import type { CatalogItem, Cites } from '../pilot/api';
import { LibraryResults } from './Library';
import { Profile } from './Profile';
import { SpeciesCover } from './SpeciesCover';
import { mount, unmountAll } from './testDom';
import { plainDay } from './TradeFacts';

const DRAFT = 'Nháp, chưa duyệt';
const NO_CODES = 'Chưa có mã HS cho loài này.';
const UNCHECKED = 'Chưa kiểm CITES cho loài này.';
const NOTICE = 'Mã 6 số để học, không dùng khai báo hải quan.';
const NATIONAL = 'Vẫn cần kiểm quy định của từng nước.';

const tuna: CatalogItem = {
  revisionId: 'r1',
  externalId: 'yellowfin',
  sku: 'TUN-01',
  group: 'Cá đại dương',
  names: [
    { kind: 'vi', label: 'Cá ngừ vây vàng', source: 'src', pronunciation: null },
    { kind: 'en', label: 'Yellowfin tuna', source: 'src', pronunciation: null },
    { kind: 'scientific', label: 'Thunnus albacares', source: 'src', pronunciation: null },
  ],
  forms: ['Loin đông lạnh'],
  identification: '',
  note: '',
  media: [],
  taxonomicGroup: 'fish',
};
const hsForms = [
  { form: 'Nguyên con đông lạnh', hs6: '0303.42', source: 'HS 2022, 0303.42' },
  { form: 'Phi lê đông lạnh', hs6: '0304.87', source: 'https://example.org/' + 'a'.repeat(400) },
];
const notListed: Cites = {
  status: 'not_listed',
  source: 'Species+ đối chiếu',
  checkedAt: '2026-12-26',
};
const listed = (appendix: Cites['appendix'], extra: Partial<Cites> = {}): Cites => ({
  ...notListed,
  status: 'listed',
  appendix,
  ...extra,
});

async function profile(extra: Partial<CatalogItem>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ...tuna, ...extra })))),
  );
  const host = mount(<Profile id="x" internal canStudy onStart={async () => {}} />);
  await act(async () => void (await new Promise((r) => setTimeout(r, 10))));
  return host;
}
function render(node: React.ReactElement) {
  const host = document.createElement('div');
  host.innerHTML = renderToString(node);
  return host;
}
const count = (host: Element, text: string) => host.textContent!.split(text).length - 1;

afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});

describe('the codes on a profile', () => {
  it('are a table in place of the product forms', async () => {
    const host = await profile({ hsForms, cites: null, tradeReviewed: true });
    const table = host.querySelector('table')!;
    expect(table.querySelector('caption')!.textContent).toBe('Mã HS theo dạng hàng');
    expect([...table.querySelectorAll('th[scope="row"]')].map((x) => x.textContent)).toEqual([
      'Nguyên con đông lạnh',
      'Phi lê đông lạnh',
    ]);
    expect([...table.querySelectorAll('.trade-code')].map((x) => x.textContent)).toEqual([
      '0303.42',
      '0304.87',
    ]);
    const sources = [...table.querySelectorAll('details')];
    expect(sources.map((d) => d.querySelector('p')!.textContent)).toEqual(
      hsForms.map((f) => f.source),
    );
    // Told apart when read out one by one.
    expect(sources[1].querySelector('summary')!.textContent).toBe('Nguồn mã 0304.87');
    expect(host.textContent).toContain(NOTICE);
    expect(host.textContent).not.toContain('Dạng hàng tham khảo');
    expect(host.textContent).not.toContain('Loin đông lạnh');
    expect(host.textContent).not.toContain(NO_CODES);
    expect(host.textContent).not.toContain(DRAFT);
    expect(host.textContent).toContain('Cá đại dương · TUN-01');
    expect(host.querySelector('a[href="#home"]')!.textContent).toBe('Xem HS theo dạng hàng');
  });
  it('keep both rows of one form, as they are stored', async () => {
    const twice = [hsForms[0], { ...hsForms[0], hs6: '0303.43' }];
    const host = await profile({ hsForms: twice, cites: null, tradeReviewed: false });
    expect([...host.querySelectorAll('.trade-code')].map((x) => x.textContent)).toEqual([
      '0303.42',
      '0303.43',
    ]);
  });
  it('without any, the product forms stay and it says so', async () => {
    const host = await profile({ hsForms: [], cites: null, tradeReviewed: false });
    expect(host.querySelector('table')).toBeNull();
    expect(host.textContent).toContain('Dạng hàng tham khảo');
    expect(host.textContent).toContain('Loin đông lạnh');
    expect(host.textContent).toContain(NO_CODES);
    expect(host.textContent).not.toContain(NOTICE);
    // Nothing to mark.
    expect(host.textContent).not.toContain(DRAFT);
  });
});

describe('CITES on a profile', () => {
  it('not checked', async () => {
    const host = await profile({ hsForms, cites: null, tradeReviewed: true });
    expect(host.textContent).toContain(UNCHECKED);
    expect(host.textContent).not.toContain('Không có trong danh mục');
    expect(host.textContent).not.toContain('Phụ lục');
  });
  it('not listed', async () => {
    const host = await profile({ hsForms: [], cites: notListed, tradeReviewed: true });
    expect(host.textContent).toContain(
      'Không có trong danh mục CITES khi đối chiếu ngày 26/12/2026.',
    );
    expect(host.textContent).toContain(NATIONAL);
    expect(host.textContent).toContain('Species+ đối chiếu');
    expect(host.textContent).not.toContain(UNCHECKED);
    expect(host.textContent).not.toContain('Phụ lục');
  });
  it.each([
    ['I', 'Thường bị cấm buôn bán thương mại quốc tế.', 'Buôn bán quốc tế cần giấy phép CITES.'],
    ['II', 'Buôn bán quốc tế cần giấy phép CITES.', 'Thường bị cấm'],
    ['III', 'Buôn bán quốc tế cần giấy phép CITES.', 'Thường bị cấm'],
  ] as const)('listed in appendix %s', async (appendix, says, not) => {
    const cites = listed(appendix, { note: 'Chỉ quần thể Đại Tây Dương.' });
    const host = await profile({ hsForms: [], cites, tradeReviewed: true });
    expect(host.querySelector('.cover-tags .cites-tag')!.textContent).toBe(
      `CITES Phụ lục ${appendix}`,
    );
    const block = host.querySelector('.trade-cites')!;
    expect(block.textContent).toContain(`CITES Phụ lục ${appendix}`);
    expect(block.textContent).toContain(says);
    expect(block.textContent).toContain('Chỉ quần thể Đại Tây Dương.');
    expect(block.textContent).toContain('Species+ đối chiếu');
    expect(block.textContent).toContain('Đối chiếu ngày 26/12/2026.');
    expect(host.textContent).not.toContain(not);
    expect(host.textContent).not.toContain('Không có trong danh mục');
    expect(host.textContent).not.toContain(UNCHECKED);
  });
});

describe('a draft', () => {
  it('marks the codes and the CITES record, each where it stands', async () => {
    const host = await profile({ hsForms, cites: notListed, tradeReviewed: false });
    expect(host.querySelector('.trade-codes')!.textContent).toContain(DRAFT);
    expect(host.querySelector('.trade-cites')!.textContent).toContain(DRAFT);
    expect(count(host, DRAFT)).toBe(2);
  });
  it('marks only what is there', async () => {
    const codes = await profile({ hsForms, cites: null, tradeReviewed: false });
    expect(codes.querySelector('.trade-codes')!.textContent).toContain(DRAFT);
    expect(codes.querySelector('.trade-cites')!.textContent).not.toContain(DRAFT);
    const cites = await profile({ hsForms: [], cites: notListed, tradeReviewed: false });
    expect(count(cites, DRAFT)).toBe(1);
    expect(cites.querySelector('.trade-cites')!.textContent).toContain(DRAFT);
  });
});

it('an older API: neither block, the product forms as before', async () => {
  const host = await profile({});
  expect(host.querySelector('table, .trade-codes, .trade-cites, .cites-tag')).toBeNull();
  expect(host.textContent).not.toContain('CITES');
  expect(host.textContent).not.toContain(NO_CODES);
  expect(host.textContent).toContain('Dạng hàng tham khảo');
});

describe('a plain day', () => {
  const zone = process.env.TZ;
  afterEach(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  it('is the same day west of Greenwich', () => {
    process.env.TZ = 'America/Los_Angeles';
    // The zone is really in force: a Date would show the day before.
    expect(new Date('2026-12-26').getDate()).toBe(25);
    expect(plainDay('2026-12-26')).toBe('26/12/2026');
    expect(plainDay('2026-03-05')).toBe('5/3/2026');
  });
});

describe('the appendix tag', () => {
  const cover = (
    cites: Cites | null,
    props: Partial<Parameters<typeof SpeciesCover>[0]> = {},
    reviewed = true,
  ) =>
    render(
      <SpeciesCover
        item={{ ...tuna, cites, tradeReviewed: reviewed }}
        reveal={{ names: true }}
        mode="profile"
        {...props}
      />,
    );
  it('stands beside the group, only for a listed species', () => {
    const tags = cover(listed('II')).querySelector('.cover-tags')!;
    expect(tags.querySelector('.cover-group')!.nextElementSibling!.textContent).toBe(
      'CITES Phụ lục II',
    );
    expect(cover(notListed).textContent).not.toContain('CITES');
    expect(cover(null).textContent).not.toContain('CITES');
  });
  it('of a draft says so', () => {
    expect(cover(listed('II'), {}, false).textContent).toContain(DRAFT);
    expect(cover(notListed, {}, false).textContent).not.toContain(DRAFT);
  });
  it.each([
    ['a photo question', { mode: 'image', reveal: { names: false } }],
    [
      'a flashcard that asks for the species',
      { mode: 'flashcard', reveal: { names: false, vi: false } },
    ],
    ['a flashcard that names it', { mode: 'flashcard', reveal: { names: false, vi: true } }],
  ] as const)('is not in %s', (_, props) => {
    const host = cover(listed('I'), props, false);
    expect(host.textContent).not.toContain('CITES');
    expect(host.textContent).not.toContain(DRAFT);
  });
  it.each([
    ['tile', true],
    ['row', false],
  ])('is on the library %s of a listed species', (_, wide) => {
    const items: CatalogItem[] = [
      { ...tuna, revisionId: 'a', cites: listed('II'), tradeReviewed: true },
      { ...tuna, revisionId: 'b', cites: listed('I'), tradeReviewed: false },
      { ...tuna, revisionId: 'c', cites: notListed, tradeReviewed: false },
      { ...tuna, revisionId: 'd', cites: null, tradeReviewed: false },
      { ...tuna, revisionId: 'e' },
    ];
    const host = render(<LibraryResults items={items} wide={wide} levelOf={null} />);
    const cards = [...host.querySelectorAll('.library-card')];
    expect(cards.map((c) => c.querySelector('.cites-tag')?.textContent)).toEqual([
      'CITES Phụ lục II',
      'CITES Phụ lục I',
      undefined,
      undefined,
      undefined,
    ]);
    expect(cards.map((c) => c.textContent!.includes(DRAFT))).toEqual([
      false,
      true,
      false,
      false,
      false,
    ]);
    expect(cards[0].querySelector('.species-card-tag')!.nextElementSibling!.className).toContain(
      'cites-tag',
    );
  });
});
