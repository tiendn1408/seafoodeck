import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act } from 'react';
import { HsAdmin, type AdminScenario, type AdminTariff } from './HsAdmin';
import { button, click, mount, unmountAll } from '@web/learner/testDom';

const tariff: AdminTariff = {
  id: 't1',
  code: '030617',
  level: 6,
  market: 'VN',
  version: 'v1',
  source: 's',
  reviewedBy: 'x',
};
let bodies: { path: string; body: Record<string, any> }[];
beforeEach(() => {
  bodies = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      bodies.push({ path: String(url), body: JSON.parse(String(init?.body ?? '{}')) });
      return Promise.resolve(new Response('{}', { status: 201 }));
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
});
const render = (scenarios: AdminScenario[] = []) =>
  mount(
    <HsAdmin
      revisionId="r1"
      tariffs={[tariff]}
      scenarios={scenarios}
      refresh={() => Promise.resolve()}
    />,
  );
function labelled(host: HTMLElement, text: string, nth = 0) {
  const all = [...host.querySelectorAll('label')].filter((l) => l.textContent?.startsWith(text));
  return all[nth]!.querySelector('input,textarea,select') as HTMLInputElement & HTMLTextAreaElement;
}
function setText(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
  act(() => {
    Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
function fillBase(host: HTMLElement) {
  setText(labelled(host, 'Đề bài'), 'Tôm hấp');
  setText(labelled(host, 'Giải thích'), 'vì');
  act(() => {
    const sel = labelled(host, 'Dòng mã tham chiếu') as unknown as HTMLSelectElement;
    sel.value = 't1';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const lastData = () => bodies.at(-1)!.body.data;
async function submit(host: HTMLElement) {
  const form = [...host.querySelectorAll('form')].find((f) =>
    f.textContent?.includes('Lưu tình huống nháp'),
  )!;
  await act(async () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
}

it('posts exactly the old payload when no step is added', async () => {
  const host = render();
  fillBase(host);
  await submit(host);
  expect(bodies.at(-1)!.path).toContain('/admin/scenarios');
  expect('steps' in lastData()).toBe(false);
  expect(bodies.at(-1)!.body).toEqual({
    revisionId: 'r1',
    tariffId: 't1',
    data: {
      prompt: 'Tôm hấp',
      explanation: 'vì',
      kind: 'code',
      facts: {
        frozen: 'unknown',
        filleted: 'unknown',
        cooked: 'unknown',
        seasoned: 'unknown',
        smoked: 'unknown',
      },
      options: [
        { label: '030617', correct: true },
        { label: 'Chưa đủ thông tin', correct: false },
      ],
    },
  });
});

it('adds steps up to 3, removes them, and posts the correct option flagged', async () => {
  const host = render();
  fillBase(host);
  const add = () => button(host, 'Thêm bước dẫn');
  await click(add());
  await click(add());
  await click(add());
  expect(add().disabled).toBe(true);
  await click(button(host, 'Xóa bước'));
  expect(add().disabled).toBe(false);
  setText(labelled(host, 'Câu hỏi của bước', 0), 'Còn vỏ?');
  setText(labelled(host, 'Đáp án đúng', 0), 'Có');
  setText(labelled(host, 'Đáp án sai', 0), 'Không, , Chưa rõ');
  setText(labelled(host, 'Ghi chú bẫy', 0), 'Bẫy hấp');
  setText(labelled(host, 'Câu hỏi của bước', 1), 'Đã nấu?');
  setText(labelled(host, 'Đáp án đúng', 1), 'Rồi');
  setText(labelled(host, 'Đáp án sai', 1), 'Chưa');
  await submit(host);
  expect(lastData().steps).toEqual([
    {
      prompt: 'Còn vỏ?',
      options: [
        { label: 'Có', correct: true },
        { label: 'Không', correct: false },
        { label: 'Chưa rõ', correct: false },
      ],
      trap: 'Bẫy hấp',
    },
    {
      prompt: 'Đã nấu?',
      options: [
        { label: 'Rồi', correct: true },
        { label: 'Chưa', correct: false },
      ],
    },
  ]);
});

it('blocks submit with an inline message when a step is incomplete', async () => {
  const host = render();
  fillBase(host);
  await click(button(host, 'Thêm bước dẫn'));
  await submit(host);
  expect(bodies).toHaveLength(0);
  expect(host.querySelector('[role="status"]')!.textContent).toContain('câu hỏi');
  setText(labelled(host, 'Câu hỏi của bước'), 'Q');
  setText(labelled(host, 'Đáp án đúng'), 'A');
  await submit(host);
  expect(bodies).toHaveLength(0);
  expect(host.querySelector('[role="status"]')!.textContent).toContain('đáp án sai');
});

it('hides the block and drops steps for kind insufficient', async () => {
  const host = render();
  fillBase(host);
  await click(button(host, 'Thêm bước dẫn'));
  act(() => {
    const sel = labelled(host, 'Loại tình huống') as unknown as HTMLSelectElement;
    sel.value = 'insufficient';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
  expect(host.textContent).not.toContain('Thêm bước dẫn');
  setText(labelled(host, 'Câu hỏi cần bổ sung'), 'Hỏi?');
  await submit(host);
  expect(bodies).toHaveLength(1);
  expect('steps' in lastData()).toBe(false);
});

it('shows the step count only for scenarios that have steps', () => {
  const host = render([
    { id: 's1', status: 'draft', tariffId: 't1', data: { prompt: 'A', steps: [{}, {}] } },
    { id: 's2', status: 'draft', tariffId: 't1', data: { prompt: 'B' } },
  ]);
  const articles = [...host.querySelectorAll('article')].filter((a) => a.querySelector('h3'));
  expect(articles[0]!.textContent).toContain('Bước dẫn: 2');
  expect(articles[1]!.textContent).not.toContain('Bước dẫn');
});

function addStep(host: HTMLElement, n: number, q: string, ok: string, wrong: string, trap = '') {
  setText(labelled(host, 'Câu hỏi của bước', n), q);
  setText(labelled(host, 'Đáp án đúng', n), ok);
  setText(labelled(host, 'Đáp án sai', n), wrong);
  if (trap) setText(labelled(host, 'Ghi chú bẫy', n), trap);
}
const status = (host: HTMLElement) => host.querySelector('[role="status"]')!.textContent;
const kindTo = (host: HTMLElement, v: string) =>
  act(() => {
    const sel = labelled(host, 'Loại tình huống') as unknown as HTMLSelectElement;
    sel.value = v;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });

it('removing a middle step keeps the others intact', async () => {
  const host = render();
  fillBase(host);
  for (let i = 0; i < 3; i++) await click(button(host, 'Thêm bước dẫn'));
  addStep(host, 0, 'Q1', 'A1', 'W1');
  addStep(host, 1, 'Q2', 'A2', 'W2');
  addStep(host, 2, 'Q3', 'A3', 'W3', 'T3');
  await click([...host.querySelectorAll('button')].filter((b) => b.textContent === 'Xóa bước')[1]!);
  await submit(host);
  const steps = lastData().steps;
  expect(steps.map((s: { prompt: string }) => s.prompt)).toEqual(['Q1', 'Q3']);
  expect(steps[1].trap).toBe('T3');
  expect('trap' in steps[0]).toBe(false);
});

it('keeps the step drafts when switching insufficient back to code', async () => {
  const host = render();
  fillBase(host);
  await click(button(host, 'Thêm bước dẫn'));
  addStep(host, 0, 'Q', 'A', 'W');
  kindTo(host, 'insufficient');
  expect(host.textContent).not.toContain('Câu hỏi của bước');
  kindTo(host, 'code');
  expect(labelled(host, 'Câu hỏi của bước').value).toBe('Q');
  await submit(host);
  expect(lastData().kind).toBe('code');
  expect(lastData().steps).toHaveLength(1);
});

it('blocks more than 5 wrong answers, over-long fields and wrong equal to correct', async () => {
  const host = render();
  fillBase(host);
  await click(button(host, 'Thêm bước dẫn'));
  addStep(host, 0, 'Q', 'A', 'a,b,c,d,e,f');
  await submit(host);
  expect(bodies).toHaveLength(0);
  expect(status(host)).toContain('tối đa 5 đáp án sai');
  addStep(host, 0, 'Q', 'A', 'b, c');
  setText(labelled(host, 'Ghi chú bẫy'), 'x'.repeat(401));
  await submit(host);
  expect(status(host)).toContain('ghi chú bẫy tối đa 400');
  setText(labelled(host, 'Ghi chú bẫy'), '');
  setText(labelled(host, 'Đáp án sai'), 'b, ' + 'y'.repeat(201));
  await submit(host);
  expect(status(host)).toContain('mỗi đáp án tối đa 200');
  setText(labelled(host, 'Đáp án sai'), 'b');
  setText(labelled(host, 'Câu hỏi của bước'), 'q'.repeat(501));
  await submit(host);
  expect(status(host)).toContain('câu hỏi tối đa 500');
  setText(labelled(host, 'Câu hỏi của bước'), 'Q');
  setText(labelled(host, 'Đáp án sai'), 'b,  a ');
  await submit(host);
  expect(status(host)).toContain('không được trùng');
  expect(bodies).toHaveLength(0);
});
