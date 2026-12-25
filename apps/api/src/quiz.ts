/**
 * Pure rules of a mixed quiz round: which species is asked, how, and among which options. A start
 * plans in random order; the overview counts the same plan in a fixed order.
 */
import {
  addBit,
  dropAll,
  dropBit,
  firstOutside,
  hasBit,
  NameRows,
  noBits,
  type Bits,
} from './bits';
import { nameKey } from './distinct';
import { groupOf, type Group } from './groups';
import { byFile, imageQuizChoices, usableImage, type ImageAsset } from './quiz-media';
import { openSize, OPTION_COUNT, OPTION_MIN, QUICK_ROUND_MAX } from './rounds';
import { shuffled } from './shuffle';

export type Ask = 'mix' | 'photo' | 'name';
export type Lang = 'en' | 'ja' | 'scientific';
export type QuizForm =
  { ask: 'photo'; answer: 'vi' | Lang } | { ask: 'name'; from: Lang; answer: 'vi' };
type NameKind = 'vi' | Lang;
export type Order = 'random' | 'fixed';

export type QuizAsset = ImageAsset & { id: string; metadata: unknown; hash: string };
/**
 * The least a loaded revision must carry. Rows and arrays of rows are read once and must not be
 * changed after.
 */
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

/** A photo shows the species itself, so its Vietnamese names count as asked. */
function askedKinds(form: QuizForm): NameKind[] {
  if (form.ask === 'name') return [form.from, 'vi'];
  return form.answer === 'vi' ? ['vi'] : ['vi', form.answer];
}

/**
 * Who clashes with whom in one deck. Two species of one scientific name never meet in a question:
 * one species may be stored under several trade names.
 */
class DeckNames<R extends QuizRow> {
  private at = new Map<R, number>();
  private items: NameRows;
  private named: Record<NameKind, NameRows>;
  /** Rows whose label in the language is not blank. */
  private labelled: Record<NameKind, Bits>;
  private clashes: Record<NameKind, Bits[]> = { vi: [], en: [], ja: [], scientific: [] };
  /** Sets already searched in which any two clash; no part of one needs a search. */
  private crowds: Record<NameKind, Bits[]> = { vi: [], en: [], ja: [], scientific: [] };
  /** The last two found together; often they fit the next target as well. */
  private pairs: Partial<Record<NameKind, [number, number]>> = {};
  private works = new Map<R, Map<string, boolean>>();

  constructor(private rows: readonly R[]) {
    const { length } = rows;
    const each = <T>(make: () => T) => ({
      vi: make(),
      en: make(),
      ja: make(),
      scientific: make(),
    });
    this.items = new NameRows(length);
    this.named = each(() => new NameRows(length));
    this.labelled = each(() => noBits(length));
    rows.forEach((row, i) => {
      this.at.set(row, i);
      this.items.add(row.itemId, i);
      const keys = keysOf(row);
      for (const kind of ['vi', ...LANGS] as const) {
        for (const key of keys.all[kind]) this.named[kind].add(key, i);
        if (keys.label[kind]) addBit(this.labelled[kind], i);
      }
    });
  }

  /** Rows that may be wrong options for `target`; undefined when it cannot be asked this way. */
  private fitting(target: R, form: QuizForm): Bits | undefined {
    const { label, all } = keysOf(target);
    if (!label[form.answer]) return undefined;
    if (form.ask === 'name' && (!label[form.from] || label[form.from] === label.vi))
      return undefined;
    const out = noBits(this.rows.length);
    this.items.collect(target.itemId, out);
    for (const key of all.scientific) this.named.scientific.collect(key, out);
    const asked = askedKinds(form);
    for (const kind of asked)
      for (const key of all[kind]) for (const other of asked) this.named[other].collect(key, out);
    const fit = this.labelled[form.answer].slice();
    dropAll(fit, out);
    return fit;
  }

  /** Rows that cannot be an option beside row `i`, itself included. */
  private clashing(answer: NameKind, i: number): Bits {
    const known = this.clashes[answer][i];
    if (known) return known;
    const out = noBits(this.rows.length);
    addBit(out, i);
    const { all } = keysOf(this.rows[i]);
    for (const kind of new Set([answer, 'scientific'] as const))
      for (const key of all[kind]) this.named[kind].collect(key, out);
    return (this.clashes[answer][i] = out);
  }

  /** Any two rows of `fit` that go together, if there are any. */
  private pairIn(fit: Bits, answer: NameKind): [number, number] | undefined {
    const last = this.pairs[answer];
    if (last && hasBit(fit, last[0]) && hasBit(fit, last[1])) return last;
    const crowds = this.crowds[answer];
    if (crowds.some((crowd) => firstOutside(fit, crowd) < 0)) return undefined;
    const left = fit.slice();
    /** Rows that clash with all rows seen so far. */
    const common = noBits(this.rows.length).fill(~0);
    const nobody = noBits(this.rows.length);
    for (let i = firstOutside(left, nobody); i >= 0; i = firstOutside(left, nobody)) {
      const clashing = this.clashing(answer, i);
      const j = firstOutside(fit, clashing);
      if (j >= 0) return (this.pairs[answer] = [i, j]);
      dropBit(left, i);
      for (let w = 0; w < common.length; w++) common[w] &= clashing[w];
    }
    // Remember as large a crowd as possible: the next target's rows are often part of it.
    const crowd = fit.slice();
    dropAll(common, fit);
    for (let i = firstOutside(common, nobody); i >= 0; i = firstOutside(common, nobody)) {
      addBit(crowd, i);
      dropBit(common, i);
      const clashing = this.clashing(answer, i);
      for (let w = 0; w < common.length; w++) common[w] &= clashing[w];
    }
    if (crowds.length < 16) crowds.push(crowd);
    return undefined;
  }

  /** Whether OPTION_MIN species go together; no order of the wrong options matters for that. */
  can(target: R, form: QuizForm): boolean {
    let known = this.works.get(target);
    if (!known) this.works.set(target, (known = new Map()));
    const key = form.ask === 'name' ? `name ${form.from}` : form.answer;
    let works = known.get(key);
    if (works === undefined) {
      const fit = this.fitting(target, form);
      known.set(key, (works = !!fit && !!this.pairIn(fit, form.answer)));
    }
    return works;
  }

  /**
   * The target and its wrong options, at most OPTION_COUNT, taken in the order of `others`; when
   * the first one taken clashes with all the others, any two that go together.
   */
  options(target: R, form: QuizForm, others: readonly R[]): R[] {
    const fit = this.fitting(target, form)!;
    const left = fit.slice();
    const wrong: R[] = [];
    for (const r of others) {
      if (wrong.length === OPTION_COUNT - 1) break;
      const i = this.at.get(r)!;
      if (!hasBit(left, i)) continue;
      wrong.push(r);
      dropAll(left, this.clashing(form.answer, i));
    }
    if (wrong.length + 1 >= OPTION_MIN) return [target, ...wrong];
    return [target, ...this.pairIn(fit, form.answer)!.map((i) => this.rows[i])];
  }
}
/** One request plans many scopes and styles over the same array of rows. */
const deckCache = new WeakMap<readonly QuizRow[], unknown>();
function deckNames<R extends QuizRow>(pool: readonly R[]): DeckNames<R> {
  const known = deckCache.get(pool) as DeckNames<R> | undefined;
  if (known) return known;
  const made = new DeckNames(pool);
  deckCache.set(pool, made);
  return made;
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
  const names = deckNames(input.pool);
  const can = (r: R, form: QuizForm) => names.can(r, form);
  const canPhoto = (r: R) => PHOTO_FORMS.some((f) => can(r, f));
  const canName = (r: R) => NAME_FORMS.some((f) => can(r, f));

  const candidates = order === 'random' ? shuffled(input.candidates) : byId(input.candidates);
  let photos: { r: { row: R }; asset: A }[] = [];
  if (ask !== 'name') {
    const shown = candidates.flatMap((row) => {
      const media = row.media.filter((m) => usableImage(m.asset, internal));
      if (!media.length || !canPhoto(row)) return [];
      media.sort((a, b) => byFile(a.asset, b.asset));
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
    const options = names.options(target, form, others);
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

/** Size of the round the fixed order gives and its photo questions; both 0 when it is too short. */
export function quizCounts<R extends QuizRow>(
  candidates: R[],
  pool: R[],
  ask: Ask,
  internal: boolean,
): { size: number; photos: number } {
  const max = QUICK_ROUND_MAX;
  const round = planQuiz({ candidates, pool, ask, internal, max, order: 'fixed' });
  const size = openSize(round);
  return { size, photos: size && round.filter(({ form }) => form.ask === 'photo').length };
}

/** Only the size. */
export function quizCount<R extends QuizRow>(
  candidates: R[],
  pool: R[],
  ask: Ask,
  internal: boolean,
): number {
  return quizCounts(candidates, pool, ask, internal).size;
}
