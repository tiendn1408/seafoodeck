/**
 * JSON bodies are capped at 100 kB, except the CSV import routes (the CSV itself may be 2 MiB)
 * and the two staff bulk routes (500 student rows, one catalogue item with long texts). On the
 * learner edge every staff path keeps the 100 kB cap, so it still answers like an unknown path.
 */
import 'reflect-metadata';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { createApp, JSON_LIMIT, jsonLimitFor } from './main';

let app: INestApplication;
let port = 0;
before(async () => {
  app = await createApp({});
  await app.listen(0, '127.0.0.1');
  port = Number(new URL((await app.getUrl()).replace('[::1]', '127.0.0.1')).port);
});
after(() => app.close());

function post(path: string, bytes: number, edge?: string): Promise<number> {
  // A valid JSON object of exactly `bytes` bytes.
  const body = JSON.stringify({ csv: 'a'.repeat(Math.max(0, bytes - 10)) });
  return new Promise((resolve, reject) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method: 'POST',
        path,
        headers: {
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
          ...(edge ? { 'x-edge': edge } : {}),
        },
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode ?? 0));
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
const KB = 1024;

test('limits per path', () => {
  assert.equal(JSON_LIMIT, '100kb');
  assert.equal(jsonLimitFor('/api/v1/learning/sessions', undefined), '100kb');
  assert.equal(jsonLimitFor('/api/v1/admin/import', undefined), '5mb');
  assert.equal(jsonLimitFor('/api/v1/admin/import/preview', undefined), '5mb');
  assert.equal(jsonLimitFor('/api/v1/admin/users/bulk', undefined), '1mb');
  assert.equal(jsonLimitFor('/api/v1/admin/items', undefined), '1mb');
  assert.equal(jsonLimitFor('/api/v1/admin/users', undefined), '100kb');
  assert.equal(jsonLimitFor('/api/v1/admin/import', 'learner'), '100kb');
  assert.equal(jsonLimitFor('/api/v1/client-events', undefined), '4kb');
  assert.equal(jsonLimitFor('/api/v1/client-events', 'learner'), '4kb');
});

test('browser error reports are capped at 4 kB', async () => {
  assert.equal(await post('/api/v1/client-events', 3 * KB, 'learner'), 401);
  assert.equal(await post('/api/v1/client-events', 5 * KB, 'learner'), 413);
  assert.equal(await post('/api/v1/client-events', 5 * KB), 413);
});

test('an ordinary route refuses a JSON body over 100 kB with 413', async () => {
  assert.equal(await post('/api/v1/auth/login', 99 * KB), 400, 'parsed, then validated');
  assert.equal(await post('/api/v1/auth/login', 101 * KB), 413);
  assert.equal(await post('/api/v1/feedback', 200 * KB), 413);
  assert.equal(await post('/api/v1/learning/sessions', 101 * KB), 413);
});

test('the CSV import routes accept a 2 MiB CSV body (then ask for a session)', async () => {
  assert.equal(await post('/api/v1/admin/import/preview', 2.5 * KB * KB), 401);
  assert.equal(await post('/api/v1/admin/import', 2.5 * KB * KB), 401);
  assert.equal(await post('/api/v1/admin/import', 5.5 * KB * KB), 413);
});

test('the bulk routes accept up to 1 MB', async () => {
  assert.equal(await post('/api/v1/admin/users/bulk', 600 * KB), 401);
  assert.equal(await post('/api/v1/admin/items', 600 * KB), 401);
  assert.equal(await post('/api/v1/admin/users/bulk', 1.5 * KB * KB), 413);
});

test('on the learner edge the import route keeps 100 kB, like an unknown path', async () => {
  assert.equal(await post('/api/v1/admin/import', 200 * KB, 'learner'), 413);
  assert.equal(await post('/api/v1/zz-unknown', 200 * KB, 'learner'), 413);
  assert.equal(await post('/api/v1/admin/import', 50 * KB, 'learner'), 404);
});
