import { yearOf, type SearchFields } from '@/lib/category-search';
import { regionIn, type Facets, type Region, type Series } from '@/games/shared/category-facets';
import type { Criterion } from './criteria';
import { listSearchFields } from './quality';

/**
 * What a list is about, for the category browser's filters — Tenite's
 * (`tenaball/board-facets.ts`), read off List's own ids and titles.
 * `check:category-search` fails on a kind of list that is not placed here.
 */

/** Kinds of question, in the order the browser lists them. */
export const LIST_TOPICS = [
  'Wins and titles',
  'Earnings',
  'Who played',
  'Finals played',
  'Age',
  'Teammates',
  'Organisations',
  'Countries',
  'Followers',
] as const;
type ListTopic = (typeof LIST_TOPICS)[number];

const GLOBALS: readonly Series[] = ['Global Championship', 'FNCS', 'LANs'];

/** Each kind of list: its type, and its tournaments where the kind decides them. */
const KINDS: Record<string, [ListTopic, (readonly Series[])?]> = {
  pool: ['Who played'],
  season: ['Who played', GLOBALS],
  both: ['Who played'],
  'every-global': ['Who played', GLOBALS],
  'finals-pair': ['Who played', ['FNCS']],
  'fncs-every': ['Who played'],
  'solo-fncs-both': ['Who played', ['FNCS']],
  'divcup-every': ['Who played', ['Div Cups']],
  'side-field': ['Who played'],
  'country-lan': ['Who played', ['LANs']],
  fncs: ['Wins and titles', ['FNCS']],
  'fncs-wins': ['Wins and titles', ['FNCS']],
  'fncs-back-to-back': ['Wins and titles', ['FNCS']],
  'majors-back-to-back': ['Wins and titles', ['FNCS', 'LANs']],
  'country-fncs': ['Wins and titles', ['FNCS']],
  'lan-winners': ['Wins and titles', ['LANs']],
  'won-in-year': ['Wins and titles', ['FNCS', 'LANs']],
  'divcup-wins': ['Wins and titles', ['Div Cups']],
  'divcup-won': ['Wins and titles', ['Div Cups']],
  'dh-open-winners': ['Wins and titles', ['DreamHack']],
  'dh-open-and-fncs-winners': ['Wins and titles', ['DreamHack', 'FNCS']],
  'dh-lan-winners': ['Wins and titles', ['DreamHack', 'LANs']],
  'side-lan-winners': ['Wins and titles', ['LANs', 'DreamHack']],
  'gamers8-ewc-winners': ['Wins and titles', ['LANs']],
  'fncs-apps': ['Finals played', ['FNCS']],
  'divcup-finals': ['Finals played', ['Div Cups']],
  'fpe-sessions': ['Finals played', ['Performance Evaluations']],
  'dh-open-finals': ['Finals played', ['DreamHack']],
  'fncs-age': ['Age', ['FNCS']],
  earnings: ['Earnings'],
  'year-earnings': ['Earnings'],
  'country-earnings': ['Earnings'],
  'countries-over': ['Countries'],
  'countries-fncs': ['Countries', ['FNCS']],
  org: ['Organisations'],
  with: ['Teammates'],
  followers: ['Followers'],
};

/** Whether a list's kind has a place here. */
export const isPlaced = (list: Criterion): boolean => list.id.split(':')[0] in KINDS;

/** The tournaments a title names. */
function seriesIn(title: string): Series[] {
  const out = new Set<Series>();
  if (/World Cup/.test(title)) for (const series of ['World Cup', 'LANs'] as const) out.add(series);
  if (/Globals|Global Championship/.test(title)) for (const series of GLOBALS) out.add(series);
  if (/FNCS/.test(title)) out.add('FNCS');
  if (/DreamHack/.test(title)) out.add('DreamHack');
  if (/Summit|Invitational/.test(title)) out.add('LANs');
  return [...out];
}

function regionOf({ id, title }: Criterion, homes: ReadonlyMap<string, Region>): Region {
  const [kind, subject] = id.split(':');
  // An org or a teammate is not a place, whatever letters are in the name.
  if (kind === 'org' || kind === 'with' || kind === 'side-field') return 'Worldwide';
  if (kind.startsWith('country-')) return homes.get(subject) ?? 'Worldwide';
  return regionIn(title);
}

/** The year or two years a list is about: a LAN's is in its subtitle when its name has none. */
function yearsOf({ id, title, subtitle }: Criterion): number[] {
  const kind = id.split(':')[0];
  if (kind === 'both') return [...new Set((subtitle ?? '').match(/\b20\d\d\b/g)?.map(Number))].sort((a, b) => b - a);
  if (kind === 'finals-pair') return [...new Set(title.match(/\b20\d\d\b/g)?.map(Number))].sort((a, b) => b - a);
  const year = yearOf(title)?.year ?? (kind === 'side-field' ? yearOf(subtitle ?? '')?.year : undefined);
  return year ? [year] : [];
}

export function listFacets(list: Criterion, homes: ReadonlyMap<string, Region>): Facets {
  const kind = list.id.split(':')[0];
  const [topic, series] = KINDS[kind] ?? ['Who played'];
  const [year = null, otherYear] = yearsOf(list);
  const named = series ?? seriesIn(list.title);
  return {
    region: regionOf(list, homes),
    year,
    ...(otherYear ? { otherYear } : {}),
    // Every event with a field of its own that Epic did not run was offline.
    series: kind === 'side-field' ? [...new Set<Series>(['LANs', ...named])] : named,
    topic,
  };
}

/** What the search finds a list by: its own words, plus its years and tournaments. */
export function listBrowseFields(list: Criterion, { year, otherYear, series }: Facets): SearchFields {
  const fields = listSearchFields(list);
  return { ...fields, keywords: [...(fields.keywords ?? []), ...[year, otherYear].flatMap((it) => (it ? [String(it)] : [])), ...series] };
}

/** A list's name on its button: every one is a list of players, so "Players who have" in front of each says nothing. */
export function listLabel(title: string): string {
  const short = title.replace(/^Players (?:who were |who have |who |with )?/, '');
  return short.charAt(0).toUpperCase() + short.slice(1);
}

/**
 * The lists the setup screen opens on, as Tenite opens on its popular boards:
 * ones anyone who follows the scene can start naming, none over sixty-odd names.
 */
export const POPULAR_LISTS: readonly string[] = [
  'earnings:1000000',
  'fncs-wins:3',
  'fncs:Europe',
  'fncs:North America',
  'lan-winners',
  'every-global',
  'org:FaZe_Clan',
  'org:Team_Falcons',
  'with:Bugha',
  'fncs-back-to-back',
  'year-earnings:2019:200000',
  'countries-over:1000000',
];
