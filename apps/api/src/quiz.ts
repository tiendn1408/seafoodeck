/**
 * Pure rules of a mixed quiz round: which species is asked, how, and among which options. A start
 * plans in random order; the overview counts the same plan in a fixed order.
 */
import { nameKey } from './distinct';
import { groupOf, type Group } from './groups';
import { imageQuizChoices, usableImage, type ImageAsset } from './quiz-media';
import { OPTION_COUNT, QUICK_ROUND_MAX, ROUND_MIN } from './rounds';
import { shuffled } from './shuffle';

export type Ask = 'mix' | 'photo' | 'name';
export type Lang = 'en' | 'ja' | 'scientific';
export type QuizForm =
  { ask: 'photo'; answer: 'vi' | Lang } | { ask: 'name'; from: Lang; answer: 'vi' };
type NameKind = 'vi' | Lang;
export type Order = 'random' | 'fixed';

export type QuizAsset = ImageAsset & { metadata: unknown; hash: string };
/** The least a loaded revision must carry. Rows are read once and must not be changed after. */
export interface QuizRow {
  id: string;
  itemId: string;
  data: unknown;
  names: { kind: string; label: string; aliases?: string[] }[];
  media: { asset: QuizAsset }[];
}
export interface QuizPick<R, A> {
  target: R;
  /** The photo to show; only on photo questions. */
  asset?: A;
  form: QuizForm;
  /** Includes the target; shuffled in random order. */
  options: R[];
}
export interface QuizInput<R> {
  candidates: R[];
  /** Where wrong options come from. */
  pool: R[];
  ask: Ask;
  internal: boolean;
  max: number;
  order: Order;
}

const LANGS: readonly Lang[] = ['en', 'ja', 'scientific'];
/** Fewer options than this make no question. */
const OPTION_MIN = 3;
const PHOTO_FORMS: readonly QuizForm[] = (['vi', ...LANGS] as const).map((answer) => ({
  ask: 'photo',
  answer,
}));
const NAME_FORMS: readonly QuizForm[] = LANGS.map((from) => ({ ask: 'name', from, answer: 'vi' }));

interface RowKeys {
  label: Record<NameKind, string>;
  /** Label and aliases, without blanks. */
  all: Record<NameKind, string[]>;
}
/** Normalised names by row: every scope and style of one request compares the same rows. */
const keyCache = new WeakMap<QuizRow, RowKeys>();

function keysOf(row: QuizRow): RowKeys {
  const known = keyCache.get(row);
  if (known) return known;
  const data = (row.data ?? {}) as { enAliases?: unknown; jaTrade?: unknown; jaKanji?: unknown };
  const stored: Record<NameKind, unknown[]> = {
    vi: [],
    en: Array.isArray(data.enAliases) ? data.enAliases : [],
    ja: [data.jaTrade, data.jaKanji],
    scientific: [],
  };
  const keys = { label: {}, all: {} } as RowKeys;
  for (const kind of ['vi', ...LANGS] as const) {
    const entry = row.names.find((n) => n.kind === kind);
    keys.label[kind] = nameKey(entry?.label ?? '');
    const others = [...(entry?.aliases ?? []), ...stored[kind]]
      .filter((v) => typeof v === 'string')
      .map(nameKey);
    keys.all[kind] = [...new Set([keys.label[kind], ...others])].filter(Boolean);
  }
  keyCache.set(row, keys);
  return keys;
}

/**
 * Whether two species share a label or an alias in the given languages. The languages are compared
 * as one set, because imports keep foreign trade names among the Vietnamese aliases.
 */
export function clash(target: QuizRow, other: QuizRow, kinds: NameKind[]): boolean {
  const a = keysOf(target).all;
  const b = keysOf(other).all;
  return kinds.some((k) => a[k].some((key) => kinds.some((l) => b[l].includes(key))));
}

/** One species may be stored under several trade names; two of them must not meet in a question. */
const sameSpecies = (a: QuizRow, b: QuizRow) => clash(a, b, ['scientific']);

/** A photo shows the species itself, so its Vietnamese names count as asked. */
function askedKinds(form: QuizForm): NameKind[] {
  if (form.ask === 'name') return [form.from, 'vi'];
  return form.answer === 'vi' ? ['vi'] : ['vi', form.answer];
}

/**
 * The target and its wrong options, at most `size`, taken in the order of `others`. Undefined only
 * when no OPTION_MIN species go together, so whether a form works does not depend on the order.
 */
function optionsFor<R extends QuizRow>(
  target: R,
  form: QuizForm,
  others: readonly R[],
  size: number,
): R[] | undefined {
  const own = keysOf(target).label;
  if (!own[form.answer]) return undefined;
  if (form.ask === 'name' && (!own[form.from] || own[form.from] === own.vi)) return undefined;
  const asked = askedKinds(form);
  const answer: NameKind[] = [form.answer];
  const fits = (r: R) =>
    r.id !== target.id &&
    r.itemId !== target.itemId &&
    keysOf(r).label[form.answer] !== '' &&
    !sameSpecies(target, r) &&
    !clash(target, r, asked);
  const together = (a: R, b: R) => !sameSpecies(a, b) && !clash(a, b, answer);
  const wrong: R[] = [];
  for (const r of others) {
    if (wrong.length === size - 1) break;
    if (fits(r) && wrong.every((w) => together(w, r))) wrong.push(r);
  }
  if (wrong.length + 1 >= OPTION_MIN) return [target, ...wrong];
  // The first one taken clashes with all the others: look for any two that go together. Species
  // with the same names are interchangeable, so one of each is enough.
  const distinct = new Map<string, R>();
  for (const r of others) {
    if (!fits(r)) continue;
    const { all } = keysOf(r);
    const names = JSON.stringify([[...all[form.answer]].sort(), [...all.scientific].sort()]);
    if (!distinct.has(names)) distinct.set(names, r);
  }
  const rest = [...distinct.values()];
  for (let i = 0; i < rest.length; i++)
    for (let j = i + 1; j < rest.length; j++)
      if (together(rest[i], rest[j])) return [target, rest[i], rest[j]];
  return undefined;
}

export const byId = <R extends { id: string }>(rows: R[]) =>
  [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

/** The first `size` rows that pass, without testing the others. */
function firstOf<R>(rows: R[], size: number, test: (row: R) => boolean): R[] {
  const found: R[] = [];
  for (const row of rows) {
    if (found.length >= size) break;
    if (test(row)) found.push(row);
  }
  return found;
}

function planInOrder<R extends QuizRow>(
  input: QuizInput<R>,
): QuizPick<R, R['media'][number]['asset']>[] {
  type A = R['media'][number]['asset'];
  const { ask, internal, max, order } = input;
  if (max < 1) return [];
  const pool = byId(input.pool);
  const groups = new Map<Group | null, { mates: R[]; rest: R[] }>();
  /** Species of the target's group, then the others; one list for a target without a group. */
  const around = (target: R) => {
    const group = groupOf(target.data);
    let split = groups.get(group);
    if (!split) {
      split = { mates: [], rest: [] };
      for (const r of pool) (group && groupOf(r.data) === group ? split.mates : split.rest).push(r);
      groups.set(group, split);
    }
    return split;
  };
  const ordered = new Map<Group | null, R[]>();
  const fixedOthers = (target: R) => {
    const group = groupOf(target.data);
    let list = ordered.get(group);
    if (!list) {
      const { mates, rest } = around(target);
      ordered.set(group, (list = [...mates, ...rest]));
    }
    return list;
  };
  const can = (r: R, form: QuizForm) => !!optionsFor(r, form, fixedOthers(r), OPTION_MIN);
  const canPhoto = (r: R) => PHOTO_FORMS.some((f) => can(r, f));
  const canName = (r: R) => NAME_FORMS.some((f) => can(r, f));

  const candidates = order === 'random' ? shuffled(input.candidates) : byId(input.candidates);
  let photos: { r: { row: R }; asset: A }[] = [];
  if (ask !== 'name') {
    const shown = candidates.flatMap((row) => {
      const media = row.media.filter((m) => usableImage(m.asset, internal));
      if (!media.length || !canPhoto(row)) return [];
      // The database gives the photos of a species in no set order.
      media.sort((a, b) => (a.asset.hash < b.asset.hash ? -1 : 1));
      return [{ row, names: row.names, media: media as { asset: A }[] }];
    });
    if (ask === 'photo') photos = imageQuizChoices(shown, internal, max).slice(0, max);
    else {
      // Species that no name question can ask go first, or the round would lose them.
      const byName = new Set(shown.filter(({ row }) => canName(row)));
      photos = imageQuizChoices(
        [...shown.filter((s) => !byName.has(s)), ...byName],
        internal,
        Math.max(1, Math.floor(max / 2)),
      );
    }
  }

  let named: R[] = [];
  if (ask !== 'photo') {
    // The longest round whose photo questions are at most half of it, but at least one.
    let best: { photos: typeof photos; named: R[] } = { photos: [], named: [] };
    for (let count = photos.length; count >= Math.min(1, photos.length); count--) {
      const taken = photos.slice(0, count);
      const used = new Set(taken.map(({ r }) => r.row));
      const others = firstOf(candidates, max - count, (r) => !used.has(r) && canName(r));
      const size = count + others.length;
      if (count > Math.max(1, Math.floor(size / 2))) continue;
      if (size > best.photos.length + best.named.length) best = { photos: taken, named: others };
      if (size === max) break;
    }
    ({ photos, named } = best);
  }

  const langs = order === 'random' ? shuffled([...LANGS]) : [...LANGS];
  const uses: Record<Lang, number> = { en: 0, ja: 0, scientific: 0 };
  /** The least used language so far that this species can take. */
  const foreign = (r: R, make: (lang: Lang) => QuizForm): QuizForm | undefined => {
    const lang = [...langs].sort((a, b) => uses[a] - uses[b]).find((l) => can(r, make(l)));
    if (!lang) return undefined;
    uses[lang]++;
    return make(lang);
  };
  const round: QuizPick<R, A>[] = [];
  const add = (target: R, form: QuizForm, asset?: A) => {
    const { mates, rest } = around(target);
    const others =
      order === 'random' ? [...shuffled(mates), ...shuffled(rest)] : fixedOthers(target);
    const options = optionsFor(target, form, others, OPTION_COUNT)!;
    round.push({
      target,
      ...(asset ? { asset } : {}),
      form,
      options: order === 'random' ? shuffled(options) : options,
    });
  };
  for (let i = 0; i < Math.max(photos.length, named.length); i++) {
    if (i < photos.length) {
      const { r, asset } = photos[i];
      const vi: QuizForm = { ask: 'photo', answer: 'vi' };
      const other = () => foreign(r.row, (answer) => ({ ask: 'photo', answer }));
      const form = i % 2 === 0 && can(r.row, vi) ? vi : (other() ?? vi);
      add(r.row, form, asset);
    }
    if (i < named.length)
      add(
        named[i],
        foreign(named[i], (from) => ({ ask: 'name', from, answer: 'vi' }))!,
      );
  }
  return round;
}

/** Takes from both lists in turn, then the rest of the longer one. */
const interleaved = <T>(a: T[], b: T[]) =>
  Array.from({ length: Math.max(a.length, b.length) }, (_, i) => [
    ...a.slice(i, i + 1),
    ...b.slice(i, i + 1),
  ]).flat();

/** A fixed round in another order: photo and name questions, and photo answers, still alternate. */
export function reshuffled<R extends QuizRow, A>(round: QuizPick<R, A>[]): QuizPick<R, A>[] {
  const some = (test: (form: QuizForm) => boolean) => shuffled(round.filter((p) => test(p.form)));
  const photos = interleaved(
    some((f) => f.ask === 'photo' && f.answer === 'vi'),
    some((f) => f.ask === 'photo' && f.answer !== 'vi'),
  );
  const names = some((f) => f.ask === 'name');
  return interleaved(photos, names).map((p) => ({ ...p, options: shuffled(p.options) }));
}

/**
 * Plans up to `max` questions, one per species. A random round is never shorter than the fixed one
 * over the same rows, so what the overview counts can be opened. The result may be shorter than
 * ROUND_MIN; the caller refuses such a round.
 */
export function planQuiz<R extends QuizRow>(
  input: QuizInput<R>,
): QuizPick<R, R['media'][number]['asset']>[] {
  const round = planInOrder(input);
  if (input.order === 'fixed' || round.length >= Math.min(input.max, input.candidates.length))
    return round;
  const fixed = planInOrder({ ...input, order: 'fixed' });
  if (round.length >= fixed.length) return round;
  return reshuffled(fixed);
}

/** Size of the round the fixed order gives; 0 when below `ROUND_MIN`. */
export function quizCount<R extends QuizRow>(
  candidates: R[],
  pool: R[],
  ask: Ask,
  internal: boolean,
): number {
  const { length } = planQuiz({
    candidates,
    pool,
    ask,
    internal,
    max: QUICK_ROUND_MAX,
    order: 'fixed',
  });
  return length < ROUND_MIN ? 0 : length;
}
