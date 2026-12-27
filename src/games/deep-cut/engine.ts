import { isRegionalFinal, type Facts, type HeadlineEvent } from '@/data/liquipedia/facts';
import type { Orgs } from '@/data/liquipedia/orgs';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { moneyShort, plural } from '@/lib/format';
import { foldLeet, keysOf, levenshtein, matchPlayer, normalizeName } from '@/lib/text';
import type { Asks, Question, Results } from './questions';
import { recognition } from './recognition';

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

/** A right answer and the share of the day's picks it is expected to get before anyone has played, from how well known it is. */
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

/** The regional grand finals on `list` that `results` counts, and whether there are enough of them. */
function resultsOf(facts: Facts, id: string, day: string, list: 'played' | 'won' | 'podium', results: Results): HeadlineEvent[] {
  return eventsOf(facts, id, day, list).filter(
    (event) =>
      isRegionalFinal(event) &&
      (!results.in || results.in.includes(event.region ?? '')) &&
      event.year >= (results.from ?? 0) &&
      event.year <= (results.to ?? Infinity),
  );
}
const enough = (facts: Facts, id: string, day: string, list: 'played' | 'won' | 'podium', results: Results) =>
  resultsOf(facts, id, day, list, results).length >= (results.min ?? 1);

const lansPlayed = (facts: Facts, id: string, day: string) => eventsOf(facts, id, day, 'played').filter((event) => event.lan).length;

/** The first thing `asks` wants that `player` does not have, or null when they have it all. */
function lacks(asks: Asks, player: RosterPlayer, data: DeepCutData, day: string): keyof Asks | null {
  const { facts } = data;
  const { id } = player;
  if (asks.letter && initial(player.name) !== asks.letter) return 'letter';
  if (asks.length && lengthOf(player.name) !== asks.length) return 'length';
  if (asks.country && player.country !== asks.country.code) return 'country';
  if (asks.regions && !asks.regions.includes(player.region ?? '')) return 'regions';
  if (asks.born && !player.birthDate?.startsWith(String(asks.born))) return 'born';
  if (asks.org && !membersOf(data.orgs, asks.org.ids).has(id)) return 'org';
  if (asks.money) {
    const { min, year } = asks.money;
    if ((year === undefined ? player.earnings : (player.earningsByYear[year] ?? 0)) < min) return 'money';
  }
  if (asks.won && !enough(facts, id, day, 'won', asks.won)) return 'won';
  if (asks.podium && !enough(facts, id, day, 'podium', asks.podium)) return 'podium';
  if (asks.finals && !enough(facts, id, day, 'played', asks.finals)) return 'finals';
  if (asks.lans && lansPlayed(facts, id, day) < asks.lans) return 'lans';
  if (asks.proven && !fncsWins(facts, id, day).length && !lansPlayed(facts, id, day)) return 'proven';
  return null;
}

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
    case 'pro':
      return lacks(q.asks, player, data, day) === null;
  }
}

/**
 * People name the best known far more than the next: the answers are ranked by
 * `recognition`, and each one's expected share falls off with its rank as well.
 */
const RANK_FALLOFF = 0.8;

/**
 * Every right answer to `q` on `day`, best known first, each with the share of
 * the picks it is expected to get. The shares add up to 1.
 */
export function answersFor(q: Question, data: DeepCutData, day: string): Answer[] {
  const right = data.roster.players
    .filter((player) => fits(q, player, data, day))
    .map((player) => ({ player, known: recognition(player, data.facts, day) }))
    .sort((a, b) => b.known - a.known || b.player.earnings - a.player.earnings || (a.player.id < b.player.id ? -1 : 1));
  const weights = right.map(({ known }, rank) => (known + 0.3) / (rank + 1) ** RANK_FALLOFF);
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  return right.map(({ player }, i) => ({ player, prior: weights[i] / sum }));
}

// --------------------------------------------------------- the typed name --

export interface Named {
  /** A right answer by exactly that name. */
  right: RosterPlayer | null;
  /** Otherwise the player it names, who does not fit. */
  wrong: RosterPlayer | null;
  /** A right answer that is nearly what was typed: "did you mean". */
  similar: RosterPlayer | null;
}

/** The same name with two neighbouring letters the wrong way round ("Ritaul"), the commonest slip of all. */
function swapped(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  const i = [...a].findIndex((letter, at) => letter !== b[at]);
  return i >= 0 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/**
 * What a typed name means. The box suggests nothing while you type (the user,
 * 27 Dec 2026: "Don't show the names. So if I type R it doesn't show me
 * anything. If the player guesses and there is something similar which is
 * correct then told him that there is this"), so this is where a misspelling
 * is forgiven: case, spaces, accents and digits for letters always, and a near
 * miss of a right answer comes back as `similar`, for the player to accept.
 *
 * Near is a letter or two out, or at least half the name ("savage" for
 * MrSavage), from four letters on: a stub must not fish for answers.
 * `answers` best known first, so a shared handle is the one people mean.
 */
export function readName(typed: string, answers: readonly Answer[], roster: Roster): Named {
  const needle = normalizeName(typed);
  const nobody: Named = { right: null, wrong: null, similar: null };
  if (!needle) return nobody;
  const folded = foldLeet(needle);
  const right =
    answers.find(({ player }) => keysOf(player).includes(needle)) ??
    answers.find(({ player }) => keysOf(player).some((key) => foldLeet(key) === folded));
  if (right) return { ...nobody, right: right.player };

  let similar: RosterPlayer | null = null;
  if (folded.length >= 4) {
    const max = folded.length < 8 ? 1 : 2;
    let nearest = Number.POSITIVE_INFINITY;
    for (const { player } of answers) {
      for (const key of keysOf(player).map(foldLeet)) {
        const part = key.includes(folded) && folded.length >= key.length / 2;
        const off = part ? 0.5 : swapped(key, folded) ? 1 : levenshtein(key, folded, max);
        if (off <= max && off < nearest) {
          nearest = off;
          similar = player;
        }
      }
    }
  }
  // `matchPlayer` forgives typos too: when what it found is an answer, or only
  // nearly what was typed while an answer is near as well, that is a question
  // to the player, never a name locked in or crossed out for them.
  const found = matchPlayer(typed, roster.players);
  if (found && answers.some(({ player }) => player.id === found.id)) return { ...nobody, similar: similar ?? found };
  const exact = found !== null && keysOf(found).some((key) => foldLeet(key) === folded);
  return { right: null, wrong: exact || !similar ? found : null, similar };
}

// ----------------------------------------------------------------- the why --

/** "Europe 2024, 2025; North America 2021", for a line about someone's finals. */
function whereAndWhen(events: readonly HeadlineEvent[]): string {
  const byRegion = new Map<string, number[]>();
  for (const { region, year } of events) {
    const label = region === 'South America' ? 'Brazil' : (region ?? 'elsewhere');
    byRegion.set(label, [...(byRegion.get(label) ?? []), year]);
  }
  return [...byRegion].map(([label, years]) => `${label} ${listYears(years)}`).join('; ');
}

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
    case 'pro': {
      const { asks } = q;
      const lans = lansPlayed(facts, player.id, day);
      const lanLine = lans ? `${name} has played ${plural(lans, 'major LAN')}` : `${name} has never played a major LAN`;
      const wins = fncsWins(facts, player.id, day);
      const wonLine = wins.length ? `${name} has won the FNCS: ${whereAndWhen(wins)}` : `${name} has never won an FNCS grand final`;
      // A wrong name hears the first thing it lacks; a right one the last, and most telling, thing asked.
      const about =
        lacks(asks, player, data, day) ??
        (['proven', 'lans', 'finals', 'podium', 'won', 'money', 'org', 'born', 'regions', 'country', 'length', 'letter'] as const).find((each) => asks[each] !== undefined);
      switch (about) {
        case 'letter':
          return `${name} starts with ${initial(name)}`;
        case 'length':
          return `${name} is ${plural(lengthOf(name), 'character')} long`;
        case 'country':
          return player.countryName ? `${name} is from ${player.countryName}` : `${name} has no nationality on record`;
        case 'regions':
          return player.region ? `${name} competes in ${player.region}` : `${name} has no region on record`;
        case 'born':
          return player.birthDate ? `${name} was born in ${player.birthDate.slice(0, 4)}` : `${name} has no birth date on record`;
        case 'org':
          return membersOf(data.orgs, asks.org!.ids).has(player.id)
            ? `${name} has played for ${asks.org!.name}`
            : `${name} has no spell at ${asks.org!.name} on record`;
        case 'money':
          return asks.money!.year === undefined ? careerLine : yearLine(asks.money!.year);
        case 'won':
          return wonLine;
        case 'podium': {
          const top = podiums(facts, player.id, day);
          return top.length ? `${name}’s FNCS top 3s: ${whereAndWhen(top)}` : `${name} has never finished top 3 in an FNCS grand final`;
        }
        case 'finals': {
          const n = resultsOf(facts, player.id, day, 'played', { in: asks.finals!.in }).length;
          return `${name} has played ${plural(n, 'FNCS grand final')} in ${asks.finals!.in?.join(' or ') ?? 'any region'}`;
        }
        case 'lans':
          return lanLine;
        default:
          return wins.length ? wonLine : lans ? lanLine : `${name} has not won an FNCS or played a major LAN`;
      }
    }
  }
}

// ------------------------------------------------------------- the scoring --

/**
 * Fixed points for how obvious an answer is among the question's own right
 * answers (26 Dec 2026), so every question has a deep cut to find: points off
 * the share of the picks alone left some questions unable to pass 61.
 *
 *   most obvious 15%   10   Everyone's pick
 *   next 25%           30   Common
 *   next 35%           60   Rare
 *   last 25%           85   Deep cut
 *   the very last     100   Rock bottom
 *
 * and 15, Too clever, for a name that looks obscure and that people picked anyway.
 */
export const POINTS = { obvious: 10, clever: 15, common: 30, rare: 60, deep: 85, bottom: 100 } as const;

/** The points of the answer with `above` more obvious ones, of `n`. */
function pointsAt(above: number, n: number): number {
  if (above >= n - 1) return POINTS.bottom;
  const place = (above + 0.5) / n;
  return place < 0.15 ? POINTS.obvious : place < 0.4 ? POINTS.common : place < 0.75 ? POINTS.rare : POINTS.deep;
}

/** Picks a question needs, yours included, before they count: with fewer, only how well known a name is does. */
export const CROWD = 10;

/**
 * How many picks the expected shares are worth, once real ones count: one per
 * right answer and at least this many. Low enough that a few dozen players
 * decide a day, high enough that one or two do not.
 */
export const PRIOR_WEIGHT = 20;

/**
 * What each answer scores, given the day's picks: for a picked one, what it
 * scores its own pickers; for the rest, what it would score. Nobody's own pick
 * counts against them. Picks of ids that are not right answers are left out.
 */
export function scoresFor(answers: readonly Answer[], counts: Counts): Map<string, number> {
  const n = answers.length;
  const picks = answers.map((a) => counts.picks[a.player.id] ?? 0);
  const total = picks.reduce((a, b) => a + b, 0);
  const weight = Math.max(PRIOR_WEIGHT, n);
  const expected = answers.map((a, i) => picks[i] + weight * a.prior);
  return new Map(
    answers.map((answer, i) => {
      const known = pointsAt(i, n);
      if (total < CROWD) return [answer.player.id, known];
      const others = Math.max(0, picks[i] - 1);
      const mine = others + weight * answer.prior;
      const above = expected.filter((value, at) => at !== i && (value > mine || (value === mine && at < i))).length;
      const points = pointsAt(above, n);
      // One other person is not a crowd: they take an answer down a step, not to the bottom.
      if (others === 1) return [answer.player.id, Math.max(points, stepDown(known))];
      return [answer.player.id, known >= POINTS.rare && points <= POINTS.common ? POINTS.clever : points];
    }),
  );
}

const STEPS = [POINTS.obvious, POINTS.common, POINTS.rare, POINTS.deep, POINTS.bottom] as const;
const stepDown = (points: number) => STEPS[Math.max(0, STEPS.findIndex((step) => step === points) - 1)];

/** What naming `id` scores; 0 when it is not a right answer. `counts` already holds your own pick. */
export const pointsOf = (id: string, answers: readonly Answer[], counts: Counts): number => scoresFor(answers, counts).get(id) ?? 0;

/** The part of the day's right answers that were `id`. */
export function shareOf(id: string, answers: readonly Answer[], counts: Counts): number {
  if (!answers.some((a) => a.player.id === id)) return 0;
  const total = answers.reduce((n, a) => n + (counts.picks[a.player.id] ?? 0), 0);
  return total ? (counts.picks[id] ?? 0) / total : 0;
}

/** Every answer with its picks and points today, most picked (or best known) first. */
export interface Row {
  player: RosterPlayer;
  picks: number;
  points: number;
}

export function board(answers: readonly Answer[], counts: Counts): Row[] {
  const points = scoresFor(answers, counts);
  return answers
    .map(({ player }) => ({ player, picks: counts.picks[player.id] ?? 0, points: points.get(player.id)! }))
    .sort((a, b) => b.picks - a.picks);
}

/** The counts with `id` picked once more — scoring offline, or a pick the server has not counted yet. */
export function withPick(counts: Counts, id: string): Counts {
  return { total: counts.total + 1, picks: { ...counts.picks, [id]: (counts.picks[id] ?? 0) + 1 } };
}

/** Nobody but you: what the score falls back to when the live counts cannot be had. */
export const NO_COUNTS: Counts = { total: 0, picks: {} };
