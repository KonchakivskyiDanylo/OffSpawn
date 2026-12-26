import { ROUNDS } from './questions';

/**
 * A day of Deep Cut as the browser keeps it, and the lines drawn from it.
 *
 * Seven questions, 25 seconds each, as in Krillion's daily: a wrong name costs
 * only the time it took, the first right one is your answer, and running out
 * of time scores nothing. Pure, and apart from `engine.ts` so the home page
 * card can read your result without pulling in the data code behind the answers.
 */

/** Time to answer one question. */
export const SECONDS = 25;
/** The most one answer scores, and a whole dive. */
export const MAX_POINTS = 100;
export const MAX_TOTAL = MAX_POINTS * ROUNDS;
/** Each point is ten metres down. */
export const METRES = 10;

/** One question, answered or timed out. */
export interface RoundResult {
  /** The right answer you landed on, or null when the time ran out. */
  pick: string | null;
  points: number;
  share: number | null;
  /** Whether the score came from the live counts (false: from how well known the name is). */
  live: boolean;
  /** The wrong names tried, in order. */
  misses: string[];
}

export interface DayState {
  /** The questions finished so far, in order. */
  rounds: RoundResult[];
  /**
   * When the question on screen runs out (epoch ms), or null between
   * questions. Kept with the rest, so a reload does not buy more time.
   */
  deadline: number | null;
  /** Wrong names on the question on screen. */
  misses: string[];
  /** This dive's id on the server, which times and scores it for the leaderboard (`server/deep-cut.ts`). */
  run: string | null;
}

export const FRESH: DayState = { rounds: [], deadline: null, misses: [], run: null };

export const isOver = (state: DayState): boolean => state.rounds.length >= ROUNDS;

export const hasStarted = (state: DayState): boolean => state.rounds.length > 0 || state.deadline !== null;

/** Shows the next question and starts its clock. `run` names the dive, on its first question. */
export function begin(state: DayState, now: number, run: string | null = null): DayState {
  if (isOver(state) || state.deadline !== null) return state;
  return { ...state, deadline: now + SECONDS * 1000, misses: [], run: state.run ?? run };
}

/** Milliseconds left, never more than a full clock (a device whose time was turned back). */
export function timeLeft(state: DayState, now: number): number {
  if (state.deadline === null) return 0;
  return Math.max(0, Math.min(SECONDS * 1000, state.deadline - now));
}

/** A wrong name: noted, and the clock runs on. */
export function miss(state: DayState, id: string): DayState {
  if (state.deadline === null || state.misses.includes(id)) return state;
  return { ...state, misses: [...state.misses, id] };
}

/** The question on screen ends, with an answer or without one. */
export function settle(state: DayState, answer: Omit<RoundResult, 'misses'> | null): DayState {
  if (state.deadline === null || isOver(state)) return state;
  const result = answer ?? { pick: null, points: 0, share: null, live: false };
  return { ...state, rounds: [...state.rounds, { ...result, misses: state.misses }], deadline: null, misses: [] };
}

/** The live score for a question already settled on the prior alone. */
export function rescore(state: DayState, round: number, points: number, share: number): DayState {
  return {
    ...state,
    rounds: state.rounds.map((r, i) => (i === round ? { ...r, points, share, live: true } : r)),
  };
}

/**
 * The points as they stand now: they move while people are still answering.
 * `points` has one entry per question, null where the server has no answer of
 * yours. The same state when nothing moved.
 */
export function restate(state: DayState, points: readonly (number | null)[]): DayState {
  const now = (i: number, was: number) => points[i] ?? was;
  if (state.rounds.every((r, i) => !r.pick || now(i, r.points) === r.points)) return state;
  return { ...state, rounds: state.rounds.map((r, i) => (r.pick ? { ...r, points: now(i, r.points) } : r)) };
}

export const totalOf = (state: DayState): number => state.rounds.reduce((n, r) => n + r.points, 0);

/** "4,120 m". */
export const depth = (points: number): string => `${(points * METRES).toLocaleString('en-US')} m`;

/** What an answer's points are called, and its square on the share card. */
export interface Tier {
  id: 'none' | 'surface' | 'clever' | 'common' | 'rare' | 'deep' | 'bottom';
  label: string;
  emoji: string;
}

/** By the points alone, so dives from before 26 Dec 2026, scored on a sliding scale, still read. */
export function tierOf(points: number): Tier {
  if (points <= 0) return { id: 'none', label: 'No answer', emoji: '⬛' };
  if (points === 15) return { id: 'clever', label: 'Too clever', emoji: '🟨' };
  if (points < 20) return { id: 'surface', label: 'Everyone’s pick', emoji: '🟥' };
  if (points < 60) return { id: 'common', label: 'Common', emoji: '🟧' };
  if (points < 80) return { id: 'rare', label: 'Rare', emoji: '🟩' };
  if (points < 95) return { id: 'deep', label: 'Deep cut', emoji: '🟦' };
  return { id: 'bottom', label: 'Rock bottom', emoji: '💎' };
}

/** "🟥🟩💎⬛🟦🟨🟩" — a square per question, in order. */
export const roundRow = (state: DayState): string => state.rounds.map((r) => tierOf(r.points).emoji).join('');

/** The share card's lines under "OffSpawn · Deep Cut": no answer in them. */
export function shareLines(label: string, state: DayState): string[] {
  const total = totalOf(state);
  return [`${label} · ${total}/${MAX_TOTAL} · ${depth(total)} deep`, roundRow(state)];
}
