import type { GamePayloads, Outcome } from '@/analytics/types';
import type { Bios, Stint } from '@/data/liquipedia/bios';
import type { Facts } from '@/data/liquipedia/facts';
import { orgName, type Orgs } from '@/data/liquipedia/orgs';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { moneyShort, monthYear } from '@/lib/format';
import { makeRng, shuffle } from '@/lib/rng';
import { recordRound, startRound } from '@/games/shared/clue-round';
import { canAsk, type HeartRound } from '@/games/shared/heart-round';

/**
 * Pure logic for Transfer Window: name a player from the organisations they
 * have played for, revealed one at a time.
 *
 * Built to the user's roadmap (2 Oct 2026): current and former organisations,
 * how many, how long at each, what they won there, region, career timeline.
 * The timeline and the time at each need the dated stints in bios.json; with
 * only orgs.json's lists the game still plays, shuffled.
 *
 * Since 27 Dec 2026 (the user: "I would have only order here… hints do like in
 * ready up and career path, so you can choose them") it is always the
 * timeline, played on hearts, and the facts that used to be the last clues are
 * hints you ask for.
 */

/** `shuffled` only on a clone without bios.json, whose stints have no dates to order by. */
export type Mode = 'timeline' | 'shuffled';

/** Organisations a player needs on record to come up. */
export const MIN_ORGS = 3;
/** Organisation cards in a round, at most: a twelve-org journeyman shows the eight best-known. */
export const MAX_CARDS = 8;

export interface OrgCard {
  org: string;
  name: string;
  /** Null where the transfer was not recorded, and always without bios.json. */
  from: string | null;
  to: string | null;
  /** Where they play today. */
  current: boolean;
  /** Days actually spent there: a gap between two spells is not counted. Null when no spell has a start. */
  days: number | null;
  /** Times they signed: 2 when they left for over a month and came straight back. */
  spells: number;
  /** Regional FNCS titles won while here. */
  titles: number;
}

/** The facts a hint can show, a heart each. */
export type FactId = 'country' | 'titles' | 'earnings';
export const FACT_IDS: readonly FactId[] = ['country', 'titles', 'earnings'];

export type GameState = HeartRound<RosterPlayer, OrgCard, FactId> & { mode: Mode };

/** Who can come up: three organisations or more. */
export function eligible(bios: Bios) {
  return (players: RosterPlayer[]): RosterPlayer[] => players.filter((player) => bios.orgsOf(player.id).length >= MIN_ORGS);
}

const DAY = 86_400_000;

/** "3y 9m", "7m", "2w". */
export function lengthOf(days: number): string {
  if (days < 30) return `${Math.max(1, Math.round(days / 7))}w`;
  const months = Math.round(days / 30.44);
  return months < 12 ? `${months}m` : `${Math.floor(months / 12)}y${months % 12 ? ` ${months % 12}m` : ''}`;
}

/** A gap longer than this between two spells at one org is leaving and coming back. */
const AWAY = 31;

interface Move {
  org: string;
  spells: Stint[];
  current: boolean;
}

const endOf = (move: Move) => move.spells.reduce<string | null>((last, { to }) => (to && (!last || to > last) ? to : last), null);

/**
 * The stints as moves, one per card.
 *
 * Liquipedia often lists one signing twice: once with both dates, and again
 * with only the leaving date, or with none ("PSQ Jan 2022 → May 2022" then
 * "PSQ ? → May 2022", the user, 27 Dec 2026: "it doubles"). A repeat like that
 * goes. Two spells at one org with nowhere in between are one card too — 366
 * of 2,057 careers had such a pair, and the same crest twice in a row reads as
 * a mistake whether the player re-signed or not. Coming back after playing
 * somewhere else is still two cards.
 */
function movesOf(stints: readonly Stint[], isCurrent: (stint: Stint) => boolean): Move[] {
  const repeat = (stint: Stint) =>
    stint.from === null &&
    !isCurrent(stint) &&
    stints.some(
      (other) =>
        other !== stint &&
        other.org === stint.org &&
        other.from !== null &&
        (stint.to === null ||
          (stint.to >= other.from && (!other.to || Date.parse(stint.to) - Date.parse(other.to) <= AWAY * DAY))),
    );
  return joined(stints.filter((stint) => !repeat(stint)).map((stint) => ({ org: stint.org, spells: [stint], current: isCurrent(stint) })));
}

/** The moves with neighbours at one org made one. */
function joined(moves: readonly Move[]): Move[] {
  const out: Move[] = [];
  for (const move of moves) {
    const last = out[out.length - 1];
    if (last?.org === move.org) {
      out[out.length - 1] = { org: last.org, spells: [...last.spells, ...move.spells], current: last.current || move.current };
    } else out.push(move);
  }
  return out;
}

/** Days at the org and the times signed, overlapping spells counted once. */
function timeAt(move: Move, today: number): { days: number | null; spells: number } {
  let days: number | null = null;
  let spells = 0;
  let until = -Infinity;
  for (const { from, to } of move.spells) {
    if (!from) continue;
    const start = Date.parse(from);
    // An open spell with no leave on record, at an org they are not at: how long is not known.
    const end = to ? Date.parse(to) : move.current ? today : NaN;
    if (start - until > AWAY * DAY) spells++;
    if (!Number.isFinite(end)) continue;
    days = (days ?? 0) + Math.max(0, end - Math.max(start, until)) / DAY;
    until = Math.max(until, end);
  }
  return { days, spells: Math.max(1, spells) };
}

/**
 * The cards, at most `MAX_CARDS`, oldest first: a move each, or without dates
 * an org each. A long list keeps the orgs with a Liquipedia page first, then
 * the most recent.
 */
function cardsFor(
  player: RosterPlayer,
  stints: readonly Stint[],
  mode: Mode,
  orgs: Orgs | null,
  facts: Facts | null,
  today: number,
): OrgCard[] {
  const isCurrent = (stint: Stint) =>
    stint.to === null && (orgs?.get(stint.org)?.current.includes(player.id) ?? orgName(stint.org, orgs) === player.team);
  let moves = movesOf(stints, isCurrent);
  if (mode === 'shuffled') {
    const seen = new Set<string>();
    moves = moves.filter((move) => !seen.has(move.org) && seen.add(move.org));
  }
  if (moves.length > MAX_CARDS) {
    const keep = new Set(
      moves
        .map((move, index) => ({ move, index, notable: orgs?.get(move.org)?.hasPage ? 1 : 0 }))
        .sort((a, b) => b.notable - a.notable || b.index - a.index)
        .slice(0, MAX_CARDS)
        .map((entry) => entry.move),
    );
    // Dropping what was between two spells leaves them side by side.
    moves = joined(moves.filter((move) => keep.has(move)));
  }
  const wins = facts?.of(player.id).fncsWinDates ?? [];
  return moves.map((move) => ({
    org: move.org,
    name: orgName(move.org, orgs),
    from: move.spells[0].from,
    to: move.current || move.spells.some((spell) => spell.from && !spell.to) ? null : endOf(move),
    current: move.current,
    ...timeAt(move, today),
    titles: wins.filter((day) => move.spells.some(({ from, to }) => from && day >= from && (!to || day <= to))).length,
  }));
}

export function createGame(
  player: RosterPlayer,
  bios: Bios,
  orgs: Orgs | null,
  facts: Facts | null,
  today: Date = new Date(),
): GameState {
  const mode: Mode = bios.dated ? 'timeline' : 'shuffled';
  const cards = cardsFor(player, bios.stintsOf(player.id), mode, orgs, facts, today.getTime());
  // Shuffled by who it is, so a challenge link deals the friend the same order.
  return { ...startRound(player, mode === 'timeline' ? cards : shuffle(makeRng(player.id), cards)), mode, hints: [] };
}

/** What a hint says about the player, or null where the data does not know. */
export function factOf(player: RosterPlayer, id: FactId): string | null {
  if (id === 'country') return player.countryName;
  if (id === 'titles') return player.fncsWins ? String(player.fncsWins) : 'None';
  return player.earningsKnown ? moneyShort(player.earnings) : null;
}

/** Whether a hint can show a fact now: one not shown yet, paid for with a heart that is not the last. */
export function canHint(state: GameState, id: FactId): boolean {
  return canAsk(state, id) && factOf(state.secret, id) !== null;
}

export function takeHint(state: GameState, id: FactId): GameState {
  return canHint(state, id) ? { ...state, hints: [...state.hints, id] } : state;
}

/** A card's dates as one line: "Mar 2019 → Dec 2022", "Dec 2024 → now". */
export function span(card: OrgCard): string | null {
  if (!card.from && !card.to && !card.current) return null;
  const from = card.from ? monthYear(card.from) : '?';
  const to = card.current ? 'now' : card.to ? monthYear(card.to) : '?';
  return `${from} → ${to}`;
}

export function record(state: GameState): { outcome: Outcome; r: GamePayloads['transfer-window'] } {
  const { outcome, r } = recordRound(state, (card) => ({ id: `org:${card.org}`, name: card.name }));
  return { outcome, r: { ...r, hints: state.hints } };
}
