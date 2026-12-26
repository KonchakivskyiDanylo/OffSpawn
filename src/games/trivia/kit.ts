import type { Stint } from '@/data/liquipedia/bios';
import { COUNTRY_CODES } from '@/data/liquipedia/countries';
import type { FameTier, RosterPlayer } from '@/data/liquipedia/roster';
import { monthYear } from '@/lib/format';
import { sample, shuffle, type Rng } from '@/lib/rng';
import { normalizeName } from '@/lib/text';
import type { Ctx, Topic, TriviaEvent } from './context';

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
export interface Draft {
  text: string;
  right: Option;
  wrong: Option[];
  explanation: string;
  /** Numbers and bands read best in order rather than shuffled. */
  ordered?: (a: Option, b: Option) => number;
  /** What the builder chose that the subject did not say: the country, youngest or oldest. */
  ask?: Ask;
}

export interface Template {
  kind: Kind;
  /** Needs bios.json. */
  bios?: boolean;
  subjects: (ctx: Ctx) => Subject[];
  build: (ctx: Ctx, subject: Subject, rng: Rng) => Draft | null;
}

// ---------------------------------------------------------------- helpers --

export const playerOption = (ctx: Ctx, id: string, flag = true): Option => {
  const player = ctx.byId.get(id);
  return {
    id,
    label: ctx.name(id),
    ...(flag && player ? { flag: { code: player.country, name: player.countryName } } : {}),
  };
};

export const countryOption = (country: string): Option => ({
  id: country,
  label: country,
  flag: { code: COUNTRY_CODES[country] ?? null, name: country },
});

export const orgOption = (ctx: Ctx, id: string): Option => ({ id, label: ctx.orgLabel(id) });

/** "Peterbot & Pollo", "Merstach, Queasy & SwizzY". */
export function listNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/** "Peterbot and Pollo", for a sentence rather than a button. */
export function andNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

export const teamKey = (ids: readonly string[]) => [...ids].sort().join('+');

/** A team as one option: its players' handles, the key its sorted ids. */
export const teamOption = (ctx: Ctx, ids: readonly string[]): Option => ({
  id: teamKey(ids),
  label: listNames(ids.map(ctx.name)),
  ...(ids.length === 1 ? { flag: { code: ctx.byId.get(ids[0])?.country ?? null, name: ctx.byId.get(ids[0])?.countryName ?? null } } : {}),
});

/** A placement whose every player has a roster row, and that is one whole team rather than a tie. */
export function wholeTeam(ctx: Ctx, event: TriviaEvent, players: readonly string[]): boolean {
  return (
    players.length === event.size &&
    new Set(players).size === players.length &&
    players.every((id) => ctx.byId.has(id))
  );
}

/** The `count` first items of `items` whose key is new, in order. */
export function distinctBy<T>(items: readonly T[], key: (item: T) => string, count: number, taken: Set<string>): T[] {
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
export function threeFrom(rng: Rng, right: Option, candidates: readonly Option[]): Option[] | null {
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

export const byNumber = (a: Option, b: Option) => Number(a.id) - Number(b.id);

/**
 * Numbers near `answer` as wrong options: the closest few on a log scale, so
 * a 3rd place is set against 2nd, 5th and 6th rather than 87th.
 */
export function nearNumbers(rng: Rng, answer: number, candidates: readonly number[], keep = 6): number[] {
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
export function stintPhrase(stints: readonly Stint[], current: boolean): string {
  const from = stints.map((stint) => stint.from).filter((d): d is string => Boolean(d)).sort()[0];
  const ends = stints.map((stint) => stint.to);
  const to = ends.includes(null) ? null : ends.filter((d): d is string => Boolean(d)).sort().pop();
  if (from && to) return ` from ${monthYear(from)} to ${monthYear(to)}`;
  if (from && current) return ` since ${monthYear(from)}`;
  if (from) return ` from ${monthYear(from)}`;
  if (to) return ` until ${monthYear(to)}`;
  return '';
}

export function stintsAt(ctx: Ctx, player: string, org: string): Stint[] {
  return (ctx.data.bios?.stintsOf(player) ?? []).filter((stint) => stint.org === org);
}

export const isCurrent = (ctx: Ctx, player: string, org: string) => ctx.data.orgs.get(org)?.current.includes(player) ?? false;

/**
 * Notable organisations a player was never at, closest to their region first.
 * Wrong answers to "which organisation…" must be places they never played.
 */
export function strangerOrgs(ctx: Ctx, player: string, region: string | null): Option[] {
  const theirs = ctx.orgsOf(player);
  const free = ctx.notableOrgs.filter((org) => !theirs.has(org.id) && !org.ever.includes(player));
  const local = free.filter((org) => org.region === region).slice(0, 24);
  return (local.length >= 6 ? local : free.slice(0, 40)).map((org) => orgOption(ctx, org.id));
}

/** Up to `count` others from the same pool as `anchor`, for a which-of-these-four question. */
export function companions(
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
