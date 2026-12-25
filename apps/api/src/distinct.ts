/** How two names are compared: width, case and outer spaces do not matter. */
export const nameKey = (name: string) => name.normalize('NFKC').trim().toLocaleLowerCase();

/** Keeps rows whose labels are filled in and not used by an earlier row in the same position. */
export function distinctNames<T>(rows: T[], labels: (row: T) => string[], max = Infinity): T[] {
  const seen: Set<string>[] = [];
  const kept: T[] = [];
  for (const row of rows) {
    if (kept.length >= max) break;
    const keys = labels(row).map(nameKey);
    if (keys.some((key, i) => !key || seen[i]?.has(key))) continue;
    keys.forEach((key, i) => (seen[i] ??= new Set()).add(key));
    kept.push(row);
  }
  return kept;
}
