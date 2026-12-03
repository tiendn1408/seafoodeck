/**
 * Identification images are the Đoán hình answers. Learners (every role except editor, reviewer,
 * publisher, admin) must not see them in the catalogue or fetch them by id; the quiz session
 * keeps signing its own question image.
 */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Catalog } from './catalog';
import { Media } from './media';
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';

const item = {
  externalId: 'A',
  sku: 's',
  group: 'g',
  identification: 'x',
  note: '',
  forms: [],
};
const asset = (id: string, role: string) => ({
  id,
  role,
  nameKind: null,
  status: 'approved',
  revokedAt: null,
});
const row = {
  id: 'r1',
  data: item,
  names: [],
  media: [
    { asset: asset('idn', 'identification') },
    { asset: asset('pro', 'profile') },
    { asset: asset('aud', 'pronunciation') },
  ],
};
const catalog = new Catalog(null as never);
const ids = (d: ReturnType<Catalog['dto']>) => d.media.map((m) => m.id);

test('catalog dto hides identification media unless staff', () => {
  assert.deepEqual(ids(catalog.dto(row)), ['pro', 'aud']);
  assert.deepEqual(ids(catalog.dto(row, false)), ['pro', 'aud']);
  assert.deepEqual(ids(catalog.dto(row, true)), ['idn', 'pro', 'aud']);
});

const release = { id: 'rel', internal: false };
function media(assetRole: string) {
  const db = {
    mediaAsset: {
      findUnique: async () => ({
        id: 'a',
        role: assetRole,
        status: 'approved',
        revokedAt: null,
        metadata: { credit: 'c', rights: 'r', source: 's' },
        links: [{ revision: { releases: [{ releaseId: 'rel' }] } }],
      }),
    },
  } as unknown as Db;
  const m = new Media(db, { current: async () => release } as unknown as Catalog);
  (m as unknown as { url: unknown }).url = async () => ({ url: 'signed' });
  return m;
}
const actor = (role: string) => ({ id: 'x', role, internal: false }) as unknown as AuthSession;

test('GET /media/:id/url returns 404 for identification to non-staff only', async () => {
  for (const role of ['guest', 'learner', 'student', 'manager'])
    await assert.rejects(media('identification').authorized(actor(role), 'a'), {
      name: 'NotFoundException',
    });
  for (const role of ['editor', 'reviewer', 'publisher', 'admin'])
    assert.equal((await media('identification').authorized(actor(role), 'a')).url, 'signed');
  for (const r of ['profile', 'pronunciation'])
    assert.equal((await media(r).authorized(actor('student'), 'a')).url, 'signed');
});
