import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BadRequestException, HttpException, ValidationPipe } from '@nestjs/common';
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';
import type { Catalog } from './catalog';
import type { Media } from './media';
import { Learning, type PrivateQuestion } from './learning';
import type { ProgressService } from './progress.service';
import { LearningController } from './controllers';
import { PER_QUESTION_MS } from './session-clock';

const DAY = 86_400_000;
const student = {
  id: 'a1',
  role: 'student',
  userId: 'u1',
  internal: false,
  csrf: 'c',
  expiresAt: new Date(Date.now() + DAY),
} as AuthSession;
/** Not a student: review targets are taken from the request, not from the schedule. */
const staff = { ...student, role: 'admin', userId: null } as unknown as AuthSession;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

interface Spec {
  id: string;
  vi: string;
  family?: string;
  scientific?: string;
  image?: boolean;
  audio?: boolean;
  confusableWith?: string[];
}
function row(s: Spec) {
  const names = [
    { kind: 'vi', label: s.vi },
    { kind: 'en', label: `en ${s.id}` },
    { kind: 'ja', label: `ja ${s.id}` },
    { kind: 'scientific', label: s.scientific ?? `Genus${s.id} species` },
  ];
  const audioMedia = s.audio
    ? [
        {
          assetId: `audio-${s.id}`,
          asset: {
            id: `audio-${s.id}`,
            role: 'pronunciation',
            nameKind: 'en',
            aiGenerated: false,
            revokedAt: null,
            status: 'approved',
            hash: `ahash-${s.id}`,
            metadata: { credit: 'c', rights: 'r', source: 's' },
          },
        },
      ]
    : [];
  const media = s.image
    ? [
        {
          assetId: `asset-${s.id}`,
          asset: {
            id: `asset-${s.id}`,
            role: 'identification',
            aiGenerated: false,
            revokedAt: null,
            status: 'approved',
            hash: `hash-${s.id}`,
            metadata: { credit: 'c', rights: 'r', source: 's' },
          },
        },
      ]
    : [];
  media.push(...audioMedia);
  return {
    id: `rev-${s.id}`,
    itemId: `item-${s.id}`,
    item: { externalId: s.id },
    names,
    media,
    data: {
      identification: `Nhận diện ${s.id}`,
      ...(s.family !== undefined ? { family: s.family } : {}),
      ...(s.confusableWith ? { confusableWith: s.confusableWith } : {}),
    },
  };
}

type Where = { id?: { in: string[] }; media?: unknown; itemId?: string };
function harness(specs: Spec[]) {
  const rows = specs.map(row);
  const includes: unknown[] = [];
  const sessions = new Map<string, { data: Record<string, unknown>; qs: PrivateQuestion[] }>();
  let n = 0;
  const db = {
    revision: {
      findMany: async ({ where, include }: { where: Where; include?: unknown }) => {
        if (include) includes.push(include);
        if (where.id?.in) return rows.filter((r) => where.id!.in.includes(r.id));
        if (where.media) return rows.filter((r) => r.media.length);
        return rows;
      },
      findFirst: async ({ where }: { where: Where }) =>
        rows.find((r) => r.itemId === where.itemId) ?? null,
    },
    tradeScenario: { findMany: async () => [] },
    gameSession: {
      create: async ({
        data,
      }: {
        data: Record<string, unknown> & { questions: { create: { private: unknown }[] } };
      }) => {
        const id = `sess-${++n}`;
        sessions.set(id, {
          data,
          qs: data.questions.create.map((c) => clone(c.private) as PrivateQuestion),
        });
        return { id };
      },
      findFirst: async ({ where }: { where: { id: string } }) => {
        const s = sessions.get(where.id);
        if (!s) return null;
        return {
          id: where.id,
          actorId: 'a1',
          releaseId: 'r1',
          mode: s.data.mode,
          reviewOfId: null,
          timeBudgetMs: s.data.timeBudgetMs,
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + DAY),
          release: { internal: false },
          questions: s.qs.map((p, position) => ({
            id: `q${position}`,
            sessionId: where.id,
            position,
            private: clone(p),
            shownAt: null,
            attempt: null,
          })),
        };
      },
      delete: async ({ where }: { where: { id: string } }) => sessions.delete(where.id),
    },
    question: {
      findMany: async ({ where }: { where: { sessionId: string } }) =>
        (sessions.get(where.sessionId)?.qs ?? []).map((p) => ({ private: clone(p) })),
    },
    mediaAsset: { findUnique: async () => null },
    sessionLog: { create: async () => ({}) },
  } as unknown as Db;
  const catalog = { current: async () => ({ id: 'r1', internal: false }) } as unknown as Catalog;
  const learning = new Learning(db, catalog, {} as Media, {} as ProgressService);
  const last = () => [...sessions.values()].at(-1)!;
  return { learning, includes, last };
}

const viOf = (specs: Spec[], ids: string[]) =>
  new Set(specs.filter((s) => ids.includes(s.id)).map((s) => s.vi));

/** Family A: three with photos, three without. Family B: two with photos, one sibling each. */
const base: Spec[] = [
  { id: 'A1', vi: 'Tôm A1', family: 'Penaeidae', image: true },
  { id: 'A2', vi: 'Tôm A2', family: 'Penaeidae', image: true },
  { id: 'A3', vi: 'Tôm A3', family: 'penaeidae ', image: true },
  { id: 'A4', vi: 'Tôm A4', family: 'Penaeidae' },
  { id: 'A5', vi: 'Tôm A5', family: 'Penaeidae' },
  { id: 'A6', vi: 'Tôm A6', family: 'Penaeidae' },
  { id: 'B1', vi: 'Cá B1', family: 'Scombridae', image: true },
  { id: 'B2', vi: 'Cá B2', family: 'Scombridae', image: true },
];

test('lookalike: three image questions whose options are all family-mates', async () => {
  const famA = viOf(base, ['A1', 'A2', 'A3', 'A4', 'A5', 'A6']);
  for (let run = 0; run < 20; run++) {
    const h = harness(base);
    const started = await h.learning.start(student, 'lookalike');
    assert.equal(started.mode, 'lookalike');
    const { qs, data } = h.last();
    assert.equal(data.mode, 'lookalike');
    assert.equal(qs.length, 3);
    assert.deepEqual(
      new Set(qs.map((q) => q.targetId)),
      new Set(['item-A1', 'item-A2', 'item-A3']),
    );
    for (const q of qs) {
      assert.equal(q.type, 'image');
      assert.equal(q.skill, 'image');
      assert.equal(q.prompt, 'Nhìn hình, chọn đúng loài');
      assert.equal(q.assetId, `asset-${q.targetId.slice(5)}`);
      assert.equal(q.explanation, `Nhận diện ${q.targetId.slice(5)}`);
      const labels = q.options!.map((o) => o.label);
      assert.equal(labels.length, 3);
      assert.equal(new Set(labels).size, 3);
      for (const l of labels) assert.ok(famA.has(l), `${l} is not a family-mate`);
      const right = q.options!.find((o) => o.id === q.correct)!;
      assert.equal(right.label, `Tôm ${q.targetId.slice(5)}`);
    }
  }
});

test('lookalike: rows are loaded with the item externalId', async () => {
  const h = harness(base);
  await h.learning.start(student, 'lookalike');
  for (const inc of h.includes)
    assert.deepEqual((inc as { item: unknown }).item, { select: { externalId: true } });
});

test('lookalike: fewer than 3 photos with two siblings is a Vietnamese 400 pointing to Đoán hình', async () => {
  const specs = base.map((s) => (s.id === 'A3' ? { ...s, image: false } : s));
  const h = harness(specs);
  await assert.rejects(
    () => h.learning.start(student, 'lookalike'),
    (e: unknown) =>
      e instanceof BadRequestException &&
      e.message.includes('Dễ nhầm') &&
      e.message.includes('Đoán hình'),
  );
});

test('lookalike: a photo species with a single sibling is dropped, never padded with random names', async () => {
  // B1/B2 have photos but only one sibling each: they are never targets nor distractors.
  const specs: Spec[] = [
    ...base.filter((s) => !['A4', 'A5', 'A6'].includes(s.id)),
    { id: 'A4', vi: 'Tôm A4', family: 'Penaeidae' },
  ];
  const h = harness(specs);
  await h.learning.start(student, 'lookalike');
  for (const q of h.last().qs) {
    assert.ok(!q.targetId.startsWith('item-B'));
    for (const o of q.options!) assert.ok(o.label.startsWith('Tôm'));
  }
});

test('lookalike: a species with exactly one sibling among many unrelated photos is never a target', async () => {
  const specs: Spec[] = [
    { id: 'A1', vi: 'Tôm A1', family: 'Penaeidae', image: true },
    { id: 'A2', vi: 'Tôm A2', family: 'Penaeidae', image: true },
    { id: 'A3', vi: 'Tôm A3', family: 'Penaeidae', image: true },
    { id: 'S', vi: 'Mực S', family: 'Loliginidae', image: true },
    { id: 'S2', vi: 'Mực S2', family: 'Loliginidae' },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: `U${i}`,
      vi: `Cá U${i}`,
      family: `Fam${i}`,
      image: true,
    })),
  ];
  const siblings: Record<string, Set<string>> = {
    'item-A1': viOf(specs, ['A1', 'A2', 'A3']),
    'item-A2': viOf(specs, ['A1', 'A2', 'A3']),
    'item-A3': viOf(specs, ['A1', 'A2', 'A3']),
  };
  for (let run = 0; run < 20; run++) {
    const h = harness(specs);
    await h.learning.start(student, 'lookalike');
    const qs = h.last().qs;
    assert.equal(qs.length, 3);
    for (const q of qs) {
      const allowed = siblings[q.targetId];
      assert.ok(allowed, `${q.targetId} must not be a target`);
      for (const o of q.options!) assert.ok(allowed.has(o.label), `${o.label} is padding`);
    }
  }
});

test('lookalike: family-mates outside the first 100 eligible rows are still found', async () => {
  const specs: Spec[] = [];
  for (const f of ['F1', 'F2', 'F3'])
    specs.push(
      { id: `${f}p`, vi: `Loài ${f}p`, family: f, image: true },
      { id: `${f}a`, vi: `Loài ${f}a`, family: f },
      { id: `${f}b`, vi: `Loài ${f}b`, family: f },
    );
  for (let i = 0; i < 200; i++) specs.push({ id: `N${i}`, vi: `Khác ${i}`, family: `Solo${i}` });
  for (let run = 0; run < 30; run++) {
    const h = harness(specs);
    await h.learning.start(student, 'lookalike');
    const qs = h.last().qs;
    assert.deepEqual(
      new Set(qs.map((q) => q.targetId)),
      new Set(['item-F1p', 'item-F2p', 'item-F3p']),
    );
    for (const q of qs) {
      const f = q.targetId.slice(5, 7);
      assert.deepEqual(
        new Set(q.options!.map((o) => o.label)),
        new Set([`Loài ${f}p`, `Loài ${f}a`, `Loài ${f}b`]),
      );
    }
  }
});

test('lookalike: confusableWith overrides the family for distractors', async () => {
  const specs: Spec[] = [
    { id: 'X', vi: 'Cua X', family: 'Portunidae', image: true, confusableWith: ['P', 'Q'] },
    { id: 'Y', vi: 'Cua Y', family: 'Portunidae' },
    { id: 'Z', vi: 'Cua Z', family: 'Portunidae' },
    { id: 'P', vi: 'Ghẹ P', family: 'Other' },
    { id: 'Q', vi: 'Ghẹ Q', family: 'Another' },
    { id: 'A1', vi: 'Tôm A1', family: 'Penaeidae', image: true },
    { id: 'A2', vi: 'Tôm A2', family: 'Penaeidae', image: true },
    { id: 'A4', vi: 'Tôm A4', family: 'Penaeidae' },
  ];
  for (let run = 0; run < 10; run++) {
    const h = harness(specs);
    await h.learning.start(student, 'lookalike');
    const x = h.last().qs.find((q) => q.targetId === 'item-X')!;
    assert.ok(x, 'X has its question');
    assert.deepEqual(new Set(x.options!.map((o) => o.label)), new Set(['Cua X', 'Ghẹ P', 'Ghẹ Q']));
  }
});

test('lookalike: timed sessions get 15 s per question; untimed get no clock', async () => {
  const h = harness(base);
  const timed = await h.learning.start(
    student,
    'lookalike',
    'en',
    undefined,
    undefined,
    undefined,
    false,
    undefined,
    8,
    true,
  );
  assert.equal(h.last().data.timeBudgetMs, 3 * PER_QUESTION_MS);
  assert.equal((timed as { clock?: { budgetMs: number } }).clock?.budgetMs, 3 * PER_QUESTION_MS);
  await h.learning.start(student, 'lookalike');
  assert.equal(h.last().data.timeBudgetMs, null);
});

test('review with an image target still builds an ordinary Đoán hình question', async () => {
  // T has no family-mates at all, so a lookalike question could never be built for it.
  const specs: Spec[] = [
    { id: 'T', vi: 'Mực T', family: 'Loliginidae', image: true },
    { id: 'A1', vi: 'Tôm A1', family: 'Penaeidae', image: true },
    { id: 'B1', vi: 'Cá B1', family: 'Scombridae', image: true },
    { id: 'C1', vi: 'Cua C1', family: 'Portunidae' },
  ];
  const h = harness(specs);
  await h.learning.start(staff, 'review', 'en', undefined, undefined, [
    { targetId: 'item-T', skill: 'image' },
  ]);
  const { qs, data } = h.last();
  assert.equal(data.mode, 'review');
  assert.equal(qs.length, 1);
  assert.equal(qs[0].type, 'image');
  assert.equal(qs[0].targetId, 'item-T');
  assert.equal(qs[0].options!.length, 3);
});

const pipe = new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true });
const StartDto = (
  Reflect.getMetadata('design:paramtypes', LearningController.prototype, 'start') as unknown[]
)[1] as new () => object;

test('StartDto accepts mode lookalike', async () => {
  const v = await pipe.transform(
    { mode: 'lookalike', timed: true },
    { type: 'body', metatype: StartDto },
  );
  assert.equal((v as { mode: string }).mode, 'lookalike');
  await assert.rejects(
    () => pipe.transform({ mode: 'lookalikes' }, { type: 'body', metatype: StartDto }),
    (e: unknown) => e instanceof HttpException && e.getStatus() === 400,
  );
});

// --- rounds of up to 5 -------------------------------------------------------------------
const startTimed = (h: ReturnType<typeof harness>, mode: string) =>
  h.learning.start(student, mode, 'en', undefined, undefined, undefined, false, undefined, 8, true);
const six = (over: Partial<Spec> = {}): Spec[] =>
  ['1', '2', '3', '4', '5', '6'].map((n) => ({
    id: `S${n}`,
    vi: `Loài S${n}`,
    family: 'Fam',
    image: true,
    audio: true,
    ...over,
  }));

for (const mode of ['image', 'lookalike']) {
  test(`${mode}: six eligible species give 5 questions of 3 options, 75 s when timed`, async () => {
    const h = harness(six());
    await startTimed(h, mode);
    const { qs, data } = h.last();
    assert.equal(qs.length, 5);
    assert.equal(new Set(qs.map((q) => q.targetId)).size, 5);
    for (const q of qs) assert.equal(q.options!.length, 3);
    assert.equal(data.timeBudgetMs, 5 * PER_QUESTION_MS);
    assert.equal(data.timeBudgetMs, 75_000);
  });

  test(`${mode}: four photographed species give 4 questions; two still fail`, async () => {
    const four = harness(six().map((s, i) => ({ ...s, image: i < 4 })));
    await four.learning.start(student, mode);
    assert.equal(four.last().qs.length, 4);
    const two = harness(six().map((s, i) => ({ ...s, image: i < 2 })));
    await assert.rejects(
      () => two.learning.start(student, mode),
      (e: unknown) =>
        e instanceof BadRequestException &&
        e.message ===
          (mode === 'image'
            ? 'Chưa đủ 3 ảnh gốc hợp lệ của 3 mục. Có thể học Ghép tên.'
            : 'Chưa đủ 3 loài có ảnh nhận diện và họ hàng để luyện Dễ nhầm. Có thể học Đoán hình.'),
    );
  });
}

test('match: 5 pairs when 5 names exist, 3 when only 3', async () => {
  const h = harness(six());
  await h.learning.start(student, 'match');
  const m = h.last().qs[0] as unknown as { left: unknown[]; right: unknown[] };
  assert.equal(m.left.length, 5);
  assert.equal(m.right.length, 5);
  const h3 = harness(six().slice(0, 3));
  await h3.learning.start(student, 'match');
  assert.equal((h3.last().qs[0] as unknown as { left: unknown[] }).left.length, 3);
});

test('listening: up to 5 questions with 3 options each, 3 minimum', async () => {
  const h = harness(six());
  await h.learning.start(student, 'listening');
  const qs = h.last().qs;
  assert.equal(qs.length, 5);
  for (const q of qs) {
    assert.equal(q.options!.length, 3);
    assert.ok(q.options!.some((o) => o.id === q.correct));
  }
  const h3 = harness(six().map((s, i) => ({ ...s, audio: i < 3 })));
  await h3.learning.start(student, 'listening');
  assert.equal(h3.last().qs.length, 3);
  // Fewer than 3 recordings: the machine voice takes over instead of failing.
  const h2 = harness(six().map((s, i) => ({ ...s, audio: i < 2 })));
  await h2.learning.start(student, 'listening');
  assert.ok(h2.last().qs.every((q) => q.voice && !q.assetId));
});

test('listening without recordings: 5 voice questions, correct label is the spoken text', async () => {
  const h = harness(six({ audio: false }));
  await h.learning.start(student, 'listening');
  const { qs, data } = h.last();
  assert.equal(qs.length, 5);
  assert.equal(data.timeBudgetMs ?? null, null);
  for (const q of qs) {
    assert.equal(q.type, 'listening');
    assert.equal(q.skill, 'listening');
    assert.equal(q.assetId, undefined);
    assert.equal(q.prompt, 'Nghe giọng máy, chọn đúng tên');
    assert.equal(q.explanation, 'Giọng máy trên thiết bị, chỉ để tham khảo cách đọc.');
    assert.equal(q.targetId, `${q.targetId.split('/')[0]}/listening/en`);
    assert.equal(q.options!.length, 3);
    assert.equal(q.voice!.kind, 'en');
    assert.equal(q.options!.find((o) => o.id === q.correct)!.label, q.voice!.text);
  }
});

test('listening voice: the focus item comes first and kind follows the direction', async () => {
  const h = harness(six({ audio: false }));
  await h.learning.start(student, 'listening', 'ja', 'rev-S4', undefined, undefined, true);
  const qs = h.last().qs;
  assert.equal(qs[0].targetId, 'item-S4/listening/ja');
  assert.deepEqual(qs[0].voice, { kind: 'ja', text: 'ja S4' });
});

test('listening voice: two names are not enough', async () => {
  const h = harness(six({ audio: false }).slice(0, 2));
  await assert.rejects(
    () => h.learning.start(student, 'listening'),
    (e: unknown) =>
      e instanceof BadRequestException && e.message === 'Chưa đủ 3 tên khác nhau để luyện nghe.',
  );
});

test('listening voice: a review target builds a voice question on a no-recording release', async () => {
  const h = harness(six({ audio: false }));
  await h.learning.start(staff, 'review', 'en', undefined, undefined, [
    { targetId: 'item-S2/listening/en', skill: 'listening' },
  ]);
  const { qs } = h.last();
  assert.equal(qs.length, 1);
  assert.equal(qs[0].targetId, 'item-S2/listening/en');
  assert.equal(qs[0].voice!.text, 'en S2');
});

test('listening voice: the public view carries voice and is not unavailable', async () => {
  const h = harness(six({ audio: false }));
  const started = await h.learning.start(student, 'listening');
  const view = await h.learning.view(student, started.id);
  for (const q of view.questions) {
    assert.ok(q.voice);
    assert.equal(q.audio, undefined);
    assert.equal(q.unavailable, false);
  }
});
