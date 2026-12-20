import type { GamePayloads, Outcome, Ref } from '@/analytics/types';
import type { FameTier } from '@/data/liquipedia/roster';
import { makeRng, pick } from '@/lib/rng';
import { LIVES, sharedEvents, type Graph } from './engine';

/**
 * Pure logic for Link Up's Chain mode, the teammate chain (the owner, 20 Dec
 * 2026: "Just do a teammate chain, maybe as part of link up").
 *
 * Start from a player, name someone who was on a team with them at a major,
 * then a teammate of that player, and so on, never naming anyone twice. A
 * streak: the score is the links in the chain. Same graph as the Connect
 * mode (`teammateGraph`), so a link means exactly what it means there.
 */

/** Where the run starts: a random start from a fame band, or a player picked by name. */
export type ChainLevel = 'easy' | 'medium' | 'hard' | 'pick';

export const CHAIN_LEVELS = ['easy', 'medium', 'hard', 'pick'] as const satisfies readonly ChainLevel[];

/**
 * The run is won here. Without a cap a run never has to end: a walk that
 * always takes the best-connected free teammate goes on for 80 to 200 links
 * from a famous start (`scripts/check-link-up.ts`), and even one through
 * famous names alone reaches 30. Twenty-five names in a row with no repeats
 * is already a feat, and a target to share.
 */
export const PERFECT = 25;

/**
 * Who a random start may be, by level. The level is only the start: a famous
 * start has plenty of known teammates to go on with, a regular's are harder
 * to recall, and a regular with few team majors gives only a few ways out at
 * the first step. Everything after that is the same game at every level.
 *
 * Every start has at least one teammate who is famous or known, so the first
 * link is never a deep cut by force.
 */
const STARTS: Record<Exclude<ChainLevel, 'pick'>, { tiers: FameTier[]; min: number; max: number }> = {
  easy: { tiers: ['easy'], min: 6, max: Infinity },
  medium: { tiers: ['medium'], min: 6, max: Infinity },
  hard: { tiers: ['medium'], min: 3, max: 5 },
};

const tierOf = (graph: Graph, id: string): FameTier => graph.players.get(id)?.tier ?? 'hard';

/** Every teammate of `id` at a major, sorted so the same order comes back every time. */
export function teammatesOf(graph: Graph, id: string): string[] {
  return [...(graph.links.get(id)?.keys() ?? [])].sort();
}

/**
 * Whether a perfect chain can be had from `id`: a walk that always takes the
 * open teammate with the most open teammates of their own reaches `PERFECT`.
 * Not every start can — a trio who only ever played majors with each other
 * runs out after two links — and a random start should never be doomed.
 */
export function canGoPerfect(graph: Graph, id: string): boolean {
  // One set and no sorting: the start pools run this for every candidate.
  const used = new Set([id]);
  let at = id;
  for (let links = 0; links < PERFECT; links++) {
    let next: string | null = null;
    let most = -1;
    for (const mate of graph.links.get(at)?.keys() ?? []) {
      if (used.has(mate)) continue;
      let open = 0;
      for (const theirs of graph.links.get(mate)!.keys()) if (!used.has(theirs)) open++;
      if (open > most || (open === most && mate < next!)) {
        next = mate;
        most = open;
      }
    }
    if (next === null) return false;
    used.add(next);
    at = next;
  }
  return true;
}

const pools = new WeakMap<Graph, Map<ChainLevel, string[]>>();

/**
 * The players a random start at this level is dealt from, sorted: the level's
 * fame band and teammate count, at least one teammate who is famous or known,
 * and a perfect chain possible from them. Worked out once per graph.
 */
export function startPool(graph: Graph, level: Exclude<ChainLevel, 'pick'>): string[] {
  let byLevel = pools.get(graph);
  if (!byLevel) pools.set(graph, (byLevel = new Map()));
  let pool = byLevel.get(level);
  if (!pool) {
    const { tiers, min, max } = STARTS[level];
    pool = [...graph.players.keys()]
      .filter((id) => {
        if (!tiers.includes(tierOf(graph, id))) return false;
        const mates = teammatesOf(graph, id);
        return (
          mates.length >= min &&
          mates.length <= max &&
          mates.some((mate) => tierOf(graph, mate) !== 'hard') &&
          canGoPerfect(graph, id)
        );
      })
      .sort();
    byLevel.set(level, pool);
  }
  return pool;
}

/** A random start at a level, never `avoid` (the last run's) when there is another. */
export function randomStart(
  graph: Graph,
  level: Exclude<ChainLevel, 'pick'>,
  seed: string = String(Date.now()),
  avoid: string | null = null,
): string | null {
  const pool = startPool(graph, level);
  const options = pool.length > 1 ? pool.filter((id) => id !== avoid) : pool;
  return options.length ? pick(makeRng(seed), options) : null;
}

/** Whether a run can start from `id`: someone in the graph, so with a teammate to name. */
export function canStart(graph: Graph, id: string): boolean {
  return graph.players.has(id) && teammatesOf(graph, id).length > 0;
}

// ------------------------------------------------------------------- play --

export type ChainMove =
  | { kind: 'linked'; id: string; after: string }
  /** Never on a team with the current player: a life. */
  | { kind: 'wrong'; id: string; after: string }
  /** Already in the chain: a life. */
  | { kind: 'used'; id: string; after: string }
  /** The same miss again for the same player: free, it was already paid for. */
  | { kind: 'again'; id: string; after: string; used: boolean };

/** How a run ended. */
export type ChainEnd = 'perfect' | 'dead-end' | 'stuck' | 'lives';

export interface ChainState {
  level: ChainLevel;
  /** From the start player; the last is the one to find a teammate for. */
  chain: string[];
  lives: number;
  /** Every miss, of whom, and whether it was a repeat rather than a stranger. */
  wrong: { id: string; after: string; used: boolean }[];
  /** The hint shown for the current player, if one was taken. */
  hint: { after: string; id: string } | null;
  hints: number;
  status: 'playing' | 'done';
  end: ChainEnd | null;
  last: ChainMove | null;
}

export function createChain(start: string, level: ChainLevel): ChainState {
  return {
    level,
    chain: [start],
    lives: LIVES,
    wrong: [],
    hint: null,
    hints: 0,
    status: 'playing',
    end: null,
    last: null,
  };
}

export const chainStart = (state: ChainState): string => state.chain[0];
export const current = (state: ChainState): string => state.chain[state.chain.length - 1];
/** The score: links in the chain. */
export const chainLinks = (state: ChainState): number => state.chain.length - 1;

/** Teammates of `id` not yet in the chain, in teammate order. */
export function openTeammates(graph: Graph, chain: readonly string[], id: string): string[] {
  const used = new Set(chain);
  return teammatesOf(graph, id).filter((mate) => !used.has(mate));
}

/**
 * Names the next player.
 *
 * A teammate of the current player who is not in the chain yet joins it and
 * becomes the current player. The run is won at `PERFECT` links, and ends
 * there and then, without a life lost, when the new player has no teammate
 * left outside the chain. Anyone else costs a life, once per name per player.
 */
export function nameNext(graph: Graph, state: ChainState, id: string): ChainState {
  if (state.status !== 'playing') return state;
  const after = current(state);
  const inChain = state.chain.includes(id);
  const teammate = sharedEvents(graph, after, id).length > 0;
  if (teammate && !inChain) {
    const chain = [...state.chain, id];
    const end: ChainEnd | null =
      chain.length - 1 >= PERFECT ? 'perfect' : openTeammates(graph, chain, id).length === 0 ? 'dead-end' : null;
    return {
      ...state,
      chain,
      status: end ? 'done' : 'playing',
      end,
      last: { kind: 'linked', id, after },
    };
  }
  const repeat = state.wrong.find((miss) => miss.id === id && miss.after === after);
  if (repeat) return { ...state, last: { kind: 'again', id, after, used: inChain } };
  const lives = state.lives - 1;
  return {
    ...state,
    lives,
    wrong: [...state.wrong, { id, after, used: inChain }],
    status: lives <= 0 ? 'done' : 'playing',
    end: lives <= 0 ? 'lives' : null,
    last: { kind: inChain ? 'used' : 'wrong', id, after },
  };
}

/** "I'm stuck": the run ends with the chain as it is. */
export function stuck(state: ChainState): ChainState {
  return state.status === 'playing' ? { ...state, status: 'done', end: 'stuck' } : state;
}

// ------------------------------------------------------------------- hint --

const FAME: Record<FameTier, number> = { easy: 0, medium: 1, hard: 2 };

/**
 * Who the hint is about: an open teammate of the current player, the one a
 * fan is likeliest to know — not a dead end when there is a choice, then the
 * most famous, then the one they played most majors with.
 */
export function hintFor(graph: Graph, state: ChainState): string | null {
  if (state.status !== 'playing') return null;
  const at = current(state);
  const open = openTeammates(graph, state.chain, at);
  if (!open.length) return null;
  const goesOn = (id: string) => (openTeammates(graph, [...state.chain, id], id).length > 0 ? 0 : 1);
  const together = (id: string) => sharedEvents(graph, at, id).length;
  return [...open].sort(
    (a, b) =>
      goesOn(a) - goesOn(b) ||
      FAME[tierOf(graph, a)] - FAME[tierOf(graph, b)] ||
      together(b) - together(a) ||
      (a < b ? -1 : 1),
  )[0];
}

/** Whether a hint can be bought now: one per player, never with the last life. */
export function canHint(graph: Graph, state: ChainState): boolean {
  return (
    state.status === 'playing' &&
    state.lives > 1 &&
    state.hint?.after !== current(state) &&
    hintFor(graph, state) !== null
  );
}

/** A hint for a life: the country and first letter of one open teammate. */
export function takeChainHint(graph: Graph, state: ChainState): ChainState {
  if (!canHint(graph, state)) return state;
  const id = hintFor(graph, state)!;
  return { ...state, lives: state.lives - 1, hints: state.hints + 1, hint: { after: current(state), id } };
}

// -------------------------------------------------------------- challenge --

/** The challenge link's setup for this run: a friend starts from the same player. */
export function chainChallenge(state: ChainState): { s: string; o: { mode: 'chain'; level: ChainLevel; start: string } } {
  const start = chainStart(state);
  return { s: start, o: { mode: 'chain', level: state.level, start } };
}

/**
 * The start player from a challenge's `s` and `o`, or null when it is not a
 * Chain challenge or the player cannot start a run with this data.
 */
export function startFromChallenge(
  graph: Graph,
  challenge: { s: string; o?: Record<string, string | number | boolean> } | null,
): string | null {
  if (!challenge || challenge.o?.mode !== 'chain') return null;
  const start = typeof challenge.o.start === 'string' ? challenge.o.start : challenge.s;
  return canStart(graph, start) ? start : null;
}

/** The scope `useBestScore` keeps a best under: per level, or per player for a picked start. */
export function bestScope(state: Pick<ChainState, 'level' | 'chain'>): string {
  return state.level === 'pick' ? `link-up:chain:from:${state.chain[0]}` : `link-up:chain:${state.level}`;
}

// ------------------------------------------------------------------ score --

/** Chain mode's analytics payload: the Connect shape, `mode: 'chain'`, `to` = where the chain ended, par 0. */
export function chainRecord(
  state: ChainState,
  nameOf: (id: string) => string | undefined,
): { outcome: Outcome; r: GamePayloads['link-up'] } {
  const ref = (id: string): Ref => ({ id, name: nameOf(id) ?? id });
  const outcome: Outcome =
    state.end === 'perfect' ? 'won' : state.end === 'lives' ? 'lost' : state.end === 'stuck' ? 'gave-up' : 'cleared';
  return {
    outcome,
    r: {
      from: ref(chainStart(state)),
      to: ref(current(state)),
      par: 0,
      chain: state.chain.map(ref),
      wrong: state.wrong.map((miss) => ref(miss.id)),
      hints: state.hints,
      mode: 'chain',
      score: chainLinks(state),
    },
  };
}
