import type { GamePayloads, Outcome } from '@/analytics/types';
import type { Majors, MajorTournament } from '@/data/liquipedia/majors';
import type { FameTier, Roster } from '@/data/liquipedia/roster';
import { ordinal, plural } from '@/lib/format';
import { makeRng, pick, shuffle, type Rng } from '@/lib/rng';

/**
 * Pure logic for Duo Match: the players of a few teams from one tournament,
 * shuffled, to be put back into the teams that played it.
 *
 * The user, 19 Dec 2026: "Duo match isn't bad, but then for a specific
 * tournament for example (and it better be fncs or a popular tournament like
 * duo world cup)." So every board is one named event — an FNCS grand final,
 * the Globals, the Duo World Cup — never a mix of teams from anywhere.
 *
 * And on 20 Dec 2026: "Why only duo match. Let's have everything. Just getting
 * a random tournament, and maybe you should get a trio or even a squad." So
 * the event may be a duo, trio or squad one. Solo events have no teams to
 * match and never come up.
 */

export type Mode = 'duos' | 'trios' | 'squads';
export const MODE_IDS: readonly Mode[] = ['duos', 'trios', 'squads'];

/** What the setup offers: one team size, or any event at all. */
export type ModeChoice = Mode | 'any';
export const MODE_CHOICES: readonly ModeChoice[] = ['any', ...MODE_IDS];

/**
 * Each team size's board.
 *
 * `source` is `career_path.json`'s mode. Duos and trios deal twelve tiles,
 * a 3 × 4 grid on a phone. Squads deal sixteen — four squads of four, a 4 × 4
 * grid: three squads would be twelve tiles too, but with the last team locking
 * itself that is two picks of four, over before it starts.
 */
export const MODES: Record<Mode, { source: string; size: number; teams: number; label: string; team: string; icon: string }> = {
  duos: { source: 'Duo', size: 2, teams: 6, label: 'Duos', team: 'duo', icon: '👥' },
  trios: { source: 'Trio', size: 3, teams: 4, label: 'Trios', team: 'trio', icon: '👪' },
  squads: { source: 'Squad', size: 4, teams: 4, label: 'Squads', team: 'squad', icon: '🧩' },
};

/** The fewest events a team size needs at a level to be offered there, so "Next" does not deal one event over and over. */
export const MIN_EVENTS = 3;

export type Level = 'easy' | 'medium' | 'hard';
export const LEVEL_IDS: readonly Level[] = ['easy', 'medium', 'hard'];

/**
 * What each level promises.
 *
 * `depth` is how far down the results the teams may come from. `regions` is
 * which regions' grand finals come up (null: every region) and `lans` whether
 * the LANs do. `famous` keeps Easy to teams where every player is tier easy
 * or medium — the top 15 of an NA West final is mostly names nobody outside it
 * knows, so an event without enough such teams is not an Easy event at all.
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

export interface Team {
  placement: number;
  players: Tile[];
}

export interface TeamEvent {
  /** `career_path.json`'s name — the challenge link's key. */
  name: string;
  /** "FNCS 2024 Major 2: Europe", "Fortnite World Cup 2019 Duos". */
  title: string;
  mode: Mode;
  /** A regional grand final (online), or one of Epic's LANs. */
  kind: 'final' | 'lan';
  year: number;
  date: string;
  /** The final's region; null for a LAN, which every region played. */
  region: string | null;
  /** Every full team in the top `MAX_DEPTH` with all its players on the roster, best first. */
  teams: Team[];
}

export interface Index {
  events: TeamEvent[];
  /** Team events left out, and why — for the check script. */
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
  // The 2021 Grand Royale is the year's last regional final, named without "Grand Finals".
  m = /^FNCS: (\d{4}) Grand Royale - (.+)$/.exec(s);
  if (m) return `FNCS ${m[1]} Grand Royale: ${m[2]}`;
  if (/^Fortnite World Cup Finals - Duos$/.test(s)) return 'Fortnite World Cup 2019 Duos';
  return s.replace(/^FNCS: /, 'FNCS ').replace(/ - /g, ' ');
}

/**
 * A regional grand final, one of Epic's LANs, or neither.
 *
 * Read off the name because `career_path.json` carries no kind. Named
 * positively on both sides, so an event of a new shape (the FNRC finals, when
 * they have results) is left out until someone decides where it belongs,
 * rather than turning up on Easy as a "LAN". The 2021 Grand Royale is a
 * regional final in all but name: one per region, online.
 */
function kindOf(tournament: MajorTournament): TeamEvent['kind'] | null {
  if (/Grand Finals|Grand Royale/i.test(tournament.name)) return 'final';
  if (/World Cup|Global Championship|Invitational|Summit|Reload Elite Series/i.test(tournament.name)) return 'lan';
  return null;
}

/**
 * Team placements Liquipedia shows tied with another team, as "event|placement".
 *
 * `career_path.json` keeps players, not rows, so a tie where the other team
 * has no Liquipedia pages looks like a single team there. Found by the check
 * script against `placements.json` (150 MB, too big to ship), which fails
 * if this list misses one or keeps one that is no longer tied. The team on
 * the row is real; it is left out so every board's places are unshared.
 */
export const TIED: ReadonlySet<string> = new Set(['FNCS 2025 - Major 1: Europe - Grand Finals|26']);

/** `career_path.json`'s mode as a team size; null for solo and anything else. */
function modeOf(tournament: MajorTournament): Mode | null {
  return MODE_IDS.find((mode) => MODES[mode].source === tournament.mode) ?? null;
}

/** Today as "YYYY-MM-DD", the form the events' dates are compared in. */
export function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Every team event that has happened, with the teams the levels can draw from.
 *
 * A team is a placement with exactly the mode's number of players, all on the
 * roster. A place with fewer is a team with a player Liquipedia has no page
 * for; a place with more is teams tied, and nobody can say who went with whom
 * — both are left out rather than guessed at, as are the ties in `TIED`.
 */
export function buildIndex(majors: Majors, roster: Roster, on: string = today()): Index {
  const byId = new Map(roster.players.map((player) => [player.id, player]));
  const tile = (id: string): Tile => {
    const player = byId.get(id)!;
    return { id, name: player.name, country: player.country, countryName: player.countryName, tier: player.tier };
  };
  const events: TeamEvent[] = [];
  const skipped: Index['skipped'] = [];
  for (const tournament of majors.tournaments) {
    const mode = modeOf(tournament);
    if (!mode) continue;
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
    const { size } = MODES[mode];
    const teams = field
      .filter(
        ({ placement, players }) =>
          placement <= MAX_DEPTH &&
          !TIED.has(`${tournament.name}|${placement}`) &&
          players.length === size &&
          new Set(players).size === size &&
          players.every((id) => byId.has(id)),
      )
      .map(({ placement, players }): Team => ({ placement, players: players.map(tile) }));
    events.push({
      name: tournament.name,
      title: eventTitle(tournament.name),
      mode,
      kind,
      year: tournament.year,
      date: tournament.date,
      region: kind === 'final' ? tournament.region : null,
      teams,
    });
  }
  return { events, skipped };
}

/** The teams one level may draw from this event: deep enough, and famous enough on Easy. */
export function candidates(event: TeamEvent, level: Level): Team[] {
  const { depth, famous } = LEVELS[level];
  return event.teams.filter(
    (team) => team.placement <= depth && (!famous || team.players.every((player) => player.tier !== 'hard')),
  );
}

/** Lower-cased, so "Aqua" and "aqua" count as the same handle. */
const handle = (tile: Tile) => tile.name.toLowerCase();

/**
 * A board's worth of teams from `pool`, in the order given, skipping any that
 * would put a player on the board twice or two players with one handle — two
 * tiles both reading "Aqua" could not be told apart. Null when the pool runs
 * out first.
 */
function takeTeams(pool: readonly Team[], count: number): Team[] | null {
  const out: Team[] = [];
  const ids = new Set<string>();
  const handles = new Set<string>();
  for (const team of pool) {
    if (out.length === count) break;
    if (new Set(team.players.map(handle)).size !== team.players.length) continue;
    if (team.players.some((player) => ids.has(player.id) || handles.has(handle(player)))) continue;
    out.push(team);
    for (const player of team.players) {
      ids.add(player.id);
      handles.add(handle(player));
    }
  }
  return out.length === count ? out : null;
}

/** The events a level deals from: the right team size, kind and region, with a full board to give. */
export function eventsFor(index: Index, level: Level, mode: ModeChoice): TeamEvent[] {
  const { regions, lans } = LEVELS[level];
  return index.events.filter((event) => {
    if (mode !== 'any' && event.mode !== mode) return false;
    if (event.kind === 'lan' ? !lans : regions !== null && !regions.includes(event.region ?? '')) return false;
    return takeTeams(candidates(event, level), MODES[event.mode].teams) !== null;
  });
}

/** The team sizes a level can offer: those with at least `MIN_EVENTS` events to deal. */
export function modesFor(index: Index, level: Level): Mode[] {
  return MODE_IDS.filter((mode) => eventsFor(index, level, mode).length >= MIN_EVENTS);
}

export interface Board {
  event: TeamEvent;
  level: Level;
  /** With the event name, everything a challenge link needs to deal this board again. */
  seed: string;
  /** The answer, best placement first. */
  teams: Team[];
  /** The tiles in the order they are shown. */
  tiles: Tile[];
}

/** The board's team size and shape. */
export const shapeOf = (board: Board) => MODES[board.event.mode];

/** A short random seed for a new board; everything after it is seeded. */
export function newSeed(): string {
  return Math.floor(Math.random() * 2 ** 32).toString(36);
}

/**
 * A random board's worth from the pool. Shuffled tries first; the pool in
 * placement order last, which `eventsFor` has already proved fills a board.
 */
function drawTeams(pool: readonly Team[], count: number, rng: Rng): Team[] | null {
  for (let attempt = 0; attempt < 12; attempt++) {
    const teams = takeTeams(shuffle(rng, pool), count);
    if (teams) return teams;
  }
  return takeTeams(pool, count);
}

/**
 * A board at one level.
 *
 * With `eventName` (a challenge link) that event, if it still qualifies at
 * this level and team size; else one drawn from the seed among every event
 * the choice allows, not one in `avoid` while there are others. "Any" draws
 * a random event, not a random team size first: there are a handful of squad
 * events and nearly a hundred duo ones, so squads come up now and then, as
 * the user asked ("maybe you should get a trio or even a squad"), rather
 * than one round in three from the same seven boards.
 *
 * The teams and the shuffle come from the seed and the event's name alone, so
 * the same two always deal the same board however the event was arrived at —
 * and a duo link made before trios existed deals the board it always did.
 */
export function dealBoard(
  index: Index,
  level: Level,
  mode: ModeChoice,
  seed: string,
  eventName: string | null = null,
  avoid: readonly string[] = [],
): Board | null {
  const pool = eventsFor(index, level, mode);
  let event: TeamEvent | undefined;
  if (eventName !== null) {
    event = pool.find((candidate) => candidate.name === eventName);
  } else if (pool.length > 0) {
    const fresh = pool.filter((candidate) => !avoid.includes(candidate.name));
    event = pick(makeRng(seed), fresh.length > 0 ? fresh : pool);
  }
  if (!event) return null;
  const rng = makeRng(`${seed}:${event.name}`);
  const teams = drawTeams(candidates(event, level), MODES[event.mode].teams, rng);
  if (!teams) return null;
  return {
    event,
    level,
    seed,
    teams: [...teams].sort((a, b) => a.placement - b.placement),
    tiles: shuffle(
      rng,
      teams.flatMap((team) => team.players),
    ),
  };
}

// ------------------------------------------------------------------- play --

export interface GameState {
  board: Board;
  /** Teams found, as indexes into `board.teams`, in the order found. */
  found: number[];
  lives: number;
  mistakes: number;
  /** Wrong groups already tried, as sorted "id|id|…" keys: trying one again costs nothing. */
  tried: string[];
  /** The hint on the board: a player, and the teammate whose flag it shows. */
  hint: { player: string; teammate: string } | null;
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

/** Which team a player is in, by index into `board.teams`. */
export function teamOf(board: Board, playerId: string): number {
  return board.teams.findIndex((team) => team.players.some((player) => player.id === playerId));
}

export function tileOf(board: Board, playerId: string): Tile | undefined {
  return board.tiles.find((tile) => tile.id === playerId);
}

/** The rest of a player's team. */
export function teammatesOf(board: Board, playerId: string): Tile[] {
  return board.teams[teamOf(board, playerId)].players.filter((player) => player.id !== playerId);
}

/** The tiles still on the grid, in board order. */
export function unplaced(state: GameState): Tile[] {
  const done = new Set(state.found.flatMap((index) => state.board.teams[index].players.map((player) => player.id)));
  return state.board.tiles.filter((tile) => !done.has(tile.id));
}

const groupKey = (ids: readonly string[]) => [...ids].sort().join('|');

export type GroupResult = 'right' | 'wrong' | 'repeat' | 'invalid';

/**
 * A full selection checked: two players on a duo board, three on trios, four
 * on squads.
 *
 * A real team locks; with one team left its players can only go together,
 * so they lock too and the round is won. A wrong group costs a life, and the
 * last life ends the round — unless it is a group already tried, which costs
 * nothing and says so: the board has not changed, so neither has the answer.
 *
 * `close` marks a wrong trio or squad with all but one from one team — "one
 * away" — so a squad board (1,820 ways to pick four of sixteen) can be worked
 * out rather than guessed at. A duo has no "one away": one of two is nothing.
 */
export function tryGroup(
  state: GameState,
  ids: readonly string[],
): { state: GameState; result: GroupResult; close: boolean } {
  const { size, teams } = shapeOf(state.board);
  const open = new Set(unplaced(state).map((tile) => tile.id));
  if (state.status !== 'playing' || ids.length !== size || new Set(ids).size !== size || ids.some((id) => !open.has(id))) {
    return { state, result: 'invalid', close: false };
  }
  const which = ids.map((id) => teamOf(state.board, id));
  if (which.every((team) => team === which[0])) {
    let found = [...state.found, which[0]];
    if (found.length === teams - 1) {
      found = [...found, state.board.teams.findIndex((_, index) => !found.includes(index))];
    }
    const hint = state.hint && found.includes(teamOf(state.board, state.hint.player)) ? null : state.hint;
    return {
      state: { ...state, found, hint, status: found.length === teams ? 'won' : 'playing' },
      result: 'right',
      close: false,
    };
  }
  const most = Math.max(...which.map((team) => which.filter((other) => other === team).length));
  const close = size > 2 && most === size - 1;
  const key = groupKey(ids);
  if (state.tried.includes(key)) return { state, result: 'repeat', close };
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
    close,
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
 * The hint about one player: which teammate's flag narrows things most — the
 * one whose flag the fewest other open tiles share (on a European final a
 * French teammate is one of five, a Bulgarian one of one). Null when no
 * teammate has a flag. Ties go to the seed, so the same board hints the same way.
 */
function hintFor(state: GameState, playerId: string): { teammate: Tile; sharing: number } | null {
  const open = unplaced(state);
  const flagged = teammatesOf(state.board, playerId).filter((tile) => tile.country !== null);
  if (flagged.length === 0) return null;
  const sharing = (teammate: Tile) =>
    open.filter((other) => other.id !== playerId && other.country === teammate.country).length;
  const fewest = Math.min(...flagged.map(sharing));
  const teammate = pick(
    makeRng(`${state.board.seed}:hint:${playerId}`),
    flagged.filter((tile) => sharing(tile) === fewest),
  );
  return { teammate, sharing: fewest };
}

/**
 * Who the hint is about.
 *
 * The selected player (the last one tapped) when one of their teammates has
 * a flag to show. Otherwise the game picks the open player whose best
 * teammate flag narrows things most; ties go to the seed.
 */
export function hintTarget(state: GameState, selected: string | null): string | null {
  const open = unplaced(state);
  if (selected && open.some((tile) => tile.id === selected) && hintFor(state, selected)) return selected;
  const scored = open
    .map((tile) => ({ tile, hint: hintFor(state, tile.id) }))
    .filter((entry): entry is { tile: Tile; hint: { teammate: Tile; sharing: number } } => entry.hint !== null);
  if (scored.length === 0) return null;
  const fewest = Math.min(...scored.map((entry) => entry.hint.sharing));
  return pick(
    makeRng(`${state.board.seed}:hint`),
    scored.filter((entry) => entry.hint.sharing === fewest),
  ).tile.id;
}

/** Takes the round's one hint: a teammate's flag beside a player, for a life on Medium and Hard. */
export function takeHint(state: GameState, selected: string | null): GameState {
  if (!canHint(state)) return state;
  const player = hintTarget(state, selected)!;
  return {
    ...state,
    hint: { player, teammate: hintFor(state, player)!.teammate.id },
    hints: state.hints + 1,
    lives: state.lives - LEVELS[state.board.level].hintCost,
  };
}

export function giveUp(state: GameState): GameState {
  return state.status === 'playing' ? { ...state, status: 'lost', gaveUp: true } : state;
}

// ------------------------------------------------------------------ share --

export const LEVEL_ICON: Record<Level, string> = { easy: '🟢', medium: '🟡', hard: '🔴' };

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'];

/** "six duos", "four squads" — a count of teams in words, as the board's text says it. */
export function teamsInWords(mode: Mode, count: number = MODES[mode].teams): string {
  const { team } = MODES[mode];
  return `${WORDS[count] ?? count} ${count === 1 ? team : `${team}s`}`;
}

/** "6/6, 1 mistake", "2/4, no mistakes, 1 hint, gave up" — the share line's score and the challenge's `b`. */
export function scoreText(state: GameState): string {
  const parts = [
    `${state.found.length}/${shapeOf(state.board).teams}`,
    state.mistakes === 0 ? 'no mistakes' : plural(state.mistakes, 'mistake'),
  ];
  if (state.hints > 0) parts.push(plural(state.hints, 'hint'));
  if (state.gaveUp) parts.push('gave up');
  return parts.join(', ');
}

/**
 * The share text's lines: the level, team size, event and score, then a
 * square per team best placement first, green found and red missed.
 */
export function shareLines(state: GameState): [string, string] {
  const { board } = state;
  return [
    `${LEVEL_ICON[board.level]} ${shapeOf(board).label} · ${board.event.title} — ${scoreText(state)}`,
    board.teams.map((_, index) => (state.found.includes(index) ? '🟩' : '🟥')).join(''),
  ];
}

/** "A and B", "A, B and C" — players named in a feedback line. */
export function listNames(names: readonly string[]): string {
  return names.length <= 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** "3rd" — a team's finish, as the found list and the answer show it. */
export const placeLabel = (team: Team) => ordinal(team.placement);

/**
 * Duo Match's stored payload, plus the team size. `duos` holds every team,
 * whatever its size, so records from before trios and squads read the same.
 * `mode` is new (20 Dec 2026); a record without it is a duo round.
 */
export type RoundPayload = GamePayloads['duo-match'] & { mode?: Mode };

/** The round for the analytics: the event, each team and whether it was found. */
export function record(state: GameState): { outcome: Outcome; r: RoundPayload } {
  return {
    outcome: state.status === 'won' ? 'won' : state.gaveUp ? 'gave-up' : 'lost',
    r: {
      event: { id: state.board.event.name, name: state.board.event.title },
      mode: state.board.event.mode,
      duos: state.board.teams.map((team, index) => ({
        players: team.players.map((player) => ({ id: player.id, name: player.name })),
        found: state.found.includes(index),
      })),
      mistakes: state.mistakes,
      hints: state.hints,
    },
  };
}
