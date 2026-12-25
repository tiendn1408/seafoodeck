/**
 * Pure rules of an HS code round: which species and product form is asked, and among which codes.
 * A start plans in random order; the overview counts the same plan in a fixed order.
 */
import { nameKey } from './distinct';
import { groupOf, type Group } from './groups';
import { byId, type Order } from './quiz';
import { openSize, OPTION_COUNT, OPTION_MIN, QUICK_ROUND_MAX } from './rounds';
import { shuffled } from './shuffle';
import { codeTarget } from './targets';
import { hsFormsOf } from './trade';

/**
 * The least a loaded revision must carry. Rows and arrays of rows are read once and must not be
 * changed after.
 */
export interface CodeRow {
  id: string;
  itemId: string;
  data: unknown;
  names: { kind: string; label: string }[];
}
export interface CodePick<R> {
  target: R;
  form: string;
  hs6: string;
  /** Includes hs6; shuffled in random order. */
  options: {
    hs6: string;
    /** One row of the pool that has this code. */
    row: R;
    form: string;
  }[];
  /** Other forms of the same species with another code. */
  others: { form: string; hs6: string; row: R }[];
}
export interface CodeInput<R> {
  candidates: R[];
  /** Where wrong codes come from, and what tells that a form is in doubt. */
  pool: R[];
  max: number;
  order: Order;
  /** Review: only this target. */
  only?: { itemId: string; hs6: string };
  /** Of several rows that give one form the same code, which to ask (not in a review) and name. */
  prefer?: (row: R) => boolean;
}

/** One product form of one row, with its code. */
interface Use<R> {
  row: R;
  species: string;
  group: Group | null;
  form: string;
  formKey: string;
  hs6: string;
}
interface Pool<R> {
  /** In id order, without the forms in doubt. */
  uses: Use<R>[];
  codes: Set<string>;
  /** By species: the codes of its forms in doubt, which may be right and so are never wrong. */
  doubts: Map<string, Set<string>>;
}

/** Items of one scientific name are one species; an item without one is its own. */
export function speciesOf(row: CodeRow): string {
  const name = nameKey(row.names.find((n) => n.kind === 'scientific')?.label ?? '');
  return name ? `name ${name}` : `item ${row.itemId}`;
}

function grouped<T>(list: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of list) {
    const group = groups.get(key(item));
    if (group) group.push(item);
    else groups.set(key(item), [item]);
  }
  return groups;
}

function readPool<R extends CodeRow>(rows: readonly R[]): Pool<R> {
  const all = byId([...rows]).flatMap((row) => {
    const species = speciesOf(row);
    const group = groupOf(row.data);
    return hsFormsOf(row.data).map(({ form, hs6 }): Use<R> => {
      return { row, species, group, form, formKey: nameKey(form), hs6 };
    });
  });
  const uses = new Set(all);
  const doubts = new Map<string, Set<string>>();
  for (const same of grouped(all, (u) => JSON.stringify([u.species, u.formKey])).values()) {
    if (same.every((u) => u.hs6 === same[0].hs6)) continue;
    const { species } = same[0];
    const codes = doubts.get(species) ?? new Set();
    doubts.set(species, codes);
    for (const use of same) {
      codes.add(use.hs6);
      uses.delete(use);
    }
  }
  return { uses: [...uses], codes: new Set([...uses].map((u) => u.hs6)), doubts };
}
/** One request plans the deck and its groups over the same array of rows. */
const poolCache = new WeakMap<readonly CodeRow[], unknown>();
function poolOf<R extends CodeRow>(rows: readonly R[]): Pool<R> {
  const known = poolCache.get(rows) as Pool<R> | undefined;
  if (known) return known;
  const made = readPool(rows);
  poolCache.set(rows, made);
  return made;
}

/** Whether enough codes can stand beside this one. */
function askable<R>({ codes, doubts }: Pool<R>, { species, hs6 }: Use<R>): boolean {
  const barred = new Set([hs6, ...(doubts.get(species) ?? [])]);
  const wrong = codes.size - [...barred].filter((code) => codes.has(code)).length;
  return wrong + 1 >= OPTION_MIN;
}

/** The asked code first, then wrong ones: the closer to the question, the earlier. */
function optionsOf<R>(
  { uses, doubts }: Pool<R>,
  asked: Use<R>,
  order: Order,
  prefer: (row: R) => boolean,
): Use<R>[] {
  const tiers: Use<R>[][] = [[], [], [], []];
  for (const use of uses) {
    const sameForm = use.formKey === asked.formKey;
    const sameGroup = !!asked.group && use.group === asked.group;
    tiers[use.species === asked.species ? 0 : !sameForm ? 3 : sameGroup ? 1 : 2].push(use);
  }
  const taken = new Set([asked.hs6, ...(doubts.get(asked.species) ?? [])]);
  const options = [asked];
  for (const tier of tiers) {
    if (options.length === OPTION_COUNT) break;
    for (const use of order === 'random' ? shuffled(tier) : tier) {
      if (options.length === OPTION_COUNT) break;
      if (taken.has(use.hs6)) continue;
      taken.add(use.hs6);
      const twin = (u: Use<R>) => u.hs6 === use.hs6 && u.formKey === use.formKey && prefer(u.row);
      options.push(prefer(use.row) ? use : (tier.find(twin) ?? use));
    }
  }
  return options;
}

/** Other forms of the species with another code, each form once. */
function othersOf<R>(
  { uses }: Pool<R>,
  asked: Use<R>,
  prefer: (row: R) => boolean,
): CodePick<R>['others'] {
  const others = new Map<string, CodePick<R>['others'][number]>();
  for (const { species, formKey, form, hs6, row } of uses) {
    if (species !== asked.species || hs6 === asked.hs6) continue;
    const known = others.get(formKey);
    if (!known || !prefer(known.row) || prefer(row)) others.set(formKey, { form, hs6, row });
  }
  return [...others.values()];
}

/**
 * Plans up to `max` questions: one code of every species, then a second one. How many there are
 * does not depend on the order, so what the overview counts can be opened. The result may be
 * shorter than ROUND_MIN; the caller refuses such a round.
 */
export function planCodes<R extends CodeRow>({
  candidates,
  pool: rows,
  max,
  order,
  only,
  prefer = () => false,
}: CodeInput<R>): CodePick<R>[] {
  const pool = poolOf(rows);
  const arranged = <T>(list: T[]) => (order === 'random' ? shuffled(list) : list);
  const asking = new Set(candidates.map((r) => r.id));
  const uses = pool.uses.filter(
    (u) =>
      asking.has(u.row.id) &&
      (!only || (u.row.itemId === only.itemId && u.hs6 === only.hs6)) &&
      askable(pool, u),
  );
  /** One use, of any form; of the rows that share the form, a preferred one. */
  const pickUse = (same: Use<R>[]) => {
    const use = arranged(same)[0];
    if (only || prefer(use.row)) return use;
    return same.find((u) => u.formKey === use.formKey && prefer(u.row)) ?? use;
  };
  /** By species, one use of each code. At most two of them are asked. */
  const species = arranged([...grouped(uses, (u) => u.species).values()]).map((own) =>
    arranged([...grouped(own, (u) => u.hs6).values()]).map(pickUse),
  );
  // Species with a second question open both passes, so that the two are a whole pass apart.
  const twice = species
    .filter((codes) => codes.length > 1)
    .slice(0, Math.max(0, max - species.length));
  const once = species.filter((codes) => !twice.includes(codes));
  const round = [
    ...[...twice, ...once].map(([first]) => first),
    ...twice.map(([, second]) => second),
  ];
  return round.slice(0, Math.max(0, max)).map((asked) => ({
    target: asked.row,
    form: asked.form,
    hs6: asked.hs6,
    options: arranged(optionsOf(pool, asked, order, prefer)).map(({ hs6, row, form }) => ({
      hs6,
      row,
      form,
    })),
    others: othersOf(pool, asked, prefer),
  }));
}

/** Size of the round the fixed order gives; 0 when it is too short to open. */
export const codeCount = <R extends CodeRow>(candidates: R[], pool: R[]): number =>
  openSize(planCodes({ candidates, pool, max: QUICK_ROUND_MAX, order: 'fixed' }));

/** Every target a round over these rows may ask, as target ids. */
export function codeTargets(rows: CodeRow[]): string[] {
  const pool = poolOf(rows);
  return [
    ...new Set(
      pool.uses.filter((u) => askable(pool, u)).map((u) => codeTarget(u.row.itemId, u.hs6)),
    ),
  ];
}
