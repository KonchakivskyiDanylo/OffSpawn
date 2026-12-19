import type { GamePayloads, Outcome, Ref } from '@/analytics/types';
import type { Majors, MajorTournament } from '@/data/liquipedia/majors';
import type { FameTier, Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { makeRng, pick, shuffle } from '@/lib/rng';

/**
 * Pure logic for Link Up: two pros who never played together, joined through
 * a chain of teammates.
 *
 * "Teammates" is narrow on purpose (the user, 19 Dec 2026: "let's have like
 * fncs teammates. Not just random people"): two players are linked only when
 * they shared a placement at a team event in `career_path.json` — an FNCS
 * grand final, the Globals, the 2019 World Cup Duos, the 2022 Invitational,
 * the 2026 Summit, the Reload Elite Series. Not `teammates.json`, which counts
 * every cash cup and would make anyone three links from anyone.
 */

export type Difficulty = 'easy' | 'medium' | 'hard';

export const LIVES = 3;

/** Players per team in the export's format labels. Solo events link nobody. */
const TEAM_SIZE: Record<string, number> = { Duo: 2, Trio: 3, Squad: 4 };

/**
 * What each level promises — "difficulty by how difficult the path is".
 *
 * `ends` is who the two ends may be; `pars` how many links the shortest chain
 * has (par 2 is one player in between); `middle` the fame band at least one
 * shortest chain's middle players all sit in, so Easy can always be solved
 * through famous names. Hard has no promise about the middle, and one of its
 * ends may come from outside `ends`: a deep cut, but never one with fewer than
 * `HARD_END_LINKS` teammates, so there is more than one way in.
 */
export const LEVELS: Record<Difficulty, { ends: FameTier[]; pars: number[]; middle: FameTier[] | null }> = {
  easy: { ends: ['easy'], pars: [2], middle: ['easy'] },
  medium: { ends: ['easy', 'medium'], pars: [2, 3], middle: ['easy', 'medium'] },
  hard: { ends: ['easy', 'medium'], pars: [3, 4], middle: null },
};

export const HARD_END_LINKS = 3;

// ------------------------------------------------------------------ graph --

/** One event two players were on a team at. */
export interface SharedEvent {
  /** Liquipedia's tournament name — the key. */
  event: string;
  /** "FNCS 2024 Major 2: Europe", "World Cup 2019 Duos". */
  label: string;
  date: string;
  placement: number;
}

export interface Graph {
  /** Roster players with at least one teammate at these events. */
  players: ReadonlyMap<string, RosterPlayer>;
  /** id -> teammate id -> every event they were on a team at, best finish first. */
  links: ReadonlyMap<string, ReadonlyMap<string, readonly SharedEvent[]>>;
  /** id -> the team events they linked at, oldest first. */
  played: ReadonlyMap<string, readonly SharedEvent[]>;
  /** Team events read. */
  events: number;
  /** Pairs of linked players. */
  edges: number;
  /** Places skipped because two teams tied on them, so nobody can say who played with whom. */
  ties: number;
}

/**
 * A tournament as a link's caption.
 *
 * The export's names come in a dozen shapes ("C2S4: FNCS - Grand Finals:
 * Europe", "FNCS 2024 - Major 2: Europe - Grand Finals"); `shortName` drops
 * the "Grand Finals" and this evens out the rest into "FNCS <season>: <region>",
 * seasons as C2S4 and North America's halves as NA East, with the year added
 * where the name has none.
 */
export function eventLabel(tournament: Pick<MajorTournament, 'shortName' | 'year'>): string {
  const { shortName, year } = tournament;
  const worldCup = /^Fortnite World Cup Finals\s*-\s*(\w+)/.exec(shortName);
  if (worldCup) return `World Cup ${year} ${worldCup[1]}`;
  let label = shortName
    .replace(/^(C\d+S\d+):\s*FNCS\b/, 'FNCS $1')
    .replace(/^FNCS:\s*/, 'FNCS ')
    .replace(/\bChapter (\d+) Season (\d+)\b/, 'C$1S$2')
    .replace(/^(FNCS \d{4})\s+-\s+/, '$1 ')
    .replace(/\s+[—-]\s+Championship$/, ' Championship')
    .replace(/\s+[—-]\s+/, ': ')
    .replace(/\bNorth America (East|West|Central)\b/, 'NA $1');
  if (!label.includes(String(year))) label = `${label} (${year})`;
  return label;
}

/** Today as "YYYY-MM-DD" in local time, to compare with the export's dates. */
function isoDay(day: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

const byBest = (a: SharedEvent, b: SharedEvent) => a.placement - b.placement || (a.date < b.date ? 1 : -1);

/**
 * The teammate graph, from every team event played by `today`.
 *
 * Players sharing one placement at a Duo, Trio or Squad event were a team.
 * A place holding more players than a team has is a tie between two teams
 * (five in the export), and there is no telling who played with whom, so it
 * links nobody. Events dated after today (the FNRC is in the file early) and
 * events with no winner yet are left out.
 */
export function buildGraph(majors: Majors, roster: Roster, today: Date = new Date()): Graph {
  const day = isoDay(today);
  const people = new Map(roster.players.map((player) => [player.id, player]));
  const links = new Map<string, Map<string, SharedEvent[]>>();
  const played = new Map<string, SharedEvent[]>();
  let events = 0;
  let ties = 0;

  for (const tournament of majors.tournaments) {
    const size = TEAM_SIZE[tournament.mode ?? ''];
    if (!size || tournament.date > day) continue;
    const field = majors.fieldOf(tournament.name);
    if (!field.some((finish) => finish.placement === 1)) continue;
    events++;
    const label = eventLabel(tournament);
    for (const { placement, players } of field) {
      if (players.length > size) {
        ties++;
        continue;
      }
      const team = players.filter((id) => people.has(id));
      if (team.length < 2) continue;
      const shared: SharedEvent = { event: tournament.name, label, date: tournament.date, placement };
      for (const a of team) {
        let mine = links.get(a);
        if (!mine) links.set(a, (mine = new Map()));
        for (const b of team) {
          if (a === b) continue;
          let together = mine.get(b);
          if (!together) mine.set(b, (together = []));
          together.push(shared);
        }
        let history = played.get(a);
        if (!history) played.set(a, (history = []));
        history.push(shared);
      }
    }
  }

  let edges = 0;
  for (const mine of links.values()) {
    edges += mine.size;
    for (const together of mine.values()) together.sort(byBest);
  }
  for (const history of played.values()) history.sort((a, b) => (a.date < b.date ? -1 : 1));

  return {
    players: new Map([...links.keys()].map((id) => [id, people.get(id)!])),
    links,
    played,
    events,
    edges: edges / 2,
    ties,
  };
}

const graphs = new WeakMap<Majors, WeakMap<Roster, Graph>>();

/** `buildGraph`, once per pair of loaded files: the game asks for it on every render. */
export function teammateGraph(majors: Majors, roster: Roster): Graph {
  let byRoster = graphs.get(majors);
  if (!byRoster) graphs.set(majors, (byRoster = new WeakMap()));
  let graph = byRoster.get(roster);
  if (!graph) byRoster.set(roster, (graph = buildGraph(majors, roster)));
  return graph;
}

/** Every event the two were on a team at, best finish first; empty when never. */
export function sharedEvents(graph: Graph, a: string, b: string): readonly SharedEvent[] {
  return graph.links.get(a)?.get(b) ?? [];
}

export function linked(graph: Graph, a: string, b: string): boolean {
  return sharedEvents(graph, a, b).length > 0;
}

function tierOf(graph: Graph, id: string): FameTier {
  return graph.players.get(id)?.tier ?? 'hard';
}

/**
 * Links from `from` to everyone reachable.
 *
 * `through` limits who a chain may pass through: a player failing it still
 * gets a distance (as an end) but is not walked on from. `avoid` is never
 * entered at all — the players already in a chain.
 */
export function distances(
  graph: Graph,
  from: string,
  through?: (id: string) => boolean,
  avoid?: ReadonlySet<string>,
): Map<string, number> {
  const dist = new Map<string, number>([[from, 0]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i];
    if (i > 0 && through && !through(at)) continue;
    const next = dist.get(at)! + 1;
    for (const id of graph.links.get(at)?.keys() ?? []) {
      if (dist.has(id) || avoid?.has(id)) continue;
      dist.set(id, next);
      queue.push(id);
    }
  }
  return dist;
}

/**
 * What a middle player costs a chain: famous ones nothing, regulars 1, the
 * rest 10. A chain of at most three middles therefore never prefers one deep
 * cut to three regulars, so the cheapest chain is all-Easy when one exists,
 * all Easy-or-Medium when one exists, and the most famous otherwise.
 */
const WEIGHT: Record<FameTier, number> = { easy: 0, medium: 1, hard: 10 };

/**
 * A shortest chain from `from` to `to`, through the most famous players there
 * are — the one the end screen shows and the hints point along. Null when
 * there is none that stays out of `avoid`.
 *
 * Shortest first, then cheapest by `WEIGHT`, then the better finish together
 * and the alphabet, so the same chain comes back every time.
 */
export function bestPath(
  graph: Graph,
  from: string,
  to: string,
  avoid: ReadonlySet<string> = new Set(),
): string[] | null {
  if (from === to) return [from];
  const dist = distances(graph, to, undefined, avoid);
  if (!dist.has(from)) return null;
  const step = (id: string) => (id === to ? 0 : WEIGHT[tierOf(graph, id)]);

  // Cheapest way on to `to` from each player, nearest to `to` first — the BFS
  // order is already sorted by distance.
  const cost = new Map<string, number>([[to, 0]]);
  for (const [id, d] of dist) {
    if (d === 0) continue;
    if (d > dist.get(from)!) break;
    let best = Number.POSITIVE_INFINITY;
    for (const next of graph.links.get(id)?.keys() ?? []) {
      if (dist.get(next) === d - 1) best = Math.min(best, cost.get(next)! + step(next));
    }
    cost.set(id, best);
  }

  const path = [from];
  let at = from;
  while (at !== to) {
    const d = dist.get(at)!;
    const here = at;
    const options = [...(graph.links.get(here)?.keys() ?? [])].filter((id) => dist.get(id) === d - 1);
    options.sort(
      (a, b) =>
        cost.get(a)! + step(a) - (cost.get(b)! + step(b)) ||
        sharedEvents(graph, here, a)[0].placement - sharedEvents(graph, here, b)[0].placement ||
        sharedEvents(graph, here, b).length - sharedEvents(graph, here, a).length ||
        (a < b ? -1 : 1),
    );
    at = options[0];
    path.push(at);
  }
  return path;
}

// ----------------------------------------------------------------- puzzle --

export interface Puzzle {
  from: string;
  to: string;
  /** Links in the shortest chain. */
  par: number;
  difficulty: Difficulty;
}

/** Whether `id` may stand at an end of a puzzle at this level. */
function endOk(graph: Graph, id: string, difficulty: Difficulty, other: boolean): boolean {
  if (LEVELS[difficulty].ends.includes(tierOf(graph, id))) return true;
  // Hard's far end may be anyone with a real team career.
  return other && difficulty === 'hard' && (graph.links.get(id)?.size ?? 0) >= HARD_END_LINKS;
}

/**
 * The puzzle between two players, or null when there is none to play: either
 * is missing from the graph, they are the same player, they already played
 * together, or no chain joins them. A challenge link rebuilds its puzzle here.
 */
export function puzzleFor(graph: Graph, from: string, to: string, difficulty: Difficulty): Puzzle | null {
  if (from === to || !graph.players.has(from) || !graph.players.has(to) || linked(graph, from, to)) return null;
  const par = distances(graph, from).get(to);
  return par === undefined ? null : { from, to, par, difficulty };
}

/**
 * A new puzzle.
 *
 * A start from the level's ends, a par from its range, then every player at
 * exactly that distance who may stand at the other end — and, on Easy and
 * Medium, whom a shortest chain through the level's middle band still reaches
 * in par (a walk that may only pass through those players finds them as soon
 * as the open one). One of them at random. A start with nobody at that
 * distance tries another start. On Hard the two ends are swapped half the
 * time, so the deep cut can be either one. `avoid` is the last puzzle's ends.
 */
export function generatePuzzle(
  graph: Graph,
  difficulty: Difficulty,
  seed: string = String(Date.now()),
  avoid: string | null = null,
): Puzzle | null {
  const rng = makeRng(seed);
  const level = LEVELS[difficulty];
  const starts = [...graph.players.keys()].filter((id) => endOk(graph, id, difficulty, false)).sort();
  for (const from of shuffle(rng, starts).slice(0, 80)) {
    const par = pick(rng, level.pars);
    const open = distances(graph, from);
    const middle = level.middle;
    const via = middle ? distances(graph, from, (id) => middle.includes(tierOf(graph, id))) : open;
    const ends = [...open]
      .filter(([id, d]) => d === par && via.get(id) === par && endOk(graph, id, difficulty, true))
      .map(([id]) => id)
      .sort();
    if (ends.length === 0) continue;
    const to = pick(rng, ends);
    const [a, b] = difficulty === 'hard' && rng() < 0.5 ? [to, from] : [from, to];
    if (avoid === `${a}|${b}`) continue;
    return { from: a, to: b, par, difficulty };
  }
  return null;
}

/** The challenge link's `s`: the two ends. */
export function puzzleKey(puzzle: Puzzle): string {
  return `${puzzle.from}|${puzzle.to}`;
}

/** The two ends back out of a challenge's `s`, or null for anything else. */
export function parseKey(key: string): [string, string] | null {
  const parts = key.split('|');
  return parts.length === 2 && parts[0] && parts[1] ? [parts[0], parts[1]] : null;
}

// ------------------------------------------------------------------- play --

/** What the last name did, for the feedback line. */
export type Move =
  | { kind: 'linked'; id: string; after: string; closed: boolean }
  | { kind: 'wrong'; id: string; after: string }
  /** The same wrong name for the same player again: free, it was already paid for. */
  | { kind: 'again'; id: string; after: string }
  | { kind: 'in-chain'; id: string }
  | { kind: 'undo'; id: string };

export interface GameState {
  puzzle: Puzzle;
  /** From `puzzle.from`; ends with `puzzle.to` once solved. */
  chain: string[];
  lives: number;
  /** Every name that was not a teammate, and of whom. */
  wrong: { id: string; after: string }[];
  /**
   * Hints shown, by the chain they were shown for (ids joined by "|"), so
   * undoing and coming back costs nothing twice, while a different chain to
   * the same player — whose next step may be someone else — starts afresh.
   */
  hints: Record<string, number>;
  status: 'playing' | 'won' | 'lost';
  gaveUp: boolean;
  last: Move | null;
}

export function createGame(puzzle: Puzzle): GameState {
  return {
    puzzle,
    chain: [puzzle.from],
    lives: LIVES,
    wrong: [],
    hints: {},
    status: 'playing',
    gaveUp: false,
    last: null,
  };
}

export function endOf(state: GameState): string {
  return state.chain[state.chain.length - 1];
}

/** Links used so far. */
export function linksUsed(state: GameState): number {
  return state.chain.length - 1;
}

/**
 * Names a teammate of the chain's last player.
 *
 * Right, and they join the chain; if they played with the far end too, the
 * chain closes by itself and the round is won. Naming the far end works the
 * same way. Wrong costs a life, once per name per player.
 */
export function name(graph: Graph, state: GameState, id: string): GameState {
  if (state.status !== 'playing') return state;
  if (state.chain.includes(id)) return { ...state, last: { kind: 'in-chain', id } };
  const after = endOf(state);
  const { to } = state.puzzle;
  if (linked(graph, after, id)) {
    const closes = id !== to && linked(graph, id, to);
    const chain = closes ? [...state.chain, id, to] : [...state.chain, id];
    const won = chain[chain.length - 1] === to;
    return { ...state, chain, status: won ? 'won' : 'playing', last: { kind: 'linked', id, after, closed: won } };
  }
  if (state.wrong.some((miss) => miss.id === id && miss.after === after)) {
    return { ...state, last: { kind: 'again', id, after } };
  }
  const lives = state.lives - 1;
  return {
    ...state,
    lives,
    wrong: [...state.wrong, { id, after }],
    status: lives <= 0 ? 'lost' : 'playing',
    last: { kind: 'wrong', id, after },
  };
}

/** Takes the last name off the chain. Free; the start stays. */
export function undo(state: GameState): GameState {
  if (state.status !== 'playing' || state.chain.length < 2) return state;
  return { ...state, chain: state.chain.slice(0, -1), last: { kind: 'undo', id: endOf(state) } };
}

export function giveUp(state: GameState): GameState {
  return state.status === 'playing' ? { ...state, status: 'lost', gaveUp: true } : state;
}

// ------------------------------------------------------------------ hints --

/** The three hints, in order, about the next player on a shortest chain. */
export const HINTS = ['their country', 'first letter and length', 'their name'] as const;

function hintKey(state: GameState): string {
  return state.chain.join('|');
}

/** Hints shown for the chain as it stands: 0 to 3. */
export function hintLevel(state: GameState): number {
  return state.hints[hintKey(state)] ?? 0;
}

/** Every hint taken this round, on any chain. */
export function hintsUsed(state: GameState): number {
  return Object.values(state.hints).reduce((sum, level) => sum + level, 0);
}

/**
 * Who the hints are about: the next player on the most famous shortest chain
 * from the chain's last player to the far end, never back through the chain.
 * Null when every way on goes back through it — the fix is an undo.
 */
export function hintTarget(graph: Graph, state: GameState): string | null {
  if (state.status !== 'playing') return null;
  const avoid = new Set(state.chain.slice(0, -1));
  return bestPath(graph, endOf(state), state.puzzle.to, avoid)?.[1] ?? null;
}

export function takeHint(graph: Graph, state: GameState): GameState {
  const level = hintLevel(state);
  if (level >= HINTS.length || !hintTarget(graph, state)) return state;
  return { ...state, hints: { ...state.hints, [hintKey(state)]: level + 1 } };
}

/** "T _ _ _ _ _": the first character and a blank for each of the rest, spaces kept. */
export function maskName(handle: string): string[] {
  return [...handle].map((char, index) => (index === 0 ? char.toUpperCase() : char === ' ' ? ' ' : '_'));
}

// ------------------------------------------------------------------ score --

/**
 * ⭐⭐⭐ at par, ⭐⭐ one over, ⭐ beyond; each hint takes one off, down to one.
 * Nothing for a chain that never closed.
 */
export function stars(state: GameState): number {
  if (state.status !== 'won') return 0;
  const over = linksUsed(state) - state.puzzle.par;
  const base = over <= 0 ? 3 : over === 1 ? 2 : 1;
  return Math.max(1, base - hintsUsed(state));
}

/**
 * The round for the analytics. `nameOf` is the whole roster's: a wrong name
 * can be anyone, not only a player in the graph.
 */
export function record(
  state: GameState,
  nameOf: (id: string) => string | undefined,
): { outcome: Outcome; r: GamePayloads['link-up'] } {
  const ref = (id: string): Ref => ({ id, name: nameOf(id) ?? id });
  return {
    outcome: state.status === 'won' ? 'won' : state.gaveUp ? 'gave-up' : 'lost',
    r: {
      from: ref(state.puzzle.from),
      to: ref(state.puzzle.to),
      par: state.puzzle.par,
      chain: state.chain.map(ref),
      wrong: state.wrong.map((miss) => ref(miss.id)),
      hints: hintsUsed(state),
    },
  };
}
