import type { GameId, Outcome } from '@/analytics/types';
import { readLocal, useLocalState, writeLocal } from './storage';

/**
 * Every finished round, in this browser only: what the "Your stats" page is
 * built from (the user, 20 Dec 2026: "I like 'your stats page'. It's gonna be
 * for every person right? Do it great").
 *
 * Kept small on purpose: a game, a time, how it ended, and a score where the
 * game has one. Written by `useRoundRecorder` whether or not the round is sent
 * to the server, so the page works on a dev server and with sending switched
 * off. It starts on the day it was added; rounds before that were never kept
 * in the browser (the site-wide streak began the day before).
 */
export interface LoggedRound {
  /** Game id. */
  g: GameId;
  /** When it finished, ms since 1970. */
  t: number;
  o: Outcome;
  /** A daily puzzle rather than unlimited play. */
  d?: true;
  /** Opened from a friend's challenge link. */
  c?: true;
  /** The game's own score, where it has one (Higher or Lower's streak, Standings' points…). */
  s?: number;
  /** Hints taken, where the game counts them. */
  h?: number;
  /** Whom or what it was about: the secret player, the board, the list. From 27 Dec 2026, like the two below. */
  p?: string;
  /** Guesses made, in the games that count them. */
  n?: number;
  /** Start to finish, ms. Absent when the round was picked up again after a reload. */
  ms?: number;
}

const KEY = 'play-log';
/** Enough for years of casual play; the oldest go first. */
const KEEP = 3000;
const NONE: readonly LoggedRound[] = [];

export function logRound(round: LoggedRound): void {
  const log = readLocal<LoggedRound[]>(KEY, []);
  const list = Array.isArray(log) ? log : [];
  writeLocal(KEY, [...list.slice(-(KEEP - 1)), round]);
}

export function usePlayLog(): readonly LoggedRound[] {
  const [log] = useLocalState<readonly LoggedRound[]>(KEY, NONE);
  return Array.isArray(log) ? log : NONE;
}
