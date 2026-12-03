import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CaptureMailer,
  RESEND_URL,
  ResendMailer,
  alreadyRegisteredMail,
  codeMail,
  mailerFromEnv,
  type Mail,
} from './mailer';

const KEY = 're_secret_key_123456';
const MAIL: Mail = {
  to: 'an@example.com',
  subject: 'Mã xác nhận',
  text: 'Mã của bạn: 123456',
  html: '<p>123456</p>',
};
type Call = { url: string; init: RequestInit };
/** fetch stub answering from a script: a number is an HTTP status, an Error is thrown. */
function stubFetch(script: (number | Error)[]) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = script.shift() ?? 200;
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify({ id: 'msg_1', message: 'echo' }), { status: next });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}
const resend = (script: (number | Error)[]) => {
  const stub = stubFetch(script);
  const logs: string[] = [];
  const mailer = new ResendMailer({
    apiKey: KEY,
    from: 'Seafood Deck <no-reply@mail.example.com>',
    fetch: stub.fetch,
    log: (line) => logs.push(line),
    sleep: async () => {},
  });
  return { mailer, logs, calls: stub.calls };
};

test('Resend: one POST with bearer key, JSON body {from,to:[email],subject,text,html}, 10 s timeout', async () => {
  const { mailer, calls, logs } = resend([200]);
  await mailer.send(MAIL);
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls;
  assert.equal(url, RESEND_URL);
  assert.equal(RESEND_URL, 'https://api.resend.com/emails');
  assert.equal(init.method, 'POST');
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.Authorization, `Bearer ${KEY}`);
  assert.equal(headers['Content-Type'], 'application/json');
  assert.deepEqual(JSON.parse(init.body as string), {
    from: 'Seafood Deck <no-reply@mail.example.com>',
    to: ['an@example.com'],
    subject: MAIL.subject,
    text: MAIL.text,
    html: MAIL.html,
  });
  assert.ok(init.signal instanceof AbortSignal, 'request carries a timeout signal');
  assert.equal(mailer.timeoutMs, 10000);
  assert.deepEqual(logs, []);
});

test('Resend: retries once on 5xx and once on a network error, then succeeds', async () => {
  const a = resend([503, 200]);
  await a.mailer.send(MAIL);
  assert.equal(a.calls.length, 2);
  const b = resend([new TypeError('fetch failed'), 200]);
  await b.mailer.send(MAIL);
  assert.equal(b.calls.length, 2);
});

test('Resend: gives up after one retry; 4xx is not retried; logs carry neither key nor code', async () => {
  const a = resend([500, 502]);
  await assert.rejects(a.mailer.send(MAIL), /Resend HTTP 502/);
  assert.equal(a.calls.length, 2);
  const b = resend([401]);
  await assert.rejects(b.mailer.send(MAIL), /Resend HTTP 401/);
  assert.equal(b.calls.length, 1);
  const c = resend([new TypeError(`connect failed ${KEY}`), new TypeError('again 123456')]);
  await assert.rejects(c.mailer.send(MAIL), (e: Error) => {
    assert.equal(e.message.includes(KEY), false);
    assert.equal(e.message.includes('123456'), false);
    return true;
  });
  assert.equal(c.calls.length, 2);
  for (const line of [...a.logs, ...b.logs, ...c.logs]) {
    assert.equal(line.includes(KEY), false, line);
    assert.equal(line.includes('123456'), false, line);
    assert.equal(line.includes('an@example.com'), false, line);
  }
  assert.ok(a.logs.length > 0, 'the retry is logged');
});

test('Capture: prints to, subject and text to the log and sends nothing', async () => {
  const logs: string[] = [];
  const mailer = new CaptureMailer((line) => logs.push(line));
  await mailer.send(MAIL);
  assert.equal(logs.length, 1);
  const printed = JSON.parse(logs[0]) as { capturedMail: Record<string, string> };
  assert.deepEqual(printed.capturedMail, { to: MAIL.to, subject: MAIL.subject, text: MAIL.text });
});

test('mailerFromEnv: capture, Resend (key and MAIL_FROM both needed) or nothing', () => {
  assert.equal(mailerFromEnv({})?.kind, undefined);
  assert.equal(mailerFromEnv({ MAIL_TRANSPORT: 'capture' })?.kind, 'capture');
  assert.equal(
    mailerFromEnv({ MAIL_TRANSPORT: 'capture', RESEND_API_KEY: KEY, MAIL_FROM: 'a@b.cd' })?.kind,
    'capture',
  );
  assert.equal(mailerFromEnv({ RESEND_API_KEY: KEY })?.kind, undefined);
  assert.equal(mailerFromEnv({ MAIL_FROM: 'a@b.cd' })?.kind, undefined);
  assert.equal(mailerFromEnv({ RESEND_API_KEY: KEY, MAIL_FROM: 'a@b.cd' })?.kind, 'resend');
  assert.equal(mailerFromEnv({ RESEND_API_KEY: ' ', MAIL_FROM: 'a@b.cd' })?.kind, undefined);
});

test('mail copy: Vietnamese, code in the body only, no email address in the body', () => {
  for (const purpose of ['signup', 'reset'] as const) {
    const mail = codeMail(purpose, 'an@example.com', '042917');
    assert.equal(mail.to, 'an@example.com');
    assert.equal(mail.subject.includes('042917'), false, 'code not in the subject');
    assert.ok(mail.text.includes('042917'));
    assert.ok(mail.html.includes('042917'));
    assert.match(mail.text, /15 phút/);
    assert.equal(mail.text.includes('an@example.com'), false);
  }
  assert.notEqual(
    codeMail('signup', 'a@b.cd', '1').subject,
    codeMail('reset', 'a@b.cd', '1').subject,
  );
  const already = alreadyRegisteredMail('an@example.com');
  assert.equal(already.to, 'an@example.com');
  assert.match(already.text, /đã có tài khoản/);
  assert.match(already.text, /Quên mật khẩu/);
  assert.equal(/\d{6}/.test(already.text), false);
});
