import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { FeedbackButton } from './Feedback';
import { setFeedbackContext } from './feedbackContext';
import { button, click, mount, unmountAll } from './testDom';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

type Post = { url: string; body: Record<string, unknown> };
let posts: Post[];
let reply: () => Promise<Response>;
beforeEach(() => {
  posts = [];
  reply = () => Promise.resolve(json({ id: 'f1', createdAt: '2026-11-30T08:00:00.000Z' }, 201));
  location.hash = '#library';
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init?: RequestInit) => {
      posts.push({ url: String(url), body: JSON.parse(String(init?.body ?? 'null')) });
      return reply();
    }),
  );
});
afterEach(() => {
  unmountAll();
  vi.unstubAllGlobals();
  setFeedbackContext(null);
  location.hash = '';
});

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const textarea = () => dialog()!.querySelector('textarea') as HTMLTextAreaElement;
const radio = (label: string) => {
  const l = [...dialog()!.querySelectorAll('label')].find((x) => x.textContent?.trim() === label);
  if (!l) throw new Error('no radio ' + label);
  return l.querySelector('input[type="radio"]') as HTMLInputElement;
};
const send = () => button(dialog()!, 'Gửi góp ý');
function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(textarea(), value);
    textarea().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const escape = () =>
  act(() => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })));
const tab = (shift = false) =>
  act(
    () =>
      void document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true }),
      ),
  );
async function open() {
  const host = mount(<FeedbackButton />);
  await click(button(host, 'Góp ý'));
  return host;
}

describe('FeedbackButton', () => {
  it('opens a modal dialog named "Góp ý", takes focus in, Escape closes and returns focus', async () => {
    const host = mount(<FeedbackButton />);
    const opener = button(host, 'Góp ý');
    expect(dialog()).toBeNull();
    await click(opener);
    const d = dialog()!;
    expect(d).not.toBeNull();
    expect(d.getAttribute('aria-modal')).toBe('true');
    const name = document.getElementById(d.getAttribute('aria-labelledby')!)?.textContent;
    expect(name).toBe('Góp ý');
    expect(d.contains(document.activeElement)).toBe(true);
    escape();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('keeps the dialog and the draft when Escape or Tab belongs to an IME composition', async () => {
    await open();
    type('Ca ngu');
    const keydown = (init: KeyboardEventInit) =>
      act(() => {
        const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
        textarea().dispatchEvent(e);
      });
    act(() => textarea().focus());
    keydown({ key: 'Escape', isComposing: true });
    expect(dialog()).not.toBeNull();
    keydown({ key: 'Escape', keyCode: 229 });
    expect(dialog()).not.toBeNull();
    expect(textarea().value).toBe('Ca ngu');
    // An Escape another handler already took is left alone too.
    act(() => {
      const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
      e.preventDefault();
      textarea().dispatchEvent(e);
    });
    expect(dialog()).not.toBeNull();
    // Tab during composition does not wrap.
    const last = send();
    act(() => last.focus());
    act(
      () =>
        void last.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Tab', isComposing: true, bubbles: true }),
        ),
    );
    expect(document.activeElement).toBe(last);
    // A plain Escape after the composition still closes.
    escape();
    expect(dialog()).toBeNull();
  });

  it('wraps Tab from the last control to the first and Shift+Tab back', async () => {
    await open();
    type('Có lỗi');
    // Named independently of the implementation: the checked kind opens the order, sending ends it.
    const first = radio('Lỗi');
    const last = send();
    act(() => last.focus());
    tab();
    expect(document.activeElement).toBe(first);
    tab(true);
    expect(document.activeElement).toBe(last);
  });

  it('pulls Tab and Shift+Tab into the dialog when focus is outside it (clicked sheet text)', async () => {
    await open();
    type('Có lỗi');
    act(() => (document.activeElement as HTMLElement).blur());
    expect(document.activeElement).toBe(document.body);
    tab();
    expect(document.activeElement).toBe(radio('Lỗi'));
    act(() => (document.activeElement as HTMLElement).blur());
    tab(true);
    expect(document.activeElement).toBe(send());
  });

  it('keeps Tab on the only control after sending', async () => {
    await open();
    type('Cảm ơn');
    await click(send());
    const done = button(dialog()!, 'Đóng');
    expect(document.activeElement).toBe(done);
    tab();
    expect(document.activeElement).toBe(done);
    tab(true);
    expect(document.activeElement).toBe(done);
    act(() => done.blur());
    tab();
    expect(document.activeElement).toBe(done);
  });

  it('a press that starts in the text box and ends on the backdrop does not close', async () => {
    await open();
    type('Nội dung dài đang chọn');
    const backdrop = dialog()!.parentElement!;
    act(() => void textarea().dispatchEvent(new Event('pointerdown', { bubbles: true })));
    act(() => void backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(dialog()).not.toBeNull();
    expect(textarea().value).toBe('Nội dung dài đang chọn');
  });

  it('a press and click on the backdrop closes and returns focus', async () => {
    const host = await open();
    const backdrop = dialog()!.parentElement!;
    act(() => void backdrop.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    act(() => void backdrop.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button(host, 'Góp ý'));
  });

  it('offers the three kinds as one radio group, "Lỗi" by default', async () => {
    await open();
    const group = dialog()!.querySelector('fieldset')!;
    expect(group.querySelector('legend')?.textContent).toBe('Loại góp ý');
    const radios = [...group.querySelectorAll<HTMLInputElement>('input[type="radio"]')];
    expect(radios.map((r) => r.closest('label')?.textContent?.trim())).toEqual([
      'Lỗi',
      'Nội dung sai',
      'Ý kiến',
    ]);
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    expect(radio('Lỗi').checked).toBe(true);
  });

  it('labels the text box, counts characters politely and caps it at 1000', async () => {
    await open();
    const box = textarea();
    const label = box.closest('label') ?? document.querySelector(`label[for="${box.id}"]`);
    expect(label?.textContent).toContain('Nội dung góp ý');
    expect(box.maxLength).toBe(1000);
    const counter = dialog()!.querySelector('[aria-live="polite"]')!;
    expect(counter.textContent).toBe('0/1000');
    type('Ảnh sai');
    expect(counter.textContent).toBe('7/1000');
  });

  it('disables "Gửi góp ý" for empty or blank text and while sending', async () => {
    let release!: (r: Response) => void;
    reply = () => new Promise((r) => (release = r));
    await open();
    expect(send().disabled).toBe(true);
    type('   \n ');
    expect(send().disabled).toBe(true);
    type('Ảnh mờ');
    expect(send().disabled).toBe(false);
    await click(send());
    expect(send().disabled).toBe(true);
    await act(async () => {
      release(json({ id: 'f1', createdAt: '2026-11-30T08:00:00.000Z' }, 201));
      await new Promise((r) => setTimeout(r, 0));
    });
  });

  it('posts the kind, trimmed message, page and context without any answer', async () => {
    setFeedbackContext({ sessionId: 'g1', questionId: 'q1', targetLabel: 'Tên tiếng Anh' });
    await open();
    await click(radio('Nội dung sai'));
    type('  Tên sai chính tả  ');
    await click(send());
    expect(posts).toHaveLength(1);
    expect(posts[0].url).toBe('/api/v1/feedback');
    const body = posts[0].body;
    expect(Object.keys(body).sort()).toEqual(['context', 'kind', 'message', 'page']);
    expect(body.kind).toBe('content');
    expect(body.message).toBe('Tên sai chính tả');
    expect(body.page).toBe('#library');
    const context = body.context as Record<string, string>;
    expect(Object.keys(context).sort()).toEqual([
      'questionId',
      'sessionId',
      'targetLabel',
      'userAgent',
      'viewport',
    ]);
    expect(context.userAgent).toBe(navigator.userAgent);
    expect(context.viewport).toBe(`${window.innerWidth}x${window.innerHeight}`);
    expect(context).toMatchObject({
      sessionId: 'g1',
      questionId: 'q1',
      targetLabel: 'Tên tiếng Anh',
    });
  });

  it('works without a study context, "#home" for an empty hash, page cut to 200', async () => {
    location.hash = '';
    await open();
    type('Ý kiến hay');
    await click(radio('Ý kiến'));
    await click(send());
    expect(posts[0].body.kind).toBe('idea');
    expect(posts[0].body.page).toBe('#home');
    expect(Object.keys(posts[0].body.context as object).sort()).toEqual(['userAgent', 'viewport']);

    unmountAll();
    location.hash = '#profile/' + 'a'.repeat(300);
    await open();
    type('Dài');
    await click(send());
    expect((posts[1].body.page as string).length).toBe(200);
    expect((posts[1].body.page as string).startsWith('#profile/')).toBe(true);
  });

  it('thanks on success with a "Đóng" button, and the next open starts empty', async () => {
    const host = await open();
    await click(radio('Ý kiến'));
    type('Cảm ơn');
    await click(send());
    const status = dialog()!.querySelector('[role="status"]')!;
    expect(status.textContent).toBe('Đã gửi. Cảm ơn bạn!');
    expect(dialog()!.querySelector('textarea')?.value ?? '').toBe('');
    await click(button(dialog()!, 'Đóng'));
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button(host, 'Góp ý'));
    await click(button(host, 'Góp ý'));
    expect(textarea().value).toBe('');
    expect(radio('Lỗi').checked).toBe(true);
    expect(dialog()!.querySelector('[role="status"]')!.textContent).toBe('');
    expect(send().disabled).toBe(true);
  });

  it('keeps the text and shows the error in the error note', async () => {
    reply = () => Promise.resolve(json({ message: 'Máy chủ lỗi.' }, 500));
    await open();
    type('Không tải được ảnh');
    await click(send());
    const note = dialog()!.querySelector('.pilot-error[role="alert"]');
    expect(note?.textContent).toContain('Máy chủ lỗi.');
    expect(textarea().value).toBe('Không tải được ảnh');
    expect(send().disabled).toBe(false);
  });

  it("shows the server's message on 429", async () => {
    reply = () =>
      Promise.resolve(json({ message: 'Bạn đã gửi quá nhiều góp ý; thử lại sau.' }, 429));
    await open();
    type('Lần thứ 11');
    await click(send());
    expect(dialog()!.querySelector('.pilot-error')?.textContent).toContain(
      'Bạn đã gửi quá nhiều góp ý; thử lại sau.',
    );
    expect(textarea().value).toBe('Lần thứ 11');
  });
});
