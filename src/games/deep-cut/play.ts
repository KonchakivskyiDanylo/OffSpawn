import { plural } from '@/lib/format';

/**
 * A day of Deep Cut as the browser keeps it, and the lines drawn from it.
 *
 * Apart from `engine.ts` so the home page card can read your result without
 * pulling in the data code behind the answers.
 */

/** Tries to land on a right answer. */
export const TRIES = 3;

export interface Try {
  id: string;
  correct: boolean;
}

/** One day's play, as kept in local storage: the names tried, and the score once there is one. */
export interface DayState {
  tries: Try[];
  /** The right answer you landed on, or null while playing or after three misses. */
  pick: string | null;
  /** Set once the round is over. */
  points: number | null;
  share: number | null;
  /** Whether the score came from the live counts (false: the prior alone). */
  live: boolean;
}

export const FRESH: DayState = { tries: [], pick: null, points: null, share: null, live: false };

export const isOver = (state: DayState): boolean => state.points !== null;

/** Out of tries without a right answer. */
export const isOut = (state: DayState): boolean => !state.pick && state.tries.length >= TRIES;

/** "🟥🟩" — each try, red for wrong and green for the right one. */
export function tryRow(state: DayState): string {
  return state.tries.map((t) => (t.correct ? '🟩' : '🟥')).join('');
}

/** The share-card line under "OffSpawn · Deep Cut": no answer in it. */
export function shareLine(label: string, state: DayState): string {
  const n = state.tries.length;
  const result = state.pick ? `${state.points} points` : 'no right answer';
  return `${label} · ${result} · ${tryRow(state)} (${plural(n, 'try', 'tries')})`;
}
