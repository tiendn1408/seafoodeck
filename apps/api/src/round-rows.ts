/** What a start reads of the deck: only the columns and media its mode uses. */
import type { Prisma } from './generated/prisma/client';
import type { Group } from './groups';
import type { Lang } from './quiz';
import type { PlanAsset, PlanRow } from './round-plans';

/** Everything a photo or audio rule reads; `usableImage` and `usableAudio` decide on the rows. */
const ASSET = {
  id: true,
  hash: true,
  role: true,
  nameKind: true,
  status: true,
  revokedAt: true,
  aiGenerated: true,
  metadata: true,
} satisfies Prisma.MediaAssetSelect;

export interface RoundRow extends PlanRow {
  /** Review status, read when unapproved content must be told apart. */
  status: string;
  names: {
    kind: string;
    label: string;
    aliases?: string[];
    source: string;
    pronunciation: string | null;
  }[];
  media: { asset: PlanAsset & { id: string } }[];
}

/** `group` is asked for when the species must be told apart by group. */
export function roundSelect(mode: string, kind: Lang, group?: Group) {
  // Only where names are the options must an alias not be another's name.
  const named = ['quiz', 'image', 'lookalike'].includes(mode);
  const photos = named || mode === 'hsform';
  const media: Prisma.MediaAssetWhereInput | undefined = photos
    ? { role: 'identification' }
    : mode === 'listening'
      ? { role: 'pronunciation', nameKind: kind }
      : ['flashcard', 'full'].includes(mode)
        ? { role: 'pronunciation' }
        : undefined;
  return {
    id: true,
    itemId: true,
    status: mode === 'hsform',
    data: photos || !!group,
    // HS questions name no species.
    names:
      mode !== 'hs' &&
      ({
        select: { kind: true, label: true, aliases: named, source: true, pronunciation: true },
      } as const),
    item: mode === 'lookalike' && ({ select: { externalId: true } } as const),
    media: media ? { where: { asset: media }, select: { asset: { select: ASSET } } } : false,
  } satisfies Prisma.RevisionSelect;
}

/** Rows as `roundSelect` loads them; what it left out reads as empty. */
export const roundRows = (rows: unknown[]): RoundRow[] =>
  (rows as (Partial<RoundRow> & { item?: { externalId: string } })[]).map((r) => ({
    id: r.id!,
    itemId: r.itemId!,
    status: r.status ?? '',
    externalId: r.item?.externalId ?? '',
    data: r.data ?? {},
    names: r.names ?? [],
    media: r.media ?? [],
  }));
