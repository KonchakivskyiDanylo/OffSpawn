import type { GamePayloads, Outcome } from '@/analytics/types';
import type { Majors } from '@/data/liquipedia/majors';
import type { FameTier, Roster } from '@/data/liquipedia/roster';
import { parseLobby, roundName } from '@/games/shared/lobbies';
import { ordinal } from '@/lib/format';
import { makeRng, pick, shuffle } from '@/lib/rng';

/**
 * Pure logic for Standings: the top ten of one big tournament, shuffled, put
 * back in the order they finished — and Head to Head, ten quick "which of
 * these two finished higher?" calls.
 *
 * The user, 19 Dec 2026: "a game like sort the table: you have a top 10 of a
 * tournament and you have to sort it out." Pyramid's check-the-whole-order
 * loop on a plain list, with arrows instead of red tiles so a miss says which
 * way to go, and one team per place so there are no ties to allow for.
 */

export const SIZE = 10;
/** How far down a field Head to Head may reach for a team. */
export const FIELD_DEPTH = 30;
/** "Place one for me", per round. */
export const MAX_HINTS = 3;
/** Pairs in one Head to Head run. */
export const PAIRS = 10;

export type Difficulty = 'easy' | 'medium' | 'hard';
export type Mode = 'sort' | 'h2h';

/**
 * What each level promises.
 *
 * `checks` is how many times the order can be checked before the round is
 * lost — as many as you like on Easy, where checking is how you learn the
 * order. `gap` is how many places apart a Head to Head pair is: wide on Easy,
 * so a pair is a team that made the podium against one that scraped the top
 * 20; a place or two on Hard.
 */
export const LEVELS: Record<Difficulty, { checks: number; gap: [number, number] }> = {
  easy: { checks: Number.POSITIVE_INFINITY, gap: [6, Number.POSITIVE_INFINITY] },
  medium: { checks: 3, gap: [3, 8] },
  hard: { checks: 1, gap: [1, 3] },
};

const TEAM_SIZE: Record<string, number> = { Solo: 1, Duo: 2, Trio: 3, Squad: 4 };

/** "Duos" — the mode as a line under the event's name says it. */
export const MODE_LABEL: Record<string, string> = { Solo: 'Solo', Duo: 'Duos', Trio: 'Trios', Squad: 'Squads' };

/** How well known a player is, for "is this event famous enough for Easy". */
const FAME: Record<FameTier, number> = { easy: 1, medium: 0.5, hard: 0 };
/**
 * The least an Easy event's top ten may average on `FAME`. It keeps out the
 * NA West finals (0.05–0.35 on the 19 Dec 2026 export: nearly nobody in them
 * is an Easy player) and leaves every Globals, the World Cup and the European
 * and NA Central finals (0.6 and up).
 */
const EASY_FAME = 0.6;

export interface Member {
  id: string;
  name: string;
  country: string | null;
  countryName: string | null;
}

/** One finish at one event: a solo player or a whole duo, trio or squad. */
export interface Team {
  /** The members' page names, sorted and joined — the same team at another event has the same id. */
  id: string;
  /** "Peterbot & Pollo", "Japko, panzer & Setty". */
  name: string;
  placement: number;
  /** In the label's order. */
  members: Member[];
}

export interface StandingsEvent {
  /** The tournament's full name in the data — the id. */
  name: string;
  /** "FNCS 2024 Major 1: Europe", "2019 World Cup: Duos". */
  title: string;
  date: string;
  year: number;
  region: string | null;
  /** Solo, Duo, Trio, Squad. */
  mode: string;
  /** Played offline: the World Cup, the Globals, the Summit… — no region to show. */
  lan: boolean;
  /** Every team in the top `FIELD_DEPTH` whose whole line-up is on the roster, best first. */
  teams: Team[];
  /** Places 1 to 10 are all there, so the event can be a board. */
  complete: boolean;
  /** The top ten's average `FAME`, 0 to 1. */
  fame: number;
  /**
   * DreamHack, Gamers8 or another big LAN Epic did not run (side_events.json):
   * 'DreamHack Open', 'DreamHack', 'Gamers8' or 'LAN'. Never on Easy or Medium
   * of the normal pool — Hard, or the "DreamHack & big LANs" events choice.
   */
  series?: string;
}

// ----------------------------------------------------------------- events --

/** "aqua & nyhrox", "Japko, panzer & Setty" — Pyramid's style for a team. */
function teamLabel(names: string[]): string {
  return names.length <= 2 ? names.join(' & ') : `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
}

/**
 * The event as a headline: "FNCS 2024 Major 1: Europe", "FNCS C2S4: NA East",
 * "FNCS 2025 Global Championship", "2019 World Cup: Duos".
 *
 * Built on the round names Which Lobby? and Rewind use, so an event reads the
 * same in every game, with "FNCS" put back in front: here there is no picker
 * around it to say which series it is.
 */
export function eventTitle(name: string, year: number): string {
  const { round, variant } = parseLobby(name);
  if (/World Cup/.test(round)) return `${year} World Cup${variant ? `: ${variant}` : ''}`;
  if (/^Reload Elite Series/.test(name)) return `Reload Elite Series ${year}`;
  const series = /\bFNCS\b/.test(name) ? 'FNCS ' : '';
  return `${series}${roundName(name, year)}${variant ? `: ${variant}` : ''}`;
}

/** Today as "YYYY-MM-DD", to compare with an event's date. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Every major that has happened, with the teams that can be shown.
 *
 * A team is shown by its handles and flags, so a finish whose line-up is not
 * whole — a member with no Liquipedia page, two teams tied on one place — is
 * left out. An event dated after `today` is left out (the data carries the
 * FNRC 2027 qualifiers, empty, ahead of time), and so is one with no winner on
 * record: Liquipedia fills a leaderboard over the days after the event.
 */
export function buildEvents(majors: Majors, roster: Roster, today: string = todayIso()): StandingsEvent[] {
  return eventsFrom(majors, roster, today);
}

/** "DreamHack Open - July 2020: Europe" -> "DreamHack Open July 2020: Europe"; "Gotaga On Tour: Finals" -> "Gotaga On Tour". */
export function sideTitle(name: string): string {
  return name
    .replace(/\s*[-:]?\s*Finals?$/, '')
    .replace(/\s+-\s+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** The side events (`loadSideEvents`) as Standings events, marked with their series. */
export function buildSideEvents(side: Majors, roster: Roster, today: string = todayIso()): StandingsEvent[] {
  return eventsFrom(side, roster, today);
}

function eventsFrom(majors: Majors, roster: Roster, today: string): StandingsEvent[] {
  const byId = new Map(roster.players.map((player) => [player.id, player]));
  const out: StandingsEvent[] = [];
  for (const tournament of majors.tournaments) {
    // A side event's format can carry a note: "Squad(''ESL Featuring Fortnite'' UEFN mode)", "Duos(…)".
    const mode = tournament.series
      ? (/^(Solo|Duo|Trio|Squad)/i.exec(tournament.mode ?? '')?.[1] ?? '').replace(/^./, (c) => c.toUpperCase())
      : (tournament.mode ?? '');
    const size = TEAM_SIZE[mode];
    if (!size || tournament.date > today) continue;
    const field = majors.fieldOf(tournament.name);
    if (field[0]?.placement !== 1) continue;
    const teams: Team[] = field
      .filter(
        ({ placement, players }) =>
          placement <= FIELD_DEPTH && players.length === size && players.every((id) => byId.has(id)),
      )
      .map(({ placement, players }) => {
        const members = players
          .map((id) => byId.get(id)!)
          .map((player) => ({ id: player.id, name: player.name, country: player.country, countryName: player.countryName }))
          .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));
        return {
          id: [...players].sort().join('|'),
          name: teamLabel(members.map((member) => member.name)),
          placement,
          members,
        };
      });
    const top = teams.slice(0, SIZE);
    const complete = top.length === SIZE && top.every((team, index) => team.placement === index + 1);
    const tiers = top.flatMap((team) => team.members.map((member) => FAME[byId.get(member.id)!.tier]));
    const series = tournament.series;
    out.push({
      name: tournament.name,
      title: series ? sideTitle(tournament.name) : eventTitle(tournament.name, tournament.year),
      date: tournament.date,
      year: tournament.year,
      region: tournament.region,
      mode,
      lan: series ? !tournament.online : !/Grand (Finals|Royale)/i.test(tournament.name),
      teams,
      complete,
      fame: tiers.length ? tiers.reduce((sum, value) => sum + value, 0) / tiers.length : 0,
      ...(series ? { series } : {}),
    });
  }
  return out;
}

const isFncs = (event: StandingsEvent) => /\bFNCS\b/.test(event.name);

/**
 * The events everyone has heard of: the Global Championships, the 2019 World
 * Cup, the Reload Elite Series, and the European and North American FNCS
 * finals since 2024.
 */
export function isFamous(event: StandingsEvent): boolean {
  if (/Global Championship|^Fortnite World Cup|^Reload Elite Series/.test(event.name)) return true;
  return isFncs(event) && (event.region === 'Europe' || event.region === 'North America') && event.year >= 2024;
}

/**
 * Whether an event comes up at a level. Easy: the famous ones whose top ten
 * are mostly players people know. Medium: those, plus every European, North
 * American and Brazilian FNCS final since 2019. Hard: everything.
 */
export function inLevel(event: StandingsEvent, level: Difficulty): boolean {
  if (level === 'hard') return true;
  if (level === 'easy') return isFamous(event) && event.fame >= EASY_FAME;
  return (
    isFamous(event) ||
    (isFncs(event) && (event.region === 'Europe' || event.region === 'North America' || event.region === 'Brazil'))
  );
}

/**
 * The "DreamHack & big LANs" choice: only the side events. Easy is the LANs
 * whose top ten is mostly known names, Medium every LAN, Hard the online
 * DreamHack Open finals as well.
 */
export function inLanLevel(event: StandingsEvent, level: Difficulty): boolean {
  if (!event.series) return false;
  if (level === 'hard') return true;
  if (!event.lan) return false;
  return level === 'medium' || event.fame >= EASY_FAME;
}

/** The events a Standings board can be dealt from at a level. */
export function sortPool(events: readonly StandingsEvent[], level: Difficulty): StandingsEvent[] {
  return events.filter((event) => event.complete && inLevel(event, level));
}

/** Every pair of teams at one event the level's `gap` allows, better finish first. */
export function pairsIn(event: StandingsEvent, level: Difficulty): [Team, Team][] {
  const [least, most] = LEVELS[level].gap;
  const out: [Team, Team][] = [];
  for (let i = 0; i < event.teams.length; i++) {
    for (let j = i + 1; j < event.teams.length; j++) {
      const gap = event.teams[j].placement - event.teams[i].placement;
      if (gap >= least && gap <= most) out.push([event.teams[i], event.teams[j]]);
    }
  }
  return out;
}

/** The events Head to Head can draw a pair from at a level. */
export function h2hPool(events: readonly StandingsEvent[], level: Difficulty): StandingsEvent[] {
  return events.filter((event) => inLevel(event, level) && pairsIn(event, level).length > 0);
}

// ------------------------------------------------------------------- sort --

export interface Clue {
  /** `up`: finished higher than where it stood; `down`: lower. */
  dir: 'up' | 'down';
  /** The position it stood at when the check said so. */
  at: number;
}

export interface SortState {
  event: StandingsEvent;
  /** The right order, 1st first. */
  answer: Team[];
  difficulty: Difficulty;
  /** Fixes the shuffle, so a challenge link deals the same board. */
  seed: string;
  /** The current arrangement, 1st first. */
  order: Team[];
  /** Teams a check (or a hint) has confirmed in place: green, and they cannot move again. */
  locked: ReadonlySet<string>;
  /**
   * Teams the player has locked themselves — "I think this one is right, keep
   * it there". They stay put like the green ones, but only until the player
   * unlocks them or a check finds them out of place.
   */
  pinned: ReadonlySet<string>;
  /** Teams put in place by "Place one for me". */
  hinted: ReadonlySet<string>;
  /** The check on which each team turned green (1 = the first). Hinted teams are not in it. */
  rightOn: ReadonlyMap<string, number>;
  /**
   * What the last check said about each team it found out of place.
   *
   * Kept on the team, not the row: a move shifts the teams around it, and
   * "finished above 5th" is still true wherever it has been moved to — wiping
   * it would take back what the check already told you.
   */
  clues: ReadonlyMap<string, Clue>;
  checks: number;
  checksLeft: number;
  hints: number;
  /** How many times the player locked a row, for the analytics. */
  pins: number;
  status: 'playing' | 'won' | 'lost';
  gaveUp: boolean;
}

/** A seed for a new round: short, since it travels in a challenge link. */
export function newSeed(): string {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

/**
 * The next event at a level, steering clear of the ones in `avoid` (this
 * session's last few) while anything else is left.
 */
export function drawEvent(
  events: readonly StandingsEvent[],
  level: Difficulty,
  seed: string,
  avoid: readonly string[] = [],
  /** Deal only DreamHack and the big LANs Epic did not run (`inLanLevel`). */
  lans = false,
): StandingsEvent | null {
  const pool = lans ? events.filter((event) => event.complete && inLanLevel(event, level)) : sortPool(events, level);
  if (pool.length === 0) return null;
  const fresh = pool.filter((event) => !avoid.includes(event.name));
  return pick(makeRng(`${seed}:event`), fresh.length ? fresh : pool);
}

/** How many of `order` stand where they finished. */
function countInPlace(order: readonly Team[]): number {
  return order.filter((team, position) => team.placement === position + 1).length;
}

/** The most a fresh shuffle may have in place: never enough to give the board away. */
export const MAX_START_IN_PLACE = 2;

/**
 * A board on one event. The shuffle comes from `seed` alone, so the same
 * event and seed deal the same board — what a challenge link relies on.
 *
 * Reshuffled until at most one team is in place. Fifty tries all failing is
 * about a 1-in-10^29 event, and the fallback still keeps the promise: the
 * order rotated by one, which has nobody in place.
 */
export function createSort(event: StandingsEvent, difficulty: Difficulty, seed: string): SortState {
  const answer = event.teams.slice(0, SIZE);
  const rng = makeRng(`${seed}:order`);
  let order = shuffle(rng, answer);
  for (let tries = 0; countInPlace(order) > 1 && tries < 50; tries++) order = shuffle(rng, answer);
  if (countInPlace(order) > MAX_START_IN_PLACE) order = [...answer.slice(1), answer[0]];
  return {
    event,
    answer,
    difficulty,
    seed,
    order,
    locked: new Set(),
    pinned: new Set(),
    hinted: new Set(),
    rightOn: new Map(),
    clues: new Map(),
    checks: 0,
    checksLeft: LEVELS[difficulty].checks,
    hints: 0,
    pins: 0,
    status: 'playing',
    gaveUp: false,
  };
}

/** Green: confirmed in place by a check or a hint, for good. */
export function isLocked(state: SortState, position: number): boolean {
  const team = state.order[position];
  return Boolean(team) && state.locked.has(team.id);
}

/** Locked by the player, and so held where it is until unlocked. */
export function isPinned(state: SortState, position: number): boolean {
  const team = state.order[position];
  return Boolean(team) && state.pinned.has(team.id);
}

/** Whether a row stays put when the teams around it move: green, or locked by the player. */
export function isFixed(state: SortState, position: number): boolean {
  return isLocked(state, position) || isPinned(state, position);
}

/** The positions that can still move, top down. */
function freePositions(state: SortState): number[] {
  return state.order.flatMap((_, position) => (isFixed(state, position) ? [] : [position]));
}

/**
 * The player's own lock on a row, on or off. Green rows are confirmed and
 * cannot be locked or unlocked; nothing changes once the round is over.
 * Unlocking is free.
 */
export function togglePin(state: SortState, position: number): SortState {
  const team = state.order[position];
  if (state.status !== 'playing' || !team || state.locked.has(team.id)) return state;
  const pinned = new Set(state.pinned);
  if (pinned.delete(team.id)) return { ...state, pinned };
  pinned.add(team.id);
  return { ...state, pinned, pins: state.pins + 1 };
}

/** Swaps two teams — "tap two to swap". Green and locked rows stay put, and so does a finished board. */
export function swap(state: SortState, a: number, b: number): SortState {
  if (state.status !== 'playing' || a === b || isFixed(state, a) || isFixed(state, b)) return state;
  if (!state.order[a] || !state.order[b]) return state;
  const order = [...state.order];
  [order[a], order[b]] = [order[b], order[a]];
  return { ...state, order };
}

/**
 * Moves one team to another row and slides the ones in between along — a
 * drag. Green and locked rows stay where they are and are stepped over, as on
 * a real table where the confirmed places are pinned.
 */
export function moveTo(state: SortState, from: number, to: number): SortState {
  if (state.status !== 'playing' || from === to) return state;
  const free = freePositions(state);
  const i = free.indexOf(from);
  const j = free.indexOf(to);
  if (i < 0 || j < 0) return state;
  const teams = free.map((position) => state.order[position]);
  const [moving] = teams.splice(i, 1);
  teams.splice(j, 0, moving);
  const order = [...state.order];
  free.forEach((position, k) => {
    order[position] = teams[k];
  });
  return { ...state, order };
}

/** The row a ▲ or ▼ press moves to: the next one up or down that can move, or null. */
export function neighbour(state: SortState, position: number, dir: -1 | 1): number | null {
  for (let next = position + dir; next >= 0 && next < state.order.length; next += dir) {
    if (!isFixed(state, next)) return next;
  }
  return null;
}

/** ▲ or ▼ on a row: one step past the next row that can move. */
export function nudge(state: SortState, position: number, dir: -1 | 1): SortState {
  const next = neighbour(state, position, dir);
  return next === null ? state : moveTo(state, position, next);
}

/**
 * Checks the whole order.
 *
 * Everything in place turns green and locks for good, noting the check it
 * came right on; every other team gets an arrow, which way and not how far.
 * The player's own locks are checked like any other row: a right one turns
 * green, a wrong one is unlocked. All ten right wins. Anything less spends a
 * check where the level counts them, and the last one ends the round.
 */
export function check(state: SortState): SortState {
  if (state.status !== 'playing') return state;
  const checks = state.checks + 1;
  const locked = new Set(state.locked);
  const rightOn = new Map(state.rightOn);
  const clues = new Map<string, Clue>();
  state.order.forEach((team, position) => {
    if (team.placement === position + 1) {
      if (!locked.has(team.id)) {
        locked.add(team.id);
        rightOn.set(team.id, checks);
      }
    } else clues.set(team.id, { dir: team.placement < position + 1 ? 'up' : 'down', at: position });
  });
  // Every lock is settled: right ones are green now, wrong ones are let go.
  const pinned = new Set<string>();
  const next = { ...state, locked, pinned, rightOn, clues, checks };
  if (clues.size === 0) return { ...next, status: 'won' };
  const checksLeft = state.checksLeft - 1;
  return { ...next, checksLeft, status: checksLeft <= 0 ? 'lost' : 'playing' };
}

/** Whether "Place one for me" can be pressed. */
export function canHint(state: SortState): boolean {
  return state.status === 'playing' && state.hints < MAX_HINTS;
}

/**
 * "Place one for me": the team furthest from its place (the higher row on a
 * tie) is moved there and locked green, and whoever stood there takes its old
 * row. Either of the two may have been locked by the player — both were out
 * of place — so the hint unlocks them.
 *
 * The furthest, because that is the one a hint saves the most work on; the
 * podium is usually the part people already know. A hint that leaves all ten
 * in place ends the round as a win, the rest scored as right on the next
 * check, which is what pressing Check would have done. With nothing out of
 * place to fix — all ten already right, unchecked — it does what a check
 * would, so the button never tells you anything by doing nothing.
 */
export function hint(state: SortState): SortState {
  if (!canHint(state)) return state;
  let from = -1;
  let furthest = 0;
  state.order.forEach((team, position) => {
    if (state.locked.has(team.id)) return;
    const distance = Math.abs(team.placement - 1 - position);
    if (distance > furthest) {
      furthest = distance;
      from = position;
    }
  });
  if (from < 0) return check(state);
  const team = state.order[from];
  const to = team.placement - 1;
  const order = [...state.order];
  [order[from], order[to]] = [order[to], order[from]];
  const locked = new Set(state.locked).add(team.id);
  const hinted = new Set(state.hinted).add(team.id);
  const pinned = new Set(state.pinned);
  pinned.delete(team.id);
  pinned.delete(order[from].id);
  const clues = new Map(state.clues);
  clues.delete(team.id);
  const next = { ...state, order, locked, pinned, hinted, clues, hints: state.hints + 1 };
  return countInPlace(order) === SIZE ? check(next) : next;
}

export function giveUp(state: SortState): SortState {
  return state.status === 'playing' ? { ...state, status: 'lost', gaveUp: true } : state;
}

export function inPlace(state: SortState): number {
  return countInPlace(state.order);
}

/** Rows between where a team stands and where it finished. */
export function distanceOf(state: SortState, team: Team): number {
  return Math.abs(state.order.findIndex((each) => each.id === team.id) - (team.placement - 1));
}

// --------------------------------------------------------------- scoring --

/**
 * Points for a team that turned green on the 1st, 2nd, 3rd… check; the last
 * value holds for every check after. Sooner is worth more, so Easy's
 * unlimited checks no longer end every round on 100: only a board right on
 * the first check does.
 *
 * Run down to 2 rather than stopping at 4 for Easy's sake: with a floor of 4,
 * a player who knew nothing and checked until it was sorted still finished on
 * 40 or more, and a rough idea of the order spread only 52–88 (p10–p90 in
 * scripts/check-standings.ts); down to 2 it is 21 and up, and 38–88. Medium
 * and Hard never get past the 3rd check, so they score the same either way.
 */
export const CHECK_POINTS = [10, 8, 6, 5, 4, 3, 2] as const;

/**
 * "1st check 10, 2nd 8, … later 2" — the table as the rules and the end
 * screen spell it, cut to the checks a level has: Hard's is "1st check 10".
 */
export function checkPointsText(checks: number = Number.POSITIVE_INFINITY): string {
  const shown = CHECK_POINTS.slice(0, Math.min(checks, CHECK_POINTS.length));
  const last = checks > CHECK_POINTS.length ? shown.length - 1 : -1;
  return shown
    .map((points, index) =>
      index === 0 ? `1st check ${points}` : index === last ? `later ${points}` : `${ordinal(index + 1)} ${points}`,
    )
    .join(', ');
}
/** A team "Place one for me" put in place. */
export const HINT_POINTS = 3;
/**
 * A team never right on a check, by how many rows off it ended: 0 for four
 * or more. Below Medium's third-check 6, so being right on the last check
 * always beats being one off.
 */
export const DISTANCE_POINTS = [0, 4, 2, 1] as const;

/** How one team's points came about. */
export type Fate =
  | { kind: 'check'; on: number }
  | { kind: 'hint' }
  /** Never right on a check: rows off at the end. */
  | { kind: 'off'; distance: number }
  /** Gave up before a check found it: no points. */
  | { kind: 'unchecked' };

export function fateOf(state: SortState, team: Team): Fate {
  if (state.hinted.has(team.id)) return { kind: 'hint' };
  const on = state.rightOn.get(team.id);
  if (on !== undefined) return { kind: 'check', on };
  if (state.gaveUp) return { kind: 'unchecked' };
  return { kind: 'off', distance: distanceOf(state, team) };
}

export function checkPoints(on: number): number {
  return CHECK_POINTS[Math.min(on, CHECK_POINTS.length) - 1];
}

function fatePoints(fate: Fate): number {
  if (fate.kind === 'check') return checkPoints(fate.on);
  if (fate.kind === 'hint') return HINT_POINTS;
  if (fate.kind === 'off') return DISTANCE_POINTS[fate.distance] ?? 0;
  return 0;
}

/**
 * Points for one team: by the check it turned green on (`CHECK_POINTS`),
 * 3 if a hint placed it, and otherwise 4, 2 and 1 for ending one, two and
 * three rows off. A team still unconfirmed when the player gives up scores
 * nothing. Only meaningful once the round is over.
 */
export function pointsFor(state: SortState, team: Team): number {
  return fatePoints(fateOf(state, team));
}

/** Out of 100. */
export function score(state: SortState): number {
  return state.answer.reduce((sum, team) => sum + pointsFor(state, team), 0);
}

/** What a team turning green on the next check would score — shown under the Check button. */
export function nextCheckPoints(state: SortState): number {
  return checkPoints(state.checks + 1);
}

const CHECK_WORD = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const OFF_WORD = ['in place', 'one off', 'two off', 'three off'];

export interface ScoreLine {
  /** "7 right on the first check". */
  label: string;
  count: number;
  points: number;
}

/**
 * The score, grouped the way the end screen spells it out: "7 right on the
 * first check: 70 · 2 on the second: 16 · 1 hint: 3". Checks first, in order,
 * then hints, then the teams never right; groups worth nothing are left out.
 */
export function breakdown(state: SortState): ScoreLine[] {
  const groups = new Map<string, { order: number; label: (count: number) => string; count: number; points: number }>();
  const fates = state.answer.map((team) => fateOf(state, team));
  const checkNumbers = [...new Set(fates.flatMap((fate) => (fate.kind === 'check' ? [fate.on] : [])))].sort((a, b) => a - b);
  for (const fate of fates) {
    const points = fatePoints(fate);
    if (points === 0) continue;
    let key: string;
    let order: number;
    let label: (count: number) => string;
    if (fate.kind === 'check') {
      key = `check:${fate.on}`;
      order = fate.on;
      const word = CHECK_WORD[fate.on - 1] ?? ordinal(fate.on);
      label = (count) => (checkNumbers[0] === fate.on ? `${count} right on the ${word} check` : `${count} on the ${word}`);
    } else if (fate.kind === 'hint') {
      key = 'hint';
      order = 1000;
      label = (count) => `${count} placed by a hint`;
    } else {
      const distance = fate.kind === 'off' ? fate.distance : 0;
      key = `off:${distance}`;
      order = 2000 + distance;
      label = (count) => `${count} ${OFF_WORD[distance]}`;
    }
    const group = groups.get(key) ?? { order, label, count: 0, points: 0 };
    group.count++;
    group.points += points;
    groups.set(key, group);
  }
  return [...groups.values()]
    .sort((a, b) => a.order - b.order)
    .map((group) => ({ label: group.label(group.count), count: group.count, points: group.points }));
}

/** The share row, in finishing order: 🟩 right on the first check, 🟨 on a later one, 🟦 a hint, 🟧 one off, ⬛ further. */
export function emojiRow(state: SortState): string {
  return state.answer
    .map((team) => {
      const fate = fateOf(state, team);
      if (fate.kind === 'check') return fate.on === 1 ? '🟩' : '🟨';
      if (fate.kind === 'hint') return '🟦';
      return fate.kind === 'off' && fate.distance === 1 ? '🟧' : '⬛';
    })
    .join('');
}

/**
 * The round for the analytics: the event, each team and whether it ended in
 * its place. Two optional extras ride along (see the report for the type):
 * `rightOn` per team — the check it turned green on, 0 for a hint, left out
 * when it never did — and `locks`, how many times the player locked a row.
 */
export function sortRecord(state: SortState): { outcome: Outcome; r: GamePayloads['standings'] } {
  const r: SortRecordPayload = {
    puzzle: { id: state.event.name, name: state.event.title },
    items: state.order.map((team, position) => {
      const on = state.hinted.has(team.id) ? 0 : state.rightOn.get(team.id);
      return {
        id: team.id,
        name: team.name,
        placed: team.placement === position + 1,
        ...(on !== undefined ? { rightOn: on } : {}),
      };
    }),
    checks: state.checks,
    hints: state.hints,
    score: score(state),
    locks: state.pins,
  };
  return {
    outcome: state.status === 'won' ? 'won' : state.gaveUp ? 'gave-up' : 'lost',
    r: r as GamePayloads['standings'],
  };
}

/** The Standings payload with the two optional fields this game sends, until the analytics types carry them. */
type SortRecordPayload = Omit<GamePayloads['standings'], 'items'> & {
  items: (GamePayloads['standings']['items'][number] & { rightOn?: number })[];
  locks?: number;
};

// ------------------------------------------------------------ head to head --

export interface Pair {
  event: StandingsEvent;
  /** Left and right on screen — in no particular order, so the better finish is not always first. */
  a: Team;
  b: Team;
}

export interface H2HState {
  difficulty: Difficulty;
  seed: string;
  pairs: Pair[];
  /** The pair on screen. */
  index: number;
  /** The side tapped for each pair answered so far. */
  picks: ('a' | 'b')[];
  status: 'playing' | 'over';
}

/**
 * Ten pairs, from ten different events while the level has that many: an
 * event from the level's pool, then two of its teams the level's `gap` apart.
 * Everything comes from `seed`, so a challenge link is the seed and the level.
 */
export function drawPairs(events: readonly StandingsEvent[], level: Difficulty, seed: string): Pair[] | null {
  const pool = h2hPool(events, level);
  if (pool.length === 0) return null;
  const rng = makeRng(`${seed}:h2h`);
  const chosen = shuffle(rng, pool).slice(0, PAIRS);
  while (chosen.length < PAIRS) chosen.push(pick(rng, pool));
  return chosen.map((event) => {
    const [better, worse] = pick(rng, pairsIn(event, level));
    return rng() < 0.5 ? { event, a: better, b: worse } : { event, a: worse, b: better };
  });
}

export function createH2H(pairs: Pair[], difficulty: Difficulty, seed: string): H2HState {
  return { difficulty, seed, pairs, index: 0, picks: [], status: 'playing' };
}

/** Whether `side` is the team that finished higher. */
export function rightSide(pair: Pair, side: 'a' | 'b'): boolean {
  const [mine, theirs] = side === 'a' ? [pair.a, pair.b] : [pair.b, pair.a];
  return mine.placement < theirs.placement;
}

export function answered(state: H2HState): boolean {
  return state.picks.length > state.index;
}

/** A tap on one team. Only the first tap on a pair counts. */
export function choose(state: H2HState, side: 'a' | 'b'): H2HState {
  if (state.status !== 'playing' || answered(state)) return state;
  return { ...state, picks: [...state.picks, side] };
}

/** On to the next pair, or the end after the tenth. */
export function nextPair(state: H2HState): H2HState {
  if (state.status !== 'playing' || !answered(state)) return state;
  const index = state.index + 1;
  return index >= state.pairs.length ? { ...state, index, status: 'over' } : { ...state, index };
}

export function h2hScore(state: H2HState): number {
  return state.picks.filter((side, index) => rightSide(state.pairs[index], side)).length;
}

export function h2hRow(state: H2HState): string {
  return state.picks.map((side, index) => (rightSide(state.pairs[index], side) ? '🟩' : '⬛')).join('');
}

/**
 * Head to Head for the analytics, in Standings' payload: `puzzle.id` is
 * "h2h:" and the seed, each item one pair and `placed` whether it was called
 * right, `score` the number right out of ten. There are no checks or hints.
 */
export function h2hRecord(state: H2HState): { outcome: Outcome; r: GamePayloads['standings'] } {
  return {
    outcome: 'cleared',
    r: {
      puzzle: { id: `h2h:${state.seed}`, name: `Head to Head (${state.difficulty})` },
      items: state.picks.map((side, index) => {
        const { event, a, b } = state.pairs[index];
        return {
          id: `${event.name}|${a.placement}|${b.placement}`,
          name: `${event.title}: ${a.name} vs ${b.name}`,
          placed: rightSide(state.pairs[index], side),
        };
      }),
      checks: 0,
      hints: 0,
      score: h2hScore(state),
    },
  };
}
