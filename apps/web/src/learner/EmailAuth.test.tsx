import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Login } from './Login';
import { emailProblem, normaliseEmail, PasswordReset, Signup } from './EmailAuth';
import { button, click, field, mount, setValue, submit, unmountAll } from './testDom';

const reply = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));
const accepted = () => reply({ ok: true }, 202);
const noContent = () => Promise.resolve(new Response(null, { status: 204 }));
const auth = { role: 'student', internal: false, csrf: 'c2', expiresAt: 'x', userId: 'u1' };
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  unmountAll();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const call = (i: number) => ({
  path: fetchMock.mock.calls[i][0] as string,
  body: JSON.parse(fetchMock.mock.calls[i][1].body as string),
});
const alertText = (host: HTMLElement) => host.querySelector('[role="alert"]')?.textContent ?? '';
const pressed = (b: HTMLElement) => b.getAttribute('aria-disabled') === 'true';

async function fillSignup(host: HTMLElement, email = '  Hoa@Example.COM ') {
  setValue(field(host, 'Email'), email);
  setValue(field(host, 'Tên hiển thị'), 'Hoa');
  setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
  await submit(host);
}

describe('email helpers', () => {
  it('normalises and checks emails conservatively', () => {
    expect(normaliseEmail('  Hoa@Example.COM\t')).toBe('hoa@example.com');
    expect(emailProblem('hoa@example.com')).toBeNull();
    expect(emailProblem('')).toMatch(/Nhập email/);
    expect(emailProblem('hoa@example')).toMatch(/chưa đúng/);
    expect(emailProblem('ho a@example.com')).toMatch(/chưa đúng/);
    expect(emailProblem('a'.repeat(75) + '@x.com')).toMatch(/80/);
  });
});

describe('login links', () => {
  it('labels the account field for email or username', () => {
    const html = renderToString(<Login onLogin={() => {}} />);
    expect(html).toContain('Email hoặc tên đăng nhập');
  });
  it('hides signup and reset links unless the server opened signup; invite link stays', () => {
    const off = mount(<Login onLogin={() => {}} />);
    expect(off.textContent).not.toContain('Tạo tài khoản');
    expect(off.textContent).not.toContain('Quên mật khẩu?');
    expect(off.textContent).toContain('Học thử bằng mã mời');
    unmountAll();
    const on = mount(<Login onLogin={() => {}} signupEnabled />);
    expect(on.textContent).toContain('Tạo tài khoản');
    expect(on.textContent).toContain('Quên mật khẩu?');
    expect(on.textContent).toContain('Học thử bằng mã mời');
  });
  it('opens signup from login and returns, focusing the first field each time', async () => {
    const host = mount(<Login onLogin={() => {}} signupEnabled />);
    await click(button(host, 'Tạo tài khoản'));
    expect(document.activeElement).toBe(field(host, 'Email'));
    await click(button(host, 'Quay lại đăng nhập'));
    expect(document.activeElement).toBe(field(host, 'Email hoặc tên đăng nhập'));
    expect(host.textContent).toContain('Học thử bằng mã mời');
  });
});

describe('Signup', () => {
  it('validates in Vietnamese before calling the API and focuses the field at fault', async () => {
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    setValue(field(host, 'Email'), 'hoa@');
    setValue(field(host, 'Tên hiển thị'), 'Hoa');
    setValue(field(host, 'Mật khẩu'), 'dummy-pass-123');
    await submit(host);
    expect(alertText(host)).toMatch(/Email chưa đúng/);
    expect(document.activeElement).toBe(field(host, 'Email'));
    setValue(field(host, 'Email'), 'hoa@example.com');
    setValue(field(host, 'Tên hiển thị'), '   ');
    await submit(host);
    expect(alertText(host)).toMatch(/tên hiển thị/i);
    expect(document.activeElement).toBe(field(host, 'Tên hiển thị'));
    setValue(field(host, 'Tên hiển thị'), 'Hoa');
    setValue(field(host, 'Mật khẩu'), 'short');
    await submit(host);
    expect(alertText(host)).toMatch(/ít nhất 8 ký tự/);
    expect(document.activeElement).toBe(field(host, 'Mật khẩu'));
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('sends the normalised request, then verifies the code and logs in', async () => {
    fetchMock.mockReturnValueOnce(accepted()).mockReturnValueOnce(reply(auth));
    const onLogin = vi.fn();
    const host = mount(<Signup onLogin={onLogin} onBack={() => {}} />);
    await fillSignup(host);
    expect(call(0)).toEqual({
      path: '/api/v1/auth/signup/request',
      body: { email: 'hoa@example.com' },
    });
    expect(host.textContent).toContain('Mã đã gửi tới hoa@example.com');
    const code = field(host, 'Mã 6 số');
    expect(document.activeElement).toBe(code);
    expect(code.getAttribute('inputmode')).toBe('numeric');
    expect(code.getAttribute('autocomplete')).toBe('one-time-code');
    expect(code.getAttribute('maxlength')).toBe('6');
    expect(code.getAttribute('pattern')).toBe('[0-9]{6}');
    setValue(code, '12 34a5');
    expect(code.value).toBe('12345');
    await submit(host);
    expect(alertText(host)).toMatch(/6 chữ số/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    setValue(code, '123456');
    await submit(host);
    expect(call(1)).toEqual({
      path: '/api/v1/auth/signup/verify',
      body: {
        email: 'hoa@example.com',
        code: '123456',
        displayName: 'Hoa',
        password: 'dummy-pass-123',
      },
    });
    expect(onLogin).toHaveBeenCalledWith(auth);
  });
  it('shows 429 and 503 messages as the API returned them', async () => {
    fetchMock.mockReturnValueOnce(reply({ message: 'Đăng ký chưa mở.' }, 503));
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    await fillSignup(host);
    expect(alertText(host)).toBe('Đăng ký chưa mở.');
    fetchMock.mockReturnValueOnce(
      reply({ message: 'Bạn thao tác quá nhiều lần; thử lại sau.' }, 429),
    );
    await submit(host);
    expect(alertText(host)).toBe('Bạn thao tác quá nhiều lần; thử lại sau.');
  });
  it('maps an English validation 400 to Vietnamese', async () => {
    fetchMock.mockReturnValueOnce(reply({ message: ['email must be an email'] }, 400));
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    await fillSignup(host);
    expect(alertText(host)).not.toMatch(/must/);
    expect(alertText(host)).toMatch(/chưa hợp lệ/);
  });
  it('a wrong or expired code gets a plain message; 429 on verify is shown as returned', async () => {
    fetchMock
      .mockReturnValueOnce(accepted())
      .mockReturnValueOnce(reply({ message: 'Invalid code' }, 400))
      .mockReturnValueOnce(reply({ message: 'Bạn thao tác quá nhiều lần; thử lại sau.' }, 429));
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    await fillSignup(host);
    setValue(field(host, 'Mã 6 số'), '000000');
    await submit(host);
    expect(alertText(host)).toMatch(/Mã chưa đúng hoặc đã hết hạn/);
    expect(alertText(host)).not.toMatch(/Invalid/);
    await submit(host);
    expect(alertText(host)).toBe('Bạn thao tác quá nhiều lần; thử lại sau.');
  });
  it('keeps the pending button focusable (aria-disabled) and never sends twice', async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise<Response>((r) => (release = r)));
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    const go = button(host, 'Gửi mã');
    go.focus();
    await fillSignup(host);
    const pending = button(host, 'Đang gửi');
    expect(pressed(pending)).toBe(true);
    expect(pending.disabled).toBe(false);
    expect(document.activeElement).toBe(pending);
    await submit(host);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      release(new Response(JSON.stringify({ ok: true }), { status: 202 }));
      await new Promise((r) => setTimeout(r, 0));
    });
    expect(host.textContent).toContain('Mã đã gửi tới');
  });
  it('resend waits 60 s, then sends again and restarts the countdown', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    fetchMock.mockImplementation(accepted);
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    await fillSignup(host);
    const resend = () => button(host, 'Gửi lại mã');
    expect(pressed(resend())).toBe(true);
    expect(resend().textContent).toContain('60');
    act(() => void vi.advanceTimersByTime(1000));
    expect(resend().textContent).toContain('59');
    await click(resend());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    act(() => void vi.advanceTimersByTime(59000));
    expect(pressed(resend())).toBe(false);
    expect(resend().textContent).not.toMatch(/\d/);
    await click(resend());
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(call(1)).toEqual(call(0));
    expect(host.querySelector('[role="status"]')!.textContent).toMatch(/Đã gửi mã mới/);
    expect(pressed(resend())).toBe(true);
    expect(resend().textContent).toContain('60');
  });
  it('"Đổi email" returns to the form with the values kept and the email focused', async () => {
    fetchMock.mockImplementation(accepted);
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    await fillSignup(host);
    await click(button(host, 'Đổi email'));
    expect(field(host, 'Email').value).toBe('hoa@example.com');
    expect(field(host, 'Tên hiển thị').value).toBe('Hoa');
    expect(document.activeElement).toBe(field(host, 'Email'));
  });
  it('the show/hide button reveals the password', async () => {
    const host = mount(<Signup onLogin={() => {}} onBack={() => {}} />);
    const toggle = host.querySelector<HTMLButtonElement>('button[aria-label="Hiện mật khẩu"]')!;
    expect(field(host, 'Mật khẩu').type).toBe('password');
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    await click(toggle);
    expect(field(host, 'Mật khẩu').type).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('PasswordReset', () => {
  it('requests a code, sets a new password (204) and reports the email back', async () => {
    fetchMock.mockReturnValueOnce(accepted()).mockReturnValueOnce(noContent());
    const onDone = vi.fn();
    const host = mount(<PasswordReset onDone={onDone} onBack={() => {}} />);
    expect(document.activeElement).toBe(field(host, 'Email'));
    setValue(field(host, 'Email'), ' Hoa@Example.com');
    await submit(host);
    expect(call(0)).toEqual({
      path: '/api/v1/auth/reset/request',
      body: { email: 'hoa@example.com' },
    });
    expect(host.textContent).toContain('hoa@example.com');
    expect(document.activeElement).toBe(field(host, 'Mã 6 số'));
    setValue(field(host, 'Mã 6 số'), '654321');
    setValue(field(host, 'Mật khẩu mới'), 'short');
    await submit(host);
    expect(alertText(host)).toMatch(/ít nhất 8 ký tự/);
    expect(document.activeElement).toBe(field(host, 'Mật khẩu mới'));
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass');
    await submit(host);
    expect(call(1)).toEqual({
      path: '/api/v1/auth/reset/confirm',
      body: { email: 'hoa@example.com', code: '654321', newPassword: 'dummy-new-pass' },
    });
    expect(onDone).toHaveBeenCalledWith('hoa@example.com');
  });
  it('a wrong code is reported in Vietnamese', async () => {
    fetchMock
      .mockReturnValueOnce(accepted())
      .mockReturnValueOnce(reply({ message: 'Unauthorized' }, 401));
    const host = mount(<PasswordReset onDone={() => {}} onBack={() => {}} />);
    setValue(field(host, 'Email'), 'hoa@example.com');
    await submit(host);
    setValue(field(host, 'Mã 6 số'), '111111');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass');
    await submit(host);
    expect(alertText(host)).toMatch(/Mã chưa đúng hoặc đã hết hạn/);
  });
  it('after a reset the login form shows a note, prefills the email and focuses the password', async () => {
    fetchMock.mockReturnValueOnce(accepted()).mockReturnValueOnce(noContent());
    const host = mount(<Login onLogin={() => {}} signupEnabled />);
    await click(button(host, 'Quên mật khẩu?'));
    setValue(field(host, 'Email'), 'hoa@example.com');
    await submit(host);
    setValue(field(host, 'Mã 6 số'), '654321');
    setValue(field(host, 'Mật khẩu mới'), 'dummy-new-pass');
    await submit(host);
    expect(host.querySelector('[role="status"]')!.textContent).toMatch(/Đã đặt mật khẩu mới/);
    expect(field(host, 'Email hoặc tên đăng nhập').value).toBe('hoa@example.com');
    expect(document.activeElement).toBe(field(host, 'Mật khẩu'));
  });
});

describe('email screen styles', () => {
  const css = readFileSync(resolve(__dirname, '../pilot/pilot.css'), 'utf8');
  it('a pending (aria-disabled) primary button looks like a disabled one', () => {
    expect(css).toMatch(
      /\.btn\.primary\[aria-disabled='true'\] \{[^}]*background: var\(--deep-700\);[^}]*color: var\(--deep-muted\)/,
    );
  });
  it('the show/hide button uses the muted ink on the white field with a 44 px target', () => {
    expect(css).toMatch(
      /\.pw-toggle \{[^}]*width: 44px;[^}]*height: 44px;[^}]*color: var\(--muted\)/,
    );
  });
});
