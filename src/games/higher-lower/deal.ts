import type { RoundRecord, Stored } from '@/analytics/types';
import type { Facts } from '@/data/liquipedia/facts';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { recognition } from '@/games/deep-cut/recognition';
import {
  createGame,
  eligible,
  mixedCategories,
  nextRound,
  pairKey,
  playerKey,
  priorFor,
  submitAnswer,
  type Answer,
  type Category,
  type Choice,
  type Contender,
  type Difficulty,
  type Rates,
} from './engine';

/**
 * What a run is dealt from besides its seed: how well known everyone is, and
 * how past rounds went. Shared by the page and the server, which deals a run
 * again to check a leaderboard score, so both must come out the same.
 */

/** Everything that decides a run. The same five deal the same players in the same order. */
export interface Deal {
  seed: string;
  category: Choice;
  level: Difficulty;
  /** The day ("YYYY-MM-DD") its fame, its Mixed categories and its rates are of. */
  day: string;
  /** Dealt with that day's rates; false when the server could not be reached for them. */
  rated: boolean;
}

/** `players` with how well known each is on `day`. */
export function withFame(players: readonly RosterPlayer[], facts: Facts, day: string): Contender[] {
  return players.map((player) => ({ ...player, fame: recognition(player, facts, day) }));
}

/** What a run on the whole scene may ask on `day`: also what a challenge link and a leaderboard may name. */
export const choicesOn = (day: string): Choice[] => ['mixed', ...mixedCategories(day)];

/** Plays of a player that count for as much as knowing nothing about them. */
const PLAYER_TRUST = 20;
/** A pair asked less often than this says nothing on its own: one miss in three plays is luck, and its players already carry it. */
const PAIR_LEAST = 5;
/** The furthest one player moves a pair: under a band, so it takes two or the pair's own plays to skip one. */
const PLAYER_MOST = 0.1;

/** How past rounds went, as it travels: `Rates` with its maps written out. */
export interface RatesFile {
  day: string;
  players: [string, number][];
  pairs: [string, number, number][];
}

/** Reads the stored rounds into a day's rates. `rounds` are the ones before that day. */
export function tallyRates(day: string, rounds: readonly Stored<RoundRecord>[], players: readonly RosterPlayer[]): RatesFile {
  const byId = new Map(players.map((player) => [player.id, player]));
  const pairs = new Map<string, [number, number]>();
  const people = new Map<string, { seen: number; over: number }>();
  for (const { body } of rounds) {
    const list = (body.r as { pairs?: unknown } | undefined)?.pairs;
    if (!Array.isArray(list)) continue;
    for (const pair of list as { shown?: { id?: string }; hidden?: { id?: string }; correct?: unknown; category?: string }[]) {
      const shown = byId.get(pair?.shown?.id ?? '');
      const hidden = byId.get(pair?.hidden?.id ?? '');
      // An older pair has no category of its own, and Mixed's cannot be told.
      const category = (pair?.category ?? body.setup?.category) as Category;
      if (!shown || !hidden || !RATED.includes(category) || eligible([shown, hidden], category).length < 2) continue;
      const right = pair.correct === true ? 1 : 0;
      const key = pairKey(category, shown.id, hidden.id);
      const count = pairs.get(key) ?? [0, 0];
      pairs.set(key, [count[0] + 1, count[1] + right]);
      const over = right - priorFor(shown, hidden, category);
      for (const { id } of [shown, hidden]) {
        const row = people.get(playerKey(category, id)) ?? { seen: 0, over: 0 };
        // Half each: the pair does not say which of the two made it easy.
        people.set(playerKey(category, id), { seen: row.seen + 1, over: row.over + over / 2 });
      }
    }
  }
  return {
    day,
    players: [...people]
      .map(([key, { seen, over }]): [string, number] => [
        key,
        Math.round(Math.min(PLAYER_MOST, Math.max(-PLAYER_MOST, over / (seen + PLAYER_TRUST))) * 1000) / 1000,
      ])
      .filter(([, lean]) => Math.abs(lean) >= 0.01),
    pairs: [...pairs].filter(([, [seen]]) => seen >= PAIR_LEAST).map(([key, [seen, right]]): [string, number, number] => [key, seen, right]),
  };
}

/** The categories whose values the roster itself carries. */
const RATED: readonly Category[] = ['age', 'earnings', 'yearEarnings', 'fncsWins'];

export function readRates(file: RatesFile): Rates {
  return {
    players: new Map(file.players),
    pairs: new Map(file.pairs.map(([key, seen, right]) => [key, [seen, right] as const])),
  };
}

/** The answers as they travel to the server: one letter each. */
const LETTERS: Record<Answer, string> = { higher: 'h', lower: 'l', equal: 'e' };
export const writeAnswers = (answers: readonly Answer[]): string => answers.map((answer) => LETTERS[answer]).join('');

/** The streak `answers` make on the run `deal` names, or null when they cannot be answers to it. */
export function replay(players: readonly Contender[], deal: Deal, rates: Rates | null, answers: string): number | null {
  let state = createGame(players, deal.category, deal.level, deal.seed, false, mixedCategories(deal.day), rates);
  for (const letter of answers) {
    const answer = (Object.keys(LETTERS) as Answer[]).find((each) => LETTERS[each] === letter);
    if (!state || !answer || state.status !== 'playing') return null;
    state = nextRound(submitAnswer(state, answer));
  }
  return state?.score ?? null;
}
