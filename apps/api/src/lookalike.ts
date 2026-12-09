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

/**
 * Siblings of `target` in `pool`: the curated list first (symmetric); when it resolves to
 * fewer than 2 siblings, topped up with same-family mates (same genus for a blank family).
 * Never random species; Vietnamese names are distinct.
 */
export function lookalikeSiblings<T extends LookalikeRow>(target: T, pool: readonly T[]): T[] {
  const others = pool.filter((r) => r.id !== target.id && r.itemId !== target.itemId);
  const seen = new Set([viName(target)]);
  const out: T[] = [];
  const add = (rows: T[]) => {
    for (const r of rows) {
      const n = viName(r);
      if (seen.has(n)) continue;
      seen.add(n);
      out.push(r);
    }
  };
  const mine = curated(target);
  add(others.filter((r) => mine.has(r.externalId) || curated(r).has(target.externalId)));
  if (out.length < 2) {
    const fam = family(target);
    if (fam !== '') {
      add(others.filter((r) => family(r) === fam));
    } else {
      const g = genus(target);
      if (g !== '') add(others.filter((r) => family(r) === '' && genus(r) === g));
    }
  }
  return out;
}

export function hasLookalikes<T extends LookalikeRow>(target: T, pool: readonly T[]): boolean {
  return lookalikeSiblings(target, pool).length >= 2;
}

/**
 * Lookalike targets: rows with a usable identification photo and at least two named
 * family-mates in `pool` (mates need no photo). Shared by session start and the overview.
 */
export function lookalikeChoices<
  T extends LookalikeRow & {
    media: { asset: ImageAsset & { metadata: unknown; hash: string } }[];
  },
>(candidates: T[], pool: readonly T[], internal: boolean) {
  return imageQuizChoices(
    candidates.filter(
      (r) => r.media.some((m) => usableImage(m.asset, internal)) && hasLookalikes(r, pool),
    ),
    internal,
  );
}
