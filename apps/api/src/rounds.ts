/** Round sizes, shared by the session builder and the pure planners that count a round. */

/** Rounds hold up to ROUND_MAX questions/pairs when data allows, never fewer than ROUND_MIN. */
export const ROUND_MAX = 5;
export const ROUND_MIN = 3;
/** A learner's own image, lookalike, listening or mixed round: up to 10 questions of 4 options. */
export const QUICK_ROUND_MAX = 10;
export const OPTION_COUNT = 4;
/** Fewer options than this make no question. */
export const OPTION_MIN = 3;
/** Species of a flashcard round when none is chosen, three cards each. */
export const FLASHCARD_SPECIES = 3;

/** Size of a round as a start sees it: a shorter one than ROUND_MIN does not open. */
export const openSize = (round: unknown[]) => (round.length < ROUND_MIN ? 0 : round.length);
