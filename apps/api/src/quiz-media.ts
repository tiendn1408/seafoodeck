import type { Prisma } from './generated/prisma/client';

const PLAYABLE_NAMES = ['vi', 'en', 'ja', 'scientific'];
/** Revisions of a release that rounds are built from: all four names filled in. */
export const playableWhere = (releaseId: string) =>
  ({
    releases: { some: { releaseId } },
    AND: PLAYABLE_NAMES.map((kind) => ({
      names: { some: { kind, label: { not: '' } } },
    })),
  }) satisfies Prisma.RevisionWhereInput;
/** The same rule on names already loaded. */
export const isPlayable = (names: { kind: string; label: string }[]) =>
  PLAYABLE_NAMES.every((kind) => names.some((n) => n.kind === kind && n.label !== ''));
/** HS cases a learner may play among those revisions: approved ones, or all when internal. */
export const playableCasesWhere = (revisionIds: string[], internal: boolean) =>
  ({
    revisionId: { in: revisionIds },
    ...(!internal ? { status: 'approved' } : {}),
  }) satisfies Prisma.TradeScenarioWhereInput;

export interface ImageAsset {
  role: string;
  aiGenerated?: boolean;
  revokedAt?: Date | null;
  status: string;
}

const assetUsable = (a: ImageAsset, internal: boolean) =>
  !a.revokedAt && (internal || a.status === 'approved');
export function usableAudio(
  a: ImageAsset & { nameKind?: string | null },
  kind: string,
  internal: boolean,
): boolean {
  return a.role === 'pronunciation' && a.nameKind === kind && assetUsable(a, internal);
}

/** Profile photos and AI illustrations cannot be used to score a quiz. */
export function usableImage(asset: ImageAsset, internal: boolean): boolean {
  return asset.role === 'identification' && !asset.aiGenerated && assetUsable(asset, internal);
}

/**
 * Orders the photos or recordings of a species, which the database gives in no set order. Several
 * assets may hold the same file.
 */
export function byFile(a: { hash: string; id: string }, b: { hash: string; id: string }): number {
  if (a.hash !== b.hash) return a.hash < b.hash ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

function originalImageKey(asset: { metadata: unknown; hash: string }): string {
  return (asset.metadata as { originalImageId?: string } | null)?.originalImageId ?? asset.hash;
}

/** Match distinct names to distinct source photos. Stop as soon as a playable round exists. */
export function imageQuizChoices<
  T extends {
    names: { kind: string; label: string }[];
    media: { asset: ImageAsset & { metadata: unknown; hash: string } }[];
  },
>(rows: T[], internal: boolean, limit = 3) {
  type A = T['media'][number]['asset'];
  const candidates = new Map<string, { r: T; asset: A }[]>();
  for (const r of rows) {
    const name = r.names
      .find((n) => n.kind === 'vi')
      ?.label.normalize('NFKC')
      .trim()
      .toLocaleLowerCase();
    const asset: A | undefined = r.media.find((m) => usableImage(m.asset, internal))?.asset;
    if (!name || !asset) continue;
    const choices = candidates.get(name) ?? [];
    choices.push({ r, asset });
    candidates.set(name, choices);
  }
  const matched = new Map<string, { name: string; choice: { r: T; asset: A } }>();
  function assign(name: string, seen: Set<string>): boolean {
    for (const choice of candidates.get(name) ?? []) {
      const photo = originalImageKey(choice.asset);
      if (seen.has(photo)) continue;
      seen.add(photo);
      const occupied = matched.get(photo);
      if (!occupied || assign(occupied.name, seen)) {
        matched.set(photo, { name, choice });
        return true;
      }
    }
    return false;
  }
  for (const name of candidates.keys()) {
    assign(name, new Set());
    if (matched.size >= limit) break;
  }
  return [...matched.values()].map(({ choice }) => choice);
}
