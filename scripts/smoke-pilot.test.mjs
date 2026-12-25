import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { publishGroupDeck } from './qa-group-deck.mjs';

const REMOTE = 'https://pilot.example.invalid';
const script = fileURLToPath(new URL('./smoke-pilot.mjs', import.meta.url));
let dir, server, local;
let requests = 0;
before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'smoke-origin-'));
  mkdirSync(join(dir, '.local'));
  server = createServer((_, res) => {
    requests++;
    res.writeHead(500).end('{}');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  local = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(dir, { recursive: true });
});
beforeEach(() => {
  requests = 0;
});

/** Runs the smoke script on its own `.local/pilot.env`; it can reach only the server above. */
async function smoke(file, vars = {}) {
  writeFileSync(join(dir, '.local/pilot.env'), Object.entries(file).map(([k, v]) => `${k}=${v}\n`).join(''));
  const { PILOT_ORIGIN, PILOT_STUDIO_ORIGIN, ...env } = process.env;
  const child = spawn(process.execPath, [script], { cwd: dir, env: { ...env, ...vars } });
  let stderr = '';
  child.stderr.on('data', (d) => (stderr += d));
  const code = await new Promise((done) => child.on('close', done));
  return { code, stderr };
}

test('smoke: a learner or Studio origin that is not local is refused before any request', async () => {
  for (const [file, vars] of [
    [{ PUBLIC_ORIGIN: REMOTE, STUDIO_ORIGIN: local }],
    [{ PUBLIC_ORIGIN: local, STUDIO_ORIGIN: REMOTE }],
    [{ PUBLIC_ORIGIN: local, STUDIO_ORIGIN: local }, { PILOT_ORIGIN: REMOTE }],
    [{ PUBLIC_ORIGIN: local, STUDIO_ORIGIN: local }, { PILOT_STUDIO_ORIGIN: REMOTE }],
  ]) {
    const { code, stderr } = await smoke(file, vars);
    const at = JSON.stringify([file, vars]);
    assert.equal(code, 2, at);
    assert.match(stderr, /pilot\.example\.invalid không phải máy local/, at);
    assert.equal(requests, 0, at);
  }
});

test('smoke: local origins go ahead', async () => {
  const { code, stderr } = await smoke({ PUBLIC_ORIGIN: local, STUDIO_ORIGIN: local });
  assert.equal(code, 1);
  assert.doesNotMatch(stderr, /không phải máy local/);
  assert.ok(requests > 0);
});

test('publishGroupDeck refuses a server that is not local before any call', async () => {
  let calls = 0;
  const call = async () => {
    calls++;
    throw Error('called');
  };
  const api = { get: call, post: call, upload: call };
  await assert.rejects(publishGroupDeck(api, REMOTE), /không phải máy local/);
  await assert.rejects(publishGroupDeck(api, undefined), /không phải máy local/);
  assert.equal(calls, 0);
  await assert.rejects(publishGroupDeck(api, local), /called/);
  await assert.rejects(publishGroupDeck(api, REMOTE, ['--allow-nonlocal']), /called/);
});
