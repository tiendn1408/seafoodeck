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

/** Siblings of `target` in `pool`: curated list (symmetric), else same family, else same genus. */
export function lookalikeSiblings<T extends LookalikeRow>(target: T, pool: readonly T[]): T[] {
  const others = pool.filter((r) => r.id !== target.id && r.itemId !== target.itemId);
  const mine = curated(target);
  let found = others.filter((r) => mine.has(r.externalId) || curated(r).has(target.externalId));
  if (found.length === 0) {
    const fam = family(target);
    if (fam !== '') {
      found = others.filter((r) => family(r) === fam);
    } else {
      const g = genus(target);
      if (g !== '') found = others.filter((r) => family(r) === '' && genus(r) === g);
    }
  }
  const seen = new Set([viName(target)]);
  return found.filter((r) => {
    const n = viName(r);
    if (seen.has(n)) return false;
    seen.add(n);
    return true;
  });
}

export function hasLookalikes<T extends LookalikeRow>(target: T, pool: readonly T[]): boolean {
  return lookalikeSiblings(target, pool).length >= 2;
}
