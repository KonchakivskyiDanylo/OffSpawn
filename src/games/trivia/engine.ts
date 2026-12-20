import type { GamePayloads, Outcome, Ref } from '@/analytics/types';
import type { Bios, Stint } from '@/data/liquipedia/bios';
import { COUNTRY_CODES } from '@/data/liquipedia/countries';
import type { Facts, HeadlineEvent } from '@/data/liquipedia/facts';
import type { Majors } from '@/data/liquipedia/majors';
import type { Org, Orgs } from '@/data/liquipedia/orgs';
import type { FameTier, Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { dayMonthYear, money, monthYear, ordinal, plural } from '@/lib/format';
import { makeRng, pick, sample, shuffle, type Rng } from '@/lib/rng';
import { disambiguator, namesakesOf, normalizeName } from '@/lib/text';

/**
 * Pure logic for Trivia: ten questions, four answers each.
 *
 * The user, 20 Dec 2026: "Do a trivia, but I need a lot of questions." A
 * hand-written bank would be a few hundred questions that go stale with the
 * next FNCS. These are generated: each template below is one question shape
 * ("Who won EVENT?", "Which organisation was X on in YEAR?") filled from the
 * Liquipedia export, so there are tens of thousands, every one is answered by
 * the data, and a data update refreshes them all without a line changing here.
 *
 * Every wrong option is checked against the same data so it can never also be
 * right; `scripts/check-trivia.ts` recomputes each answer independently.
 */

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
type Topic = 'fncs' | 'lan' | 'orgs' | 'countries';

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
const ACCEPT: Record<Level, Partial<Record<FameTier, number>>> = {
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

const RANK: Record<FameTier, number> = { easy: 0, medium: 1, hard: 2 };
const TIERS: readonly FameTier[] = ['easy', 'medium', 'hard'];
const fameOf = (...tiers: FameTier[]): FameTier => TIERS[Math.max(0, ...tiers.map((tier) => RANK[tier]))];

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

function buildCtx(data: TriviaData): Ctx {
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

// -------------------------------------------------------------- questions --

export type Kind =
  | 'country'
  | 'org-ever'
  | 'org-year'
  | 'real-name'
  | 'event-winner'
  | 'event-finish'
  | 'event-teammate'
  | 'fncs-titles'
  | 'fncs-first'
  | 'richest'
  | 'age'
  | 'region'
  | 'earnings-band'
  | 'best-year'
  | 'not-from'
  | 'most-finals'
  | 'lan-champion'
  | 'org-earnings'
  | 'org-now'
  | 'org-member'
  | 'title-partner'
  | 'first-million'
  | 'lan-winner-among';

/** What a question is about, in data terms — what the check script recomputes the answer from. */
export interface Ask {
  player?: string;
  event?: string;
  org?: string;
  year?: number;
  country?: string;
  /** A template's own switch: youngest / oldest, globals / world-cup, the richest's country. */
  variant?: string;
}

/** One question shape filled with one subject, before its options are drawn. */
export interface Subject {
  kind: Kind;
  /** Kind and subject: never twice in a round. */
  key: string;
  /**
   * What the question is really asking. Two questions in one group are near
   * duplicates ("Where did Peterbot finish at the 2024 Globals?" and "… Pollo
   * …" have one answer), so a round takes one.
   */
  group: string;
  /** Other groups it overlaps: "who played for Exceed?" answered Peterbot is also a question on Peterbot's orgs. */
  also?: readonly string[];
  fame: FameTier;
  topics: readonly Topic[];
  /** The players it is about, for One player and for spreading a round over many names. */
  about: readonly string[];
  ask: Ask;
}

export interface Option {
  /** A player id, an org id, a country, a number: what the check script compares. */
  id: string;
  label: string;
  /** A flag beside the option, where it gives nothing away. */
  flag?: { code: string | null; name: string | null };
}

export interface Question {
  kind: Kind;
  key: string;
  group: string;
  also?: readonly string[];
  fame: FameTier;
  topics: readonly Topic[];
  about: readonly string[];
  ask: Ask;
  text: string;
  options: Option[];
  /** Index of the right option. */
  answer: number;
  /** One line from the data, shown once the question is answered. */
  explanation: string;
}

/** What a template's builder returns: the answer and three wrong options, unshuffled. */
interface Draft {
  text: string;
  right: Option;
  wrong: Option[];
  explanation: string;
  /** Numbers and bands read best in order rather than shuffled. */
  ordered?: (a: Option, b: Option) => number;
  /** What the builder chose that the subject did not say: the country, youngest or oldest. */
  ask?: Ask;
}

interface Template {
  kind: Kind;
  /** Needs bios.json. */
  bios?: boolean;
  subjects: (ctx: Ctx) => Subject[];
  build: (ctx: Ctx, subject: Subject, rng: Rng) => Draft | null;
}

// ---------------------------------------------------------------- helpers --

const playerOption = (ctx: Ctx, id: string, flag = true): Option => {
  const player = ctx.byId.get(id);
  return {
    id,
    label: ctx.name(id),
    ...(flag && player ? { flag: { code: player.country, name: player.countryName } } : {}),
  };
};

const countryOption = (country: string): Option => ({
  id: country,
  label: country,
  flag: { code: COUNTRY_CODES[country] ?? null, name: country },
});

const orgOption = (ctx: Ctx, id: string): Option => ({ id, label: ctx.orgLabel(id) });

/** "Peterbot & Pollo", "Merstach, Queasy & SwizzY". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/** "Peterbot and Pollo", for a sentence rather than a button. */
function andNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const teamKey = (ids: readonly string[]) => [...ids].sort().join('+');

/** A team as one option: its players' handles, the key its sorted ids. */
const teamOption = (ctx: Ctx, ids: readonly string[]): Option => ({
  id: teamKey(ids),
  label: listNames(ids.map(ctx.name)),
  ...(ids.length === 1 ? { flag: { code: ctx.byId.get(ids[0])?.country ?? null, name: ctx.byId.get(ids[0])?.countryName ?? null } } : {}),
});

/** A placement whose every player has a roster row, and that is one whole team rather than a tie. */
function wholeTeam(ctx: Ctx, event: TriviaEvent, players: readonly string[]): boolean {
  return (
    players.length === event.size &&
    new Set(players).size === players.length &&
    players.every((id) => ctx.byId.has(id))
  );
}

/** The `count` first items of `items` whose key is new, in order. */
function distinctBy<T>(items: readonly T[], key: (item: T) => string, count: number, taken: Set<string>): T[] {
  const out: T[] = [];
  for (const item of items) {
    if (out.length === count) break;
    const k = key(item);
    if (taken.has(k)) continue;
    taken.add(k);
    out.push(item);
  }
  return out;
}

/** Three wrong options from `candidates`, shuffled, none with the right one's id or label. */
function threeFrom(rng: Rng, right: Option, candidates: readonly Option[]): Option[] | null {
  const taken = new Set([right.id, `label:${right.label.toLowerCase()}`]);
  const out: Option[] = [];
  for (const option of shuffle(rng, candidates)) {
    if (out.length === 3) break;
    if (taken.has(option.id) || taken.has(`label:${option.label.toLowerCase()}`)) continue;
    taken.add(option.id);
    taken.add(`label:${option.label.toLowerCase()}`);
    out.push(option);
  }
  return out.length === 3 ? out : null;
}

const byNumber = (a: Option, b: Option) => Number(a.id) - Number(b.id);

/**
 * Numbers near `answer` as wrong options: the closest few on a log scale, so
 * a 3rd place is set against 2nd, 5th and 6th rather than 87th.
 */
function nearNumbers(rng: Rng, answer: number, candidates: readonly number[], keep = 6): number[] {
  const others = [...new Set(candidates)].filter((n) => n !== answer && n >= 0);
  const distance = (n: number) => Math.abs(Math.log(n + 1) - Math.log(answer + 1)) + rng() * 0.05;
  return sample(
    rng,
    others
      .map((n) => ({ n, d: distance(n) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, keep)
      .map((entry) => entry.n),
    3,
  );
}

/** The dates of one stint as a phrase: "from Apr 2021 to Jun 2022", "since Dec 2024". */
function stintPhrase(stints: readonly Stint[], current: boolean): string {
  const from = stints.map((stint) => stint.from).filter((d): d is string => Boolean(d)).sort()[0];
  const ends = stints.map((stint) => stint.to);
  const to = ends.includes(null) ? null : ends.filter((d): d is string => Boolean(d)).sort().pop();
  if (from && to) return ` from ${monthYear(from)} to ${monthYear(to)}`;
  if (from && current) return ` since ${monthYear(from)}`;
  if (from) return ` from ${monthYear(from)}`;
  if (to) return ` until ${monthYear(to)}`;
  return '';
}

function stintsAt(ctx: Ctx, player: string, org: string): Stint[] {
  return (ctx.data.bios?.stintsOf(player) ?? []).filter((stint) => stint.org === org);
}

const isCurrent = (ctx: Ctx, player: string, org: string) => ctx.data.orgs.get(org)?.current.includes(player) ?? false;

/**
 * Notable organisations a player was never at, closest to their region first.
 * Wrong answers to "which organisation…" must be places they never played.
 */
function strangerOrgs(ctx: Ctx, player: string, region: string | null): Option[] {
  const theirs = ctx.orgsOf(player);
  const free = ctx.notableOrgs.filter((org) => !theirs.has(org.id) && !org.ever.includes(player));
  const local = free.filter((org) => org.region === region).slice(0, 24);
  return (local.length >= 6 ? local : free.slice(0, 40)).map((org) => orgOption(ctx, org.id));
}

/** Up to `count` others from the same pool as `anchor`, for a which-of-these-four question. */
function companions(
  rng: Rng,
  pool: readonly RosterPlayer[],
  anchor: string,
  count: number,
  keep: (player: RosterPlayer) => boolean,
): RosterPlayer[] {
  const handles = new Set([normalizeName(pool.find((p) => p.id === anchor)?.name ?? anchor)]);
  const out: RosterPlayer[] = [];
  for (const player of shuffle(rng, pool)) {
    if (out.length === count) break;
    if (player.id === anchor || !keep(player)) continue;
    const handle = normalizeName(player.name);
    if (handles.has(handle)) continue;
    handles.add(handle);
    out.push(player);
  }
  return out.length === count ? out : [];
}

// -------------------------------------------------------------- templates --

/** 1. Which country does X represent? */
const country: Template = {
  kind: 'country',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.countryName && player.region && ctx.plain(player.id))
      .map((player) => ({
        kind: 'country',
        key: `country:${player.id}`,
        group: `country:${player.id}`,
        fame: player.tier,
        topics: ['countries'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const answer = player.countryName!;
    // Wrong answers from the player's own region, its biggest countries first:
    // a French player is set against Germany and Poland, not Fiji.
    const local = (ctx.countriesByRegion.get(player.region!) ?? []).slice(0, 12);
    const candidates = (local.length >= 5 ? local : [...local, ...(ctx.countriesByRegion.get('Europe') ?? []).slice(0, 10)])
      .filter((name) => !ctx.hasNationality(player.id, name))
      .map(countryOption);
    const wrong = threeFrom(rng, countryOption(answer), candidates);
    if (!wrong) return null;
    return {
      text: `Which country does ${ctx.name(player.id)} represent?`,
      right: countryOption(answer),
      wrong,
      explanation: `${ctx.name(player.id)} represents ${inSentence(answer)} and competes in ${inSentence(player.region!)}.`,
    };
  },
};

/** 12. Which region does X compete in? */
const region: Template = {
  kind: 'region',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.region && ctx.plain(player.id))
      .map((player) => ({
        kind: 'region',
        key: `region:${player.id}`,
        group: `region:${player.id}`,
        fame: player.tier,
        topics: ['countries'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const right: Option = { id: player.region!, label: player.region! };
    const wrong = threeFrom(
      rng,
      right,
      ctx.regions.map((name) => ({ id: name, label: name })),
    );
    if (!wrong) return null;
    return {
      text: `Which region does ${ctx.name(player.id)} compete in?`,
      right,
      wrong,
      explanation: `${ctx.name(player.id)}${player.countryName ? `, from ${inSentence(player.countryName)},` : ''} competes in ${inSentence(player.region!)}.`,
    };
  },
};

/** 15. Which of these players does not represent COUNTRY? The odd one out is the subject. */
const notFrom: Template = {
  kind: 'not-from',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.countryName && player.region && ctx.plain(player.id))
      .map((player) => ({
        kind: 'not-from',
        key: `not-from:${player.id}`,
        group: `country:${player.id}`,
        fame: player.tier,
        topics: ['countries'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const odd = ctx.byId.get(subject.ask.player!)!;
    const pool = ctx.pool(odd.tier, odd.region);
    // A country of the same region with three players of the same fame: three
    // Germans and a Pole, not three Germans and a Brazilian.
    const countries = (ctx.countriesByRegion.get(odd.region!) ?? []).filter(
      (name) =>
        !ctx.hasNationality(odd.id, name) &&
        pool.filter((player) => player.countryName === name && player.id !== odd.id).length >= 3,
    );
    if (countries.length === 0) return null;
    const target = pick(rng, countries.slice(0, 6));
    const three = companions(rng, pool, odd.id, 3, (player) => player.countryName === target && ctx.plain(player.id));
    if (three.length !== 3) return null;
    return {
      text: `Which of these players does not represent ${inSentence(target)}?`,
      right: playerOption(ctx, odd.id, false),
      wrong: three.map((player) => playerOption(ctx, player.id, false)),
      explanation: `${ctx.name(odd.id)} represents ${inSentence(odd.countryName!)}; ${andNames(three.map((p) => ctx.name(p.id)))} represent ${inSentence(target)}.`,
      ask: { country: target },
    };
  },
};

/** 4. What is X's real name? */
const realName: Template = {
  kind: 'real-name',
  bios: true,
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => {
        const real = ctx.data.bios?.realName(player.id);
        return real && normalizeName(real) !== normalizeName(player.name);
      })
      .map((player) => ({
        kind: 'real-name',
        key: `real-name:${player.id}`,
        group: `real-name:${player.id}`,
        fame: player.tier,
        topics: [],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const bios = ctx.data.bios!;
    const player = ctx.byId.get(subject.ask.player!)!;
    const answer = bios.realName(player.id)!;
    const words = answer.split(/\s+/).length;
    const nameOf = (other: RosterPlayer) => bios.realName(other.id);
    // Names from the same country, and the same number of words where there
    // are enough: "Peter Kata" among three two-word American names.
    const sameCountry = ctx.data.roster.players.filter(
      (other) => other.id !== player.id && other.countryName === player.countryName && nameOf(other),
    );
    const shaped = sameCountry.filter((other) => nameOf(other)!.split(/\s+/).length === words);
    const pool = shaped.length >= 6 ? shaped : sameCountry.length >= 6 ? sameCountry : ctx.notable.filter((other) => other.region === player.region && other.id !== player.id && nameOf(other));
    const right: Option = { id: answer, label: answer };
    const wrong = threeFrom(
      rng,
      right,
      sample(rng, pool, 40)
        .map((other) => nameOf(other)!)
        .filter((name) => normalizeName(name) !== normalizeName(answer))
        .map((name) => ({ id: name, label: name })),
    );
    if (!wrong) return null;
    return {
      text: `What is ${ctx.name(player.id)}'s real name?`,
      right,
      wrong,
      explanation: `${answer} competes as ${ctx.name(player.id)}${player.countryName ? `, for ${inSentence(player.countryName)}` : ''}.`,
    };
  },
};

/** 2. Which organisation has X played for? One subject per player and org they were at. */
const orgEver: Template = {
  kind: 'org-ever',
  subjects: (ctx) =>
    ctx.notable.flatMap((player) =>
      [...ctx.orgsOf(player.id)]
        .filter((org) => ctx.data.orgs.get(org)?.hasPage)
        .map(
          (org): Subject => ({
            kind: 'org-ever',
            key: `org-ever:${player.id}:${org}`,
            group: `org:${player.id}`,
            fame: fameOf(player.tier, ctx.orgFame(org)),
            topics: ['orgs'],
            about: [player.id],
            ask: { player: player.id, org },
          }),
        ),
    ),
  build(ctx, subject, rng) {
    const { player: id, org } = subject.ask as { player: string; org: string };
    const player = ctx.byId.get(id)!;
    const wrong = threeFrom(rng, orgOption(ctx, org), strangerOrgs(ctx, id, player.region));
    if (!wrong) return null;
    return {
      text: `Which organisation has ${ctx.name(id)} played for?`,
      right: orgOption(ctx, org),
      wrong,
      explanation: `${ctx.name(id)} ${isCurrent(ctx, id, org) ? 'plays' : 'played'} for ${ctx.orgLabel(org)}${stintPhrase(stintsAt(ctx, id, org), isCurrent(ctx, id, org))}.`,
    };
  },
};

const YEAR_START = (year: number) => `${year}-01-01`;
const YEAR_END = (year: number) => `${year}-12-31`;
const DAY = 86_400_000;

/**
 * The org a player was on in `year`, when the record says so beyond doubt:
 * exactly one stint touching the year, with both its ends known (or still
 * running), covering at least two months of it. Any stint with an unknown
 * end, any org the who-ever-played lists name without a dated stint, makes
 * the year unanswerable rather than guessed.
 */
export function orgInYear(ctx: Ctx, player: string, year: number): { org: string; stint: Stint } | null {
  const bios = ctx.data.bios;
  if (!bios?.dated) return null;
  const stints = bios.stintsOf(player);
  if ([...ctx.orgsOf(player)].some((org) => !stints.some((stint) => stint.org === org))) return null;
  const start = YEAR_START(year);
  const end = YEAR_END(year);
  const touching = stints.filter((stint) => {
    const from = stint.from ?? '0000-00-00';
    const to = stint.to ?? (isCurrent(ctx, player, stint.org) ? ctx.on : '9999-12-31');
    return from <= end && to >= start;
  });
  if (touching.length !== 1) return null;
  const [stint] = touching;
  if (!stint.from) return null;
  const to = stint.to ?? (isCurrent(ctx, player, stint.org) ? ctx.on : null);
  if (!to) return null;
  const overlap = (Date.parse(to < end ? to : end) - Date.parse(stint.from > start ? stint.from : start)) / DAY;
  if (overlap < 60) return null;
  if (!ctx.data.orgs.get(stint.org)?.hasPage) return null;
  return { org: stint.org, stint };
}

/** 3. Which organisation was X on in YEAR? */
const orgYear: Template = {
  kind: 'org-year',
  bios: true,
  subjects: (ctx) => {
    if (!ctx.data.bios?.dated) return [];
    const out: Subject[] = [];
    for (const player of ctx.notable) {
      for (let year = 2018; year <= ctx.year; year++) {
        const found = orgInYear(ctx, player.id, year);
        if (!found) continue;
        out.push({
          kind: 'org-year',
          key: `org-year:${player.id}:${year}`,
          group: `org:${player.id}`,
          fame: fameOf(player.tier, ctx.orgFame(found.org)),
          topics: ['orgs'],
          about: [player.id],
          ask: { player: player.id, year, org: found.org },
        });
      }
    }
    return out;
  },
  build(ctx, subject, rng) {
    const { player: id, year, org } = subject.ask as { player: string; year: number; org: string };
    const player = ctx.byId.get(id)!;
    // The player's other orgs make the best wrong answers — they were there,
    // just not that year, which `orgInYear` has already made sure of.
    const own = [...ctx.orgsOf(id)]
      .filter((other) => other !== org && ctx.data.orgs.get(other)?.hasPage)
      .map((other) => orgOption(ctx, other));
    const right = orgOption(ctx, org);
    const mine = shuffle(rng, own).slice(0, 2);
    const rest = threeFrom(rng, right, [...strangerOrgs(ctx, id, player.region)].filter((o) => !mine.some((m) => m.id === o.id)));
    if (!rest) return null;
    const wrong = [...mine, ...rest].slice(0, 3);
    const stint = orgInYear(ctx, id, year)!.stint;
    return {
      text: `Which organisation was ${ctx.name(id)} on in ${year}?`,
      right,
      wrong,
      explanation: `${ctx.name(id)} was on ${ctx.orgLabel(org)}${stintPhrase([stint], isCurrent(ctx, id, org))}.`,
    };
  },
};

/** The one org a player is on today, when orgs.json and the roster agree on it. */
export function currentOrg(ctx: Ctx, player: string): string | null {
  const team = ctx.byId.get(player)?.team;
  if (!team) return null;
  const current = ctx.data.orgs.orgs.filter((org) => org.current.includes(player));
  if (current.length !== 1 || !current[0].hasPage) return null;
  const flat = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  return flat(ctx.orgLabel(current[0].id)) === flat(team) ? current[0].id : null;
}

/** Extra: Which organisation does X play for now? */
const orgNow: Template = {
  kind: 'org-now',
  subjects: (ctx) =>
    ctx.notable.flatMap((player): Subject[] => {
      const org = currentOrg(ctx, player.id);
      return org
        ? [
            {
              kind: 'org-now',
              key: `org-now:${player.id}`,
              group: `org:${player.id}`,
              fame: fameOf(player.tier, ctx.orgFame(org)),
              topics: ['orgs'],
              about: [player.id],
              ask: { player: player.id, org },
            },
          ]
        : [];
    }),
  build(ctx, subject, rng) {
    const { player: id, org } = subject.ask as { player: string; org: string };
    const player = ctx.byId.get(id)!;
    const right = orgOption(ctx, org);
    // Former orgs first: "which of these is their team now" is a real question
    // when two of the others are teams they used to be on.
    const former = [...ctx.orgsOf(id)]
      .filter((other) => other !== org && ctx.data.orgs.get(other)?.hasPage && !isCurrent(ctx, id, other))
      .map((other) => orgOption(ctx, other));
    const mine = shuffle(rng, former).slice(0, 2);
    const rest = threeFrom(rng, right, strangerOrgs(ctx, id, player.region).filter((o) => !mine.some((m) => m.id === o.id)));
    if (!rest) return null;
    return {
      text: `Which organisation does ${ctx.name(id)} play for now?`,
      right,
      wrong: [...mine, ...rest].slice(0, 3),
      explanation: `${ctx.name(id)} plays for ${ctx.orgLabel(org)}${stintPhrase(stintsAt(ctx, id, org).slice(-1), true)}.`,
    };
  },
};

/** Extra: Which of these players has played for ORG? */
const orgMember: Template = {
  kind: 'org-member',
  subjects: (ctx) =>
    ctx.notableOrgs.slice(0, 120).flatMap((org) =>
      org.ever
        .filter((id) => ctx.isNotable(id))
        .map(
          (id): Subject => ({
            kind: 'org-member',
            key: `org-member:${org.id}:${id}`,
            group: `org-member:${org.id}`,
            also: [`org:${id}`],
            fame: fameOf(ctx.byId.get(id)!.tier, ctx.orgFame(org.id)),
            topics: ['orgs'],
            about: [id],
            ask: { player: id, org: org.id },
          }),
        ),
    ),
  build(ctx, subject, rng) {
    const { player: id, org } = subject.ask as { player: string; org: string };
    const player = ctx.byId.get(id)!;
    const members = new Set([...(ctx.data.orgs.get(org)?.ever ?? []), ...(ctx.data.bios?.membersOf(org).keys() ?? [])]);
    const three = companions(rng, ctx.pool(player.tier, player.region), id, 3, (other) => !members.has(other.id) && !ctx.orgsOf(other.id).has(org));
    if (three.length !== 3) return null;
    return {
      text: `Which of these players has played for ${ctx.orgLabel(org)}?`,
      right: playerOption(ctx, id),
      wrong: three.map((other) => playerOption(ctx, other.id)),
      explanation: `${ctx.name(id)} ${isCurrent(ctx, id, org) ? 'plays' : 'played'} for ${ctx.orgLabel(org)}${stintPhrase(stintsAt(ctx, id, org), isCurrent(ctx, id, org))}.`,
    };
  },
};

/** 18. Which of these organisations has won the most prize money? */
const orgEarnings: Template = {
  kind: 'org-earnings',
  subjects: (ctx) =>
    ctx.notableOrgs.slice(0, 150).map((org) => ({
      kind: 'org-earnings',
      key: `org-earnings:${org.id}`,
      group: 'org-earnings',
      fame: ctx.orgFame(org.id),
      topics: ['orgs'],
      about: [],
      ask: { org: org.id },
    })),
  build(ctx, subject, rng) {
    const orgs = ctx.notableOrgs;
    const index = orgs.findIndex((org) => org.id === subject.ask.org);
    // Neighbours in the money table, so four orgs of a size: FaZe against NRG,
    // not FaZe against a team with $100K.
    const window = orgs.slice(Math.max(0, index - 12), index + 13).filter((org) => org.id !== subject.ask.org);
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [orgs[index], ...sample(rng, window, 3)];
      const sorted = [...four].sort((a, b) => b.earnings - a.earnings);
      if (sorted[0].earnings < sorted[1].earnings * 1.1) continue;
      if (new Set(four.map((org) => ctx.orgLabel(org.id).toLowerCase())).size !== 4) continue;
      return {
        text: 'Which of these organisations has won the most Fortnite prize money?',
        right: orgOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((org) => orgOption(ctx, org.id)),
        explanation: `${ctx.orgLabel(sorted[0].id)} has won ${money(sorted[0].earnings)}; ${ctx.orgLabel(sorted[1].id)} is next with ${money(sorted[1].earnings)}.`,
      };
    }
    return null;
  },
};

/** "Which duo won…", "Who won…": the question names the team size it wants. */
function whoWon(event: TriviaEvent): string {
  return event.size === 1 ? 'Who' : event.size === 2 ? 'Which duo' : event.size === 3 ? 'Which trio' : 'Which squad';
}

/** Whole teams at an event from `from` to `to` place, best first. */
function teamsAt(ctx: Ctx, event: TriviaEvent, from: number, to: number): string[][] {
  return event.field
    .filter((entry) => entry.placement >= from && entry.placement <= to && wholeTeam(ctx, event, entry.players))
    .map((entry) => entry.players);
}

function winnerSubject(ctx: Ctx, event: TriviaEvent, kind: Kind, key: string, variant?: string, topic?: Topic): Subject | null {
  const winners = event.field[0];
  if (winners.placement !== 1 || !wholeTeam(ctx, event, winners.players)) return null;
  // The only team on 1st: two teams there would be a tie the question cannot ask about.
  if (event.field.filter((entry) => entry.placement === 1).length !== 1) return null;
  return {
    kind,
    key,
    group: `winner:${event.name}`,
    fame: fameOf(event.fame, ...winners.players.map((id) => ctx.byId.get(id)!.tier)),
    topics: [topic ?? event.topic],
    about: winners.players,
    ask: { event: event.name, ...(variant ? { variant } : {}) },
  };
}

function winnerDraft(ctx: Ctx, event: TriviaEvent, text: string, rng: Rng, rivals: string[][] = []): Draft | null {
  const winners = event.field[0].players;
  const right = teamOption(ctx, winners);
  const near = teamsAt(ctx, event, 2, 10);
  const candidates = [...near, ...(near.length < 3 ? teamsAt(ctx, event, 11, 25) : []), ...rivals]
    // No wrong team may share a player with the winners: "Peterbot & Cold"
    // against "Peterbot & Pollo" would be a trap, not a question.
    .filter((team) => !team.some((id) => winners.includes(id)))
    .map((team) => teamOption(ctx, team));
  const wrong = threeFrom(rng, right, candidates);
  if (!wrong) return null;
  const second = event.field.find((entry) => entry.placement === 2 && wholeTeam(ctx, event, entry.players));
  return {
    text,
    right,
    wrong,
    explanation: `${andNames(winners.map(ctx.name))} won ${event.dated}${second ? `; ${andNames(second.players.map(ctx.name))} finished 2nd` : ''}.`,
  };
}

/** 5. Who won EVENT? */
const eventWinner: Template = {
  kind: 'event-winner',
  subjects: (ctx) =>
    ctx.events.flatMap((event) => {
      const subject = winnerSubject(ctx, event, 'event-winner', `event-winner:${event.name}`);
      return subject ? [subject] : [];
    }),
  build(ctx, subject, rng) {
    const event = ctx.eventByName.get(subject.ask.event!)!;
    return winnerDraft(ctx, event, `${whoWon(event)} won ${event.title}?`, rng);
  },
};

/**
 * 17. The headline champions, asked the way people say them: the most recent
 * Global Championship, the first one, the World Cup, and the latest final in
 * each region. They share a group with "Who won EVENT?" on the same event.
 */
const lanChampion: Template = {
  kind: 'lan-champion',
  subjects: (ctx) => {
    const out: Subject[] = [];
    const globals = ctx.events.filter((event) => event.kind === 'global').sort((a, b) => (a.date < b.date ? -1 : 1));
    const add = (event: TriviaEvent | undefined, variant: string, topic?: Topic) => {
      if (!event) return;
      const subject = winnerSubject(ctx, event, 'lan-champion', `lan-champion:${variant}`, variant, topic);
      if (subject) out.push(subject);
    };
    add(globals[globals.length - 1], 'latest-global');
    if (globals.length > 1) add(globals[0], 'first-global');
    add(ctx.events.find((event) => /World Cup Finals - Solo/.test(event.name)), 'world-cup-solo');
    add(ctx.events.find((event) => /World Cup Finals - Duos/.test(event.name)), 'world-cup-duos');
    for (const name of ctx.regions) {
      const finals = ctx.events.filter((event) => !event.lan && event.region === name);
      const latest = finals.reduce<string>((max, event) => (event.date > max ? event.date : max), '');
      const last = finals.filter((event) => event.date === latest);
      // NA East and West on one weekend: "the most recent NA final" would be two events.
      if (last.length === 1) add(last[0], `latest-final:${name}`, 'fncs');
    }
    return out;
  },
  build(ctx, subject, rng) {
    const event = ctx.eventByName.get(subject.ask.event!)!;
    const variant = subject.ask.variant!;
    const who = whoWon(event);
    let text: string;
    if (variant === 'latest-global') text = `${who} won the most recent FNCS Global Championship?`;
    else if (variant === 'first-global') text = `${who} won the first FNCS Global Championship, in ${event.year}?`;
    else if (variant === 'world-cup-solo') text = 'Who won the 2019 Fortnite World Cup Solo final?';
    else if (variant === 'world-cup-duos') text = 'Which duo won the 2019 Fortnite World Cup Duos final?';
    else text = `${who} won the most recent FNCS grand final in ${inSentence(variant.slice('latest-final:'.length))}?`;
    // Other Globals champions are the best wrong answers to a Globals question.
    const rivals =
      event.kind === 'global'
        ? ctx.events
            .filter((other) => other.kind === 'global' && other.name !== event.name && other.size === event.size)
            .map((other) => other.field[0].players)
            .filter((team) => wholeTeam(ctx, event, team))
        : [];
    return winnerDraft(ctx, event, text, rng, rivals);
  },
};

/** Every whole team at an event down to `depth`, with its placement. */
function playerFinishes(ctx: Ctx, depth: number): { event: TriviaEvent; placement: number; team: string[] }[] {
  const out: { event: TriviaEvent; placement: number; team: string[] }[] = [];
  for (const event of ctx.events) {
    for (const entry of event.field) {
      if (entry.placement > depth) break;
      if (!wholeTeam(ctx, event, entry.players)) continue;
      out.push({ event, placement: entry.placement, team: entry.players });
    }
  }
  return out;
}

/** 6. Where did X finish at EVENT? */
const eventFinish: Template = {
  kind: 'event-finish',
  subjects: (ctx) =>
    // The top 20: "27th, 28th, 29th or 30th?" is a coin toss, not a question.
    playerFinishes(ctx, 20).flatMap(({ event, team }) =>
      team
        .filter((id) => ctx.isNotable(id) && ctx.placementsAt(id, event.name).length === 1)
        .map(
          (id): Subject => ({
            kind: 'event-finish',
            key: `event-finish:${event.name}:${id}`,
            group: `finish:${event.name}:${teamKey(team)}`,
            fame: fameOf(event.fame, ctx.byId.get(id)!.tier),
            topics: [event.topic],
            about: [id],
            ask: { player: id, event: event.name },
          }),
        ),
    ),
  build(ctx, subject, rng) {
    const { player: id, event: name } = subject.ask as { player: string; event: string };
    const event = ctx.eventByName.get(name)!;
    const placement = ctx.placementsAt(id, name)[0];
    const deepest = event.field[event.field.length - 1].placement;
    const ladder = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 18, 20, 25, 30, 35, 40, 45, 50].filter((n) => n <= Math.max(deepest, 10));
    const wrong = nearNumbers(rng, placement, [...ladder, ...event.field.map((entry) => entry.placement)]);
    if (wrong.length !== 3) return null;
    const team = event.field.find((entry) => entry.placement === placement)!.players.filter((other) => other !== id);
    const option = (n: number): Option => ({ id: String(n), label: ordinal(n) });
    return {
      text: `Where did ${ctx.name(id)} finish at ${event.title}?`,
      right: option(placement),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation: `${ctx.name(id)} finished ${ordinal(placement)} at ${event.dated}${team.length ? ` with ${andNames(team.map(ctx.name))}` : ''}.`,
    };
  },
};

/** 7. Who was X's teammate at EVENT? */
const eventTeammate: Template = {
  kind: 'event-teammate',
  subjects: (ctx) =>
    playerFinishes(ctx, 50)
      .filter(({ event }) => event.size > 1)
      .flatMap(({ event, team }) =>
        team.flatMap((id) =>
          !ctx.isNotable(id) || ctx.placementsAt(id, event.name).length !== 1
            ? []
            : team
                .filter((other) => other !== id)
                .map(
                  (other): Subject => ({
                    kind: 'event-teammate',
                    key: `event-teammate:${event.name}:${id}:${other}`,
                    group: `finish:${event.name}:${teamKey(team)}`,
                    fame: fameOf(event.fame, ctx.byId.get(id)!.tier, ctx.byId.get(other)!.tier),
                    topics: [event.topic],
                    about: [id, other],
                    ask: { player: id, event: event.name, variant: other },
                  }),
                ),
        ),
      ),
  build(ctx, subject, rng) {
    const { player: id, event: name, variant: mate } = subject.ask as { player: string; event: string; variant: string };
    const event = ctx.eventByName.get(name)!;
    const placement = ctx.placementsAt(id, name)[0];
    const team = event.field.find((entry) => entry.placement === placement)!.players;
    // Their partners from other events, who were not on the team this time,
    // are the wrong answers that need knowing; players near them on the board
    // fill the rest.
    const usual = [...ctx.teammates(id)]
      .sort((a, b) => b[1] - a[1])
      .map(([other]) => other)
      .filter((other) => !team.includes(other) && ctx.byId.has(other));
    const nearby = event.field
      .filter((entry) => Math.abs(entry.placement - placement) <= 12 && entry.placement !== placement)
      .flatMap((entry) => entry.players)
      .filter((other) => !team.includes(other) && ctx.byId.has(other));
    const handle = (other: string) => normalizeName(ctx.name(other));
    const taken = new Set(team.map(handle));
    const fromUsual = distinctBy(shuffle(rng, usual.slice(0, 6)), handle, 2, taken);
    const fromNear = distinctBy(shuffle(rng, nearby), handle, 3 - fromUsual.length, taken);
    const wrong = [...fromUsual, ...fromNear];
    if (wrong.length !== 3) return null;
    const others = team.filter((other) => other !== id);
    return {
      text: event.size === 2 ? `Who was ${ctx.name(id)}'s duo partner at ${event.title}?` : `Who was on ${ctx.name(id)}'s team at ${event.title}?`,
      right: playerOption(ctx, mate),
      wrong: wrong.map((other) => playerOption(ctx, other)),
      explanation: `${andNames([id, ...others].map(ctx.name))} finished ${ordinal(placement)} at ${event.dated}.`,
    };
  },
};

/** A player's regional FNCS titles from facts.json, oldest first. */
function regionalTitles(ctx: Ctx, id: string): HeadlineEvent[] {
  const { facts } = ctx.data;
  return facts
    .of(id)
    .won.map((index) => facts.events[index])
    .filter((event) => event && event.kind === 'fncs' && !event.lan && event.date <= ctx.on)
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}

/** "2022, 2024 ×2, 2025 ×2". */
function yearsList(years: readonly number[]): string {
  const counts = new Map<number, number>();
  for (const year of years) counts.set(year, (counts.get(year) ?? 0) + 1);
  return [...counts].map(([year, n]) => (n > 1 ? `${year} ×${n}` : String(year))).join(', ');
}

/** 8. How many FNCS titles has X won? */
const fncsTitles: Template = {
  kind: 'fncs-titles',
  subjects: (ctx) =>
    ctx.notable
      // Zero is a fine answer for a famous name with eight finals behind them ("has Clix ever won one?"), and a dull one for the rest.
      .filter((player) => player.fncsWins > 0 || (player.tier === 'easy' && ctx.finalsPlayed(player.id) >= 8))
      .map((player) => ({
        kind: 'fncs-titles',
        key: `fncs-titles:${player.id}`,
        group: `fncs-titles:${player.id}`,
        fame: player.tier,
        topics: ['fncs'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const n = player.fncsWins;
    const wrong = nearNumbers(rng, n, [0, 1, 2, 3, 4, 5, 6, 7, 8, n + 1, n + 2, n + 3, n - 1, n - 2], 5);
    if (wrong.length !== 3) return null;
    const option = (count: number): Option => ({ id: String(count), label: String(count) });
    const titles = regionalTitles(ctx, player.id);
    const when = titles.length === n && n > 0 ? ` (${yearsList(titles.map((event) => event.year))})` : '';
    return {
      text: `How many FNCS titles has ${ctx.name(player.id)} won?`,
      right: option(n),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation:
        n === 0
          ? `${ctx.name(player.id)} has not won a regional FNCS grand final.`
          : `${ctx.name(player.id)} has won ${plural(n, 'FNCS title')}${when}.`,
    };
  },
};

/** 9. In which year did X win their first FNCS? */
const fncsFirst: Template = {
  kind: 'fncs-first',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.fncsWins > 0 && regionalTitles(ctx, player.id).length > 0)
      .map((player) => ({
        kind: 'fncs-first',
        key: `fncs-first:${player.id}`,
        group: `fncs-first:${player.id}`,
        fame: player.tier,
        topics: ['fncs'],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const id = subject.ask.player!;
    const first = regionalTitles(ctx, id)[0];
    const years = Array.from({ length: ctx.year - 2019 + 1 }, (_, i) => 2019 + i);
    const wrong = nearNumbers(rng, first.year, years, 5);
    if (wrong.length !== 3) return null;
    const option = (year: number): Option => ({ id: String(year), label: String(year) });
    const partners = [...ctx.data.facts.wonAt(first.index)].filter((other) => other !== id && ctx.byId.has(other));
    return {
      text: `In which year did ${ctx.name(id)} win their first FNCS?`,
      right: option(first.year),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation: `${ctx.name(id)}'s first FNCS title was ${eventDated(first.name, first.date)}${partners.length ? `, with ${andNames(partners.map(ctx.name))}` : ''}.`,
    };
  },
};

/** FNCS titles a player shared with each partner, recounted from the winners of each final. */
function titlePartners(ctx: Ctx, id: string): [string, number][] {
  const counts = new Map<string, number>();
  for (const event of regionalTitles(ctx, id)) {
    for (const other of ctx.data.facts.wonAt(event.index)) if (other !== id) counts.set(other, (counts.get(other) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
}

/** Extra: Who has X won the most FNCS titles with? */
const titlePartner: Template = {
  kind: 'title-partner',
  subjects: (ctx) =>
    ctx.notable.flatMap((player): Subject[] => {
      const partners = titlePartners(ctx, player.id);
      if (partners.length === 0 || (partners[1] && partners[1][1] === partners[0][1])) return [];
      const [best] = partners[0];
      if (!ctx.byId.has(best)) return [];
      return [
        {
          kind: 'title-partner',
          key: `title-partner:${player.id}`,
          group: `title-partner:${player.id}`,
          fame: fameOf(player.tier, ctx.byId.get(best)!.tier),
          topics: ['fncs'],
          about: [player.id],
          ask: { player: player.id, variant: best },
        },
      ];
    }),
  build(ctx, subject, rng) {
    const { player: id, variant: best } = subject.ask as { player: string; variant: string };
    const player = ctx.byId.get(id)!;
    const partners = titlePartners(ctx, id);
    const top = partners[0][1];
    const shared = new Map(partners);
    // Teammates they played with but won less (or nothing) with, then
    // players of their region and fame: never anyone level with the answer.
    const usual = [...ctx.teammates(id)]
      .sort((a, b) => b[1] - a[1])
      .map(([other]) => other)
      .filter((other) => other !== best && ctx.byId.has(other) && (shared.get(other) ?? 0) < top)
      .slice(0, 6);
    const local = ctx
      .pool(player.tier === 'hard' ? 'medium' : player.tier, player.region)
      .map((other) => other.id)
      .filter((other) => other !== id && other !== best && (shared.get(other) ?? 0) < top);
    const right = playerOption(ctx, best);
    const wrong = threeFrom(rng, right, [...sample(rng, usual, 2), ...sample(rng, local, 6)].map((other) => playerOption(ctx, other)));
    if (!wrong) return null;
    const onlyOne = regionalTitles(ctx, id).length === 1;
    return {
      text: onlyOne ? `Who did ${ctx.name(id)} win their FNCS title with?` : `Who has ${ctx.name(id)} won the most FNCS titles with?`,
      right,
      wrong,
      explanation: `${ctx.name(id)} won ${plural(top, 'FNCS title')} with ${ctx.name(best)}.`,
    };
  },
};

/**
 * One subject per player for a which-of-these-four question: the player is
 * one of the four, so One player can ask it, and the other three come from
 * the same fame band so the four are of a size. One group per question text:
 * "Which of these players is the youngest?" twice in a round is one too many,
 * whoever the four are.
 */
function anchored(ctx: Ctx, kind: Kind, topics: Topic[], keep: (player: RosterPlayer) => boolean, variant?: string): Subject[] {
  return ctx.notable.filter(keep).map((player) => ({
    kind,
    key: `${kind}:${player.id}${variant ? `:${variant}` : ''}`,
    group: `${kind}${variant ? `:${variant}` : ''}`,
    fame: player.tier,
    topics,
    about: [player.id],
    ask: { player: player.id, ...(variant ? { variant } : {}) },
  }));
}

/** 10. Which of these players has won the most prize money? Also "… from COUNTRY", for Countries. */
const richest: Template = {
  kind: 'richest',
  subjects: (ctx) => {
    // Notable players per country and band, so "six of a size from one country" is a lookup.
    const counts = new Map<string, number>();
    for (const player of ctx.notable) {
      if (player.countryName) counts.set(`${player.countryName}|${player.tier}`, (counts.get(`${player.countryName}|${player.tier}`) ?? 0) + 1);
    }
    const near = (player: RosterPlayer) =>
      TIERS.filter((tier) => Math.abs(RANK[tier] - RANK[player.tier]) <= 1).reduce((n, tier) => n + (counts.get(`${player.countryName}|${tier}`) ?? 0), 0);
    return [
      ...anchored(ctx, 'richest', [], (player) => player.earningsKnown),
      ...anchored(ctx, 'richest', ['countries'], (player) => player.earningsKnown && player.countryName !== null && near(player) >= 6, 'country'),
    ];
  },
  build(ctx, subject, rng) {
    const anchor = ctx.byId.get(subject.ask.player!)!;
    const byCountry = subject.ask.variant === 'country';
    const pool = byCountry
      ? ctx.notable.filter((other) => other.countryName === anchor.countryName && Math.abs(RANK[other.tier] - RANK[anchor.tier]) <= 1)
      : ctx.pool(anchor.tier);
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [anchor, ...companions(rng, pool, anchor.id, 3, (other) => other.earningsKnown)];
      if (four.length !== 4) return null;
      const sorted = [...four].sort((a, b) => b.earnings - a.earnings);
      if (sorted[0].earnings < sorted[1].earnings * 1.15) continue;
      return {
        text: byCountry
          ? `Which of these players from ${inSentence(anchor.countryName!)} has won the most prize money?`
          : 'Which of these players has won the most prize money?',
        right: playerOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((other) => playerOption(ctx, other.id)),
        explanation: `${ctx.name(sorted[0].id)} has won ${money(sorted[0].earnings)}; ${ctx.name(sorted[1].id)} is next with ${money(sorted[1].earnings)}.`,
      };
    }
    return null;
  },
};

/** 11. Which of these players is the youngest (or the oldest)? */
const age: Template = {
  kind: 'age',
  subjects: (ctx) => anchored(ctx, 'age', [], (player) => player.birthDate !== null),
  build(ctx, subject, rng) {
    const anchor = ctx.byId.get(subject.ask.player!)!;
    const youngest = rng() < 0.6;
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [anchor, ...companions(rng, ctx.pool(anchor.tier), anchor.id, 3, (other) => other.birthDate !== null)];
      if (four.length !== 4) return null;
      // Youngest first means the latest birthday first.
      const sorted = [...four].sort((a, b) => (a.birthDate! < b.birthDate! ? 1 : -1));
      if (!youngest) sorted.reverse();
      const gap = Math.abs(Date.parse(sorted[0].birthDate!) - Date.parse(sorted[1].birthDate!)) / DAY;
      if (gap < 180) continue;
      const word = youngest ? 'youngest' : 'oldest';
      return {
        text: `Which of these players is the ${word}?`,
        right: playerOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((other) => playerOption(ctx, other.id)),
        explanation: `${ctx.name(sorted[0].id)} was born in ${monthYear(sorted[0].birthDate!)}; the next ${word}, ${ctx.name(sorted[1].id)}, in ${monthYear(sorted[1].birthDate!)}.`,
        ask: { variant: word },
      };
    }
    return null;
  },
};

/** 16. Which of these players has played the most FNCS grand finals? */
const mostFinals: Template = {
  kind: 'most-finals',
  subjects: (ctx) => anchored(ctx, 'most-finals', ['fncs'], (player) => player.region !== null && ctx.finalsPlayed(player.id) > 0),
  build(ctx, subject, rng) {
    const anchor = ctx.byId.get(subject.ask.player!)!;
    for (let attempt = 0; attempt < 8; attempt++) {
      const four = [anchor, ...companions(rng, ctx.pool(anchor.tier, anchor.region), anchor.id, 3, (other) => ctx.finalsPlayed(other.id) > 0)];
      if (four.length !== 4) return null;
      const counted = four.map((player) => ({ player, n: ctx.finalsPlayed(player.id) })).sort((a, b) => b.n - a.n);
      if (counted[0].n < counted[1].n + 2) continue;
      return {
        text: 'Which of these players has played the most FNCS grand finals?',
        right: playerOption(ctx, counted[0].player.id),
        wrong: counted.slice(1).map((entry) => playerOption(ctx, entry.player.id)),
        explanation: `${ctx.name(counted[0].player.id)} has played ${plural(counted[0].n, 'FNCS grand final')}; ${ctx.name(counted[1].player.id)} is next with ${counted[1].n}.`,
      };
    }
    return null;
  },
};

const BANDS = [
  { id: 'under-10k', label: 'Under $10K', min: 0, max: 10_000 },
  { id: '10k-100k', label: '$10K – $100K', min: 10_000, max: 100_000 },
  { id: '100k-1m', label: '$100K – $1M', min: 100_000, max: 1_000_000 },
  { id: 'over-1m', label: 'Over $1M', min: 1_000_000, max: Infinity },
] as const;

/** Whether `earnings` is far enough from every band edge to be a fair question. */
function clearOfEdges(earnings: number): boolean {
  return [10_000, 100_000, 1_000_000].every((edge) => earnings < edge / 1.25 || earnings > edge * 1.25);
}

/** 13. How much prize money has X won? In bands, and only away from a band's edge. */
const earningsBand: Template = {
  kind: 'earnings-band',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => player.earningsKnown && clearOfEdges(player.earnings))
      .map((player) => ({
        kind: 'earnings-band',
        key: `earnings-band:${player.id}`,
        group: `earnings:${player.id}`,
        fame: player.tier,
        topics: [],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const band = BANDS.find((b) => player.earnings >= b.min && player.earnings < b.max)!;
    const option = (b: (typeof BANDS)[number]): Option => ({ id: b.id, label: b.label });
    const order = (a: Option, b: Option) => BANDS.findIndex((x) => x.id === a.id) - BANDS.findIndex((x) => x.id === b.id);
    return {
      text: `How much prize money has ${ctx.name(player.id)} won?`,
      right: option(band),
      wrong: BANDS.filter((b) => b !== band).map(option),
      ordered: order,
      explanation: `${ctx.name(player.id)} has won ${money(player.earnings)} in prize money.`,
    };
  },
};

/** A player's earning years, best first. */
function bestYears(player: RosterPlayer, upTo: number): [number, number][] {
  return Object.entries(player.earningsByYear)
    .map(([year, amount]) => [Number(year), amount] as [number, number])
    .filter(([year]) => year <= upTo)
    .sort((a, b) => b[1] - a[1]);
}

/** 14. In which year did X earn the most? */
const bestYear: Template = {
  kind: 'best-year',
  subjects: (ctx) =>
    ctx.notable
      .filter((player) => {
        const years = bestYears(player, ctx.year);
        return years.length >= 2 && years[0][1] >= 1_000 && years[0][1] >= years[1][1] * 1.25;
      })
      .map((player) => ({
        kind: 'best-year',
        key: `best-year:${player.id}`,
        group: `earnings:${player.id}`,
        fame: player.tier,
        topics: [],
        about: [player.id],
        ask: { player: player.id },
      })),
  build(ctx, subject, rng) {
    const player = ctx.byId.get(subject.ask.player!)!;
    const years = bestYears(player, ctx.year);
    const [best, amount] = years[0];
    const own = years.slice(1).map(([year]) => year);
    const first = Math.min(...years.map(([year]) => year));
    const span = Array.from({ length: ctx.year - Math.max(2018, first - 1) + 1 }, (_, i) => Math.max(2018, first - 1) + i);
    // Their other earning years first: the question is which of their years, not which years they played.
    const pickYears = [...sample(rng, own, 3), ...nearNumbers(rng, best, span, 5)];
    const wrong = [...new Set(pickYears)].filter((year) => year !== best).slice(0, 3);
    if (wrong.length !== 3) return null;
    const option = (year: number): Option => ({ id: String(year), label: String(year) });
    return {
      text: `In which year did ${ctx.name(player.id)} win the most prize money?`,
      right: option(best),
      wrong: wrong.map(option),
      ordered: byNumber,
      explanation: `${ctx.name(player.id)} won ${money(amount)} in ${best}, their best year; next was ${years[1][0]} with ${money(years[1][1])}.`,
    };
  },
};

/** Extra: Which of these players reached $1M in prize money first? */
const firstMillion: Template = {
  kind: 'first-million',
  subjects: (ctx) => {
    const dates = new Map(ctx.data.facts.million.map((entry) => [entry.id, entry.date]));
    return anchored(ctx, 'first-million', [], (player) => dates.has(player.id));
  },
  build(ctx, subject, rng) {
    const dates = new Map(ctx.data.facts.million.filter((entry) => ctx.byId.has(entry.id)).map((entry) => [entry.id, entry.date]));
    const anchor = subject.ask.player!;
    const pool = [...dates.keys()].map((id) => ctx.byId.get(id)!);
    for (let attempt = 0; attempt < 10; attempt++) {
      const four = [ctx.byId.get(anchor)!, ...companions(rng, pool, anchor, 3, () => true)];
      if (four.length !== 4) return null;
      const sorted = [...four].sort((a, b) => (dates.get(a.id)! < dates.get(b.id)! ? -1 : 1));
      const gap = (Date.parse(dates.get(sorted[1].id)!) - Date.parse(dates.get(sorted[0].id)!)) / DAY;
      if (gap < 30) continue;
      return {
        text: 'Which of these players reached $1M in prize money first?',
        right: playerOption(ctx, sorted[0].id),
        wrong: sorted.slice(1).map((other) => playerOption(ctx, other.id)),
        explanation: `${ctx.name(sorted[0].id)} passed $1M on ${dayMonthYear(dates.get(sorted[0].id)!)}; ${ctx.name(sorted[1].id)} on ${dayMonthYear(dates.get(sorted[1].id)!)}.`,
      };
    }
    return null;
  },
};

/** The LANs a player won of one kind: Global Championships, or the 2019 World Cup finals. */
function lanWins(ctx: Ctx, id: string, variant: 'globals' | 'world-cup'): HeadlineEvent[] {
  const { facts } = ctx.data;
  return facts
    .of(id)
    .won.map((index) => facts.events[index])
    .filter((event) => event && event.date <= ctx.on && (variant === 'globals' ? event.kind === 'global' : /^Fortnite World Cup/.test(event.name)));
}

/** Extra: Which of these players has won a Global Championship (or a World Cup final)? */
const lanWinnerAmong: Template = {
  kind: 'lan-winner-among',
  subjects: (ctx) => [
    ...anchored(ctx, 'lan-winner-among', ['lan'], (player) => lanWins(ctx, player.id, 'globals').length > 0, 'globals'),
    ...anchored(ctx, 'lan-winner-among', ['lan'], (player) => lanWins(ctx, player.id, 'world-cup').length > 0, 'world-cup'),
  ],
  build(ctx, subject, rng) {
    const id = subject.ask.player!;
    const variant = subject.ask.variant as 'globals' | 'world-cup';
    const player = ctx.byId.get(id)!;
    // Wrong answers have won no LAN at all, so none of them is also right
    // whichever LAN the question names.
    const pool = [...ctx.pool(player.tier, player.region), ...ctx.pool(player.tier)];
    const never = (other: RosterPlayer) => {
      const { wins } = ctx.data.facts.of(other.id);
      return wins.global === 0 && wins.lan === 0 && lanWins(ctx, other.id, 'globals').length === 0 && lanWins(ctx, other.id, 'world-cup').length === 0;
    };
    const three = companions(rng, pool, id, 3, never);
    if (three.length !== 3) return null;
    const won = lanWins(ctx, id, variant);
    return {
      text:
        variant === 'globals'
          ? 'Which of these players has won an FNCS Global Championship?'
          : 'Which of these players won a 2019 Fortnite World Cup final?',
      right: playerOption(ctx, id),
      wrong: three.map((other) => playerOption(ctx, other.id)),
      explanation: `${ctx.name(id)} won ${andNames(won.map((event) => eventTitle(event.name, event.year)))}.`,
    };
  },
};

/** Every template, in the order the design lists them, then the extras. */
export const TEMPLATES: readonly Template[] = [
  country,
  orgEver,
  orgYear,
  realName,
  eventWinner,
  eventFinish,
  eventTeammate,
  fncsTitles,
  fncsFirst,
  richest,
  age,
  region,
  earningsBand,
  bestYear,
  notFrom,
  mostFinals,
  lanChampion,
  orgEarnings,
  orgNow,
  orgMember,
  titlePartner,
  firstMillion,
  lanWinnerAmong,
];

/** A short name per template, for the recap and the check script. */
export const KIND_LABEL: Record<Kind, string> = {
  country: 'Country',
  'org-ever': 'Organisation',
  'org-year': 'Organisation by year',
  'real-name': 'Real name',
  'event-winner': 'Winner',
  'event-finish': 'Placement',
  'event-teammate': 'Teammate',
  'fncs-titles': 'FNCS titles',
  'fncs-first': 'First FNCS',
  richest: 'Prize money',
  age: 'Age',
  region: 'Region',
  'earnings-band': 'Prize money',
  'best-year': 'Best year',
  'not-from': 'Country',
  'most-finals': 'FNCS finals',
  'lan-champion': 'Champion',
  'org-earnings': 'Organisation money',
  'org-now': 'Current team',
  'org-member': 'Organisation',
  'title-partner': 'Title partner',
  'first-million': 'First to $1M',
  'lan-winner-among': 'Champion',
};

// ------------------------------------------------------------------- bank --

export interface Bank {
  ctx: Ctx;
  /** Every subject, by template. */
  byKind: ReadonlyMap<Kind, readonly Subject[]>;
  /** Player id -> every subject about them. */
  byPlayer: ReadonlyMap<string, readonly Subject[]>;
  /** Templates left out, and why: bios.json failing drops its two. */
  dropped: readonly Kind[];
}

/** Indexes the data and lists every subject of every template. Build once per data load. */
export function buildBank(data: TriviaData): Bank {
  const ctx = buildCtx(data);
  const byKind = new Map<Kind, Subject[]>();
  const byPlayer = new Map<string, Subject[]>();
  const dropped: Kind[] = [];
  for (const template of TEMPLATES) {
    if (template.bios && !data.bios) {
      dropped.push(template.kind);
      continue;
    }
    const subjects = template.subjects(ctx);
    byKind.set(template.kind, subjects);
    for (const subject of subjects) {
      for (const id of new Set(subject.about)) {
        let list = byPlayer.get(id);
        if (!list) byPlayer.set(id, (list = []));
        list.push(subject);
      }
    }
  }
  return { ctx, byKind, byPlayer, dropped };
}

const TEMPLATE_BY_KIND = new Map(TEMPLATES.map((template) => [template.kind, template]));

/**
 * One subject made into a question: its options drawn from `seed`, checked
 * for four distinct options with exactly one right, and shuffled. Null when
 * the data cannot give it three fair wrong answers this time.
 */
export function buildQuestion(bank: Bank, subject: Subject, seed: string): Question | null {
  const template = TEMPLATE_BY_KIND.get(subject.kind);
  if (!template) return null;
  const rng = makeRng(`${seed}:${subject.key}`);
  const draft = template.build(bank.ctx, subject, rng);
  if (!draft) return null;
  const options = [draft.right, ...draft.wrong];
  if (options.length !== OPTIONS) return null;
  if (new Set(options.map((option) => option.id)).size !== OPTIONS) return null;
  if (new Set(options.map((option) => option.label.toLowerCase())).size !== OPTIONS) return null;
  if (options.some((option) => !option.label.trim())) return null;
  const ordered = draft.ordered ? [...options].sort(draft.ordered) : shuffle(rng, options);
  return {
    kind: subject.kind,
    key: subject.key,
    group: subject.group,
    ...(subject.also ? { also: subject.also } : {}),
    fame: subject.fame,
    topics: subject.topics,
    about: subject.about,
    ask: { ...subject.ask, ...draft.ask },
    text: draft.text,
    options: ordered,
    answer: ordered.indexOf(draft.right),
    explanation: draft.explanation,
  };
}

// ------------------------------------------------------------------ round --

export interface RoundSetup {
  level: Level;
  theme: Theme;
  /** The player One player asks about. */
  player: string | null;
}

export interface Round extends RoundSetup {
  seed: string;
  questions: Question[];
  /**
   * On One player, how many questions are about their teammates and events
   * rather than them: a player with fewer than ten of their own is filled up,
   * and the setup says so.
   */
  filled: number;
}

/** A short random seed for a new round; everything after it is seeded. */
export function newSeed(): string {
  return Math.floor(Math.random() * 2 ** 32).toString(36);
}

/** Subjects by template and fame band, so drawing one is two lookups and a random index. */
type Pools = Map<Kind, Map<FameTier, Subject[]>>;

function poolsOf(subjects: Iterable<Subject>): Pools {
  const out: Pools = new Map();
  for (const subject of subjects) {
    let bands = out.get(subject.kind);
    if (!bands) out.set(subject.kind, (bands = new Map()));
    let list = bands.get(subject.fame);
    if (!list) bands.set(subject.fame, (list = []));
    list.push(subject);
  }
  return out;
}

/** The subjects a level and theme draw from. */
function subjectsFor(bank: Bank, level: Level, theme: Theme): Pools {
  const accept = ACCEPT[level];
  const kept: Subject[] = [];
  for (const subjects of bank.byKind.values()) {
    for (const subject of subjects) {
      if (accept[subject.fame] === undefined) continue;
      if (theme !== 'everything' && !subject.topics.includes(theme as Topic)) continue;
      kept.push(subject);
    }
  }
  return poolsOf(kept);
}

/**
 * Fills `round` up to ten from `pools`, a template at a time.
 *
 * Templates take turns at random, at most `cap` questions each, so a round is
 * a mix rather than six placement questions; within a template the fame band
 * is drawn by `weights` (null: every band alike). No question twice (`key`),
 * no two on one thing (`group`), and — with `spread` — no player as the
 * subject of two, so one round does not become a Peterbot quiz by accident.
 */
function fill(
  bank: Bank,
  round: Question[],
  pools: Pools,
  rng: Rng,
  seed: string,
  weights: Partial<Record<FameTier, number>> | null,
  cap: number,
  spread: boolean,
): void {
  const keys = new Set(round.map((q) => q.key));
  const groups = new Set(round.flatMap((q) => [q.group, ...(q.also ?? [])]));
  const people = new Set(round.flatMap((q) => q.about));
  const perKind = new Map<Kind, number>();
  for (const q of round) perKind.set(q.kind, (perKind.get(q.kind) ?? 0) + 1);
  const tried = new Set<string>();
  /** "kind|band" -> subjects tried there, so a spent band stops being drawn. */
  const spent = new Map<string, number>();
  const live = (kind: Kind, band: FameTier) => (spent.get(`${kind}|${band}`) ?? 0) < (pools.get(kind)?.get(band)?.length ?? 0);
  for (let attempt = 0; attempt < 2000 && round.length < QUESTIONS; attempt++) {
    const kinds = [...pools.keys()].filter((kind) => (perKind.get(kind) ?? 0) < cap && TIERS.some((band) => live(kind, band)));
    if (kinds.length === 0) return;
    const kind = pick(rng, kinds);
    const bands = TIERS.filter((band) => live(kind, band));
    let band = bands[0];
    if (weights && bands.length > 1) {
      const total = bands.reduce((sum, b) => sum + (weights[b] ?? 0), 0);
      let roll = rng() * total;
      for (const b of bands) {
        roll -= weights[b] ?? 0;
        band = b;
        if (roll <= 0) break;
      }
    } else if (bands.length > 1) {
      band = pick(rng, bands);
    }
    const subject = pick(rng, pools.get(kind)!.get(band)!);
    if (tried.has(subject.key)) continue;
    tried.add(subject.key);
    spent.set(`${kind}|${band}`, (spent.get(`${kind}|${band}`) ?? 0) + 1);
    if (keys.has(subject.key) || [subject.group, ...(subject.also ?? [])].some((group) => groups.has(group))) continue;
    if (spread && subject.about.some((id) => people.has(id))) continue;
    const question = buildQuestion(bank, subject, seed);
    if (!question) continue;
    round.push(question);
    keys.add(question.key);
    groups.add(question.group);
    for (const group of question.also ?? []) groups.add(group);
    for (const id of question.about) people.add(id);
    perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
  }
}

/**
 * Ten questions for a setup, all from `seed`: the same seed, setup and data
 * always deal the same ten, which is what a challenge link relies on.
 */
export function dealRound(bank: Bank, setup: RoundSetup, seed: string): Round | null {
  const rng = makeRng(`${seed}|${setup.level}|${setup.theme}|${setup.player ?? ''}`);
  const questions: Question[] = [];
  let filled = 0;

  if (setup.theme === 'player') {
    if (!setup.player || !bank.ctx.byId.has(setup.player)) return null;
    // Every question about the player, whatever the level: their fame is the fame.
    const own = poolsOf(bank.byPlayer.get(setup.player) ?? []);
    fill(bank, questions, own, rng, seed, null, 2, false);
    fill(bank, questions, own, rng, seed, null, QUESTIONS, false);
    const ownCount = questions.length;
    if (questions.length < QUESTIONS) {
      // Their usual teammates and the events they played, at the chosen level.
      const mates = [...bank.ctx.teammates(setup.player)]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, 6)
        .map(([id]) => id);
      const played = new Set(bank.ctx.data.majors.resultsFor(setup.player).map((result) => result.tournament.name));
      const around = poolsOf([
        ...mates.flatMap((id) => bank.byPlayer.get(id) ?? []),
        ...(bank.byKind.get('event-winner') ?? []).filter((s) => played.has(s.ask.event!)),
      ]);
      fill(bank, questions, around, rng, seed, ACCEPT[setup.level], 2, true);
      fill(bank, questions, around, rng, seed, null, 4, false);
      if (questions.length < QUESTIONS) {
        fill(bank, questions, subjectsFor(bank, setup.level, 'everything'), rng, seed, ACCEPT[setup.level], 2, true);
      }
    }
    filled = questions.length - ownCount;
    // Their own questions first and the filler after would be a quiz that runs out of steam.
    questions.splice(0, questions.length, ...shuffle(rng, questions));
  } else {
    const pools = subjectsFor(bank, setup.level, setup.theme);
    // A theme with few templates (World Cup & Globals has four) needs a higher cap to reach ten.
    // One of each kind where there are ten kinds or more (Everything has 23), so a round never asks two real names.
    const cap = Math.max(1, Math.ceil(QUESTIONS / Math.max(1, pools.size)));
    fill(bank, questions, pools, rng, seed, ACCEPT[setup.level], cap, true);
    if (questions.length < QUESTIONS) fill(bank, questions, pools, rng, seed, ACCEPT[setup.level], cap + 2, false);
  }

  if (questions.length < QUESTIONS) return null;
  return { ...setup, seed, questions: questions.slice(0, QUESTIONS), filled };
}

/** How many different questions there are about one player: one per group that builds. */
export function questionCount(bank: Bank, player: string, seed = 'count'): number {
  const groups = new Set<string>();
  let count = 0;
  for (const subject of bank.byPlayer.get(player) ?? []) {
    const mine = [subject.group, ...(subject.also ?? [])];
    if (mine.some((group) => groups.has(group))) continue;
    if (!buildQuestion(bank, subject, seed)) continue;
    count++;
    for (const group of mine) groups.add(group);
  }
  return count;
}

// ------------------------------------------------------------------- play --

export interface GameState {
  round: Round;
  /** The question showing. */
  index: number;
  /** The option picked for each question, null until answered. */
  picks: (number | null)[];
  status: 'playing' | 'done';
}

export function createGame(round: Round): GameState {
  return { round, index: 0, picks: round.questions.map(() => null), status: 'playing' };
}

/** Answers the showing question. A second tap changes nothing: the first one counts. */
export function answer(state: GameState, option: number): GameState {
  if (state.status !== 'playing' || state.picks[state.index] !== null) return state;
  const picks = [...state.picks];
  picks[state.index] = option;
  return { ...state, picks };
}

/** On to the next question, or to the end after the tenth. */
export function next(state: GameState): GameState {
  if (state.status !== 'playing' || state.picks[state.index] === null) return state;
  if (state.index + 1 >= state.round.questions.length) return { ...state, status: 'done' };
  return { ...state, index: state.index + 1 };
}

export const isRight = (state: GameState, index: number) => state.picks[index] === state.round.questions[index].answer;

export function score(state: GameState): number {
  return state.round.questions.filter((_, index) => isRight(state, index)).length;
}

// ------------------------------------------------------------------ share --

/** "Everything", "Peterbot". */
export function themeLabel(bank: Bank, setup: RoundSetup): string {
  return setup.theme === 'player' && setup.player ? bank.ctx.name(setup.player) : THEME_NAME[setup.theme];
}

/** "8/10" — the share line's score and the challenge's `b`. */
export function scoreText(state: GameState): string {
  return `${score(state)}/${state.round.questions.length}`;
}

/** "Everything · 🟡 Medium — 8/10", then a square per question. */
export function shareLines(bank: Bank, state: GameState): [string, string] {
  const { round } = state;
  return [
    `${themeLabel(bank, round)} · ${LEVEL_ICON[round.level]} ${LEVEL_NAME[round.level]} — ${scoreText(state)}`,
    round.questions.map((_, index) => (isRight(state, index) ? '🟩' : '🟥')).join(''),
  ];
}

/** The theme as a record names it: the topic, or the player. */
export function themeRef(bank: Bank, setup: RoundSetup): Ref {
  return setup.theme === 'player' && setup.player
    ? { id: `player:${setup.player}`, name: bank.ctx.name(setup.player) }
    : { id: setup.theme, name: THEME_NAME[setup.theme] };
}

/** The round for the analytics: the theme and every question with whether it was right. */
export function record(bank: Bank, state: GameState): { outcome: Outcome; r: GamePayloads['trivia'] } {
  return {
    outcome: 'cleared',
    r: {
      theme: themeRef(bank, state.round),
      questions: state.round.questions.map((question, index) => ({
        kind: question.kind,
        text: question.text,
        correct: isRight(state, index),
      })),
      score: score(state),
    },
  };
}
