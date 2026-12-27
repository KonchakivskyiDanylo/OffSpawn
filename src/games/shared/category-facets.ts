import type { Roster } from '@/data/liquipedia/roster';

/**
 * What a Tenite board or a List list is about, for the category browser's
 * filters: where, when, which tournament and what kind of question. Each game
 * reads its own off the ids and names (`tenaball/board-facets.ts`,
 * `list/list-facets.ts`); this is what they share.
 */

export const REGIONS = ['Worldwide', 'Europe', 'North America', 'South America', 'Middle East', 'Asia', 'Oceania'] as const;
export type Region = (typeof REGIONS)[number];

/** Tournaments you can filter by. One can be about several: the World Cup is a LAN too. */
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

export interface Facets {
  region: Region;
  /** Null for an all-time one. */
  year: number | null;
  /** The other year of a list about two: at the World Cup and the 2022 Invitational. */
  otherYear?: number;
  series: readonly Series[];
  /** The kind of question; each game has its own list of them, in order. */
  topic: string;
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

/** The region a name says, the world when it says none. "Solos BR" is Battle Royale, not Brazil. */
export function regionIn(text: string): Region {
  const plain = text.replace(/Solos BR/g, 'Solos');
  return PLACES.find(([pattern]) => pattern.test(plain))?.[1] ?? 'Worldwide';
}

/** What the browser is narrowed to; null is everything. `year: 'all'` is the all-time boards only. */
export interface Filters {
  region: Region | null;
  year: number | 'all' | null;
  series: Series | null;
  topic: string | null;
}

export const NO_FILTERS: Filters = { region: null, year: null, series: null, topic: null };

export function passes(facets: Facets, filters: Filters): boolean {
  return (
    (filters.region === null || facets.region === filters.region) &&
    (filters.year === null || (filters.year === 'all' ? facets.year === null : facets.year === filters.year || facets.otherYear === filters.year)) &&
    (filters.series === null || facets.series.includes(filters.series)) &&
    (filters.topic === null || facets.topic === filters.topic)
  );
}
