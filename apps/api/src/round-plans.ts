/**
 * Pure plans of the practice rounds: which species are asked, and among which others. A start plans
 * in random order; the overview counts the same plan in a fixed order. A random plan of a round
 * whose size depends on the order is never shorter than the fixed one, so what was counted opens.
 */
import { BadRequestException } from '@nestjs/common';
import { addBit, dropAll, dropBit, firstOutside, NameRows, noBits } from './bits';
import { distinctNames, nameKey } from './distinct';
import { validateSteps } from './hs';
import { hasLookalikes, lookalikeSiblingGroups, type LookalikeIndex } from './lookalike';
import { LEGS } from './match-board';
import { byId, type Lang, type Order, type QuizAsset, type QuizRow } from './quiz';
import { imageQuizChoices, usableAudio, usableImage } from './quiz-media';
import { OPTION_COUNT, ROUND_MIN } from './rounds';
import { shuffled } from './shuffle';

export type PlanAsset = QuizAsset & { nameKind?: string | null };
/** The least a loaded revision must carry; every row has its four names. */
export interface PlanRow extends QuizRow {
  externalId: string;
  media: { asset: PlanAsset }[];
}
type AssetOf<R extends PlanRow> = R['media'][number]['asset'];
interface Input<R> {
  /** Species that may be asked: the whole deck, or one group of it. */
  candidates: R[];
  max: number;
  order: Order;
  /** A species the round must start with. */
  first?: R;
}

/** Size of a round as a start sees it: a shorter one than ROUND_MIN does not open. */
export const openSize = (round: unknown[]) => (round.length < ROUND_MIN ? 0 : round.length);

export const labelOf = (r: { names: { kind: string; label: string }[] }, kind: string) =>
  r.names.find((n) => n.kind === kind)!.label;

const arranged = <R extends { id: string }>(rows: R[], order: Order) =>
  order === 'random' ? shuffled(rows) : byId(rows);

/** Those of `candidates` first, then the rest of `pool`; never `except`. */
function around<R extends { id: string }>(
  candidates: R[],
  pool: R[],
  order: Order,
  except: Set<string>,
): R[] {
  const own = new Set(candidates.map((r) => r.id));
  return [
    ...arranged(
      candidates.filter((r) => !except.has(r.id)),
      order,
    ),
    ...arranged(
      pool.filter((r) => !own.has(r.id) && !except.has(r.id)),
      order,
    ),
  ];
}

/** Any three rows with different labels (`first` among them when given), if there are any. */
function threeOf<R>(rows: R[], labels: (r: R) => string[], first?: R): R[] | undefined {
  const known = new Set<string>();
  // Rows with the same labels are interchangeable.
  const list = rows.flatMap((r) => {
    const keys = labels(r).map(nameKey);
    const id = JSON.stringify(keys);
    if (keys.some((k) => !k) || known.has(id)) return [];
    known.add(id);
    return [{ r, keys }];
  });
  if (list.length < 3 || (first && list[0].r !== first)) return undefined;
  const named = list[0].keys.map((_, place) => {
    const at = new NameRows(list.length);
    list.forEach(({ keys }, i) => at.add(keys[place], i));
    return at;
  });
  if (named.some((at) => at.names < 3)) return undefined;
  /** Rows sharing a label with row `i`, itself included. */
  const near = list.map(({ keys }) => {
    const out = noBits(list.length);
    keys.forEach((key, place) => named[place].collect(key, out));
    return out;
  });
  const nobody = noBits(list.length);
  const left = noBits(list.length);
  list.forEach((_, i) => addBit(left, i));
  for (let i = 0; i < (first ? 1 : list.length); i++) {
    dropBit(left, i);
    const apart = left.slice();
    dropAll(apart, near[i]);
    for (let j = firstOutside(apart, nobody); j >= 0; j = firstOutside(apart, nobody)) {
      const k = firstOutside(apart, near[j]);
      if (k >= 0) return [list[i].r, list[j].r, list[k].r];
      dropBit(apart, j);
    }
  }
  return undefined;
}

/**
 * Up to `max` rows with different labels. Taking them one by one can end early when one clashes
 * with many, so a short random round gives way to the fixed one, and a fixed one below ROUND_MIN
 * to an exact search.
 */
function distinctRound<R extends { id: string }>(
  rows: R[],
  labels: (r: R) => string[],
  { max, order, first }: { max: number; order: Order; first?: R },
): R[] {
  const head = first ? [first] : [];
  const rest = rows.filter((r) => r.id !== first?.id);
  const take = (by: Order) => distinctNames([...head, ...arranged(rest, by)], labels, max);
  const round = take(order);
  if (round.length >= Math.min(max, rows.length)) return round;
  let fixed = order === 'fixed' ? round : take('fixed');
  if (fixed.length < ROUND_MIN) fixed = threeOf([...head, ...byId(rest)], labels, first) ?? fixed;
  if (order === 'fixed') return fixed;
  if (round.length >= fixed.length) return round;
  return [...fixed.filter((r) => r === first), ...shuffled(fixed.filter((r) => r !== first))];
}

/**
 * Species of a matching round, no two sharing a name in Vietnamese or in one of `kinds`, and up to
 * one spare per leg whose names may be offered as well.
 */
export function planMatch<R extends PlanRow>({
  candidates,
  pool,
  kinds,
  ...how
}: Input<R> & { pool: R[]; kinds: readonly Lang[] }): { species: R[]; spare: R[] } {
  const labels = (r: R) => ['vi', ...kinds].map((k) => labelOf(r, k));
  const species = distinctRound(candidates, labels, how);
  const others = around(candidates, pool, how.order, new Set(species.map((r) => r.id)));
  const spare = distinctNames([...species, ...others], labels, species.length + LEGS.length);
  return { species, spare: spare.slice(species.length) };
}

/**
 * Species of a listening round with their recordings, or without any (the device reads the names)
 * when fewer than ROUND_MIN can be told apart by recording.
 */
export function planListening<R extends PlanRow>({
  candidates,
  kind,
  internal,
  max,
  order,
  first,
}: Input<R> & { kind: Lang; internal: boolean }): {
  voice: 'recording' | 'device';
  round: { row: R; asset?: AssetOf<R> }[];
} {
  const recorded = candidates.flatMap((row) => {
    const assets: AssetOf<R>[] = row.media
      .map((m) => m.asset)
      .filter((a) => usableAudio(a, kind, internal));
    // The database gives the recordings of a species in no set order.
    const asset = assets.sort((a, b) => (a.hash < b.hash ? -1 : 1))[0];
    return asset ? [{ id: row.id, row, asset }] : [];
  });
  const round = distinctRound(recorded, ({ row, asset }) => [labelOf(row, kind), asset.hash], {
    max,
    order,
    first: recorded.find((r) => r.id === first?.id),
  });
  if (round.length >= ROUND_MIN) return { voice: 'recording', round };
  const named = distinctRound(candidates, (r) => [labelOf(r, kind)], { max, order, first });
  return { voice: 'device', round: named.map((row) => ({ row })) };
}

/**
 * Photo questions with Vietnamese options, `options` including the target. With `lookalike` only
 * species with two named relatives in its deck are asked, and only relatives are wrong options.
 * The number of questions does not depend on the order.
 */
export function planImages<R extends PlanRow>({
  candidates,
  pool,
  internal,
  max,
  order,
  first,
  lookalike,
}: Input<R> & { pool: R[]; internal: boolean; lookalike?: LookalikeIndex<R> }): {
  target: R;
  asset: AssetOf<R>;
  options: R[];
}[] {
  const rows = [
    ...(first ? [first] : []),
    ...arranged(
      candidates.filter((r) => r.id !== first?.id),
      order,
    ),
  ];
  const shown = rows.flatMap((row) => {
    const media: { asset: AssetOf<R> }[] = row.media.filter((m) => usableImage(m.asset, internal));
    if (!media.length || (lookalike && !hasLookalikes(row, lookalike.pool, lookalike))) return [];
    // The database gives the photos of a species in no set order.
    media.sort((a, b) => (a.asset.hash < b.asset.hash ? -1 : 1));
    return [{ row, names: row.names, media }];
  });
  return imageQuizChoices(shown, internal, max).map(({ r: { row: target }, asset }) => {
    let wrong: R[];
    if (lookalike) {
      // Curated relatives first, then the other family-mates.
      const { curated, mates } = lookalikeSiblingGroups(target, lookalike.pool, lookalike);
      wrong = [...arranged(curated, order), ...arranged(mates, order)];
    } else wrong = around(candidates, pool, order, new Set([target.id]));
    const options = distinctNames([target, ...wrong], (r) => [labelOf(r, 'vi')], OPTION_COUNT);
    return { target, asset, options: order === 'random' ? shuffled(options) : options };
  });
}

/**
 * Cards of a flashcard round. Each pass asks every species once, each in another language, so that
 * a card does not give away the next one.
 */
export function planFlashcards<R>(species: R[]): { species: R; kind: Lang }[] {
  return LEGS.flatMap((_, pass) =>
    species.map((r, i) => ({ species: r, kind: LEGS[(i + pass) % LEGS.length] })),
  );
}

export interface HsCase {
  id: string;
  revisionId: string;
  tariffId: string | null;
  data: unknown;
}
/** The three cases of a round, from cases in id order; fewer when the deck has fewer. */
export function selectHsCases<T extends HsCase>(rows: T[], focusId?: string): T[] {
  if (focusId) {
    const focus = rows.find((row) => row.id === focusId);
    if (!focus) throw new BadRequestException('Hồ sơ HS không còn trong bộ hiện hành.');
    return [focus, ...rows.filter((row) => row.id !== focusId)].slice(0, 3);
  }
  const kind = (row: T) => (row.data as { kind?: string })?.kind;
  const missing = rows.find((row) => kind(row) === 'insufficient');
  const codes = rows.filter((row) => kind(row) === 'code' && row.tariffId);
  for (const first of codes) {
    const second = codes.find(
      (row) =>
        row.id !== first.id &&
        row.revisionId === first.revisionId &&
        row.tariffId !== first.tariffId,
    );
    if (second && missing) return [first, second, missing];
  }
  return rows.slice(0, 3);
}
/** Cases the round over `rows` (in id order) holds; 0 when a start would refuse it. */
export function hsCount(rows: HsCase[]): number {
  const cases = selectHsCases(rows);
  try {
    for (const { data } of cases) {
      const { guideSteps, kind } = data as { guideSteps?: unknown; kind?: string };
      if (guideSteps !== undefined) validateSteps(guideSteps, String(kind));
    }
  } catch {
    return 0;
  }
  return openSize(cases);
}
