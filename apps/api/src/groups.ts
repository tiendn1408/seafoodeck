/** Named species groups, as the content schema stores them in `data.taxonomicGroup`. */
export const GROUPS = ['fish', 'crustacean', 'mollusc', 'other'] as const;
export type Group = (typeof GROUPS)[number];

/** The group recorded in a revision's data, or null when missing or unknown. */
export function groupOf(data: unknown): Group | null {
  const value = (data as { taxonomicGroup?: unknown } | null | undefined)?.taxonomicGroup;
  return GROUPS.find((g) => g === value) ?? null;
}

export function inGroup<T extends { data: unknown }>(rows: T[], group?: Group): T[] {
  return group ? rows.filter((r) => groupOf(r.data) === group) : rows;
}
