import type { GamePayloads, Outcome } from '@/analytics/types';
import type { Majors, MajorTournament } from '@/data/liquipedia/majors';
import type { FameTier, Roster } from '@/data/liquipedia/roster';
import { ordinal, plural } from '@/lib/format';
import { makeRng, pick, shuffle, type Rng } from '@/lib/rng';

/**
 * Pure logic for Duo Match: twelve players from one duo tournament, shuffled,
 * to be paired back into the six duos that played it.
 *
 * The user, 19 Dec 2026: "Duo match isn't bad, but then for a specific
 * tournament for example (and it better be fncs or a popular tournament like
 * duo world cup)." So every board is one named event — an FNCS grand final,
 * the Globals, the Duo World Cup — never a mix of duos from anywhere.
 */

/** Duos on a board: twelve tiles, a 3 × 4 grid on a phone. */
export const DUOS = 6;

export type Level = 'easy' | 'medium' | 'hard';
export const LEVEL_IDS: readonly Level[] = ['easy', 'medium', 'hard'];

/**
 * What each level promises.
 *
 * `depth` is how far down the results the six may come from. `regions` is
 * which regions' grand finals come up (null: every region) and `lans` whether
 * the LANs do. `famous` keeps Easy to duos where both players are tier easy or
 * medium — the top 15 of an NA West final is mostly names nobody outside it
 * knows, so an event without six such duos is not an Easy event at all.
 * `hintCost` is the lives the one hint takes.
 */
export const LEVELS: Record<
  Level,
  { lives: number; depth: number; regions: string[] | null; lans: boolean; famous: boolean; hintCost: number }
> = {
  easy: { lives: 4, depth: 15, regions: ['Europe', 'North America'], lans: true, famous: true, hintCost: 0 },
  medium: { lives: 3, depth: 30, regions: ['Europe', 'North America', 'Brazil'], lans: false, famous: false, hintCost: 1 },
  hard: { lives: 2, depth: 50, regions: null, lans: true, famous: false, hintCost: 1 },
};

/** The deepest any level reaches, so the index keeps nothing below it. */
const MAX_DEPTH = Math.max(...LEVEL_IDS.map((level) => LEVELS[level].depth));

/** A player on a tile: what the board shows and what the levels sort by. */
export interface Tile {
  id: string;
  name: string;
  country: string | null;
  countryName: string | null;
  tier: FameTier;
}

export interface Duo {
  placement: number;
  players: [Tile, Tile];
}

export interface DuoEvent {
  /** `career_path.json`'s name — the challenge link's key. */
  name: string;
  /** "FNCS 2024 Major 2: Europe", "Fortnite World Cup 2019 Duos". */
  title: string;
  /** A regional grand final (online), or one of Epic's LANs. */
  kind: 'final' | 'lan';
  year: number;
  date: string;
  /** The final's region; null for a LAN, which every region played. */
  region: string | null;
  /** Every duo in the top `MAX_DEPTH` with both players on the roster, best first. */
  duos: Duo[];
}

export interface Index {
  events: DuoEvent[];
  /** Duo events left out, and why — for the check script. */
  skipped: { name: string; reason: string }[];
}

/**
 * The event's name as a title.
 *
 * Liquipedia's names changed shape four times; on a board they should read
 * the same: "FNCS <season>: <region>". The "Grand Finals" every regional row
 * ends in says nothing, and the double spaces some rows carry are typos.
 */
export function eventTitle(name: string): string {
  const s = name.replace(/\s{2,}/g, ' ').trim();
  let m = /^C(\d+)S(\d+): FNCS - Grand Finals: (.+)$/.exec(s);
  if (m) return `FNCS Chapter ${m[1]} Season ${m[2]}: ${m[3]}`;
  m = /^FNCS: (.+?) - Grand Finals: (.+)$/.exec(s);
  if (m) return `FNCS ${m[1]}: ${m[2]}`;
  m = /^FNCS (\d{4}) - (Major \d+): (.+?) - Grand Finals$/.exec(s);
  if (m) return `FNCS ${m[1]} ${m[2]}: ${m[3]}`;
  if (/^Fortnite World Cup Finals - Duos$/.test(s)) return 'Fortnite World Cup 2019 Duos';
  return s.replace(/^FNCS: /, 'FNCS ').replace(/ - /g, ' ');
}

/**
 * A regional grand final, one of Epic's LANs, or neither.
 *
 * Read off the name because `career_path.json` carries no kind. Named
 * positively on both sides, so an event of a new shape (the FNRC finals, when
 * they have results) is left out until someone decides where it belongs,
 * rather than turning up on Easy as a "LAN".
 */
function kindOf(tournament: MajorTournament): DuoEvent['kind'] | null {
  if (/Grand Finals/i.test(tournament.name)) return 'final';
  if (/World Cup|Global Championship|Invitational|Summit|Reload Elite Series/i.test(tournament.name)) return 'lan';
  return null;
}

/** Today as "YYYY-MM-DD", the form the events' dates are compared in. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Every duo event that has happened, with the duos the levels can draw from.
 *
 * A duo is a placement with exactly two players, both on the roster. A place
 * with one is a duo whose partner Liquipedia has no page for; a place with
 * four is two duos tied, and nobody can say which two go together — both are
 * left out rather than guessed at.
 */
export function buildIndex(majors: Majors, roster: Roster, on: string = today()): Index {
  const byId = new Map(roster.players.map((player) => [player.id, player]));
  const tile = (id: string): Tile => {
    const player = byId.get(id)!;
    return { id, name: player.name, country: player.country, countryName: player.countryName, tier: player.tier };
  };
  const events: DuoEvent[] = [];
  const skipped: Index['skipped'] = [];
  for (const tournament of majors.tournaments) {
    if (tournament.mode !== 'Duo') continue;
    const skip = (reason: string) => skipped.push({ name: tournament.name, reason });
    if (tournament.date > on) {
      skip('not played yet');
      continue;
    }
    const kind = kindOf(tournament);
    if (!kind) {
      skip('neither a grand final nor a LAN');
      continue;
    }
    const field = majors.fieldOf(tournament.name);
    if (field[0]?.placement !== 1) {
      skip('no 1st place yet');
      continue;
    }
    const duos = field
      .filter(
        ({ placement, players }) =>
          placement <= MAX_DEPTH && players.length === 2 && players[0] !== players[1] && players.every((id) => byId.has(id)),
      )
      .map(({ placement, players }): Duo => ({ placement, players: [tile(players[0]), tile(players[1])] }));
    events.push({
      name: tournament.name,
      title: eventTitle(tournament.name),
      kind,
      year: tournament.year,
      date: tournament.date,
      region: kind === 'final' ? tournament.region : null,
      duos,
    });
  }
  return { events, skipped };
}

/** The duos one level may draw from this event: deep enough, and famous enough on Easy. */
export function candidates(event: DuoEvent, level: Level): Duo[] {
  const { depth, famous } = LEVELS[level];
  return event.duos.filter(
    (duo) => duo.placement <= depth && (!famous || duo.players.every((player) => player.tier !== 'hard')),
  );
}

/** Lower-cased, so "Aqua" and "aqua" count as the same handle. */
const handle = (tile: Tile) => tile.name.toLowerCase();

/**
 * Six duos from `pool`, in the order given, skipping any that would put a
 * player on the board twice or two players with one handle — two tiles both
 * reading "Aqua" could not be told apart. Null when the pool runs out first.
 */
function takeSix(pool: readonly Duo[]): Duo[] | null {
  const out: Duo[] = [];
  const ids = new Set<string>();
  const handles = new Set<string>();
  for (const duo of pool) {
    if (out.length === DUOS) break;
    const [a, b] = duo.players;
    if (handle(a) === handle(b)) continue;
    if (duo.players.some((player) => ids.has(player.id) || handles.has(handle(player)))) continue;
    out.push(duo);
    for (const player of duo.players) {
      ids.add(player.id);
      handles.add(handle(player));
    }
  }
  return out.length === DUOS ? out : null;
}

/** The events a level deals from: the right kind and region, with six duos to give. */
export function eventsFor(index: Index, level: Level): DuoEvent[] {
  const { regions, lans } = LEVELS[level];
  return index.events.filter((event) => {
    if (event.kind === 'lan' ? !lans : regions !== null && !regions.includes(event.region ?? '')) return false;
    return takeSix(candidates(event, level)) !== null;
  });
}

export interface Board {
  event: DuoEvent;
  level: Level;
  /** With the event name, everything a challenge link needs to deal this board again. */
  seed: string;
  /** The answer, best placement first. */
  duos: Duo[];
  /** The twelve tiles in the order they are shown. */
  tiles: Tile[];
}

/** A short random seed for a new board; everything after it is seeded. */
export function newSeed(): string {
  return Math.floor(Math.random() * 2 ** 32).toString(36);
}

/**
 * A random six from the pool. Shuffled tries first; the pool in placement
 * order last, which `eventsFor` has already proved gives six.
 */
function drawSix(pool: readonly Duo[], rng: Rng): Duo[] | null {
  for (let attempt = 0; attempt < 12; attempt++) {
    const six = takeSix(shuffle(rng, pool));
    if (six) return six;
  }
  return takeSix(pool);
}

/**
 * A board at one level.
 *
 * With `eventName` (a challenge link) that event, if it still qualifies; else
 * one drawn from the seed, not one in `avoid` while there are others. The six
 * and the shuffle come from the seed and the event's name alone, so the same
 * two always deal the same board however the event was arrived at.
 */
export function dealBoard(
  index: Index,
  level: Level,
  seed: string,
  eventName: string | null = null,
  avoid: readonly string[] = [],
): Board | null {
  const pool = eventsFor(index, level);
  let event: DuoEvent | undefined;
  if (eventName !== null) {
    event = pool.find((candidate) => candidate.name === eventName);
  } else if (pool.length > 0) {
    const fresh = pool.filter((candidate) => !avoid.includes(candidate.name));
    event = pick(makeRng(seed), fresh.length > 0 ? fresh : pool);
  }
  if (!event) return null;
  const rng = makeRng(`${seed}:${event.name}`);
  const six = drawSix(candidates(event, level), rng);
  if (!six) return null;
  return {
    event,
    level,
    seed,
    duos: [...six].sort((a, b) => a.placement - b.placement),
    tiles: shuffle(
      rng,
      six.flatMap((duo) => duo.players),
    ),
  };
}

// ------------------------------------------------------------------- play --

export interface GameState {
  board: Board;
  /** Duos found, as indexes into `board.duos`, in the order found. */
  found: number[];
  lives: number;
  mistakes: number;
  /** Wrong pairs already tried, as sorted "id|id" keys: trying one again costs nothing. */
  tried: string[];
  /** The hint on the board: a player, and the partner whose flag it shows. */
  hint: { player: string; partner: string } | null;
  hints: number;
  status: 'playing' | 'won' | 'lost';
  gaveUp: boolean;
}

export function createGame(board: Board): GameState {
  return {
    board,
    found: [],
    lives: LEVELS[board.level].lives,
    mistakes: 0,
    tried: [],
    hint: null,
    hints: 0,
    status: 'playing',
    gaveUp: false,
  };
}

/** Which duo a player is in, by index into `board.duos`. */
export function duoOf(board: Board, playerId: string): number {
  return board.duos.findIndex((duo) => duo.players.some((player) => player.id === playerId));
}

export function tileOf(board: Board, playerId: string): Tile | undefined {
  return board.tiles.find((tile) => tile.id === playerId);
}

/** The other half of a player's duo. */
export function partnerOf(board: Board, playerId: string): Tile {
  const duo = board.duos[duoOf(board, playerId)];
  return duo.players[0].id === playerId ? duo.players[1] : duo.players[0];
}

/** The tiles still on the grid, in board order. */
export function unpaired(state: GameState): Tile[] {
  const done = new Set(state.found.flatMap((index) => state.board.duos[index].players.map((player) => player.id)));
  return state.board.tiles.filter((tile) => !done.has(tile.id));
}

const pairKey = (a: string, b: string) => [a, b].sort().join('|');

export type PairResult = 'right' | 'wrong' | 'repeat' | 'invalid';

/**
 * Two players put together.
 *
 * A real duo locks; with five found the last two can only go together, so
 * they lock too and the round is won. A wrong pair costs a life, and the last
 * life ends the round — unless it is a pair already tried, which costs nothing
 * and says so: the board has not changed, so neither has the answer.
 */
export function tryPair(state: GameState, a: string, b: string): { state: GameState; result: PairResult } {
  const open = new Set(unpaired(state).map((tile) => tile.id));
  if (state.status !== 'playing' || a === b || !open.has(a) || !open.has(b)) return { state, result: 'invalid' };
  const duo = duoOf(state.board, a);
  if (duo === duoOf(state.board, b)) {
    let found = [...state.found, duo];
    if (found.length === DUOS - 1) {
      found = [...found, state.board.duos.findIndex((_, index) => !found.includes(index))];
    }
    const hint = state.hint && found.includes(duoOf(state.board, state.hint.player)) ? null : state.hint;
    return {
      state: { ...state, found, hint, status: found.length === DUOS ? 'won' : 'playing' },
      result: 'right',
    };
  }
  const key = pairKey(a, b);
  if (state.tried.includes(key)) return { state, result: 'repeat' };
  const lives = state.lives - 1;
  return {
    state: {
      ...state,
      lives,
      mistakes: state.mistakes + 1,
      tried: [...state.tried, key],
      status: lives <= 0 ? 'lost' : 'playing',
    },
    result: 'wrong',
  };
}

/**
 * Whether the hint can be taken: one a round, and on a level where it costs a
 * life, not with the last one — a hint that ends the round helps nobody.
 */
export function canHint(state: GameState): boolean {
  const cost = LEVELS[state.board.level].hintCost;
  return state.status === 'playing' && state.hints === 0 && state.lives > cost && hintTarget(state, null) !== null;
}

/**
 * Who the hint is about.
 *
 * The selected player when there is one whose partner has a flag to show.
 * Otherwise the game picks: the unpaired player whose partner's flag fewest
 * other tiles share, so the hint narrows things as much as a flag can — on a
 * European final a French partner is one of five, a Bulgarian one of one.
 * Ties go to the seed, so the same board hints the same way.
 */
export function hintTarget(state: GameState, selected: string | null): string | null {
  const open = unpaired(state);
  const flagged = open.filter((tile) => partnerOf(state.board, tile.id).country !== null);
  if (selected && flagged.some((tile) => tile.id === selected)) return selected;
  if (flagged.length === 0) return null;
  const sharing = (tile: Tile) => {
    const country = partnerOf(state.board, tile.id).country;
    return open.filter((other) => other.id !== tile.id && other.country === country).length;
  };
  const fewest = Math.min(...flagged.map(sharing));
  return pick(makeRng(`${state.board.seed}:hint`), flagged.filter((tile) => sharing(tile) === fewest)).id;
}

/** Takes the round's one hint: a partner's flag beside a player, for a life on Medium and Hard. */
export function takeHint(state: GameState, selected: string | null): GameState {
  if (!canHint(state)) return state;
  const player = hintTarget(state, selected)!;
  return {
    ...state,
    hint: { player, partner: partnerOf(state.board, player).id },
    hints: state.hints + 1,
    lives: state.lives - LEVELS[state.board.level].hintCost,
  };
}

export function giveUp(state: GameState): GameState {
  return state.status === 'playing' ? { ...state, status: 'lost', gaveUp: true } : state;
}

// ------------------------------------------------------------------ share --

export const LEVEL_ICON: Record<Level, string> = { easy: '🟢', medium: '🟡', hard: '🔴' };

/** "6/6, 1 mistake", "4/6, no mistakes, 1 hint, gave up" — the share line's score and the challenge's `b`. */
export function scoreText(state: GameState): string {
  const parts = [
    `${state.found.length}/${DUOS}`,
    state.mistakes === 0 ? 'no mistakes' : plural(state.mistakes, 'mistake'),
  ];
  if (state.hints > 0) parts.push(plural(state.hints, 'hint'));
  if (state.gaveUp) parts.push('gave up');
  return parts.join(', ');
}

/**
 * The share text's lines: the level, event and score, then a square per duo
 * best placement first, green found and red missed.
 */
export function shareLines(state: GameState): [string, string] {
  return [
    `${LEVEL_ICON[state.board.level]} ${state.board.event.title} — ${scoreText(state)}`,
    state.board.duos.map((_, index) => (state.found.includes(index) ? '🟩' : '🟥')).join(''),
  ];
}

/** "3rd" — a duo's finish, as the found list and the answer show it. */
export const placeLabel = (duo: Duo) => ordinal(duo.placement);

/** The round for the analytics: the event, each duo and whether it was found. */
export function record(state: GameState): { outcome: Outcome; r: GamePayloads['duo-match'] } {
  return {
    outcome: state.status === 'won' ? 'won' : state.gaveUp ? 'gave-up' : 'lost',
    r: {
      event: { id: state.board.event.name, name: state.board.event.title },
      duos: state.board.duos.map((duo, index) => ({
        players: duo.players.map((player) => ({ id: player.id, name: player.name })),
        found: state.found.includes(index),
      })),
      mistakes: state.mistakes,
      hints: state.hints,
    },
  };
}
