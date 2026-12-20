import { membersOf, type Board } from '@/data/liquipedia/rankings';
import { agePenalty, famePoints, lanKeywords, regionPenalty, yearOf, type SearchFields } from '@/lib/category-search';

/**
 * How good a Tenite board is as a choice — about 0 to 110, higher is better — for the order of the "All
 * categories" picker (the user, 20 Dec 2026: "Better categories on the top,
 * worse lower").
 *
 * "Good" means a fan who follows the scene has a fair shot at the ten: the
 * question is one people talk about, and the answers are names they know.
 * The score is the board's kind (`BASE`, `KINDS`) — career earnings and FNCS
 * wins at the top, the World Cup and the Globals next, single Div Cup and
 * Performance Evaluation cuts at the bottom — then adjusted by:
 *
 *   - region: the whole world, then Europe and North America, then Brazil,
 *     then the Middle East, Asia and Oceania (`regionPenalty`);
 *   - age: all time beats one year, this year beats last, a single season
 *     (C6S1) is below its whole year; 2019 ages slowly (`agePenalty`);
 *   - fame of the answers, for a board answered with players: the roster's
 *     fame band of everyone on the ten (`famePoints`), so "career earnings —
 *     United States" rises above "career earnings — Bahrain" on its own;
 *   - fame of the subject, for a teammates or paydays board: Bugha's
 *     teammates over a lesser-known player's.
 *
 * Analytics hook: how often a board is picked would be a good extra signal.
 * It is not fetched here — a caller with play counts can add points to this
 * score before handing it to `groupByQuality` / `categorySearch`.
 */

type TierOf = (key: string) => string | undefined;

/** Single boards, by id. */
const BASE: Record<string, number> = {
  'career-earnings': 100,
  'fncs-wins': 98,
  'major-wins': 94,
  'lan-earnings': 92,
  'lan-wins': 90,
  'fncs-earnings': 89,
  'org-earnings': 88,
  'tournament-wins': 87,
  'country-total-earnings': 86,
  'fncs-apps': 86,
  'first-million': 85,
  'country-fncs-wins': 85,
  'youngest-major-win': 84,
  'org-majors': 84,
  'earnings-no-wc': 82,
  'earnings-no-fncs': 82,
  'mode-earnings-solo': 80,
  'mode-earnings-duo': 80,
  'pairs-major-titles': 80,
  'lan-apps': 78,
  'fncs-top5': 78,
  'fncs-youngest': 78,
  'fncs-first-to': 78,
  'countries-fncs-winners': 78,
  'mode-earnings-trio': 76,
  'majors-in-a-row': 74,
  'fncs-streak-wins': 74,
  'fncs-finals-no-title': 74,
  'duo-longevity': 74,
  'fncs-oldest': 74,
  'fncs-win-rate': 74,
  'fncs-streak-finals': 72,
  'fncs-chapters': 72,
  'fncs-debut': 72,
  'fncs-in-a-row': 72,
  'oldest-major-win': 70,
  'country-per-capita': 70,
  'fncs-long-road': 70,
  'oldest-first-major-win': 68,
  'fncs-comebacks': 68,
  // DreamHack, Gamers8 and more earnings boards (20 Dec 2026).
  'best-payday': 84,
  'side-lan-earnings': 76,
  'not-epic-earnings': 74,
  'dh-earnings': 72,
  'side-lan-wins': 72,
  'dh-open-wins': 70,
  'dh-open-podiums': 64,
  'dh-open-apps': 64,
};

/** Families of boards, by the id's first part. */
const KINDS: Record<string, number> = {
  'year-earnings': 84,
  'fncs-year-earnings': 78,
  'fncs-region-earnings': 76,
  'region-lan-earnings': 70,
  'country-year-earnings-player': 64,
  'dh-open-earnings': 62,
  globals: 86,
  season: 80,
  'region-earnings': 80,
  'fncs-most': 78,
  'solo-fncs-money': 74,
  'solo-fncs': 72,
  'fncs-last': 72,
  'fncs-avg': 70,
  'org-year-earnings': 70,
  'country-year-earnings': 70,
  'country-earnings': 70,
  pool: 70,
  'fncs-first': 70,
  teammates: 68,
  'region-year-earnings': 68,
  'country-over': 66,
  'fncs-win-rate': 66,
  'fncs-youngest': 66,
  'region-country-earnings': 64,
  paydays: 62,
  'fncs-oldest': 62,
  derived: 62,
  'country-earnings-active': 60,
  'fncs-first-countries': 58,
  'fncs-last-countries': 58,
  born: 56,
  'fncs-fewest-finals': 54,
  divcup: 46,
  'divcup-last': 44,
  'divcup-first': 42,
  'divcup-all': 40,
  fpe: 36,
};

/** One-off events, by what the board's id names. Any other event is a regional final. */
const EVENTS: [RegExp, number][] = [
  [/World Cup Finals - Solo/, 97],
  [/World Cup Finals - Duos/, 95],
  [/Global Championship/, 93],
  [/Invitational 2022|Summit/, 84],
  [/Elite Series .*Championship/, 82],
  // Not Epic's (20 Dec 2026): the Riyadh money events first, the online DreamHack Opens last.
  [/Gamers8|Esports World Cup|Games of the Future/, 78],
  [/DreamHack Open/, 56],
  [/DreamHack/, 70],
];
const REGIONAL_FINAL = 64;
/** A regional final whose name carries no year is one of the 2020 one-offs (All-Star Showdown, the Invitational). */
const UNDATED_FINAL = { year: 2020, season: true };

/** The 2026 Solo FNCS field boards: the field's money and titles are the questions people have. */
const POOL_STAT: Record<string, number> = {
  earnings: 6,
  fncs: 5,
  'earnings-year': 3,
  youngest: 0,
  oldest: -1,
  countries: -2,
  'countries-money': -2,
  'fncs-apps': -2,
  orgs: -3,
  apps: -4,
  'earnings-least': -4,
};

/** Div Cup and Performance Evaluation boards: wins and money over attendance, and duo cuts last. */
const DIVCUP_STAT: Record<string, number> = { wins: 4, earnings: 3, finals: 2, average: 0, 'average-duos': -4, 'average-trios': -4 };
const FPE_STAT: Record<string, number> = { earnings: 2, sessions: 0, 'earnings-duos': -2, 'earnings-trios': -3 };

/** The board's kind before any adjustment. */
function baseOf(board: Board): number {
  if (board.id in BASE) return BASE[board.id];
  const parts = board.id.split(':');
  const kind = parts[0];
  if (kind === 'tournament') return EVENTS.find(([pattern]) => pattern.test(board.id))?.[1] ?? REGIONAL_FINAL;
  if (kind === 'globals') return parts[1] === 'worst' ? 74 : parts[1] === 'best' ? 88 : 84;
  if (kind === 'pool') return KINDS.pool + (POOL_STAT[parts[parts.length - 1]] ?? 0);
  if (kind === 'divcup') return KINDS.divcup + (DIVCUP_STAT[parts[1]] ?? 0) + (parts[2] === 'all' ? 6 : 0);
  if (kind === 'fpe') return KINDS.fpe + (FPE_STAT[parts[1]] ?? 0) + (parts[2] === 'all' ? 4 : 0);
  // A since-2021 cut of a fewest-finals board is a footnote to the board itself.
  if (kind === 'fncs-fewest-finals' && parts.length > 2) return KINDS[kind] - 4;
  const base = KINDS[kind] ?? 60;
  // The duo cut of a season or average board is the less-asked version.
  return board.id.includes(':duos') ? base - 4 : base;
}

/** The year a board is about, if one; a birth year or a money threshold is not one. */
function whenOf(board: Board): { year: number; season: boolean } | null {
  const kind = board.id.split(':')[0];
  if (kind === 'born' || kind === 'country-over') return null;
  // The World Cup is the one event nobody thinks of as old.
  if (kind === 'tournament' && /World Cup/.test(board.id)) return null;
  const when = yearOf(`${board.id} ${board.title}`);
  return when ?? (kind === 'tournament' ? UNDATED_FINAL : null);
}

/** A board's score (never below 0). `tierOf` is the roster's fame band for a page name. */
export function boardQuality(board: Board, tierOf: TierOf, now = new Date().getFullYear()): number {
  let score = baseOf(board);
  score -= regionPenalty(`${board.title} ${board.group}`);
  score -= agePenalty(whenOf(board), now);
  if (board.entity === 'player') {
    score += famePoints(board.rows.flatMap((row) => membersOf(row).map((member) => tierOf(member.key))));
  }
  const [kind, subject] = board.id.split(':');
  if ((kind === 'teammates' || kind === 'paydays') && subject) {
    const tier = tierOf(subject);
    score += tier === 'easy' ? 8 : tier === 'medium' ? 3 : 0;
  }
  return Math.max(0, score);
}

/** Every board's score at once, for the picker. */
export function boardQualities(boards: readonly Board[], tierOf: TierOf): Map<string, number> {
  const now = new Date().getFullYear();
  return new Map(boards.map((board) => [board.id, boardQuality(board, tierOf, now)]));
}

const NOUN: Record<Board['entity'], string> = {
  player: 'players',
  org: 'organisations',
  country: 'countries',
  tournament: 'tournaments events',
};

/**
 * What a board is found by: its title and heading, what it is answered with,
 * the subject's page name ("Vic0try0na" for "teammates of vic0"), an event's
 * full name and "lan" on a LAN. Never the answers.
 */
export function boardSearchFields(board: Board): SearchFields {
  const [kind, ...rest] = board.id.split(':');
  const keywords = [NOUN[board.entity]];
  if (kind === 'teammates' || kind === 'paydays') keywords.push(rest.join(' '));
  if (kind === 'tournament') keywords.push(rest.join(' '), ...lanKeywords(board.id));
  if (kind === 'globals') keywords.push('lan');
  return { title: board.title, group: board.group, keywords };
}

/**
 * A board's name in the picker: the title without its "Top 10", which every
 * board has and so says nothing there — "Career earnings", "Fortnite World
 * Cup Finals - Solo", "Most frequent teammates of Bugha". The board itself
 * still shows the full title.
 */
export function pickerLabel(title: string): string {
  const short = title.replace(/\s+/g, ' ').trim().replace(/^Top 10 (?:(?:by|at) )?/i, '');
  return short ? short[0].toUpperCase() + short.slice(1) : title;
}
