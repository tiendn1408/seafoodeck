import { imageQuizChoices, usableImage, type ImageAsset } from './quiz-media';

export interface LookalikeRow {
  id: string;
  itemId: string;
  externalId: string;
  data: unknown;
  names: { kind: string; label: string }[];
}

const norm = (s: string) => s.normalize('NFKC').trim().toLocaleLowerCase();

function field(data: unknown, key: string): unknown {
  return typeof data === 'object' && data !== null
    ? (data as Record<string, unknown>)[key]
    : undefined;
}

function family(row: LookalikeRow): string {
  const v = field(row.data, 'family');
  return typeof v === 'string' ? norm(v) : '';
}

function curated(row: LookalikeRow): Set<string> {
  const v = field(row.data, 'confusableWith');
  const out = new Set<string>();
  if (Array.isArray(v)) {
    for (const x of v) if (typeof x === 'string' && x.trim() !== '') out.add(x.trim());
  }
  return out;
}

function genus(row: LookalikeRow): string {
  const sci = row.names.find((n) => n.kind === 'scientific')?.label ?? '';
  return norm(sci).split(/\s+/)[0] ?? '';
}

function viName(row: LookalikeRow): string {
  return norm(row.names.find((n) => n.kind === 'vi')?.label ?? '');
}

export interface LookalikeIndex<T extends LookalikeRow> {
  pool: readonly T[];
  viNames: string[];
  byFamily: Map<string, number[]>;
  /** Blank-family rows only, by genus. */
  byBlankGenus: Map<string, number[]>;
  byExternalId: Map<string, number[]>;
  /** externalId -> pool indices whose curated list names it. */
  citedBy: Map<string, number[]>;
}

function push(map: Map<string, number[]>, key: string, i: number) {
  const list = map.get(key);
  if (list) list.push(i);
  else map.set(key, [i]);
}

/** One pass over `pool`; reuse it for many targets. */
export function buildLookalikeIndex<T extends LookalikeRow>(pool: readonly T[]): LookalikeIndex<T> {
  const idx: LookalikeIndex<T> = {
    pool,
    viNames: [],
    byFamily: new Map(),
    byBlankGenus: new Map(),
    byExternalId: new Map(),
    citedBy: new Map(),
  };
  pool.forEach((r, i) => {
    idx.viNames.push(viName(r));
    push(idx.byExternalId, r.externalId, i);
    const fam = family(r);
    if (fam !== '') push(idx.byFamily, fam, i);
    else {
      const g = genus(r);
      if (g !== '') push(idx.byBlankGenus, g, i);
    }
    for (const x of curated(r)) push(idx.citedBy, x, i);
  });
  return idx;
}

/**
 * Siblings of `target` in `pool`: the curated list first (symmetric); when it resolves to
 * fewer than 3 siblings, topped up with same-family mates (same genus for a blank family).
 * Never random species; Vietnamese names are distinct.
 */
export function lookalikeSiblingGroups<T extends LookalikeRow>(
  target: T,
  pool: readonly T[],
  given?: LookalikeIndex<T>,
  /** Stop once this many are found; a family may be the whole deck. */
  enough = Infinity,
): { curated: T[]; mates: T[] } {
  const index = given && given.pool === pool ? given : buildLookalikeIndex(pool);
  const seen = new Set([viName(target)]);
  const curatedOut: T[] = [];
  const mates: T[] = [];
  const add = (indices: Iterable<number>, out: T[]) => {
    for (const i of indices) {
      if (curatedOut.length + mates.length >= enough) return;
      const r = pool[i];
      if (r.id === target.id || r.itemId === target.itemId) continue;
      const n = index.viNames[i];
      // A blank name cannot be an option.
      if (!n || seen.has(n)) continue;
      seen.add(n);
      out.push(r);
    }
  };
  const hit = new Set<number>();
  for (const x of curated(target)) for (const i of index.byExternalId.get(x) ?? []) hit.add(i);
  for (const i of index.citedBy.get(target.externalId) ?? []) hit.add(i);
  add(
    [...hit].sort((p, q) => p - q),
    curatedOut,
  );
  if (curatedOut.length < 3) {
    const fam = family(target);
    if (fam !== '') {
      add(index.byFamily.get(fam) ?? [], mates);
    } else {
      const g = genus(target);
      if (g !== '') add(index.byBlankGenus.get(g) ?? [], mates);
    }
  }
  return { curated: curatedOut, mates };
}

/** Curated siblings first, then the topped-up mates. */
export function lookalikeSiblings<T extends LookalikeRow>(
  target: T,
  pool: readonly T[],
  given?: LookalikeIndex<T>,
): T[] {
  const { curated: c, mates } = lookalikeSiblingGroups(target, pool, given);
  return [...c, ...mates];
}

export function hasLookalikes<T extends LookalikeRow>(
  target: T,
  pool: readonly T[],
  index?: LookalikeIndex<T>,
): boolean {
  const { curated: c, mates } = lookalikeSiblingGroups(target, pool, index, 2);
  return c.length + mates.length >= 2;
}

/**
 * Lookalike targets: rows with a usable identification photo and at least two named
 * family-mates in `pool` (mates need no photo). Shared by session start and the overview.
 */
export function lookalikeChoices<
  T extends LookalikeRow & {
    media: { asset: ImageAsset & { metadata: unknown; hash: string } }[];
  },
>(candidates: T[], pool: readonly T[], internal: boolean, given?: LookalikeIndex<T>, limit = 3) {
  const index = given && given.pool === pool ? given : buildLookalikeIndex(pool);
  return imageQuizChoices(
    candidates.filter(
      (r) => r.media.some((m) => usableImage(m.asset, internal)) && hasLookalikes(r, pool, index),
    ),
    internal,
    limit,
  );
}
