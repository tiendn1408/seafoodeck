/** Uploading a photo or recording to a draft: only the newest revision of a species takes one. */
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Catalog } from './catalog';
import { AdminController } from './controllers';
import type { Db } from './db';
import type { Media } from './media';

const NEWER = 'Loài này đã có bản mới hơn. Mở bản mới nhất rồi thêm ảnh hoặc bản thu ở đó.';
/** One species; `newest` is its newest revision at each read, the last one from then on. */
function setup(newest: string[], failures: unknown[] = []) {
  const links: string[] = [];
  const stored: string[] = [];
  const reads = [...newest];
  const db = {
    revision: {
      findUniqueOrThrow: async () => ({ id: 'r1', itemId: 'i1', status: 'draft' }),
      findFirst: async () => ({ id: reads.length > 1 ? reads.shift() : reads[0] }),
    },
    releaseItem: { count: async () => 0 },
    mediaLink: {
      deleteMany: async () => ({ count: 0 }),
      create: async ({ data }: { data: { assetId: string } }) => links.push(data.assetId),
    },
    mediaAsset: { delete: async () => void stored.pop() },
    audit: { create: async () => ({}) },
    $transaction: async (run: (tx: unknown) => Promise<unknown>) => {
      const before = links.length;
      const done = await run(db);
      const failure = failures.shift();
      if (failure) {
        links.length = before;
        throw failure;
      }
      return done;
    },
  };
  const media = {
    upload: async () => {
      stored.push('a1');
      return { id: 'a1', status: 'draft', role: 'identification', nameKind: null };
    },
  };
  const controller = new AdminController(
    db as unknown as Db,
    {} as Catalog,
    media as unknown as Media,
  );
  const upload = () =>
    controller.upload(
      {
        actor: { id: 'a', role: 'editor', userId: 'u' },
        body: { aiGenerated: 'false' },
      } as unknown as Parameters<AdminController['upload']>[0],
      'r1',
      { path: '/tmp/none-such-upload' } as Express.Multer.File,
    );
  return { upload, links, stored };
}
const refused = { name: 'ConflictException', message: NEWER };

test('the newest draft takes the file', async () => {
  const h = setup(['r1']);
  await h.upload();
  assert.deepEqual(h.links, ['a1']);
});

test('an older draft is refused before anything is stored', async () => {
  const h = setup(['r2']);
  await assert.rejects(h.upload(), refused);
  assert.deepEqual([h.stored, h.links], [[], []]);
});

test('a save during the upload: the file is not left behind on the old draft', async () => {
  const h = setup(['r1', 'r2']);
  await assert.rejects(h.upload(), refused);
  assert.deepEqual([h.stored, h.links], [[], []]);
});

test('a conflict with a save at the same moment is tried again', async () => {
  const conflict = () => Object.assign(new Error('conflict'), { code: 'P2034' });
  const wins = setup(['r1'], [conflict()]);
  await wins.upload();
  assert.deepEqual(wins.links, ['a1']);
  const loses = setup(['r1', 'r1', 'r2'], [conflict()]);
  await assert.rejects(loses.upload(), refused);
  assert.deepEqual([loses.stored, loses.links], [[], []]);
});
