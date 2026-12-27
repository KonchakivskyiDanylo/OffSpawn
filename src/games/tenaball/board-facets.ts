import type { Board } from '@/data/liquipedia/rankings';
import { yearOf, type SearchFields } from '@/lib/category-search';
import { regionIn, type Facets, type Region, type Series } from '@/games/shared/category-facets';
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

function regionOf(board: Board, homes: ReadonlyMap<string, Region>): Region {
  const [kind, subject] = board.id.split(':');
  // Somebody's teammates or paydays are about them, wherever the events were.
  if (kind === 'teammates' || kind === 'paydays') return 'Worldwide';
  if (/^country-(?:earnings|year-earnings-player)/.test(kind) && subject) return homes.get(subject) ?? 'Worldwide';
  return regionIn(`${board.title} ${board.group}`);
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
