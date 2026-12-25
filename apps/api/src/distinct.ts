/** Keeps rows whose labels are filled in and not used by an earlier row in the same position. */
export function distinctNames<T>(rows: T[], labels: (row: T) => string[]) {
  const seen: Set<string>[] = [];
  return rows.filter((row) => {
    const keys = labels(row).map((label) => label.normalize('NFKC').trim().toLocaleLowerCase());
    if (keys.some((key, i) => !key || seen[i]?.has(key))) return false;
    keys.forEach((key, i) => (seen[i] ??= new Set()).add(key));
    return true;
  });
}
