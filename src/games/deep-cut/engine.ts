import { isRegionalFinal, type Facts, type HeadlineEvent } from '@/data/liquipedia/facts';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { moneyShort, plural } from '@/lib/format';
import type { Question } from './questions';

/**
 * Deep Cut: name a right answer to each of the day's questions, and the fewer other
 * players named the same one, the more it scores.
 *
 * Pure: the answer set, why a wrong name is wrong, and the scoring. No React,
 * no fetching — the game and `scripts/check-deep-cut.ts` share all of it.
 */

export interface DeepCutData {
  roster: Roster;
  facts: Facts;
  orgs: Orgs;
}

/** A right answer and its share of the day's picks before anyone has played: how famous it is. */
export interface Answer {
  player: RosterPlayer;
  prior: number;
}

/** One question's picks that day as the server counts them: how many in all, and how many per player id. */
export interface Counts {
  total: number;
  picks: Record<string, number>;
}

// ------------------------------------------------------------- the answers --

/** The headline events a player had played by `day` (a day's question never counts an event after it). */
function eventsOf(facts: Facts, id: string, day: string, list: 'played' | 'won' | 'podium'): HeadlineEvent[] {
  return facts
    .of(id)
    [list].map((index) => facts.events[index])
    .filter((event): event is HeadlineEvent => Boolean(event) && event.date <= day);
}

const fncsWins = (facts: Facts, id: string, day: string) =>
  eventsOf(facts, id, day, 'won').filter((event) => isRegionalFinal(event));

const globalsPlayed = (facts: Facts, id: string, day: string) =>
  eventsOf(facts, id, day, 'played').filter((event) => event.kind === 'global');

const podiums = (facts: Facts, id: string, day: string) =>
  eventsOf(facts, id, day, 'podium').filter((event) => isRegionalFinal(event));

/** Everyone who ever played for one of `ids`, looked up once per org question. */
const orgMembers = new WeakMap<Orgs, Map<string, ReadonlySet<string>>>();
function membersOf(orgs: Orgs, ids: readonly string[]): ReadonlySet<string> {
  let known = orgMembers.get(orgs);
  if (!known) orgMembers.set(orgs, (known = new Map()));
  const key = ids.join('|');
  let members = known.get(key);
  if (!members) known.set(key, (members = new Set(ids.flatMap((id) => orgs.get(id)?.ever ?? []))));
  return members;
}

/** The handle's first letter without its accent, or its first character as it is. */
const initial = (name: string) => name.normalize('NFD').charAt(0).toUpperCase();
const lengthOf = (name: string) => [...name].length;

/** Whether `player` is a right answer to `q` on `day`. */
export function fits(q: Question, player: RosterPlayer, data: DeepCutData, day: string): boolean {
  const { facts } = data;
  switch (q.kind) {
    case 'career':
      return player.earnings >= q.min;
    case 'year':
      return (player.earningsByYear[q.year] ?? 0) >= q.min;
    case 'region-money':
      return player.region === q.region && player.earnings >= q.min;
    case 'country':
      return player.country === q.code && player.earnings >= q.min;
    case 'region-year':
      return player.region === q.region && (player.earningsByYear[q.year] ?? 0) >= q.min;
    case 'country-year':
      return player.country === q.code && (player.earningsByYear[q.year] ?? 0) >= q.min;
    case 'org':
      return membersOf(data.orgs, q.orgs).has(player.id);
    case 'letter':
      return initial(player.name) === q.letter && player.earnings >= q.min;
    case 'length':
      return lengthOf(player.name) === q.length && player.earnings >= q.min;
    case 'digit':
      return /\d/.test(player.name) && player.earnings >= q.min;
    case 'born':
      return Boolean(player.birthDate?.startsWith(String(q.year))) && player.earnings >= q.min;
    case 'podium-year':
      return podiums(facts, player.id, day).some((event) => event.year === q.year);
    case 'podium-region':
      return podiums(facts, player.id, day).some((event) => event.region === q.region);
    case 'world-cup':
      return eventsOf(facts, player.id, day, 'played').some(
        (event) => event.name === `Fortnite World Cup Finals - ${q.mode}`,
      );
    case 'globals':
      return globalsPlayed(facts, player.id, day).some((event) => event.year === q.year);
    case 'globals-count':
      return globalsPlayed(facts, player.id, day).length >= q.min;
    case 'fncs-year':
      return fncsWins(facts, player.id, day).some((event) => event.year === q.year);
    case 'fncs-region':
      return fncsWins(facts, player.id, day).some((event) => event.region === q.region);
    case 'fncs-titles':
      return fncsWins(facts, player.id, day).length >= q.min;
    case 'fncs-podiums':
      return podiums(facts, player.id, day).length >= q.min;
    case 'lans':
      return eventsOf(facts, player.id, day, 'played').filter((event) => event.lan).length >= q.min;
    case 'event':
      return eventsOf(facts, player.id, day, 'played').some((event) => event.name === q.event);
  }
}

/**
 * How famous an answer is, for the prior: the roster's fame band, with a
 * fourth step below Hard for players who are not known even in their own
 * region. The weights say how much likelier a famous name is to be picked
 * than a regular, and a regular than a deep cut (the brief: 1 / 0.3 / 0.08 / 0.03).
 */
const BAND_WEIGHT = [1, 0.3, 0.08, 0.03] as const;

function band(player: RosterPlayer): 0 | 1 | 2 | 3 {
  if (player.tier === 'easy') return 0;
  if (player.tier === 'medium') return 1;
  return player.regionTier === 'hard' ? 3 : 2;
}

/**
 * Inside one band the most famous still get picked far more than the rest:
 * the band alone puts all 24 millionaires level, and nobody believes Bugha and
 * Rojo are named as often. So the answers are ranked — band, then career
 * earnings — and each weight falls off with the rank, Zipf-like.
 */
const RANK_FALLOFF = 0.8;

/**
 * Every right answer to `q` on `day`, most likely picked first, each with its
 * prior share. The priors add up to 1.
 */
export function answersFor(q: Question, data: DeepCutData, day: string): Answer[] {
  const right = data.roster.players
    .filter((player) => fits(q, player, data, day))
    .sort((a, b) => band(a) - band(b) || b.earnings - a.earnings || (a.id < b.id ? -1 : 1));
  const weights = right.map((player, rank) => BAND_WEIGHT[band(player)] / (rank + 1) ** RANK_FALLOFF);
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return right.map((player, i) => ({ player, prior: weights[i] / sum }));
}

// ----------------------------------------------------------------- the why --

const listYears = (years: readonly number[]) => [...new Set(years)].sort().join(', ');

/**
 * One line on where `player` stands on the question: for a wrong name, why it
 * is wrong ("Clix has $412K in career earnings"); for a right one, what makes
 * it right. Never about anyone but the player named.
 */
export function standing(q: Question, player: RosterPlayer, data: DeepCutData, day: string): string {
  const { facts } = data;
  const name = player.name;
  const careerLine = player.earningsKnown
    ? `${name} has ${moneyShort(player.earnings)} in career earnings`
    : `${name} has no prize money on record`;
  const yearLine = (year: number) => {
    const won = player.earningsByYear[year] ?? 0;
    return won > 0 ? `${name} won ${moneyShort(won)} in ${year}` : `${name} won no prize money in ${year}`;
  };
  switch (q.kind) {
    case 'career':
      return careerLine;
    case 'year':
      return yearLine(q.year);
    case 'region-year':
      if (player.region !== q.region) {
        return player.region ? `${name} competes in ${player.region}` : `${name} has no region on record`;
      }
      return yearLine(q.year);
    case 'country-year':
      if (player.country !== q.code) {
        return player.countryName ? `${name} is from ${player.countryName}` : `${name} has no nationality on record`;
      }
      return yearLine(q.year);
    case 'org':
      return fits(q, player, data, day) ? `${name} has played for ${q.label}` : `${name} has no spell at ${q.label} on record`;
    case 'letter':
      return initial(name) === q.letter ? careerLine : `${name} starts with ${initial(name)}`;
    case 'length':
      return lengthOf(name) === q.length ? careerLine : `${name} is ${plural(lengthOf(name), 'character')} long`;
    case 'digit':
      return /\d/.test(name) ? careerLine : `${name} has no number in the name`;
    case 'born':
      if (!player.birthDate) return `${name} has no birth date on record`;
      if (!player.birthDate.startsWith(String(q.year))) return `${name} was born in ${player.birthDate.slice(0, 4)}`;
      return careerLine;
    case 'podium-year': {
      const years = podiums(facts, player.id, day).map((event) => event.year);
      if (years.includes(q.year)) return `${name} finished top 3 in an FNCS grand final in ${q.year}`;
      return years.length
        ? `${name}’s FNCS podiums came in ${listYears(years)}`
        : `${name} has never finished top 3 in an FNCS grand final`;
    }
    case 'podium-region': {
      const regions = [...new Set(podiums(facts, player.id, day).map((event) => event.region ?? '?'))];
      if (regions.includes(q.region)) return `${name} finished top 3 in an FNCS grand final in ${q.label}`;
      return regions.length
        ? `${name}’s FNCS podiums came in ${regions.map((r) => (r === 'South America' ? 'Brazil' : r)).join(', ')}`
        : `${name} has never finished top 3 in an FNCS grand final`;
    }
    case 'region-money':
      if (player.region !== q.region) {
        return player.region ? `${name} competes in ${player.region}` : `${name} has no region on record`;
      }
      return careerLine;
    case 'country':
      if (player.country !== q.code) {
        return player.countryName ? `${name} is from ${player.countryName}` : `${name} has no nationality on record`;
      }
      return careerLine;
    case 'world-cup':
      return fits(q, player, data, day)
        ? `${name} played the World Cup ${q.mode} final`
        : `${name} did not play the World Cup ${q.mode} final`;
    case 'globals': {
      const years = globalsPlayed(facts, player.id, day).map((event) => event.year);
      if (years.includes(q.year)) return `${name} played the ${q.year} Globals`;
      return years.length ? `${name} played the Globals in ${listYears(years)}, not ${q.year}` : `${name} has never played the Globals`;
    }
    case 'globals-count': {
      const years = globalsPlayed(facts, player.id, day).map((event) => event.year);
      return years.length
        ? `${name} has played ${plural(years.length, 'Global Championship')} (${listYears(years)})`
        : `${name} has never played the Globals`;
    }
    case 'fncs-year': {
      const years = fncsWins(facts, player.id, day).map((event) => event.year);
      if (years.includes(q.year)) return `${name} won an FNCS grand final in ${q.year}`;
      return years.length ? `${name}’s FNCS wins came in ${listYears(years)}` : `${name} has never won an FNCS grand final`;
    }
    case 'fncs-region': {
      const regions = [...new Set(fncsWins(facts, player.id, day).map((event) => event.region ?? '?'))];
      if (regions.includes(q.region)) return `${name} won an FNCS grand final in ${q.label}`;
      return regions.length
        ? `${name}’s FNCS wins came in ${regions.map((r) => (r === 'South America' ? 'Brazil' : r)).join(', ')}`
        : `${name} has never won an FNCS grand final`;
    }
    case 'fncs-titles':
      return `${name} has ${plural(fncsWins(facts, player.id, day).length, 'FNCS win')}`;
    case 'fncs-podiums': {
      return `${name} has ${plural(podiums(facts, player.id, day).length, 'FNCS grand final podium')}`;
    }
    case 'lans':
      return `${name} has played ${plural(eventsOf(facts, player.id, day, 'played').filter((event) => event.lan).length, 'major LAN')}`;
    case 'event':
      return fits(q, player, data, day) ? `${name} played ${q.label}` : `${name} did not play ${q.label}`;
  }
}

// ------------------------------------------------------------- the scoring --

/**
 * How many plays the prior is worth. Until a day has about this many picks the
 * fame guess carries the score; after, the real picks take over by themselves
 * (the user: "Then when we have traffic we can adjust").
 *
 * Higher than the 30 first sketched, because your own pick is counted before
 * you are scored. With K = 30 the first player of a day was always "1 in 31",
 * a 3% share, whatever they named — and no deep cut could score more than
 * about 60. At 150 a lone pick is under 0.7%, so a true deep cut scores in the
 * 90s on day one, and from a few hundred plays a day the counts decide.
 */
export const PRIOR_WEIGHT = 150;

/**
 * The share of the day's picks an answer has, blended with its prior:
 * `(picks + K·prior) / (total + K)`. `counts` already holds your own pick.
 * Picks of ids that are not right answers (a bad request) are left out of the
 * total, so they cannot water the shares down.
 */
export function shareOf(id: string, answers: readonly Answer[], counts: Counts): number {
  const answer = answers.find((a) => a.player.id === id);
  if (!answer) return 0;
  const total = answers.reduce((n, a) => n + (counts.picks[a.player.id] ?? 0), 0);
  return ((counts.picks[id] ?? 0) + PRIOR_WEIGHT * answer.prior) / (total + PRIOR_WEIGHT);
}

/**
 * Points from a share, 1–100 (Krillion's top score for one answer): 50 at a 4% share, falling steeply above it and
 * climbing slowly below it. A share is a probability, and its log is what
 * people feel ("one in three named him" vs "one in a hundred"), so the curve
 * is logistic in the log share:
 *
 *   share   30%  20%  10%   5%   4%   2%   1%  0.5%
 *   points   5    8   20   42   50   74   89   96
 */
const MIDPOINT = 0.04;
const STEEPNESS = 1.5;

export function pointsFor(share: number): number {
  if (!(share > 0)) return 100;
  const raw = 100 / (1 + (share / MIDPOINT) ** STEEPNESS);
  return Math.max(1, Math.min(100, Math.round(raw)));
}

/** Every answer with its picks, share and points today, most picked (or most expected) first. */
export interface Row {
  player: RosterPlayer;
  picks: number;
  share: number;
  points: number;
}

export function board(answers: readonly Answer[], counts: Counts): Row[] {
  return answers
    .map((answer) => {
      const share = shareOf(answer.player.id, answers, counts);
      return { player: answer.player, picks: counts.picks[answer.player.id] ?? 0, share, points: pointsFor(share) };
    })
    .sort((a, b) => b.picks - a.picks || b.share - a.share);
}

/** The counts with `id` picked once more — scoring offline, or a pick the server has not counted yet. */
export function withPick(counts: Counts, id: string): Counts {
  return { total: counts.total + 1, picks: { ...counts.picks, [id]: (counts.picks[id] ?? 0) + 1 } };
}

/** Nobody but you: what the score falls back to when the live counts cannot be had. */
export const NO_COUNTS: Counts = { total: 0, picks: {} };
