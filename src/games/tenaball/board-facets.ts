import type { Board } from '@/data/liquipedia/rankings';
import type { Roster } from '@/data/liquipedia/roster';
import { yearOf, type SearchFields } from '@/lib/category-search';
import { boardSearchFields } from './board-quality';

/**
 * What a Tenite board is about, for the category browser's filters: where,
 * when, which tournament and what kind of question (the user, 27 Dec 2026: "so
 * I can filter by region or by year or by tournament or by category if it's
 * something specific").
 *
 * Read from the board's id, title and heading, like its quality score
 * (`board-quality.ts`): the boards come from eight different builders and carry
 * no such fields. `check:category-search` counts what is left unplaced.
 */

export const REGIONS = ['Worldwide', 'Europe', 'North America', 'South America', 'Middle East', 'Asia', 'Oceania'] as const;
export type Region = (typeof REGIONS)[number];

/** Tournaments you can filter by. A board can be about more than one: the World Cup is a LAN too. */
export const SERIES = [
  'FNCS',
  'World Cup',
  'Global Championship',
  'LANs',
  'DreamHack',
  'Div Cups',
  'Performance Evaluations',
] as const;
export type Series = (typeof SERIES)[number];

/** Kinds of question, in the order the browser lists them. */
export const TOPICS = [
  'Earnings',
  'Wins and titles',
  'Tournament results',
  'Season rankings',
  'Finals played',
  'Records',
  'Age',
  'Teammates',
  'Organisations',
  'Countries',
  'Paydays',
  'Followers',
] as const;
export type Topic = (typeof TOPICS)[number];

export interface Facets {
  region: Region;
  /** Null for an all-time board. */
  year: number | null;
  series: readonly Series[];
  topic: Topic;
}

/** The words a region goes by in titles. Spelled out before "NA", which is inside none of them. */
const PLACES: [RegExp, Region][] = [
  [/\b(?:Europe|EU)\b/, 'Europe'],
  [/\b(?:North America|NA(?: (?:Central|East|West))?|NAC|NAE|NAW)\b/, 'North America'],
  [/\b(?:South America|Brazil|BR|SA)\b/, 'South America'],
  [/\b(?:Middle East|ME)\b/, 'Middle East'],
  [/\bAsia\b/, 'Asia'],
  [/\b(?:Oceania|OCE)\b/, 'Oceania'],
];

/** The region most of a country's players compete in: "Top 10 career earnings — Poland" is a Europe board. */
export function homeRegions(roster: Roster): ReadonlyMap<string, Region> {
  const counts = new Map<string, Map<Region, number>>();
  for (const { countryName, region } of roster.players) {
    if (!countryName || !(REGIONS as readonly (string | null)[]).includes(region)) continue;
    const of = counts.get(countryName) ?? new Map<Region, number>();
    of.set(region as Region, (of.get(region as Region) ?? 0) + 1);
    counts.set(countryName, of);
  }
  return new Map([...counts].map(([country, of]) => [country, [...of].sort((a, b) => b[1] - a[1])[0][0]]));
}

function regionOf(board: Board, homes: ReadonlyMap<string, Region>): Region {
  const [kind, subject] = board.id.split(':');
  // Somebody's teammates or paydays are about them, wherever the events were.
  if (kind === 'teammates' || kind === 'paydays') return 'Worldwide';
  if (/^country-(?:earnings|year-earnings-player)/.test(kind) && subject) return homes.get(subject) ?? 'Worldwide';
  // "Solos BR" is Battle Royale, not Brazil.
  const text = `${board.title} ${board.group}`.replace(/Solos BR/g, 'Solos');
  return PLACES.find(([pattern]) => pattern.test(text))?.[1] ?? 'Worldwide';
}

/**
 * Events whose name carries no year, and Chapter 2, which ran from late 2019
 * to the end of 2021 (`yearOf` calls all of it 2020, near enough for an order
 * and wrong for a filter). The dates are Liquipedia's; the check compares.
 */
const DATED: [RegExp, number][] = [
  [/World Cup/, 2019],
  [/C2S1\b/, 2019],
  [/C2S[5-8]\b|All-Star Showdown/, 2021],
  [/FNCS: Invitational - /, 2020],
  [/Red Bull Contested/, 2023],
  [/The Milk Cup: Finals/, 2024],
  [/AussieAntics/, 2025],
];

function yearOfBoard(board: Board): number | null {
  const kind = board.id.split(':')[0];
  // A birth year and a money threshold are not when the board is about.
  if (kind === 'born' || kind === 'country-over' || kind === 'earnings-no-wc') return null;
  const dated = kind === 'tournament' ? DATED.find(([pattern]) => pattern.test(board.id)) : undefined;
  return dated?.[1] ?? yearOf(`${board.id} ${board.title}`)?.year ?? null;
}

function seriesOf(board: Board): Series[] {
  const { id, title } = board;
  const kind = id.split(':')[0];
  if (kind === 'divcup' || kind.startsWith('divcup-')) return ['Div Cups'];
  if (kind === 'fpe') return ['Performance Evaluations'];
  if (kind === 'teammates' || kind === 'paydays') return [];
  if (kind === 'globals' || /Global Championship/.test(title)) return ['Global Championship', 'FNCS', 'LANs'];
  if (kind === 'earnings-no-wc' || /World Cup Finals/.test(title)) return ['World Cup', 'LANs'];
  // The Opens were played online.
  if (/DreamHack Open/.test(title)) return ['DreamHack'];
  if (/DreamHack/.test(title)) return ['DreamHack', 'LANs'];
  const out: Series[] = [];
  if (kind !== 'season' && /FNCS/.test(title)) out.push('FNCS');
  if (/\bLANs?\b|Summit|Invitational 2022/.test(title) || (kind === 'tournament' && !/FNCS/.test(title))) out.push('LANs');
  return out;
}

function topicOf(board: Board): Topic {
  const [kind, stat] = board.id.split(':');
  if (kind === 'social') return 'Followers';
  if (kind === 'tournament') return 'Tournament results';
  if (kind === 'paydays' || kind === 'best-payday') return 'Paydays';
  if (kind === 'teammates' || kind === 'duo-longevity' || kind === 'pairs-major-titles') return 'Teammates';
  if (board.entity === 'org') return 'Organisations';
  if (board.entity === 'country') return 'Countries';
  if (kind === 'season' || kind === 'fncs-avg' || kind === 'solo-fncs' || kind === 'globals') return 'Season rankings';
  if (kind === 'divcup') return stat === 'earnings' ? 'Earnings' : stat === 'wins' ? 'Wins and titles' : stat === 'finals' ? 'Finals played' : 'Season rankings';
  if (kind === 'fpe') return stat === 'sessions' ? 'Finals played' : 'Earnings';
  const { title } = board;
  if (/youngest|oldest|born in/i.test(title)) return 'Age';
  if (/earn(?:ings|ers)/i.test(title) && kind !== 'first-million') return 'Earnings';
  if (/^(?:fncs-first|fncs-last|divcup-)|streak|in-a-row|long-road|comebacks|debut|chapters|no-title|fewest|first-million/.test(kind)) return 'Records';
  if (/finals|appearances|played|podiums/i.test(title) && !/win rate/i.test(title)) return 'Finals played';
  return 'Wins and titles';
}

export function facetsOf(board: Board, homes: ReadonlyMap<string, Region>): Facets {
  return { region: regionOf(board, homes), year: yearOfBoard(board), series: seriesOf(board), topic: topicOf(board) };
}

/**
 * What the search finds a board by: its own words, plus the year and the
 * tournaments it is about when its name leaves them out — "fncs 2020" is
 * C2S4's finals too.
 */
export function browseFields(board: Board, { year, series }: Facets): SearchFields {
  const fields = boardSearchFields(board);
  return { ...fields, keywords: [...(fields.keywords ?? []), ...(year === null ? [] : [String(year)]), ...series] };
}

/** What the browser is narrowed to; null is everything. `year: 'all'` is the all-time boards only. */
export interface Filters {
  region: Region | null;
  year: number | 'all' | null;
  series: Series | null;
  topic: Topic | null;
}

export const NO_FILTERS: Filters = { region: null, year: null, series: null, topic: null };

export function passes(facets: Facets, filters: Filters): boolean {
  return (
    (filters.region === null || facets.region === filters.region) &&
    (filters.year === null || (filters.year === 'all' ? facets.year === null : facets.year === filters.year)) &&
    (filters.series === null || facets.series.includes(filters.series)) &&
    (filters.topic === null || facets.topic === filters.topic)
  );
}
