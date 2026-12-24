/** In-memory Db and catalog for Learning tests that build and answer rounds (image, lookalike, listening). */
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';
import type { Catalog } from './catalog';
import type { Media } from './media';
import { Learning, type PrivateQuestion } from './learning';
import type { ProgressService } from './progress.service';

export const DAY = 86_400_000;
export const student = {
  id: 'a1',
  role: 'student',
  userId: 'u1',
  internal: false,
  csrf: 'c',
  expiresAt: new Date(Date.now() + DAY),
} as AuthSession;
/** Not a student: review targets are taken from the request, not from the schedule. */
export const staff = { ...student, role: 'admin', userId: null } as unknown as AuthSession;

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export interface Spec {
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

interface StoredAttempt {
  questionId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  result: Record<string, unknown>;
}
type Where = { id?: { in: string[] }; media?: unknown; itemId?: string };
/** `wrong`: every stored question counts as answered wrongly (for retries). */
export function harness(specs: Spec[], wrong = false) {
  const rows = specs.map(row);
  const includes: unknown[] = [];
  const sessions = new Map<
    string,
    {
      data: Record<string, unknown>;
      qs: PrivateQuestion[];
      shown: Map<string, Date>;
      createdAt: Date;
    }
  >();
  const attempts: StoredAttempt[] = [];
  const sessionLogs = new Map<string, Record<string, unknown>>();
  /** ReviewProgress rows written by answers. */
  const progress: Record<string, unknown>[] = [];
  /** What the server schedules for a student's review. */
  const due: { targetId: string; skill: string }[] = [];
  let n = 0;
  const attempt = {
    create: async ({ data }: { data: StoredAttempt }) => {
      if (attempts.some((a) => a.questionId === data.questionId))
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      attempts.push(clone(data));
      return clone(data);
    },
    findUnique: async ({
      where: { actorId_idempotencyKey: k },
    }: {
      where: { actorId_idempotencyKey: { actorId: string; idempotencyKey: string } };
    }) =>
      attempts.find((a) => a.actorId === k.actorId && a.idempotencyKey === k.idempotencyKey) ??
      null,
  };
  const sessionLog = {
    create: async ({ data }: { data: Record<string, unknown> & { id: string } }) =>
      void sessionLogs.set(data.id, {
        endedAt: null,
        endReason: null,
        answeredCount: 0,
        timedOutCount: 0,
        ...data,
      }),
    findUnique: async ({ where }: { where: { id: string } }) => sessionLogs.get(where.id) ?? null,
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) =>
      Object.assign(sessionLogs.get(where.id)!, data),
    updateMany: async () => ({ count: 0 }),
  };
  const db = {
    attempt,
    sessionLog,
    learningAttempt: {
      createMany: async ({ data }: { data: unknown[] }) => ({ count: data.length }),
    },
    reviewProgress: {
      findUnique: async () => null,
      upsert: async ({ create }: { create: Record<string, unknown> }) => void progress.push(create),
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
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
          shown: new Map(),
          createdAt: new Date(learning.now()),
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
          createdAt: s.createdAt,
          expiresAt: new Date(Date.now() + DAY),
          release: { internal: false },
          questions: s.qs.map((p, position) => {
            const id = `${where.id}-q${position}`;
            return {
              id,
              sessionId: where.id,
              position,
              private: clone(p),
              shownAt: s.shown.get(id) ?? null,
              attempt: wrong
                ? { result: { correct: false } }
                : (attempts.find((a) => a.questionId === id) ?? null),
            };
          }),
        };
      },
      delete: async ({ where }: { where: { id: string } }) => sessions.delete(where.id),
    },
    question: {
      updateMany: async ({ where }: { where: { id: string; sessionId: string } }) => {
        const s = sessions.get(where.sessionId);
        if (!s || s.shown.has(where.id)) return { count: 0 };
        s.shown.set(where.id, new Date(learning.now()));
        return { count: 1 };
      },
      findMany: async ({ where }: { where: { sessionId: string } }) =>
        (sessions.get(where.sessionId)?.qs ?? []).map((p) => ({ private: clone(p) })),
    },
    mediaAsset: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        rows.flatMap((r) => r.media).find((m) => m.assetId === where.id)?.asset ?? null,
    },
  } as unknown as Db;
  const catalog = { current: async () => ({ id: 'r1', internal: false }) } as unknown as Catalog;
  const media = {
    url: async (a: { id: string }) => ({ url: `https://media.test/${a.id}`, expiresIn: 60 }),
  } as unknown as Media;
  const service = {
    dueForReview: async () => due,
    afterSubmit: async () => [],
  } as unknown as ProgressService;
  const learning = new Learning(db, catalog, media, service);
  const last = () => [...sessions.values()].at(-1)!;
  return { learning, includes, last, sessionLogs, progress, due };
}
