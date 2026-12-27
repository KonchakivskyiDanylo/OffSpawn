import type { ClueRound, Named } from './clue-round';
import { livesLeft } from './lives';

/**
 * A round of clues on hearts, with facts to ask for: the loop Transfer Window
 * and Org Chart share (27 Dec 2026; the user: "hints do like in ready up and
 * career path, so you can choose them", then "org chart, same as transfer
 * window").
 *
 * A wrong guess costs a heart and brings the next clue, a skip brings it for
 * free (`skip` in `clue-round.ts`), and each fact is a hint for a heart, once,
 * and never the last heart.
 */
export type HeartRound<S extends Named, C, H extends string> = ClueRound<S, C> & {
  /** Facts a hint has shown, in the order asked. */
  hints: H[];
};

type Round = HeartRound<Named, unknown, string>;

export const heartsLeft = (round: Round): number => livesLeft(round, round.hints.length);

/** Whether a fact can be bought now: not shown yet, and with a heart that is not the last. */
export function canAsk(round: Round, id: string): boolean {
  return round.status === 'playing' && heartsLeft(round) > 1 && !round.hints.includes(id);
}

export function submitGuess<R extends Round>(round: R, guess: Named): R {
  if (round.status !== 'playing' || round.guesses.some((g) => g.id === guess.id)) return round;
  const next = {
    ...round,
    guesses: [...round.guesses, guess],
    steps: [...round.steps, { clue: round.revealed - 1, guess }],
  };
  if (guess.id === round.secret.id) return { ...next, revealed: round.clues.length, status: 'won' };
  if (heartsLeft(next) === 0) return { ...next, revealed: round.clues.length, status: 'lost' };
  const revealed = Math.min(round.clues.length, round.revealed + 1);
  return { ...next, revealed, earned: revealed };
}
