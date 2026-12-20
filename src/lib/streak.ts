import { addDays } from '@/daily/day';
import { statsOf, type DailyStats } from '@/daily/progress';
import { readLocal, useLocalState, writeLocal } from './storage';

/**
 * The site-wide streak: days in a row with at least one round played, of any
 * game, in this browser.
 *
 * The dailies carry their own streaks, but they are switched off until there
 * are more players, which left nothing to come back for tomorrow (the user,
 * 19 Dec 2026: "Add streak as an overall website play. So if there is no
 * dailies then just a regular website open (or at least 1 game)"). Counted
 * on starting a round, so a quick look at a rules page does not count, but a
 * round given up after one guess does.
 *
 * Days are the player's own calendar days, not the dailies' Berlin ones: a
 * streak is about your evenings, and a reset at 1am in London or 6pm in Los
 * Angeles would be a puzzle of its own.
 */

const KEY = 'play-days';
/** About a year and a bit: enough for any best streak worth showing. */
const KEEP = 400;
const NONE: readonly string[] = [];

/** Today on the player's own clock, "YYYY-MM-DD". */
export function localDay(at: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** Marks today as played. Cheap to call on every round start: a day is written once. */
export function markPlayed(): void {
  const today = localDay();
  const days = readLocal<string[]>(KEY, []);
  if (Array.isArray(days) && days.includes(today)) return;
  const kept = (Array.isArray(days) ? days : []).filter((day) => day >= addDays(today, -KEEP));
  writeLocal(KEY, [...kept, today]);
}

export interface PlayStreak extends DailyStats {
  /** Whether a round has been played today: the streak is safe until tomorrow. */
  today: boolean;
  /** Every day with a round started, "YYYY-MM-DD", oldest first. */
  days: readonly string[];
}

/**
 * The streak as it stands. Like the dailies', it counts up to yesterday while
 * today is still to play, so it does not read 0 every morning (`statsOf`).
 */
export function usePlayStreak(): PlayStreak {
  const [days] = useLocalState<readonly string[]>(KEY, NONE);
  const list = Array.isArray(days) ? days : NONE;
  const today = localDay();
  return { ...statsOf(list, today), today: list.includes(today), days: list };
}
