import { agePenalty, lanKeywords, regionPenalty, yearOf, type SearchFields } from '@/lib/category-search';
import type { Criterion } from './criteria';

/**
 * How good a List category is as a choice — about 0 to 110, higher is better
 * — for the order of the picker (the user, 20 Dec 2026, of Tenite: "Better
 * categories on the top, worse lower… Same for list").
 *
 * The same idea as Tenite's `board-quality.ts`: the kind of list first
 * (`KINDS` — the $500K club, FNCS winners and LAN winners at the top; single
 * Div Cup seasons and Performance Evaluation counts at the bottom), then
 *
 *   - region: world, then Europe and North America, then the small regions;
 *   - age: all time over one year, this year over 2021, a season below a year;
 *   - how many household names are on it (`knownPoints`) — a count, not a
 *     share as on Tenite's ten: FaZe's list is a good one for its twenty
 *     famous names, however many unknowns played for them too;
 *   - the subject's fame for a "played 10+ tournaments with X" list;
 *   - length: past 60 names a 90-second round is a slog, so long lists sink.
 *
 * Analytics hook: how often a list is picked would be a good extra signal; a
 * caller with play counts can add points to this score. Not fetched here.
 */

type TierOf = (key: string) => string | undefined;

const KINDS: Record<string, number> = {
  earnings: 90,
  'fncs-wins': 90,
  'lan-winners': 88,
  'every-global': 86,
  fncs: 84,
  'fncs-back-to-back': 82,
  'majors-back-to-back': 82,
  'countries-fncs': 80,
  'won-in-year': 78,
  'fncs-apps': 76,
  'fncs-age': 76,
  'year-earnings': 76,
  season: 76,
  pool: 74,
  'countries-over': 74,
  org: 72,
  'country-fncs': 72,
  followers: 70,
  both: 70,
  'country-earnings': 70,
  'country-lan': 68,
  with: 68,
  'solo-fncs-both': 62,
  'divcup-wins': 54,
  'fncs-every': 52,
  'finals-pair': 50,
  'divcup-finals': 50,
  'divcup-won': 46,
  'fpe-sessions': 38,
  'divcup-every': 36,
  // DreamHack, Gamers8 and the big LANs Epic did not run (20 Dec 2026).
  'gamers8-ewc-winners': 76,
  'side-lan-winners': 74,
  'dh-lan-winners': 72,
  'dh-open-and-fncs-winners': 72,
  'dh-open-winners': 70,
  'side-field': 62,
  'dh-open-finals': 54,
};

/** Players' fame band, when an answer carries one (`RosterPlayer.tier`); countries do not. */
const tierOfAnswer = (answer: Criterion['answers'][number]) => (answer as { tier?: string }).tier;

/** How much a name counts towards "people know these": a top name fully, a known one half. */
const KNOWN: Record<string, number> = { easy: 1, medium: 0.5 };

/** About -4 for a list of nobody anyone knows, up to +8 for twenty household names. */
function knownPoints(tiers: readonly (string | undefined)[]): number {
  const known = tiers.reduce((sum, tier) => sum + (tier ? (KNOWN[tier] ?? 0) : 0), 0);
  return Math.min(12, known * 0.6) - 4;
}

export function listQuality(criterion: Criterion, tierOf: TierOf, now = new Date().getFullYear()): number {
  const [kind, subject] = criterion.id.split(':');
  let score = KINDS[kind] ?? 60;
  // An event pair is as good as its events: the World Cup and the Globals are the ones people remember.
  if (kind === 'both') score += /World Cup/.test(criterion.title) ? 8 : /Global Championship/.test(criterion.title) ? 4 : 0;
  // Duo and trio winners are the narrower cut of the same list.
  if (/:(duos|trios)$/.test(criterion.id)) score -= 2;
  score -= regionPenalty(criterion.title);
  // The World Cup is the one event nobody thinks of as old.
  score -= agePenalty(kind === 'both' && /World Cup/.test(criterion.title) ? null : yearOf(criterion.title), now);
  const tiers = criterion.answers.map(tierOfAnswer);
  if (tiers.some(Boolean)) score += knownPoints(tiers);
  if (kind === 'with' && subject) {
    const tier = tierOf(subject);
    score += tier === 'easy' ? 8 : tier === 'medium' ? 3 : 0;
  }
  const size = criterion.answers.length;
  if (size > 60) score -= Math.min(8, (size - 60) / 20);
  return Math.max(0, score);
}

export function listQualities(criteria: readonly Criterion[], tierOf: TierOf): Map<string, number> {
  const now = new Date().getFullYear();
  return new Map(criteria.map((criterion) => [criterion.id, listQuality(criterion, tierOf, now)]));
}

/** What a list is found by: title, heading, subtitle, what it is answered with, and "lan" for a LAN. */
export function listSearchFields(criterion: Criterion): SearchFields {
  const keywords = [criterion.subtitle ?? '', criterion.noun ?? 'players', ...lanKeywords(criterion.title)];
  const [kind, subject] = criterion.id.split(':');
  if (kind === 'with' && subject) keywords.push(subject);
  return { title: criterion.title, group: groupOf(criterion), keywords };
}

/** Which heading a list sits under, read off its id prefix. */
export function groupOf(criterion: Criterion): string {
  const [kind, year] = criterion.id.split(':');
  switch (kind) {
    case 'season':
      return `The ${year} season`;
    case 'pool':
      return 'Qualified fields';
    case 'both':
    case 'every-global':
    case 'finals-pair':
      return 'Two events at once';
    case 'fncs':
    case 'fncs-wins':
    case 'fncs-apps':
    case 'fncs-back-to-back':
    case 'majors-back-to-back':
    case 'fncs-age':
      return 'FNCS';
    case 'earnings':
    case 'year-earnings':
      return 'Earnings';
    case 'won-in-year':
    case 'fncs-every':
      return 'Year by year';
    case 'country-fncs':
    case 'country-earnings':
    case 'country-lan':
    case 'countries-over':
      return 'By country';
    case 'org':
      return 'Organisations';
    case 'with':
      return 'Teammates';
    case 'divcup-finals':
    case 'divcup-wins':
    case 'divcup-won':
    case 'divcup-every':
      return 'Div Cups';
    case 'fpe-sessions':
      return 'Performance Evaluations';
    case 'dh-open-winners':
    case 'dh-open-finals':
    case 'dh-open-and-fncs-winners':
    case 'dh-lan-winners':
    case 'side-lan-winners':
    case 'gamers8-ewc-winners':
    case 'side-field':
      return 'DreamHack and other LANs';
    default:
      return 'Titles';
  }
}
