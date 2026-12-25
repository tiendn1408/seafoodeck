/**
 * What a learner can open now: for the whole deck and for each group, the size of the round every
 * game would start. Counted with the plans a start uses, so the web needs no rules of its own.
 */
import { codeCount } from './codes';
import { GROUPS, inGroup, type Group } from './groups';
import type { LookalikeIndex } from './lookalike';
import { BOARD_SPECIES, LEGS } from './match-board';
import { quizCounts, type Ask, type Lang } from './quiz';
import {
  hsCount,
  planFlashcards,
  planImages,
  planListening,
  planMatch,
  type HsCase,
  type PlanRow,
} from './round-plans';
import { FLASHCARD_SPECIES, openSize, QUICK_ROUND_MAX } from './rounds';
import { showsTrade } from './trade';

export interface Scope {
  /** Null for the whole deck. */
  group: Group | null;
  species: number;
  /** Cards of a round without a chosen species. */
  flashcard: number;
  /** Species on the board. Here and below, 0 means a start is refused. */
  match: number;
  /** `mixPhotos`: photo questions among those of `mix`. */
  quiz: Record<Ask, number> & { mixPhotos: number };
  lookalike: number;
  hs: number;
  /** Questions on the HS code of a product form. */
  codes: number;
  /** `voice` is what the round would play; whether a device can speak is for the web to find out. */
  listening: Record<Lang, { count: number; voice: 'recording' | 'device' }>;
}

/**
 * The whole deck first, then each group that has species. `rows` are all playable species of the
 * release and `lookalike` their index; `cases` are its playable HS cases in id order.
 */
export function practiceOf<R extends PlanRow & { status: string }>(
  rows: R[],
  cases: HsCase[],
  internal: boolean,
  lookalike: LookalikeIndex<R>,
): Scope[] {
  const order = 'fixed' as const;
  const withCodes = rows.filter((r) => showsTrade(r, internal));
  const scope = (group: Group | null, candidates: R[]): Scope => {
    const from = { candidates, pool: rows, internal, order };
    const quiz = (ask: Ask) => quizCounts(candidates, rows, ask, internal);
    const mix = quiz('mix');
    const listening = (kind: Lang) => {
      const { voice, round } = planListening({ ...from, kind, max: QUICK_ROUND_MAX });
      return { count: openSize(round), voice };
    };
    const ids = new Set(candidates.map((r) => r.id));
    return {
      group,
      species: candidates.length,
      flashcard: planFlashcards(candidates.slice(0, FLASHCARD_SPECIES)).length,
      match: openSize(planMatch({ ...from, kinds: LEGS, max: BOARD_SPECIES }).species),
      quiz: {
        mix: mix.size,
        photo: quiz('photo').size,
        name: quiz('name').size,
        mixPhotos: mix.photos,
      },
      lookalike: openSize(planImages({ ...from, max: QUICK_ROUND_MAX, lookalike })),
      hs: hsCount(cases.filter((c) => ids.has(c.revisionId))),
      codes: codeCount(candidates, withCodes),
      listening: {
        en: listening('en'),
        ja: listening('ja'),
        scientific: listening('scientific'),
      },
    };
  };
  return [
    scope(null, rows),
    ...GROUPS.flatMap((group) => {
      const own = inGroup(rows, group);
      return own.length ? [scope(group, own)] : [];
    }),
  ];
}
