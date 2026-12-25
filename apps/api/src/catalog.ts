import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, type AuthSession } from './generated/prisma/client';
import { parse } from 'csv-parse/sync';
import { Db } from './db';
import { alternateNameIdsSql, ungroupedIdsSql } from './search-sql';
import { GROUPS, type Group } from './groups';
import { canonical } from './canonical';
import { withSerializableRetry } from './progress-record';
import { hash } from './security';
import { validateHs, type HsData } from './hs';
import { EXTERNAL_ID_PATTERN } from './import-state';
import { practiceOf } from './availability';
import { imageQuizChoices, playableCasesWhere, playableWhere } from './quiz-media';
import { buildLookalikeIndex, lookalikeChoices, type LookalikeIndex } from './lookalike';
import {
  citesOf,
  hasTrade,
  hsFormsOf,
  showsTrade,
  validateCites,
  validateHsForms,
  type Cites,
  type HsForm,
} from './trade';
import { groupTotals, summarizeOverview, toOverviewRow, type GroupTotals } from './overview';

export const kinds = ['vi', 'en', 'ja', 'scientific'] as const;
export type Kind = (typeof kinds)[number];
export function publicRowProblem(row: {
  status: string;
  reviewedBy: string | null;
  names: { kind: string; source: string }[];
}): string | null {
  if (
    row.status !== 'approved' ||
    !row.reviewedBy ||
    kinds.some((k) => !row.names.some((n) => n.kind === k && n.source))
  )
    return 'Mục học chưa đủ tên/nguồn/duyệt.';
  return null;
}
export interface ItemData {
  externalId: string;
  group: string;
  sku: string;
  vi: string;
  en: string;
  ja: string;
  scientific: string;
  source: string;
  aliases: string[];
  forms: string[];
  identification: string;
  note: string;
  pronunciation: Partial<Record<Kind, string>>;
  taxonomicGroup?: Group;
  family?: string;
  familyVi?: string;
  enAliases?: string[];
  jaKanji?: string | null;
  jaTrade?: string | null;
  rarity?: 'common' | 'uncommon' | 'rare' | 'legendary';
  tradeRestriction?: string | null;
  marketPrice?: {
    rangeUsd: string;
    rangeVnd: string;
    specRef: string;
    note: string;
    sourced: false;
  };
  hsHints?: { state: string; labelVi: string; hs6: string }[];
  confusableWith?: string[];
  hsForms?: HsForm[];
  cites?: Cites;
  provenance?: Provenance;
}
export type Provenance = {
  origin: 'prototype:seafood-master-2';
  prototypeId: string;
  digest: string;
  verified: false;
};
export const extendedKeys: readonly string[] = [
  'taxonomicGroup',
  'family',
  'familyVi',
  'enAliases',
  'jaKanji',
  'jaTrade',
  'rarity',
  'tradeRestriction',
  'marketPrice',
  'hsHints',
  'confusableWith',
  'hsForms',
  'cites',
  'provenance',
];
const rarities = ['common', 'uncommon', 'rare', 'legendary'];
const text = (v: unknown) => typeof v === 'string' && v.length <= 3000;
const isObject = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
function validateExtended(row: Record<string, unknown>) {
  const bad = (key: string): never => {
    throw new BadRequestException(`Sai ${key}.`);
  };
  const has = (key: string) => key in row;
  if (has('taxonomicGroup') && !GROUPS.includes(row.taxonomicGroup as Group)) bad('taxonomicGroup');
  if (has('rarity') && !rarities.includes(row.rarity as string)) bad('rarity');
  for (const key of ['family', 'familyVi']) if (has(key) && !text(row[key])) bad(key);
  for (const key of ['jaKanji', 'jaTrade', 'tradeRestriction'])
    if (has(key) && row[key] !== null && !text(row[key])) bad(key);
  if (
    has('enAliases') &&
    (!Array.isArray(row.enAliases) ||
      row.enAliases.length > 50 ||
      !row.enAliases.every((v) => typeof v === 'string' && v.length < 500))
  )
    bad('enAliases');
  if (has('marketPrice')) {
    const m = row.marketPrice;
    if (
      !isObject(m) ||
      !['rangeUsd', 'rangeVnd', 'specRef', 'note'].every((k) => text(m[k])) ||
      m.sourced !== false
    )
      bad('marketPrice');
  }
  if (
    has('hsHints') &&
    (!Array.isArray(row.hsHints) ||
      row.hsHints.length > 10 ||
      !row.hsHints.every(
        (h) =>
          isObject(h) && text(h.state) && text(h.labelVi) && /^\d{4}\.\d{2}$/.test(String(h.hs6)),
      ))
  )
    bad('hsHints');
  if (has('hsForms')) validateHsForms(row.hsForms);
  if (has('cites')) validateCites(row.cites);
  if (has('confusableWith')) {
    const c = row.confusableWith;
    const ids = Array.isArray(c) ? c.map((v) => (typeof v === 'string' ? v.trim() : '')) : [];
    const own = typeof row.externalId === 'string' ? row.externalId.trim() : null;
    if (
      !Array.isArray(c) ||
      c.length > 10 ||
      ids.some((v) => !v || v.length > 80) ||
      new Set(ids).size !== ids.length ||
      (own !== null && ids.includes(own))
    )
      bad('confusableWith');
  }
  if (has('provenance')) {
    const p = row.provenance;
    if (
      !isObject(p) ||
      p.origin !== 'prototype:seafood-master-2' ||
      !text(p.prototypeId) ||
      !text(p.digest) ||
      p.verified !== false
    )
      bad('provenance');
  }
}
export function validateItem(input: unknown): ItemData {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new BadRequestException('Dòng không phải object.');
  const row = input as Record<string, unknown>;
  for (const key of ['externalId', 'group', 'sku', ...kinds, 'source', 'identification', 'note']) {
    if (typeof row[key] !== 'string' || (row[key] as string).length > 3000)
      throw new BadRequestException(`Thiếu/sai ${key}.`);
  }
  if (!EXTERNAL_ID_PATTERN.test(row.externalId as string) || !(row.vi as string).trim())
    throw new BadRequestException('externalId/tên Việt không hợp lệ.');
  for (const key of ['aliases', 'forms'])
    if (
      !Array.isArray(row[key]) ||
      (row[key] as unknown[]).length > 50 ||
      !(row[key] as unknown[]).every((v) => typeof v === 'string' && v.length < 500)
    )
      throw new BadRequestException(`Sai ${key}.`);
  if (
    !row.pronunciation ||
    typeof row.pronunciation !== 'object' ||
    Object.entries(row.pronunciation).some(
      ([k, v]) => !kinds.includes(k as Kind) || typeof v !== 'string' || v.length > 1000,
    )
  )
    throw new BadRequestException('Sai pronunciation.');
  validateExtended(row);
  return Object.fromEntries(
    [
      'externalId',
      'group',
      'sku',
      ...kinds,
      'source',
      'identification',
      'note',
      'aliases',
      'forms',
      'pronunciation',
      ...extendedKeys.filter((k) => k in row),
    ].map((k) => [k, row[k]]),
  ) as unknown as ItemData;
}
export const csvHeader =
  'externalId,sku,group,vi,en,ja,scientific,source,aliases,forms,identification,note,enPronunciation,jaPronunciation,scientificPronunciation';
export function readCsv(csv: string) {
  if (Buffer.byteLength(csv) > 2 * 1024 * 1024) throw new BadRequestException('CSV tối đa 2 MiB.');
  let rows: Record<string, string>[];
  try {
    rows = parse(csv, {
      columns: true,
      bom: true,
      skip_empty_lines: true,
      max_record_size: 16000,
      relax_column_count: false,
    });
  } catch {
    throw new BadRequestException('CSV UTF-8 không hợp lệ.');
  }
  if (!rows.length || rows.length > 2000) throw new BadRequestException('CSV cần 1–2.000 dòng.');
  const errors: { row: number; message: string }[] = [],
    items: ItemData[] = [],
    seen = new Set<string>();
  rows.forEach((r, i) => {
    try {
      if (seen.has(r.externalId)) throw new Error('externalId trùng trong file.');
      const item = validateItem({
        ...r,
        aliases: (r.aliases ?? '').split('|').filter(Boolean),
        forms: (r.forms ?? '').split('|').filter(Boolean),
        pronunciation: {
          en: r.enPronunciation ?? '',
          ja: r.jaPronunciation ?? '',
          scientific: r.scientificPronunciation ?? '',
        },
      });
      seen.add(item.externalId);
      items.push(item);
    } catch (e) {
      errors.push({ row: i + 2, message: (e as Error).message });
    }
  });
  return { items, errors, count: rows.length };
}
/**
 * Identification images are the Đoán hình answers. With HIDE_IDENTIFICATION_MEDIA=on|true (read at
 * call time, default off) only content staff may list or fetch them; otherwise everyone may.
 */
export const hideIdentification = () =>
  ['on', 'true'].includes((process.env.HIDE_IDENTIFICATION_MEDIA ?? '').trim().toLowerCase());
export const seesIdentification = (role: string) =>
  !hideIdentification() || ['editor', 'reviewer', 'publisher', 'admin'].includes(role);
/** A photo or recording, not revoked, that a save left behind. */
export interface DroppedMedia {
  kind: 'audio' | 'photo';
  nameKind: string | null;
}
export interface SavedItem {
  id: string;
  /** Nothing differs from the revision edited: `id` is that revision. */
  unchanged: boolean;
  dropped: DroppedMedia[];
}
/** Links these assets to a new revision and copies the HS cases of the old one, as drafts. */
export async function copyAttachments(
  tx: Prisma.TransactionClient,
  fromId: string,
  toId: string,
  assetIds: string[],
) {
  await tx.mediaLink.createMany({
    data: assetIds.map((assetId) => ({ revisionId: toId, assetId })),
  });
  const scenarios = await tx.tradeScenario.findMany({ where: { revisionId: fromId } });
  for (const s of scenarios)
    await tx.tradeScenario.create({
      data: { revisionId: toId, tariffId: s.tariffId, data: s.data!, status: 'draft' },
    });
}
type Deck = Awaited<ReturnType<Catalog['deck']>>;
@Injectable()
export class Catalog {
  constructor(public db: Db) {}
  async current(actor: AuthSession) {
    const current = await this.db.setting.findUnique({
      where: { id: actor.internal ? 'current:internal' : 'current:public' },
    });
    if (!current) throw new NotFoundException('Chưa có bộ học được xuất bản cho phạm vi này.');
    const release = await this.db.contentRelease.findUniqueOrThrow({
      where: { id: current.value },
    });
    if (release.internal && !actor.internal) throw new NotFoundException();
    return release;
  }
  async list(
    actor: AuthSession,
    page = 1,
    limit = 12,
    query = '',
    group = '',
    learnable = false,
    taxon = '',
  ) {
    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 50 ||
      query.length > 100 ||
      group.length > 80 ||
      !['', 'fish', 'crustacean', 'mollusc', 'other', 'none'].includes(taxon)
    )
      throw new BadRequestException('Phân trang/bộ lọc không hợp lệ.');
    const release = await this.current(actor);
    const altIds = query
      ? (await this.db.$queryRaw<{ id: string }[]>(alternateNameIdsSql(release.id, query))).map(
          (r) => r.id,
        )
      : [];
    const base: Prisma.RevisionWhereInput = {
      AND: [
        ...(learnable
          ? kinds.map((kind) => ({ names: { some: { kind, label: { not: '' } } } }))
          : []),
      ],
      releases: { some: { releaseId: release.id } },
      ...(query
        ? {
            OR: [
              {
                names: {
                  some: {
                    OR: [
                      { label: { contains: query, mode: 'insensitive' } },
                      { searchText: { contains: query, mode: 'insensitive' } },
                    ],
                  },
                },
              },
              { id: { in: altIds } },
            ],
          }
        : {}),
      ...(group ? { data: { path: ['group'], equals: group } } : {}),
    };
    // "none" = no named group recorded (missing, null or unknown value), as the web shows it.
    const ungrouped =
      taxon === 'none'
        ? (await this.db.$queryRaw<{ id: string }[]>(ungroupedIdsSql(release.id))).map((r) => r.id)
        : [];
    const inGroup = (t: string): Prisma.RevisionWhereInput => ({
      ...base,
      AND: [
        ...(base.AND as Prisma.RevisionWhereInput[]),
        { data: { path: ['taxonomicGroup'], equals: t } },
      ],
    });
    const where: Prisma.RevisionWhereInput = !taxon
      ? base
      : taxon === 'none'
        ? {
            ...base,
            AND: [...(base.AND as Prisma.RevisionWhereInput[]), { id: { in: ungrouped } }],
          }
        : inGroup(taxon);
    const [all, fish, crustacean, mollusc, other, rows] = await this.db.$transaction([
      this.db.revision.count({ where: base }),
      this.db.revision.count({ where: inGroup('fish') }),
      this.db.revision.count({ where: inGroup('crustacean') }),
      this.db.revision.count({ where: inGroup('mollusc') }),
      this.db.revision.count({ where: inGroup('other') }),
      this.db.revision.findMany({
        where,
        orderBy: { item: { externalId: 'asc' } },
        skip: (page - 1) * limit,
        take: limit,
        include: { names: true, media: { include: { asset: true } } },
      }),
    ]);
    // Chip totals ignore the taxon, so each chip shows what selecting it would list.
    const groups = groupTotals(all, { fish, crustacean, mollusc, other });
    return {
      releaseId: release.id,
      internal: release.internal,
      page,
      limit,
      total: taxon ? groups[taxon as keyof GroupTotals] : all,
      items: rows.map((r) => this.dto(r, seesIdentification(actor.role), release.internal)),
      groups,
    };
  }
  /** The deck in brief. Many requests read it, so it counts no rounds. */
  async overview(actor: AuthSession) {
    const deck = await this.deck(actor);
    const hsCases = await this.db.tradeScenario.count({ where: this.casesOf(deck) });
    return this.summary(actor, deck, hsCases, buildLookalikeIndex(deck.rows));
  }
  /** The overview with what can be played now, for the page that offers it. */
  async practiceOverview(actor: AuthSession) {
    const deck = await this.deck(actor);
    const cases = await this.db.tradeScenario.findMany({
      where: this.casesOf(deck),
      select: { id: true, revisionId: true, tariffId: true, data: true },
      orderBy: { id: 'asc' },
    });
    const index = buildLookalikeIndex(deck.rows);
    return {
      ...this.summary(actor, deck, cases.length, index),
      practice: practiceOf(deck.rows, cases, deck.release.internal, index),
    };
  }
  private async deck(actor: AuthSession) {
    const release = await this.current(actor);
    const revisions = await this.db.revision.findMany({
      where: playableWhere(release.id),
      orderBy: { item: { externalId: 'asc' } },
      include: {
        names: true,
        media: { include: { asset: true } },
        item: { select: { externalId: true } },
      },
    });
    return { release, rows: revisions.map((r) => ({ ...r, externalId: r.item.externalId })) };
  }
  private casesOf({ release, rows }: Deck) {
    return playableCasesWhere(
      rows.map((r) => r.id),
      release.internal,
    );
  }
  private summary(
    actor: AuthSession,
    { release, rows }: Deck,
    hsCases: number,
    index: LookalikeIndex<Deck['rows'][number]>,
  ) {
    return {
      ...summarizeOverview(
        rows.map(toOverviewRow),
        hsCases,
        release,
        seesIdentification(actor.role),
      ),
      imageQuizAvailable: imageQuizChoices(rows, release.internal).length === 3,
      lookalikeAvailable: lookalikeChoices(rows, rows, release.internal, index).length === 3,
    };
  }
  dto(
    row: {
      id: string;
      status: string;
      data: Prisma.JsonValue;
      names: { kind: string; label: string; source: string; pronunciation: string | null }[];
      media: {
        asset: {
          id: string;
          role: string;
          nameKind: string | null;
          status: string;
          revokedAt: Date | null;
        };
      }[];
    },
    staff = false,
    internal = false,
  ) {
    const d = row.data as unknown as ItemData;
    const trade = showsTrade(row, internal);
    return {
      revisionId: row.id,
      externalId: d.externalId,
      sku: d.sku,
      group: d.group,
      names: row.names.map((n) => ({
        kind: n.kind,
        label: n.label,
        source: n.source,
        pronunciation: n.pronunciation,
      })),
      forms: d.forms,
      identification: d.identification,
      note: d.note,
      taxonomicGroup: d.taxonomicGroup ?? null,
      family: d.family ?? null,
      familyVi: d.familyVi ?? null,
      enAliases: d.enAliases ?? [],
      jaKanji: d.jaKanji ?? null,
      jaTrade: d.jaTrade ?? null,
      hsForms: trade ? hsFormsOf(d) : [],
      cites: trade ? citesOf(d) : null,
      tradeReviewed: row.status === 'approved',
      media: row.media
        .filter((m) => !m.asset.revokedAt && (staff || m.asset.role !== 'identification'))
        .map((m) => ({
          id: m.asset.id,
          role: m.asset.role,
          nameKind: m.asset.nameKind,
          approved: m.asset.status === 'approved',
        })),
    };
  }
  async detail(actor: AuthSession, revisionId: string) {
    const release = await this.current(actor);
    const row = await this.db.revision.findFirst({
      where: {
        OR: [{ id: revisionId }, { item: { externalId: revisionId } }],
        releases: { some: { releaseId: release.id } },
      },
      include: { names: true, media: { include: { asset: true } } },
    });
    if (!row) throw new NotFoundException();
    return this.dto(row, seesIdentification(actor.role), release.internal);
  }
  async import(items: ItemData[], actorId: string) {
    return this.db.$transaction(
      async (tx) => {
        const result: string[] = [];
        for (const data of items) {
          const item = await tx.item.upsert({
            where: { externalId: data.externalId },
            create: { externalId: data.externalId },
            update: {},
          });
          const digest = hash(JSON.stringify(data));
          const same = await tx.revision.findFirst({ where: { itemId: item.id, digest } });
          if (same) {
            result.push(same.id);
            continue;
          }
          const previous = await tx.revision.findFirst({
            where: { itemId: item.id },
            orderBy: { version: 'desc' },
          });
          const id = await this.draft(tx, item.id, (previous?.version ?? 0) + 1, data, actorId);
          result.push(id);
        }
        return result;
      },
      { timeout: 30000, isolationLevel: 'Serializable' },
    );
  }
  /**
   * A new draft with its names, species and audit row, without media or HS cases. A name among
   * `kept` stays with its own source and accepted forms.
   */
  private async draft(
    tx: Prisma.TransactionClient,
    itemId: string,
    version: number,
    data: ItemData,
    actorId: string,
    detail: Prisma.InputJsonObject = {},
    kept: { kind: string; source: string; acceptedForms: string[] }[] = [],
  ) {
    const own = (kind: Kind) => kept.find((n) => n.kind === kind);
    const revision = await tx.revision.create({
      data: {
        itemId,
        version,
        data: data as unknown as Prisma.InputJsonValue,
        digest: hash(JSON.stringify(data)),
        createdBy: actorId,
        names: {
          create: kinds
            .filter((k) => data[k])
            .map((kind) => ({
              kind,
              label: data[kind],
              aliases: kind === 'vi' ? data.aliases : [],
              acceptedForms: own(kind)?.acceptedForms ?? [data[kind]],
              searchText: data[kind] + ' ' + (kind === 'vi' ? data.aliases.join(' ') : ''),
              source: own(kind)?.source ?? data.source,
              pronunciation: data.pronunciation[kind] || null,
            })),
        },
      },
    });
    if (data.scientific) {
      const species = await tx.species.upsert({
        where: { id: data.externalId },
        create: { id: data.externalId, scientificName: data.scientific, source: data.source },
        update: {},
      });
      await tx.productSpecies.upsert({
        where: { itemId_speciesId: { itemId, speciesId: species.id } },
        create: { itemId, speciesId: species.id },
        update: {},
      });
    }
    await tx.audit.create({
      data: {
        actorId,
        action: 'draft.create',
        targetId: revision.id,
        detail: { externalId: data.externalId, ...detail },
      },
    });
    return revision.id;
  }
  /**
   * Saves an edit of the newest revision `fromId` as a new draft that keeps its media and HS
   * cases, except photos and recordings that the edit made wrong or impossible to approve.
   */
  async save(data: ItemData, fromId: string, actorId: string): Promise<SavedItem> {
    const newer = () =>
      new ConflictException('Loài này đã có bản mới hơn. Mở bản mới nhất rồi sửa tiếp.');
    const run = async (tx: Prisma.TransactionClient): Promise<SavedItem> => {
      const from = await tx.revision.findUnique({
        where: { id: fromId },
        include: { item: true, names: true, media: { include: { asset: true } } },
      });
      if (!from) throw new NotFoundException('Không tìm thấy bản gốc.');
      if (from.item.externalId !== data.externalId)
        throw new BadRequestException('Bản gốc thuộc loài khác.');
      const newest = await tx.revision.findFirst({
        where: { itemId: from.itemId },
        orderBy: { version: 'desc' },
      });
      if (newest?.id !== from.id) throw newer();
      if (canonical(from.data) === canonical(data))
        return { id: from.id, unchanged: true, dropped: [] };
      const oldLabel = (kind: string | null) =>
        from.names.find((n) => n.kind === kind)?.label ?? '';
      const plain = (label: string) => label.normalize('NFC').trim();
      const renamed = (kind: string) => plain(oldLabel(kind)) !== plain(data[kind as Kind]);
      // Approving a recording takes its exact label and a reading text, so one without could
      // never be approved.
      const unusable = ({ nameKind, status }: { nameKind: string | null; status: string }) =>
        oldLabel(nameKind) !== (data[nameKind as Kind] ?? '') ||
        (status !== 'approved' && !data.pronunciation[nameKind as Kind]?.trim());
      const kept: string[] = [];
      const dropped: DroppedMedia[] = [];
      for (const { asset } of from.media) {
        const audio = asset.role === 'pronunciation';
        const photo = asset.role === 'identification';
        if (!(audio && unusable(asset)) && !(photo && renamed('scientific'))) kept.push(asset.id);
        // Nobody could use a revoked asset, so its loss is no news.
        else if (!asset.revokedAt)
          dropped.push({ kind: audio ? 'audio' : 'photo', nameKind: asset.nameKind });
      }
      // The source of the item stands for all names once it is edited.
      const sameSource = (from.data as unknown as ItemData).source === data.source;
      const id = await this.draft(
        tx,
        from.itemId,
        from.version + 1,
        data,
        actorId,
        { from: from.id, dropped: dropped.map((d) => ({ ...d })) },
        sameSource ? from.names.filter((n) => !renamed(n.kind)) : [],
      );
      await copyAttachments(tx, from.id, id, kept);
      return { id, unchanged: false, dropped };
    };
    try {
      return await withSerializableRetry(() =>
        this.db.$transaction(run, { timeout: 30000, isolationLevel: 'Serializable' }),
      );
    } catch (e) {
      // Another save took the next version of this species first.
      if ((e as { code?: string }).code === 'P2002') throw newer();
      throw e;
    }
  }
  async review(id: string, actorId: string, tradeConfirmed = false) {
    return this.db.$transaction(async (tx) => {
      const r = await tx.revision.findUniqueOrThrow({ where: { id } });
      if (r.status !== 'review')
        throw new ConflictException('Cần chuyển nháp sang chờ duyệt trước.');
      const trade = hasTrade(r.data);
      if (trade && !tradeConfirmed)
        throw new BadRequestException('Cần xác nhận đã đối chiếu mã HS và CITES với nguồn.');
      await tx.revision.update({
        where: { id },
        data: { status: 'approved', reviewedBy: actorId, reviewedAt: new Date() },
      });
      await tx.audit.create({
        data: {
          actorId,
          action: 'revision.approve',
          targetId: id,
          detail: trade ? { tradeConfirmed: true } : {},
        },
      });
      return { id, status: 'approved' };
    });
  }
  async publish(ids: string[], actorId: string, internal = false) {
    if (!ids.length || ids.length > 2000 || new Set(ids).size !== ids.length)
      throw new BadRequestException('Danh sách revision không hợp lệ.');
    if (internal && process.env.ALLOW_INTERNAL_DEMO !== 'true')
      throw new BadRequestException('Không cho phép xuất bản seed nội bộ ở môi trường này.');
    return this.db.$transaction(
      async (tx) => {
        const rows = await tx.revision.findMany({
          where: { id: { in: ids } },
          include: { names: true, media: { include: { asset: true } } },
        });
        if (rows.length !== ids.length || new Set(rows.map((r) => r.itemId)).size !== rows.length)
          throw new BadRequestException('Thiếu hoặc trùng mục học.');
        if (!internal) {
          for (const r of rows) {
            const problem = publicRowProblem(r);
            if (problem) throw new BadRequestException(problem);
          }
          if (
            rows.filter((r) =>
              r.media.some(
                (m) =>
                  m.asset.role === 'identification' &&
                  !m.asset.aiGenerated &&
                  m.asset.status === 'approved' &&
                  !m.asset.revokedAt,
              ),
            ).length < 3
          )
            throw new BadRequestException('Cần ảnh identification đã duyệt của ít nhất 3 mục.');
          const originals = new Set(
            rows
              .flatMap((r) =>
                r.media
                  .filter(
                    (m) =>
                      m.asset.role === 'identification' &&
                      m.asset.status === 'approved' &&
                      !m.asset.aiGenerated &&
                      !m.asset.revokedAt,
                  )
                  .map((m) => (m.asset.metadata as { originalImageId?: string }).originalImageId),
              )
              .filter(Boolean),
          );
          if (originals.size < 3)
            throw new BadRequestException(
              'Cần 3 ảnh gốc khác nhau; các crop cùng ảnh không được tính riêng.',
            );
          for (const kind of kinds)
            if (
              new Set(
                rows.map((r) =>
                  r.names
                    .find((n) => n.kind === kind)
                    ?.label.normalize('NFKC')
                    .trim()
                    .toLocaleLowerCase(),
                ),
              ).size < 3
            )
              throw new BadRequestException('Chưa đủ 3 tên chính không mơ hồ cho mỗi hướng ghép.');
          const hs = await tx.tradeScenario.findMany({
            where: { revisionId: { in: ids }, status: 'approved', reviewedBy: { not: null } },
          });
          if (hs.length < 3) throw new BadRequestException('Cần 3 hồ sơ HS đã duyệt.');
          const references = await tx.tariffReference.findMany();
          for (const scenario of hs)
            validateHs(
              scenario.data as unknown as HsData,
              references.find((t) => t.id === scenario.tariffId) ?? null,
            );
          if (!hs.some((s) => (s.data as unknown as HsData).kind === 'insufficient'))
            throw new BadRequestException('Thiếu case unknown.');
          const codes = hs.filter((s) => (s.data as unknown as HsData).kind === 'code');
          if (
            !codes.some((a) =>
              codes.some((b) => a.revisionId === b.revisionId && a.tariffId !== b.tariffId),
            )
          )
            throw new BadRequestException('Cần cặp cùng mặt hàng khác quy cách và mã.');
        }
        const release = await tx.contentRelease.create({
          data: {
            internal,
            createdBy: actorId,
            items: { create: ids.map((revisionId) => ({ revisionId })) },
          },
        });
        await tx.setting.upsert({
          where: { id: internal ? 'current:internal' : 'current:public' },
          create: { id: internal ? 'current:internal' : 'current:public', value: release.id },
          update: { value: release.id },
        });
        await tx.audit.create({
          data: {
            actorId,
            action: 'release.publish',
            targetId: release.id,
            detail: { internal, revisions: ids },
          },
        });
        return { id: release.id, internal };
      },
      { timeout: 30000, isolationLevel: 'Serializable' },
    );
  }
}
