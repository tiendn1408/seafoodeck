/**
 * What a learner is asked about: an item, one of its recordings, or one of its HS codes. The id of
 * an HS case is a target too, without an item.
 */
export const itemOf = (targetId: string) => targetId.replace(/\/(listening|hs)\/.*$/, '');

export const codeTarget = (itemId: string, hs6: string) => `${itemId}/hs/${hs6}`;

/** The item and code of a code target; null for any other target, an HS case included. */
export function codeOf(targetId: string): { itemId: string; hs6: string } | null {
  const [, itemId, hs6] = /^([^/]+)\/hs\/(\d{4}\.\d{2})$/.exec(targetId) ?? [];
  return itemId ? { itemId, hs6 } : null;
}
