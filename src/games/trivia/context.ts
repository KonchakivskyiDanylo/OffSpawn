import type { Bios } from '@/data/liquipedia/bios';
import type { Facts, HeadlineEvent } from '@/data/liquipedia/facts';
import type { Majors } from '@/data/liquipedia/majors';
import type { Org, Orgs } from '@/data/liquipedia/orgs';
import type { FameTier, Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { monthYear } from '@/lib/format';
import { disambiguator, namesakesOf, normalizeName } from '@/lib/text';

/** Trivia's settings, and the data indexed for its questions — see `engine.ts`. */

// ------------------------------------------------------------------ setup --

export type Level = 'easy' | 'medium' | 'hard';
export const LEVEL_IDS: readonly Level[] = ['easy', 'medium', 'hard'];
export const LEVEL_ICON: Record<Level, string> = { easy: '🟢', medium: '🟡', hard: '🔴' };
export const LEVEL_NAME: Record<Level, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

export type Theme = 'everything' | 'player' | 'fncs' | 'lan' | 'orgs' | 'countries';
export const THEME_IDS: readonly Theme[] = ['everything', 'player', 'fncs', 'lan', 'orgs', 'countries'];
export const THEME_NAME: Record<Theme, string> = {
  everything: 'Everything',
  player: 'One player',
  fncs: 'FNCS',
  lan: 'World Cup & Globals',
  orgs: 'Organisations',
  countries: 'Countries',
};

/** The topic themes a subject can belong to. Everything takes them all; One player goes by `about`. */
export type Topic = 'fncs' | 'lan' | 'orgs' | 'countries';

export const QUESTIONS = 10;
export const OPTIONS = 4;

/**
 * Which fame bands each level asks about, and how often.
 *
 * A question's fame is the least famous thing it names — its player, its
 * event, its organisation — so an Easy question is about a name every viewer
 * knows at an event everyone watched. Medium leans on the middle band with a
 * few easy ones in; Hard is the deep end with some middle ones for air.
 */
export const ACCEPT: Record<Level, Partial<Record<FameTier, number>>> = {
  easy: { easy: 1 },
  medium: { medium: 3, easy: 1 },
  hard: { hard: 3, medium: 1 },
};

// ------------------------------------------------------------------- data --

export interface TriviaData {
  roster: Roster;
  majors: Majors;
  facts: Facts;
  orgs: Orgs;
  /** Real names and dated org stints. Null when bios.json failed: its templates are dropped. */
  bios: Bios | null;
  /** "YYYY-MM-DD": events after it have not happened. Defaults to today. */
  on?: string;
  /**
   * Every nationality per player, when the caller has them. `roster.json`
   * carries only the first (the flag the site shows), so in the browser a
   * country question is about that flag; the check script passes the full
   * lists from `players.json` to prove no option is a second nationality.
   */
  nationalities?: ReadonlyMap<string, readonly string[]>;
}

/** Today as "YYYY-MM-DD", the form the events' dates are compared in. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

export const RANK: Record<FameTier, number> = { easy: 0, medium: 1, hard: 2 };
export const TIERS: readonly FameTier[] = ['easy', 'medium', 'hard'];
export const fameOf = (...tiers: FameTier[]): FameTier => TIERS[Math.max(0, ...tiers.map((tier) => RANK[tier]))];

/** One event a question can name: a regional FNCS grand final or one of Epic's LANs. */
export interface TriviaEvent {
  name: string;
  /** "FNCS 2024 Major 2: Europe", "Fortnite World Cup 2019 Solo". */
  title: string;
  /** The title with its month, for explanations. */
  dated: string;
  date: string;
  year: number;
  /** Players on one team: 1 solo, 2 duo, 3 trio, 4 squad. */
  size: number;
  region: string | null;
  lan: boolean;
  kind: HeadlineEvent['kind'];
  topic: 'fncs' | 'lan';
  fame: FameTier;
  field: { placement: number; players: string[] }[];
}

/**
 * The event's name as a question says it.
 *
 * Liquipedia's names changed shape with every season; in a question they
 * should read the same, without the "Grand Finals" every regional row carries
 * or the double spaces some do. A name with no year in it gets one, so the
 * 2020 Invitational is not mistaken for the 2022 one.
 */
export function eventTitle(name: string, year: number): string {
  const title = baseTitle(name);
  return /\d{4}/.test(title) ? title : `${title} (${year})`;
}

/** The title with its month, for an explanation: "FNCS Chapter 2 Season 5: Europe (Mar 2021)". */
export function eventDated(name: string, date: string): string {
  return `${baseTitle(name)} (${monthYear(date)})`;
}

function baseTitle(name: string): string {
  const s = name.replace(/\s{2,}/g, ' ').trim();
  let title: string;
  let m: RegExpExecArray | null;
  if ((m = /^C(\d+)S(\d+): FNCS - Grand Finals: (.+)$/.exec(s))) title = `FNCS Chapter ${m[1]} Season ${m[2]}: ${m[3]}`;
  else if ((m = /^FNCS: (.+?) - Grand Finals: (.+)$/.exec(s))) title = `FNCS ${m[1]}: ${m[2]}`;
  else if ((m = /^FNCS (\d{4}) - (.+?): (.+?) - Grand Finals$/.exec(s))) title = `FNCS ${m[1]} ${m[2]}: ${m[3]}`;
  else if ((m = /^FNCS (\d{4}) (.+?): (.+?) - Grand Finals$/.exec(s))) title = `FNCS ${m[1]} ${m[2]}: ${m[3]}`;
  else if ((m = /^FNCS: (\d{4}) Grand Royale - (.+)$/.exec(s))) title = `FNCS ${m[1]} Grand Royale: ${m[2]}`;
  else if ((m = /^Fortnite World Cup Finals - (Solo|Duos)$/.exec(s))) title = `Fortnite World Cup 2019 ${m[1]}`;
  else title = s.replace(/^FNCS: /, 'FNCS ').replace(/ - /g, ' ');
  return title;
}

/** Country names that take "the" in a sentence: "from the United States". */
const WITH_THE = new Set(['Middle East', 'United States', 'United Kingdom', 'Netherlands', 'Philippines', 'United Arab Emirates', 'Dominican Republic', 'Czech Republic', 'Cayman Islands', 'Cook Islands']);

/** A country or region as a sentence says it. */
export function inSentence(country: string): string {
  return WITH_THE.has(country) ? `the ${country}` : country;
}

const TEAM_SIZE: Record<string, number> = { Solo: 1, Duo: 2, Trio: 3, Squad: 4 };

/**
 * How famous an event is. The LANs are what everyone watched; the European
 * and North American finals are the ones most viewers follow; Brazil's next;
 * the other regions' are for the people who follow them.
 */
function eventFame(event: HeadlineEvent): FameTier {
  if (event.lan) return 'easy';
  if (event.region === 'Europe' || event.region === 'North America') return 'easy';
  if (event.region === 'South America') return 'medium';
  return 'hard';
}

/** Everything the templates read, indexed once per data load. */
export interface Ctx {
  data: TriviaData;
  on: string;
  year: number;
  byId: ReadonlyMap<string, RosterPlayer>;
  /** Players worth a question: not every one of the 4,600 hard-band rows is. */
  notable: readonly RosterPlayer[];
  isNotable: (id: string) => boolean;
  /** A handle, with the country or more when another player answers to it. */
  name: (id: string) => string;
  /** No other player answers to this handle, so it is shown bare. */
  plain: (id: string) => boolean;
  events: readonly TriviaEvent[];
  eventByName: ReadonlyMap<string, TriviaEvent>;
  regions: readonly string[];
  /** Region -> its countries, most players first. */
  countriesByRegion: ReadonlyMap<string, readonly string[]>;
  /** Organisations with a page and real prize money, richest first. */
  notableOrgs: readonly Org[];
  orgLabel: (id: string) => string;
  orgFame: (id: string) => FameTier;
  /** Every org a player has been at, from the bios and from orgs.json's who-ever-played lists. */
  orgsOf: (id: string) => ReadonlySet<string>;
  /** A player's placements at one event — more than one means Liquipedia lists them twice. */
  placementsAt: (id: string, event: string) => readonly number[];
  /** Who a player shared a placement with, across every event, and how often. */
  teammates: (id: string) => ReadonlyMap<string, number>;
  /** Regional FNCS grand finals played. */
  finalsPlayed: (id: string) => number;
  /** Notable players of one fame band, optionally of one region. */
  pool: (tier: FameTier, region?: string | null) => readonly RosterPlayer[];
  hasNationality: (id: string, country: string) => boolean;
}

export function buildCtx(data: TriviaData): Ctx {
  const { roster, majors, facts, orgs, bios } = data;
  const on = data.on ?? today();
  const byId = new Map(roster.players.map((player) => [player.id, player]));

  const appearances = (id: string) => majors.resultsFor(id).length;
  // A hard-band player with three majors or real prize money is someone a
  // follower of their region could know; the other few thousand are not.
  const notableIds = new Set(
    roster.players
      .filter((player) => player.tier !== 'hard' || appearances(player.id) >= 3 || player.earnings >= 20_000)
      .map((player) => player.id),
  );
  const notable = roster.players.filter((player) => notableIds.has(player.id));

  /*
   * A handle more than one player answers to needs telling apart, and the
   * site's usual way ("Cooper (United States, $806K)") would hand over the
   * answer to a prize-money question. Here: the country when that settles it,
   * else Liquipedia's own parenthetical, else the bare handle for the one
   * whose page has none. The country tag would give a country question away,
   * so those questions leave namesakes out (`plain`).
   */
  const namesakes = namesakesOf(roster.players);
  const name = (id: string) => {
    const player = byId.get(id);
    if (!player) return id.replace(/_/g, ' ');
    const others = (namesakes.get(normalizeName(player.name)) ?? []).filter((other) => other.id !== id);
    if (others.length === 0) return player.name;
    if (player.countryName && others.every((other) => other.countryName !== player.countryName)) return `${player.name} (${player.countryName})`;
    const tag = disambiguator(id);
    return tag ? `${player.name} (${tag})` : player.name;
  };
  const plain = (id: string) => !namesakes.has(normalizeName(byId.get(id)?.name ?? id));

  const events: TriviaEvent[] = [];
  for (const event of facts.events) {
    if (event.date > on) continue;
    if (event.kind !== 'fncs' && event.kind !== 'global' && event.kind !== 'lan') continue;
    const field = majors.fieldOf(event.name);
    if (field[0]?.placement !== 1) continue;
    events.push({
      name: event.name,
      title: eventTitle(event.name, event.year),
      dated: eventDated(event.name, event.date),
      date: event.date,
      year: event.year,
      size: (event.mode && TEAM_SIZE[event.mode]) || field[0].players.length,
      region: event.region,
      lan: event.lan,
      kind: event.kind,
      topic: event.lan ? 'lan' : 'fncs',
      fame: eventFame(event),
      field,
    });
  }
  const eventByName = new Map(events.map((event) => [event.name, event]));

  const countryCount = new Map<string, Map<string, number>>();
  for (const player of roster.players) {
    if (!player.region || !player.countryName) continue;
    let counts = countryCount.get(player.region);
    if (!counts) countryCount.set(player.region, (counts = new Map()));
    counts.set(player.countryName, (counts.get(player.countryName) ?? 0) + 1);
  }
  const countriesByRegion = new Map(
    [...countryCount].map(([region, counts]) => [
      region,
      [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([country]) => country),
    ]),
  );

  const notableOrgs = orgs.notable();
  const orgRank = new Map(notableOrgs.map((org, index) => [org.id, index]));
  const orgLabel = (id: string) => (orgs.get(id)?.name ?? id.replace(/_\((.*)\)$/, ' ($1)')).replace(/_/g, ' ');
  const orgFame = (id: string): FameTier => {
    const rank = orgRank.get(id);
    if (rank === undefined) return 'hard';
    return rank < 40 ? 'easy' : 'medium';
  };

  const ever = new Map<string, Set<string>>();
  for (const org of orgs.orgs) {
    for (const id of org.ever) {
      let set = ever.get(id);
      if (!set) ever.set(id, (set = new Set()));
      set.add(org.id);
    }
  }
  const orgsOfCache = new Map<string, Set<string>>();
  const orgsOf = (id: string) => {
    let set = orgsOfCache.get(id);
    if (!set) {
      set = new Set([...(bios?.orgsOf(id) ?? []), ...(ever.get(id) ?? [])]);
      orgsOfCache.set(id, set);
    }
    return set;
  };

  const placementsAt = (id: string, event: string) =>
    majors
      .resultsFor(id)
      .filter((result) => result.tournament.name === event)
      .map((result) => result.placement);

  const teammateCache = new Map<string, Map<string, number>>();
  const teammates = (id: string) => {
    let counts = teammateCache.get(id);
    if (!counts) {
      counts = new Map();
      for (const result of majors.resultsFor(id)) {
        for (const other of majors.finishers(result)) {
          if (other !== id) counts.set(other, (counts.get(other) ?? 0) + 1);
        }
      }
      teammateCache.set(id, counts);
    }
    return counts;
  };

  const finalsPlayed = (id: string) =>
    facts.of(id).played.filter((index) => {
      const event = facts.events[index];
      return event?.kind === 'fncs' && !event.lan && event.date <= on;
    }).length;

  const pools = new Map<string, RosterPlayer[]>();
  const pool = (tier: FameTier, region: string | null = null) => {
    const key = `${tier}|${region ?? ''}`;
    let list = pools.get(key);
    if (!list) {
      list = notable.filter((player) => player.tier === tier && (!region || player.region === region));
      pools.set(key, list);
    }
    return list;
  };

  const hasNationality = (id: string, country: string) => {
    if (byId.get(id)?.countryName === country) return true;
    return data.nationalities?.get(id)?.includes(country) ?? false;
  };

  return {
    data,
    on,
    year: Number(on.slice(0, 4)),
    byId,
    notable,
    isNotable: (id) => notableIds.has(id),
    name,
    plain,
    events,
    eventByName,
    regions: roster.regions,
    countriesByRegion,
    notableOrgs,
    orgLabel,
    orgFame,
    orgsOf,
    placementsAt,
    teammates,
    finalsPlayed,
    pool,
    hasNationality,
  };
}
