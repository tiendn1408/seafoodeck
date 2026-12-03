import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENDPOINT, parseArgs, run } from './mail-test.mjs';

const KEY = 're_SECRET_KEY_123';
const env = { RESEND_API_KEY: KEY, MAIL_FROM: 'Seafood Deck <no-reply@mail.example.com>' };
const reply = (status, body) => async () => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

test('parseArgs needs exactly one valid address and reads --yes', () => {
  assert.deepEqual(parseArgs(['a@b.co', '--yes']), { to: 'a@b.co', yes: true });
  assert.deepEqual(parseArgs(['--yes', 'a@b.co']), { to: 'a@b.co', yes: true });
  assert.equal(parseArgs(['a@b.co']).yes, false);
  assert.throws(() => parseArgs([]), /Dùng/);
  assert.throws(() => parseArgs(['a@b.co', 'c@d.co']), /Dùng/);
  assert.throws(() => parseArgs(['nope']), /không hợp lệ/);
  assert.throws(() => parseArgs(['a@b.co', '--force']), /không hỗ trợ/);
});

test('refuses without --yes and does not call fetch', async () => {
  let called = false;
  await assert.rejects(
    run({
      argv: ['a@b.co'],
      env,
      fetchImpl: async () => {
        called = true;
      },
    }),
    /--yes/,
  );
  assert.equal(called, false);
});

test('refuses when the key or sender is missing', async () => {
  const f = async () => assert.fail('no call expected');
  await assert.rejects(
    run({ argv: ['a@b.co', '--yes'], env: { MAIL_FROM: 'x@y.z' }, fetchImpl: f }),
    /RESEND_API_KEY/,
  );
  await assert.rejects(
    run({ argv: ['a@b.co', '--yes'], env: { RESEND_API_KEY: KEY }, fetchImpl: f }),
    /MAIL_FROM/,
  );
});

test('sends one request with the expected shape and prints status and id, never the key', async () => {
  const calls = [];
  const lines = [];
  const code = await run({
    argv: ['A@b.co', '--yes'],
    env,
    log: (l) => lines.push(l),
    fetchImpl: async (url, init) => {
      calls.push([url, init]);
      return reply(200, { id: 'abc-123' })();
    },
  });
  assert.equal(code, 0);
  assert.equal(calls.length, 1);
  const [url, init] = calls[0];
  assert.equal(url, ENDPOINT);
  assert.equal(init.method, 'POST');
  assert.equal(init.headers.Authorization, `Bearer ${KEY}`);
  const b = JSON.parse(init.body);
  assert.deepEqual([b.from, b.to], [env.MAIL_FROM, ['A@b.co']]);
  assert.ok(b.subject && b.text);
  const out = lines.join('\n');
  assert.match(out, /HTTP 200/);
  assert.match(out, /abc-123/);
  assert.ok(!out.includes(KEY));
});

test('failure returns 1, shows the status and message, and strips the key if echoed', async () => {
  const lines = [];
  const code = await run({
    argv: ['a@b.co', '--yes'],
    env,
    log: (l) => lines.push(l),
    fetchImpl: reply(403, { message: `The domain is not verified (${KEY})` }),
  });
  assert.equal(code, 1);
  const out = lines.join('\n');
  assert.match(out, /HTTP 403/);
  assert.match(out, /not verified/);
  assert.ok(!out.includes(KEY));
});

test('non-JSON error body is tolerated', async () => {
  const lines = [];
  const code = await run({
    argv: ['a@b.co', '--yes'],
    env,
    log: (l) => lines.push(l),
    fetchImpl: async () => ({
      ok: false,
      status: 502,
      json: async () => {
        throw new Error('x');
      },
    }),
  });
  assert.equal(code, 1);
  assert.match(lines.join('\n'), /HTTP 502/);
});
