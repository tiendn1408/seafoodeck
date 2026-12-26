import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, useState } from 'react';
import { TradeFields } from './TradeFields';
import { settleTrade, tradeForms } from './trade';
import { button, click, mount, unmountAll } from '@web/learner/testDom';

type Data = Record<string, unknown>;
let data: Data;
function Form({ start, forms = [] }: { start: Data; forms?: string[] }) {
  const [now, setNow] = useState(start);
  return (
    <TradeFields
      data={now}
      forms={forms}
      onChange={(next) => {
        data = next;
        setNow(next);
      }}
    />
  );
}
function open(start: Data, forms?: string[]) {
  data = start;
  return mount(<Form start={start} forms={forms} />);
}
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** The nth control whose label starts with these words. */
function control(host: HTMLElement, label: string, n = 0) {
  const found = [...host.querySelectorAll('label')].filter((l) => l.textContent?.startsWith(label));
  return (found[n]?.querySelector('input, select, textarea') ?? null) as Control;
}
function type(el: Control, value: string) {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }));
  });
}
const row = { form: 'Phi lê đông lạnh', hs6: '0304.87', source: 'HS 2022, 0304.87' };
const cites = { status: 'not_listed', source: 'Species+', checkedAt: '2026-12-01' };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 26, 0, 30) });
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
});

describe('the rows of codes', () => {
  it('are added, filled in and removed', async () => {
    const host = open({ vi: 'Cá ngừ', mystery: { a: 1 } });
    expect(control(host, 'Mã HS')).toBeNull();
    await click(button(host, 'Thêm dạng hàng'));
    // Ready to type in.
    expect(document.activeElement).toBe(control(host, 'Dạng hàng'));
    type(control(host, 'Dạng hàng'), row.form);
    // Half filled: it stays as it is.
    expect(data.hsForms).toEqual([{ form: row.form, hs6: '', source: '' }]);
    type(control(host, 'Mã HS'), row.hs6);
    type(control(host, 'Nguồn'), row.source);
    expect(data).toEqual({ vi: 'Cá ngừ', mystery: { a: 1 }, hsForms: [row] });
    await click(button(host, 'Thêm dạng hàng'));
    type(control(host, 'Dạng hàng', 1), 'Nguyên con');
    await click(host.querySelector<HTMLElement>('[aria-label="Xóa dòng 1"]')!);
    expect(data.hsForms).toEqual([{ form: 'Nguyên con', hs6: '', source: '' }]);
    expect(document.activeElement).toBe(button(host, 'Thêm dạng hàng'));
    expect(button(host, 'Xóa dòng').textContent).toBe('Xóa dòng');
  });
  it('say what to type, with an example', () => {
    const host = open({ hsForms: [row] });
    expect(control(host, 'Mã HS').closest('label')!.textContent).toContain('0304.87');
    expect(control(host, 'Nguồn').closest('label')!.textContent).toContain('ví dụ');
  });
  it('offer the forms of other species', () => {
    const host = open({ hsForms: [row] }, ['Nguyên con', 'Tươi']);
    const list = document.getElementById(control(host, 'Dạng hàng').getAttribute('list')!)!;
    expect([...list.querySelectorAll('option')].map((o) => o.value)).toEqual([
      'Nguyên con',
      'Tươi',
    ]);
  });
  it('survive a malformed record', async () => {
    const host = open({ hsForms: [null, { form: 'Tươi', hs6: 302.32 }], cites: 'x' });
    expect(control(host, 'Mã HS', 1).value).toBe('302.32');
    expect(control(host, 'Tình trạng CITES').value).toBe('');
    type(control(host, 'Dạng hàng'), 'A');
    expect((data.hsForms as unknown[])[0]).toEqual({ form: 'A' });
    unmountAll();
    expect(control(open({ hsForms: 'x' }), 'Mã HS')).toBeNull();
  });
});

describe('CITES', () => {
  const status = (host: HTMLElement) => control(host, 'Tình trạng CITES');
  it('is not checked without a record, and asks for nothing more', () => {
    const host = open({});
    expect([...status(host).querySelectorAll('option')].map((o) => o.textContent)).toEqual([
      'Chưa kiểm',
      'Không có trong danh mục',
      'Có trong danh mục',
    ]);
    expect(status(host).value).toBe('');
    for (const label of ['Phụ lục', 'Nguồn', 'Ngày', 'Ghi chú'])
      expect(control(host, label)).toBeNull();
  });
  it('takes the local day of the editor when a status is first chosen', () => {
    const host = open({});
    type(status(host), 'not_listed');
    expect(data.cites).toEqual({ status: 'not_listed', source: '', checkedAt: '2026-12-26' });
    expect(control(host, 'Phụ lục')).toBeNull();
    expect((control(host, 'Ngày') as HTMLInputElement).type).toBe('date');
  });
  it('keeps the day already there and asks for the appendix only when listed', () => {
    const host = open({ cites });
    type(status(host), 'listed');
    expect(data.cites).toEqual({ ...cites, status: 'listed' });
    // Nothing is guessed.
    expect(control(host, 'Phụ lục').value).toBe('');
    type(control(host, 'Phụ lục'), 'II');
    type(control(host, 'Ghi chú'), 'Trừ quần thể nuôi');
    expect(data.cites).toEqual({
      ...cites,
      status: 'listed',
      appendix: 'II',
      note: 'Trừ quần thể nuôi',
    });
    type(status(host), 'not_listed');
    expect(data.cites).not.toHaveProperty('appendix');
    type(status(host), '');
    expect(data).toEqual({});
  });
});

it('takes the Japanese trade name', () => {
  const host = open({ jaTrade: null });
  const name = control(host, 'Tên thương mại Nhật');
  expect(name.value).toBe('');
  expect(name.lang).toBe('ja');
  type(name, 'キハダ');
  expect(data).toEqual({ jaTrade: 'キハダ' });
});

describe('what is saved', () => {
  it('has no blanks', () => {
    const typed = {
      vi: 'Cá ngừ',
      hsForms: [{ form: ' ', hs6: '', source: '' }],
      cites: { ...cites, source: ' Species+ ', note: ' ' },
      jaTrade: '  ',
    };
    expect(settleTrade(typed, { vi: 'Cá ngừ' })).toEqual({ vi: 'Cá ngừ', cites });
    expect(settleTrade({ hsForms: [] }, { hsForms: [row], cites, jaTrade: 'キハダ' })).toEqual({});
  });
  it('keeps a half-filled row for the API to refuse', () => {
    const half = { form: '', hs6: '0304.87', source: '' };
    const blank = { form: '', hs6: '', source: '' };
    expect(settleTrade({ hsForms: [blank, half, row] }, {}).hsForms).toEqual([half, row]);
  });
  it('is the stored data where nothing was changed', () => {
    const base = { jaTrade: null, hsForms: [{ ...row, form: ' Tươi ' }], cites, extra: [1] };
    expect(settleTrade(structuredClone(base), base)).toEqual(base);
    // Typed and cleared again.
    expect(settleTrade({ ...base, jaTrade: '' }, base)).toEqual(base);
    expect(settleTrade({ jaTrade: '' }, {})).toEqual({});
  });
});

it('collects each form of the loaded revisions once', () => {
  expect(
    tradeForms([
      { hsForms: [row, { ...row, form: 'phi lê  Đông lạnh ' }, null], forms: ['Loin'] },
      { hsForms: 'x', forms: ['loin', '', 3] },
      null,
      { hsForms: [{ form: 'Nguyên con' }] },
    ]),
  ).toEqual(['Phi lê đông lạnh', 'Nguyên con', 'Loin']);
});
