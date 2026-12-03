/**
 * Outgoing mail for email accounts. Two transports, chosen from the environment at startup:
 * Resend over HTTPS (production) and capture (local and tests: the mail is printed to the API log,
 * nothing is sent, and no HTTP route can read it). No mail library.
 */
export type Mail = { to: string; subject: string; text: string; html: string };
export interface Mailer {
  readonly kind: 'resend' | 'capture';
  /** Resolves once the mail is accepted; rejects with a message that never holds key or content. */
  send(mail: Mail): Promise<void>;
}
/** Nest injection token for the configured Mailer (null when mail is not configured). */
export const MAILER = 'MAILER';
export const RESEND_URL = 'https://api.resend.com/emails';
type Log = (line: string) => void;

/**
 * Resend transport: `POST /emails` with the API key as a bearer token, 10 s timeout, one retry on a
 * network error or a 5xx. Errors and log lines carry the HTTP status or the error class only: never
 * the key, the recipient or the body (which holds the code).
 */
export class ResendMailer implements Mailer {
  readonly kind = 'resend' as const;
  readonly timeoutMs: number;
  private readonly apiKey: string;
  private readonly from: string;
  private readonly fetch: typeof globalThis.fetch;
  private readonly log: Log;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(opts: {
    apiKey: string;
    from: string;
    fetch?: typeof globalThis.fetch;
    log?: Log;
    timeoutMs?: number;
    sleep?: (ms: number) => Promise<void>;
  }) {
    this.apiKey = opts.apiKey;
    this.from = opts.from;
    this.fetch = opts.fetch ?? globalThis.fetch;
    this.log = opts.log ?? ((line) => console.warn(line));
    this.timeoutMs = opts.timeoutMs ?? 10000;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }
  async send(mail: Mail): Promise<void> {
    const body = JSON.stringify({
      from: this.from,
      to: [mail.to],
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
    });
    for (let attempt = 1; ; attempt++) {
      let problem: string;
      let retryable: boolean;
      try {
        const res = await this.fetch(RESEND_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
          body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        // Drain the body (Resend answers with an id or an error object); its content is not logged.
        await res.text().catch(() => '');
        if (res.ok) return;
        problem = `Resend HTTP ${res.status}`;
        retryable = res.status >= 500;
      } catch (error) {
        // The error class only: a message could echo request details.
        problem = `Resend network error (${(error as Error)?.name ?? 'Error'})`;
        retryable = true;
      }
      if (!retryable || attempt >= 2) throw new Error(problem);
      this.log(`${problem}; retrying once.`);
      await this.sleep(500);
    }
  }
}

/** Capture transport: prints to, subject and text as one JSON log line; sends nothing. */
export class CaptureMailer implements Mailer {
  readonly kind = 'capture' as const;
  constructor(private readonly log: Log = (line) => console.log(line)) {}
  async send(mail: Mail): Promise<void> {
    this.log(
      JSON.stringify({ capturedMail: { to: mail.to, subject: mail.subject, text: mail.text } }),
    );
  }
}

/**
 * The transport for this environment: `MAIL_TRANSPORT=capture` wins; otherwise Resend when both
 * `RESEND_API_KEY` and `MAIL_FROM` are set; otherwise null (mail not configured).
 */
export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer | null {
  if (env.MAIL_TRANSPORT === 'capture') return new CaptureMailer();
  const apiKey = env.RESEND_API_KEY?.trim();
  const from = env.MAIL_FROM?.trim();
  if (apiKey && from) return new ResendMailer({ apiKey, from });
  return null;
}

/** True when a transport is configured (the web shows signup links only then). */
export const mailConfigured = (env: NodeJS.ProcessEnv = process.env) => mailerFromEnv(env) !== null;

// ---- Mail copy (Vietnamese). The code appears in the body only, never in the subject. ----

const APP = 'Seafood Deck';
const IGNORE = 'Nếu bạn không yêu cầu, hãy bỏ qua thư này.';
const paragraphs = (lines: string[]) =>
  lines.map((l) => `<p style="font-family:sans-serif;font-size:15px">${l}</p>`).join('\n');

/** The 6-digit code mail for a signup or a password reset. */
export function codeMail(purpose: 'signup' | 'reset', to: string, code: string): Mail {
  const signup = purpose === 'signup';
  const subject = signup ? `Mã xác nhận đăng ký ${APP}` : `Mã đặt lại mật khẩu ${APP}`;
  const intro = signup
    ? `Mã xác nhận đăng ký tài khoản ${APP} của bạn là:`
    : `Mã đặt lại mật khẩu ${APP} của bạn là:`;
  const after = 'Mã có hiệu lực trong 15 phút. Không chia sẻ mã này với ai.';
  return {
    to,
    subject,
    text: [intro, '', code, '', after, IGNORE].join('\n'),
    html: paragraphs([
      intro,
      `<strong style="font-size:24px;letter-spacing:4px">${code}</strong>`,
      after,
      IGNORE,
    ]),
  };
}

/** Sent instead of a code when someone asks to sign up with an email that already has an account. */
export function alreadyRegisteredMail(to: string): Mail {
  const lines = [
    `Có người vừa dùng email này để đăng ký ${APP}, nhưng email này đã có tài khoản.`,
    'Hãy đăng nhập bằng email này. Nếu quên mật khẩu, chọn "Quên mật khẩu?" ở màn đăng nhập để đặt lại.',
    IGNORE,
  ];
  return {
    to,
    subject: `Bạn đã có tài khoản ${APP}`,
    text: lines.join('\n'),
    html: paragraphs(lines.map((l) => l.replace(/"/g, '&quot;'))),
  };
}
