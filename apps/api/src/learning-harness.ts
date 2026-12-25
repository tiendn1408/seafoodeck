/** In-memory Db and catalog for Learning tests that build and answer rounds (image, lookalike, listening). */
import type { AuthSession } from './generated/prisma/client';
import type { Db } from './db';
import type { Catalog } from './catalog';
import type { Media } from './media';
import { Learning, type PrivateQuestion } from './learning';
import type { Lang } from './quiz';
import type { QuestCode } from './daily';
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

export interface Photo {
  /** Hash of the file; several assets may have the same one. */
  hash?: string;
  original?: string;
  status?: string;
  ai?: boolean;
  revoked?: boolean;
}
export interface Spec {
  id: string;
  vi: string;
  /** Default `en <id>` and `ja <id>`. */
  en?: string;
  ja?: string;
  family?: string;
  scientific?: string;
  image?: boolean;
  /** Review status of the photo (default approved). */
  imageStatus?: string;
  /** Photos instead of the ordinary one of `image`. */
  photos?: Photo[];
  /** Recordings; `true` is English only. */
  audio?: boolean | Lang[];
  /** Hash of the recordings' file. */
  sound?: string;
  aliases?: string[];
  /** Added to the revision's data. */
  data?: Record<string, unknown>;
  confusableWith?: string[];
  /** Taxonomic group. */
  group?: string;
  /** Review status of the revision (default approved). */
  status?: string;
}
function row(s: Spec) {
  const names = [
    { kind: 'vi', label: s.vi, aliases: s.aliases ?? [] },
    { kind: 'en', label: s.en ?? `en ${s.id}` },
    { kind: 'ja', label: s.ja ?? `ja ${s.id}` },
    { kind: 'scientific', label: s.scientific ?? `Genus${s.id} species` },
  ];
  const audioMedia = (s.audio === true ? (['en'] as const) : s.audio || []).map((nameKind) => {
    const id = nameKind === 'en' ? `audio-${s.id}` : `audio-${nameKind}-${s.id}`;
    return {
      assetId: id,
      asset: {
        id,
        role: 'pronunciation',
        nameKind,
        aiGenerated: false,
        revokedAt: null as Date | null,
        status: 'approved',
        hash: s.sound ?? `ahash-${nameKind}-${s.id}`,
        metadata: { credit: 'c', rights: 'r', source: 's' },
      },
    };
  });
  const photos = s.photos ?? (s.image ? [{ status: s.imageStatus }] : []);
  const photoMedia = photos.map((p: Photo, i) => {
    const id = i ? `asset-${s.id}-${i}` : `asset-${s.id}`;
    return {
      assetId: id,
      asset: {
        id,
        role: 'identification',
        nameKind: null as string | null,
        aiGenerated: !!p.ai,
        revokedAt: p.revoked ? new Date(0) : null,
        status: p.status ?? 'approved',
        hash: p.hash ?? `hash-${id.slice(6)}`,
        metadata: {
          credit: 'c',
          rights: 'r',
          source: 's',
          ...(p.original ? { originalImageId: p.original } : {}),
        },
      },
    };
  });
  const media = [...photoMedia, ...audioMedia];
  return {
    id: `rev-${s.id}`,
    itemId: `item-${s.id}`,
    status: s.status ?? 'approved',
    item: { externalId: s.id },
    names,
    media,
    data: {
      identification: `Nhận diện ${s.id}`,
      ...(s.family !== undefined ? { family: s.family } : {}),
      ...(s.confusableWith ? { confusableWith: s.confusableWith } : {}),
      ...(s.group !== undefined ? { taxonomicGroup: s.group } : {}),
      ...s.data,
    },
  };
}

const caseData = (i: number) => ({
  prompt: `Hồ sơ ${i}`,
  kind: 'code',
  options: [
    { label: `Mã ${i}`, correct: true },
    { label: 'Mã khác', correct: false },
  ],
  explanation: `Giải thích ${i}`,
});

interface StoredAttempt {
  questionId: string;
  actorId: string;
  idempotencyKey: string;
  payloadHash: string;
  result: Record<string, unknown>;
}
/** A log row as an answer writes it. */
export interface StoredLog {
  userId: string;
  sessionId: string;
  questionId: string;
  targetId: string;
  skill: string;
  correct: boolean;
  skipped: boolean;
  speedPoints: number;
  at: Date;
}
export interface StoredMark {
  userId: string;
  day: string;
  code: string;
  doneAt: Date | null;
  sessionId: string | null;
  points: number;
}
/** `dailyMark` of a day with nothing left to award, for tests about other parts of an answer. */
export const settledDay = {
  findFirst: async () => ({ code: 'correct15' }),
  findMany: async () => [{ code: 'goal', doneAt: new Date(0) }],
};
type Where = {
  id?: { in: string[] };
  media?: { some: { asset: Record<string, unknown> } };
  itemId?: string;
};
type Tree = { [key: string]: unknown };
const matches = (value: Tree, where: Tree): boolean =>
  Object.entries(where).every(([k, v]) =>
    v && typeof v === 'object' ? matches(value[k] as Tree, v as Tree) : value[k] === v,
  );
/** Only the selected columns, so a round that uses another one fails its test. */
function project(value: Tree, select: Tree): Tree {
  const out: Tree = {};
  for (const [key, want] of Object.entries(select)) {
    if (!want) continue;
    const inner = want as { select?: Tree; where?: Tree };
    const found = value[key];
    if (!inner.select) out[key] = found;
    else if (Array.isArray(found))
      out[key] = (found as Tree[])
        .filter((v) => matches(v, inner.where ?? {}))
        .map((v) => project(v, inner.select!));
    else out[key] = project(found as Tree, inner.select);
  }
  return out;
}
/** `wrong`: every stored question counts as answered wrongly (for retries). */
export function harness(specs: Spec[], wrong = false) {
  const rows = specs.map(row);
  /** The `select` of every read of revisions. */
  const selects: Tree[] = [];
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
  /** Item ids a student's flashcard round takes first. */
  const order: string[] = [];
  const logs: StoredLog[] = [];
  const marks: StoredMark[] = [];
  const user = { id: 'u1', dailyGoal: 10 };
  const release = { id: 'r1', internal: false };
  /** HS cases of the deck, in id order. */
  const cases: {
    revisionId: string;
    status: string;
    tariffId?: string;
    /** Added to an ordinary code case. */
    data?: Record<string, unknown>;
  }[] = [];
  const storedCases = () =>
    cases.map((c, i) => ({
      ...c,
      id: `case-${i}`,
      tariffId: c.tariffId ?? null,
      tariff: null,
      data: { ...caseData(i), ...c.data },
    }));
  /** How often an answer read the day's log to evaluate marks. */
  const reads = { log: 0 };
  let n = 0;
  const questionIndex = (id: string, sessionId: string) =>
    id.startsWith(`${sessionId}-q`) ? Number(id.slice(sessionId.length + 2)) : -1;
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
    findFirst: async ({ where }: { where: { OR: Partial<StoredAttempt>[] } }) =>
      attempts.find((a) =>
        where.OR.some((c) =>
          Object.entries(c).every(([k, v]) => a[k as keyof StoredAttempt] === v),
        ),
      ) ?? null,
  };
  const dailyMark = {
    findFirst: async ({
      where: w,
    }: {
      where: { userId: string; day: string; code: { not: string } };
    }) =>
      marks.find((m) => m.userId === w.userId && m.day === w.day && m.code !== w.code.not) ?? null,
    findMany: async ({ where: w }: { where: { userId: string; day?: string } }) =>
      marks
        .filter((m) => m.userId === w.userId && (!w.day || m.day === w.day))
        .map((m) => ({ ...m })),
    createMany: async ({
      data,
      skipDuplicates,
    }: {
      data: (Pick<StoredMark, 'userId' | 'day' | 'code'> & Partial<StoredMark>)[];
      skipDuplicates?: boolean;
    }) => {
      let count = 0;
      for (const d of data) {
        if (marks.some((m) => m.userId === d.userId && m.day === d.day && m.code === d.code)) {
          if (!skipDuplicates) throw Object.assign(new Error('unique'), { code: 'P2002' });
          continue;
        }
        marks.push({ doneAt: null, sessionId: null, points: 0, ...d });
        count++;
      }
      return { count };
    },
    updateMany: async ({
      where: w,
      data,
    }: {
      where: { userId: string; day: string; code: string; doneAt: null };
      data: Partial<StoredMark>;
    }) => {
      const hit = marks.filter(
        (m) => m.userId === w.userId && m.day === w.day && m.code === w.code && !m.doneAt,
      );
      for (const m of hit) Object.assign(m, data);
      return { count: hit.length };
    },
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
      createMany: async ({ data }: { data: StoredLog[] }) => {
        const fresh = data.filter(
          (d) => !logs.some((l) => l.questionId === d.questionId && l.targetId === d.targetId),
        );
        logs.push(...fresh);
        return { count: fresh.length };
      },
      findMany: async ({
        where: w,
      }: {
        where: { userId: string; skipped?: boolean; at?: { gte: Date; lt: Date } };
      }) => {
        reads.log++;
        return logs.filter(
          (l) =>
            l.userId === w.userId &&
            (w.skipped === undefined || l.skipped === w.skipped) &&
            (!w.at || (l.at >= w.at.gte && l.at < w.at.lt)),
        );
      },
    },
    dailyMark,
    setting: { findUnique: async () => ({ value: release.id }) },
    contentRelease: { findUniqueOrThrow: async () => release },
    user: { findUnique: async () => ({ ...user }) },
    reviewProgress: {
      findUnique: async () => null,
      findMany: async () => [...progress],
      upsert: async ({ create }: { create: Record<string, unknown> }) => {
        const old = progress.findIndex(
          (p) => p.targetId === create.targetId && p.skill === create.skill,
        );
        if (old >= 0) progress.splice(old, 1);
        progress.push(create);
      },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(db),
    revision: {
      findMany: async ({ where, select }: { where: Where; select?: Tree }) => {
        if (select) selects.push(select);
        const asset = where.media?.some.asset;
        const found = rows.filter(
          (r) =>
            (!where.id || where.id.in.includes(r.id)) &&
            (!asset || r.media.some((m) => matches(m.asset, asset))),
        );
        return select ? found.map((r) => project(r, select)) : found;
      },
      findFirst: async ({ where }: { where: Where }) =>
        rows.find((r) => r.itemId === where.itemId) ?? null,
    },
    tradeScenario: {
      findMany: async ({
        where: w,
      }: {
        where: { id?: { in: string[] }; revisionId?: { in: string[] }; status?: string };
      }) =>
        storedCases().filter(
          (c) =>
            (!w.id || w.id.in.includes(c.id)) &&
            (!w.revisionId || w.revisionId.in.includes(c.revisionId)) &&
            (!w.status || c.status === w.status),
        ),
      count: async ({ where: w }: { where: { revisionId: { in: string[] }; status?: string } }) =>
        cases.filter(
          (c) => w.revisionId.in.includes(c.revisionId) && (!w.status || c.status === w.status),
        ).length,
    },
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
      findFirst: async ({ where }: { where: { id: string; actorId?: string } }) => {
        const s = sessions.get(where.id);
        if (!s || (where.actorId && where.actorId !== s.data.actorId)) return null;
        return {
          id: where.id,
          actorId: 'a1',
          releaseId: 'r1',
          mode: s.data.mode,
          reviewOfId: s.data.reviewOfId ?? null,
          timeBudgetMs: s.data.timeBudgetMs,
          createdAt: s.createdAt,
          expiresAt: new Date(Date.now() + DAY),
          release: { internal: release.internal },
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
      findFirst: async ({ where }: { where: { id: string; sessionId: string } }) => {
        const i = questionIndex(where.id, where.sessionId);
        const q = sessions.get(where.sessionId)?.qs[i];
        if (!q) return null;
        const attempt = attempts.find((a) => a.questionId === where.id) ?? null;
        return { id: where.id, sessionId: where.sessionId, private: clone(q), attempt };
      },
      update: async ({ where, data }: { where: { id: string }; data: { private: unknown } }) => {
        const sessionId = where.id.replace(/-q\d+$/, '');
        sessions.get(sessionId)!.qs[questionIndex(where.id, sessionId)] = clone(
          data.private,
        ) as PrivateQuestion;
      },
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
  const catalog = { current: async () => release } as unknown as Catalog;
  const media = {
    url: async (a: { id: string }) => ({ url: `https://media.test/${a.id}`, expiresIn: 60 }),
  } as unknown as Media;
  /** Stand-in for ProgressService; tests may replace `questPlan`. */
  const service = {
    dueForReview: async () => due,
    studyOrder: async () => order,
    afterSubmit: async () => [],
    questPlan: async (): Promise<QuestCode[]> => ['correct15', 'twoGames', 'goodRound'],
  };
  const learning = new Learning(db, catalog, media, service as unknown as ProgressService);
  const last = () => [...sessions.values()].at(-1)!;
  return {
    learning,
    rows,
    selects,
    last,
    sessionLogs,
    progress,
    due,
    order,
    db,
    catalog,
    service,
    release,
    cases,
    logs,
    marks,
    user,
    reads,
  };
}
