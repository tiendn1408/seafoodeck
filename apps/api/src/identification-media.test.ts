/**
 * Identification images are the Đoán hình answers. Learners (every role except editor, reviewer,
 * publisher, admin) must not see them in the catalogue or fetch them by id; the quiz session
 * keeps signing its own question image.
 */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeOverview } from './overview';
import { Catalog, seesIdentification } from './catalog';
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
  status: 'approved',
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

const withFlag = async (value: string | undefined, fn: () => unknown | Promise<unknown>) => {
  const old = process.env.HIDE_IDENTIFICATION_MEDIA;
  if (value === undefined) delete process.env.HIDE_IDENTIFICATION_MEDIA;
  else process.env.HIDE_IDENTIFICATION_MEDIA = value;
  try {
    await fn();
  } finally {
    if (old === undefined) delete process.env.HIDE_IDENTIFICATION_MEDIA;
    else process.env.HIDE_IDENTIFICATION_MEDIA = old;
  }
};

test('flag off (default): learners keep identification media everywhere', async () => {
  for (const v of [undefined, '', 'off', 'no'])
    await withFlag(v, async () => {
      assert.deepEqual(ids(catalog.dto(row, seesIdentification('student'))), ['idn', 'pro', 'aud']);
      const ov = summarizeOverview(
        [
          {
            revisionId: 'r',
            itemId: 'i',
            vi: '',
            scientific: '',
            taxonomicGroup: null,
            media: [asset('idn', 'identification')],
          },
        ],
        0,
        release,
        seesIdentification('student'),
      );
      assert.equal(ov.items[0].imageId, 'idn');
      assert.equal((await media('identification').authorized(actor('student'), 'a')).url, 'signed');
    });
});

test('flag on (on/true, any case) hides identification from learners', async () => {
  for (const v of ['on', 'TRUE', ' On '])
    await withFlag(v, async () => {
      assert.deepEqual(ids(catalog.dto(row, seesIdentification('student'))), ['pro', 'aud']);
      const ov = summarizeOverview(
        [
          {
            revisionId: 'r',
            itemId: 'i',
            vi: '',
            scientific: '',
            taxonomicGroup: null,
            media: [asset('idn', 'identification')],
          },
        ],
        0,
        release,
        seesIdentification('student'),
      );
      assert.equal(ov.items[0].imageId, null);
      await assert.rejects(media('identification').authorized(actor('student'), 'a'), {
        name: 'NotFoundException',
      });
    });
});

test('catalog dto hides identification media unless staff', () =>
  withFlag('on', () => {
    assert.deepEqual(ids(catalog.dto(row)), ['pro', 'aud']);
    assert.deepEqual(ids(catalog.dto(row, false)), ['pro', 'aud']);
    assert.deepEqual(ids(catalog.dto(row, true)), ['idn', 'pro', 'aud']);
  }));

const release = { id: 'rel', internal: false };
function media(assetRole: string, { linked = true, status = 'approved' } = {}) {
  const db = {
    mediaAsset: {
      findUnique: async () => ({
        id: 'a',
        role: assetRole,
        status,
        revokedAt: null,
        metadata: { credit: 'c', rights: 'r', source: 's' },
        links: linked ? [{ revision: { releases: [{ releaseId: 'rel' }] } }] : [],
      }),
    },
  } as unknown as Db;
  const m = new Media(db, { current: async () => release } as unknown as Catalog);
  (m as unknown as { url: unknown }).url = async () => ({ url: 'signed' });
  return m;
}
const actor = (role: string) => ({ id: 'x', role, internal: false }) as unknown as AuthSession;

test('GET /media/:id/url returns 404 for identification to non-staff only (flag on)', () =>
  withFlag('on', async () => {
    for (const role of ['guest', 'learner', 'student', 'manager'])
      await assert.rejects(media('identification').authorized(actor(role), 'a'), {
        name: 'NotFoundException',
      });
    for (const role of ['editor', 'reviewer', 'publisher', 'admin'])
      assert.equal((await media('identification').authorized(actor(role), 'a')).url, 'signed');
    for (const r of ['profile', 'pronunciation'])
      assert.equal((await media(r).authorized(actor('student'), 'a')).url, 'signed');
  }));

test('flag off still requires release membership and public approval for each learner asset', () =>
  withFlag('off', async () => {
    for (const role of ['identification', 'profile', 'pronunciation']) {
      await assert.rejects(media(role, { linked: false }).authorized(actor('student'), 'a'), {
        name: 'ForbiddenException',
      });
      await assert.rejects(media(role, { status: 'draft' }).authorized(actor('student'), 'a'), {
        name: 'ForbiddenException',
      });
      assert.equal(
        (await media(role, { linked: false }).authorized(actor('admin'), 'a')).url,
        'signed',
      );
    }
  }));
