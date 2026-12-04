import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import {
  ApiError,
  confirmReset,
  requestReset,
  requestSignup,
  verifySignup,
  type AuthView,
} from '../pilot/api';
import { ErrorNote } from './ErrorNote';

export const RESEND_SECONDS = 60;
const MAX_EMAIL = 80;
const MAX_NAME = 80;
const MIN_PASSWORD = 8;
const MAX_PASSWORD = 150;

export function normaliseEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

/** A Vietnamese message for an email the server would refuse, or null. Expects it normalised. */
export function emailProblem(email: string): string | null {
  if (!email) return 'Nhập email của bạn.';
  if (email.length > MAX_EMAIL) return `Email dài tối đa ${MAX_EMAIL} ký tự.`;
  if (!/^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(email))
    return 'Email chưa đúng dạng, ví dụ: ten@gmail.com.';
  return null;
}

const passwordProblem = (p: string) =>
  p.length < MIN_PASSWORD ? `Mật khẩu cần ít nhất ${MIN_PASSWORD} ký tự.` : null;
const codeProblem = (c: string) => (/^\d{6}$/.test(c) ? null : 'Nhập đủ 6 chữ số của mã.');

/** Request endpoints: 429 and 503 carry Vietnamese messages; a 400 is English validation text. */
function requestFailure(e: unknown): string {
  if (e instanceof ApiError && e.status === 400)
    return 'Thông tin chưa hợp lệ. Kiểm tra lại email, tên và mật khẩu.';
  return (e as Error).message;
}
/** Verify/confirm: a wrong, expired or used code never says which. */
function codeFailure(e: unknown): string {
  if (e instanceof ApiError && [400, 401, 404, 410, 422].includes(e.status))
    return 'Mã chưa đúng hoặc đã hết hạn. Kiểm tra lại, hoặc bấm "Gửi lại mã".';
  return (e as Error).message;
}

/** Same frame as the sign-in form. */
function Frame({
  title,
  intro,
  children,
}: {
  title: string;
  intro: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pilot-login">
      <img
        src="/media/illustrations/seafood-notebook-2d-v2.png"
        alt=""
        width="1536"
        height="1024"
      />
      <div>
        <h1>{title}</h1>
        <p>{intro}</p>
        {children}
      </div>
    </section>
  );
}

function EmailField({
  value,
  onChange,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <label>
      Email
      <input
        ref={inputRef}
        type="email"
        inputMode="email"
        autoComplete="email"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required
        maxLength={MAX_EMAIL}
      />
    </label>
  );
}

export function PasswordField({
  label,
  value,
  onChange,
  autoComplete,
  hint,
  inputRef,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  hint?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
}) {
  const [shown, setShown] = useState(false);
  const hintId = useId();
  return (
    <div className="pw-field">
      <div className="pw-wrap">
        <label>
          {label}
          <input
            ref={inputRef}
            type={shown ? 'text' : 'password'}
            autoComplete={autoComplete}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-describedby={hint ? hintId : undefined}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            required
            maxLength={MAX_PASSWORD}
          />
        </label>
        <button
          type="button"
          className="pw-toggle"
          aria-label="Hiện mật khẩu"
          aria-pressed={shown}
          onClick={() => setShown((s) => !s)}
        >
          {shown ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {hint && <small id={hintId}>{hint}</small>}
    </div>
  );
}

function CodeField({
  value,
  onChange,
  inputRef,
}: {
  value: string;
  onChange: (v: string) => void;
  inputRef: RefObject<HTMLInputElement | null>;
}) {
  return (
    <label>
      Mã 6 số
      <input
        ref={inputRef}
        className="code-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        value={value}
        // Pasted codes may carry spaces or text around them: keep the digits only.
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        required
      />
    </label>
  );
}

/** Seconds left before another code may be requested; `restart` starts a new wait. */
function useCountdown(): [number, () => void] {
  const [until, setUntil] = useState(() => Date.now() + RESEND_SECONDS * 1000);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  const counting = left > 0;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [counting, until]);
  return [
    left,
    () => {
      const t = Date.now();
      setNow(t);
      setUntil(t + RESEND_SECONDS * 1000);
    },
  ];
}

/** The resend control of a code screen; mounted when the first code was requested. */
function Resend({ send }: { send: () => Promise<unknown> }) {
  const [left, restart] = useCountdown();
  const [busy, setBusy] = useState(false),
    [note, setNote] = useState(''),
    [error, setError] = useState('');
  const waiting = left > 0 || busy;
  return (
    <>
      {error && <ErrorNote message={error} />}
      <p className="login-note" role="status">
        {note}
      </p>
      <div className="login-links">
        <button
          type="button"
          className="login-switch"
          aria-disabled={waiting}
          onClick={() => {
            if (waiting) return;
            setBusy(true);
            setError('');
            setNote('');
            send()
              .then(() => {
                restart();
                setNote('Đã gửi mã mới. Mã trước không còn dùng được.');
              })
              .catch((e) => setError(requestFailure(e)))
              .finally(() => setBusy(false));
          }}
        >
          {left > 0 ? `Gửi lại mã sau ${left} giây` : 'Gửi lại mã'}
        </button>
      </div>
    </>
  );
}

function Submit({ busy, label, pending }: { busy: boolean; label: string; pending: string }) {
  // aria-disabled, not disabled: the pressed button keeps focus while the request runs.
  return (
    <button className="btn primary" aria-disabled={busy}>
      {busy ? pending : label}
      <ArrowRight size={17} aria-hidden="true" />
    </button>
  );
}

function BackLink({ onBack }: { onBack: () => void }) {
  return (
    <button type="button" className="login-switch" onClick={onBack}>
      Quay lại đăng nhập
    </button>
  );
}

const SPAM_HINT = 'Không thấy thư? Xem thư mục Spam hoặc Quảng cáo. Mã dùng được 15 phút.';

type Step = 'form' | 'code';

/** Self-service signup: email, display name, password, then the 6-digit code; signs in. */
export function Signup({
  onLogin,
  onBack,
}: {
  onLogin: (a: AuthView) => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<Step>('form');
  const [email, setEmail] = useState(''),
    [name, setName] = useState(''),
    [password, setPassword] = useState(''),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null),
    nameRef = useRef<HTMLInputElement>(null),
    passwordRef = useRef<HTMLInputElement>(null),
    codeRef = useRef<HTMLInputElement>(null);
  useEffect(() => (step === 'form' ? emailRef : codeRef).current?.focus(), [step]);
  const normalised = normaliseEmail(email);
  const request = () => requestSignup({ email: normalised });
  const fail = (message: string, at?: RefObject<HTMLInputElement | null>) => {
    setError(message);
    at?.current?.focus();
  };
  async function sendCode() {
    const problem = emailProblem(normalised);
    if (problem) return fail(problem, emailRef);
    if (!name.trim()) return fail('Nhập tên hiển thị.', nameRef);
    if (name.trim().length > MAX_NAME)
      return fail(`Tên hiển thị dài tối đa ${MAX_NAME} ký tự.`, nameRef);
    const weak = passwordProblem(password);
    if (weak) return fail(weak, passwordRef);
    setBusy(true);
    setError('');
    try {
      await request();
      setEmail(normalised);
      setCode('');
      setStep('code');
    } catch (e) {
      setError(requestFailure(e));
    } finally {
      setBusy(false);
    }
  }
  async function verify() {
    const problem = codeProblem(code);
    if (problem) return fail(problem, codeRef);
    setBusy(true);
    setError('');
    try {
      const a = await verifySignup({ email: normalised, code, displayName: name.trim(), password });
      onLogin(a);
    } catch (e) {
      setError(codeFailure(e));
      setBusy(false);
    }
  }
  const onSubmit = (e: FormEvent, run: () => Promise<void>) => {
    e.preventDefault();
    if (!busy) void run();
  };
  if (step === 'code')
    return (
      <Frame
        title="Nhập mã xác nhận."
        intro={
          <span className="login-sent">
            Mã đã gửi tới <strong>{normalised}</strong>. {SPAM_HINT}
          </span>
        }
      >
        <form noValidate onSubmit={(e) => onSubmit(e, verify)}>
          <CodeField value={code} onChange={setCode} inputRef={codeRef} />
          {error && <ErrorNote message={error} />}
          <Submit busy={busy} label="Xác nhận" pending="Đang kiểm tra…" />
        </form>
        <Resend send={request} />
        <div className="login-links">
          <button
            type="button"
            className="login-switch"
            onClick={() => {
              setError('');
              setStep('form');
            }}
          >
            Đổi email
          </button>
          <BackLink onBack={onBack} />
        </div>
      </Frame>
    );
  return (
    <Frame
      title="Tạo tài khoản."
      intro="Dùng email làm tên đăng nhập. Mã xác nhận sẽ gửi tới email này."
    >
      <form noValidate onSubmit={(e) => onSubmit(e, sendCode)}>
        <EmailField value={email} onChange={setEmail} inputRef={emailRef} />
        <label>
          Tên hiển thị
          <input
            ref={nameRef}
            autoComplete="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            maxLength={MAX_NAME}
          />
        </label>
        <PasswordField
          label="Mật khẩu"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          hint={`Ít nhất ${MIN_PASSWORD} ký tự.`}
          inputRef={passwordRef}
        />
        {error && <ErrorNote message={error} />}
        <Submit busy={busy} label="Gửi mã" pending="Đang gửi…" />
      </form>
      <BackLink onBack={onBack} />
    </Frame>
  );
}

/** Forgotten password: email, then the code and a new password; reports the email when done. */
export function PasswordReset({
  onDone,
  onBack,
}: {
  onDone: (email: string) => void;
  onBack: () => void;
}) {
  const [step, setStep] = useState<Step>('form');
  const [email, setEmail] = useState(''),
    [code, setCode] = useState(''),
    [password, setPassword] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null),
    codeRef = useRef<HTMLInputElement>(null),
    passwordRef = useRef<HTMLInputElement>(null);
  useEffect(() => (step === 'form' ? emailRef : codeRef).current?.focus(), [step]);
  const normalised = normaliseEmail(email);
  const request = () => requestReset({ email: normalised });
  const fail = (message: string, at?: RefObject<HTMLInputElement | null>) => {
    setError(message);
    at?.current?.focus();
  };
  async function sendCode() {
    const problem = emailProblem(normalised);
    if (problem) return fail(problem, emailRef);
    setBusy(true);
    setError('');
    try {
      await request();
      setEmail(normalised);
      setCode('');
      setStep('code');
    } catch (e) {
      setError(requestFailure(e));
    } finally {
      setBusy(false);
    }
  }
  async function confirm() {
    const problem = codeProblem(code);
    if (problem) return fail(problem, codeRef);
    const weak = passwordProblem(password);
    if (weak) return fail(weak, passwordRef);
    setBusy(true);
    setError('');
    try {
      await confirmReset({ email: normalised, code, newPassword: password });
      onDone(normalised);
    } catch (e) {
      setError(codeFailure(e));
      setBusy(false);
    }
  }
  const onSubmit = (e: FormEvent, run: () => Promise<void>) => {
    e.preventDefault();
    if (!busy) void run();
  };
  if (step === 'code')
    return (
      <Frame
        title="Đặt mật khẩu mới."
        intro={
          <span className="login-sent">
            Nếu <strong>{normalised}</strong> là email của một tài khoản học viên, mã đã được gửi
            tới đó. {SPAM_HINT}
          </span>
        }
      >
        <form noValidate onSubmit={(e) => onSubmit(e, confirm)}>
          <CodeField value={code} onChange={setCode} inputRef={codeRef} />
          <PasswordField
            label="Mật khẩu mới"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            hint={`Ít nhất ${MIN_PASSWORD} ký tự. Mọi thiết bị đang đăng nhập sẽ bị đăng xuất.`}
            inputRef={passwordRef}
          />
          {error && <ErrorNote message={error} />}
          <Submit busy={busy} label="Đặt mật khẩu mới" pending="Đang lưu…" />
        </form>
        <Resend send={request} />
        <div className="login-links">
          <button
            type="button"
            className="login-switch"
            onClick={() => {
              setError('');
              setStep('form');
            }}
          >
            Đổi email
          </button>
          <BackLink onBack={onBack} />
        </div>
      </Frame>
    );
  return (
    <Frame
      title="Quên mật khẩu."
      intro="Nhập email bạn dùng để đăng nhập. Chúng tôi sẽ gửi mã 6 số để đặt mật khẩu mới."
    >
      <form noValidate onSubmit={(e) => onSubmit(e, sendCode)}>
        <EmailField value={email} onChange={setEmail} inputRef={emailRef} />
        {error && <ErrorNote message={error} />}
        <Submit busy={busy} label="Gửi mã" pending="Đang gửi…" />
      </form>
      <BackLink onBack={onBack} />
    </Frame>
  );
}
