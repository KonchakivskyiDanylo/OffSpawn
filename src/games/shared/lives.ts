/**
 * Hearts, for the games that reveal clues one at a time: Career Path and Ready
 * Up (the user, 27 Dec 2026: "3 hearts for 5–7 players; skip or guess"; five
 * later the same day, so the hints that can be asked for again and again have
 * something to spend), Transfer Window and Org Chart (`heart-round.ts`).
 *
 * A wrong guess costs a heart and brings the next clue. Skipping brings the
 * next clue for free. A hint costs a heart and is refused on the last one, so
 * taking one never ends a round: four hints at the very most. The round is lost when the hearts are gone,
 * not when the clues are: with every clue out, the hearts left are guesses.
 */
export const LIVES = 5;

interface HeartRound {
  secret: { id: string };
  steps: readonly { guess: { id: string } | null }[];
}

/** Hearts left, `hints` being how many hints were taken. */
export function livesLeft(state: HeartRound, hints: number): number {
  const wrong = state.steps.filter((step) => step.guess !== null && step.guess.id !== state.secret.id).length;
  return Math.max(0, LIVES - wrong - hints);
}
