import type { GamePayloads, Outcome } from '@/analytics/types';
import type { Facts } from '@/data/liquipedia/facts';
import type { Majors } from '@/data/liquipedia/majors';
import { membersOf, type Rankings } from '@/data/liquipedia/rankings';
import type { FameTier, Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { money, ordinal } from '@/lib/format';
import { makeRng, shuffle, type Rng } from '@/lib/rng';
import { countShort, PLATFORM_META, type Socials } from '@/data/socials';

/**
 * Pure logic for Pyramid: ten players and one category, sorted into a pyramid
 * of 1, 2, 3 and 4 with the best at the top.
 *
 * Built to the user's roadmap (30 Sep 2026): V1's simple categories and its
 * check-the-whole-order loop, with V3's player selection and three levels.
 */

export const SIZE = 10;
/** The pyramid, top down: 1 + 2 + 3 + 4 = 10. */
export const ROWS = [1, 2, 3, 4] as const;

export type Difficulty = 'easy' | 'medium' | 'hard';

/**
 * What each level promises.
 *
 * `lives` is how many checks that are not perfect it takes to lose — none on
 * Easy, where checking is how you learn the order. `bands` is who can come up.
 * `start` is how far down the ranking the ten may begin — never the long tail
 * of one-off entries at the bottom, which nobody can order — and `gap` how far
 * apart two neighbours must be in a share category (money, followers), as a
 * share of the bigger, so no two are a coin flip: wider on Easy, tighter on
 * Hard. `days` is the same for a birth date: two players of one age a few
 * months apart are fine (the user, 14 Oct 2026: "if the same age but months
 * it's fine"), a week apart is not.
 */
export const LEVELS: Record<Difficulty, { lives: number; bands: FameTier[]; start: number; gap: number; days: number }> = {
  easy: { lives: Number.POSITIVE_INFINITY, bands: ['easy'], start: 0.25, gap: 0.12, days: 180 },
  medium: { lives: 2, bands: ['easy', 'medium'], start: 0.35, gap: 0.06, days: 90 },
  hard: { lives: 1, bands: ['easy', 'medium', 'hard'], start: 0.5, gap: 0.03, days: 30 },
};

/** One thing to sort: a player, or on a tournament a team. */
export interface Item {
  id: string;
  name: string;
  value: number;
  /** The value as it is shown once the pyramid is over: "$1.2M", "14 finals", "3rd". */
  display: string;
}

export interface Puzzle {
  /** Which category — the analytics groups rounds by it. */
  id: string;
  /** Picker heading and card label: Players, Tournament. */
  group: string;
  /** "FNCS grand finals played", "Top 10 at FNCS 2024 Global Championship". */
  title: string;
  /** "Most at the top", "Best finish at the top". */
  direction: string;
  /** The smallest value is the best — a finish, an age — rather than the biggest. */
  lowFirst: boolean;
  /** In the right order, best first. */
  items: Item[];
}

// ------------------------------------------------------------- categories --

export interface PlayerCategory {
  id: string;
  title: string;
  /**
   * `share`: each value a share of itself away from the next — money,
   * followers. `count`: one player per value. `date`: days since 1970, each
   * at least the level's `days` from the next.
   */
  kind: 'share' | 'count' | 'date';
  /** Smallest at the top. */
  lowFirst?: boolean;
  /** Under the title; "Most at the top" when not set. */
  direction?: string;
  /** Out of the draw for now. The code stays, so dropping the flag brings it back. */
  hidden?: boolean;
  /** 0 is "not in this category" — no published birthday, say. */
  value: (player: RosterPlayer) => number;
  display: (value: number) => string;
}

const count = (word: string) => (value: number) => `${value} ${word}${value === 1 ? '' : 's'}`;

const DAY = 86_400_000;

/** "19y 4m": an age today to the month, which a whole year cannot tell apart. */
function ageToday(born: number): string {
  const birth = new Date(born * DAY);
  const now = new Date();
  let months = (now.getUTCFullYear() - birth.getUTCFullYear()) * 12 + now.getUTCMonth() - birth.getUTCMonth();
  if (now.getUTCDate() < birth.getUTCDate()) months--;
  return `${Math.floor(months / 12)}y ${months % 12}m`;
}

/**
 * The categories, grouped by kind, hidden ones included. A kind with several
 * categories draws one inside it — earnings in a year has a year per category
 * so nine years do not crowd out everything else.
 *
 * Not here, and why:
 * - FNCS podiums, FNCS top 10s, average Globals finish: added and taken out on
 *   14 Oct 2026 (the user: "Keep only age, don't want this other categories").
 * - LAN wins: only fifteen players have won one, almost all of them once.
 * - Majors played: the regional finals plus a handful of LANs, so the same
 *   order as FNCS grand finals played, give or take one.
 * - Div Cup finals and wins, Performance Evaluations: `facts.json` has them
 *   only as lists over a threshold (40+ Div Cup finals and so on), not a count
 *   per player.
 * - Teammates: `teammates.json` keeps fifty per player, so every regular is
 *   level on 50.
 */
export function playerCategories(
  roster: Roster,
  facts: Facts,
  socials: Socials | null,
): PlayerCategory[][] {
  const years = [...new Set(roster.players.flatMap((player) => Object.keys(player.earningsByYear)))]
    .map(Number)
    .sort();
  const kinds: PlayerCategory[][] = [
    [
      {
        id: 'fncs-finals',
        title: 'FNCS grand finals played',
        kind: 'count',
        value: (player) => facts.of(player.id).fncsApps,
        display: count('final'),
      },
    ],
    [{ id: 'fncs-wins', title: 'FNCS wins', kind: 'count', value: (player) => player.fncsWins, display: count('title') }],
    [
      {
        id: 'earnings',
        title: 'Career earnings',
        kind: 'share',
        value: (player) => (player.earningsKnown ? player.earnings : 0),
        display: money,
      },
    ],
    years.map((year) => ({
      id: `earnings:${year}`,
      title: `Earnings in ${year}`,
      kind: 'share' as const,
      value: (player: RosterPlayer) => player.earningsByYear[year] ?? 0,
      display: money,
    })),
    // By birth date, the latest at the top: two players of one age can come
    // up, months apart. Shown as the age to the month.
    [
      {
        id: 'age',
        title: 'Age',
        kind: 'date',
        direction: 'Youngest at the top',
        value: (player) => (player.birthDate ? Math.floor(Date.parse(player.birthDate) / DAY) : 0),
        display: ageToday,
      },
    ],
    [
      {
        id: 'lan-apps',
        title: 'Major LAN appearances',
        kind: 'count',
        // The user, 14 Oct 2026: "remove category lan appearances for now".
        hidden: true,
        value: (player) => facts.of(player.id).lanApps,
        display: count('LAN'),
      },
    ],
    // Followers, one kind for both platforms, while the server has fresh counts.
    (socials?.platforms ?? []).map((platform) => ({
      id: `followers:${platform}`,
      title: PLATFORM_META[platform].noun,
      kind: 'share' as const,
      value: (player: RosterPlayer) => socials!.of(platform, player) ?? 0,
      display: (value: number) => `${countShort(value)} ${PLATFORM_META[platform].short}`,
    })),
  ];
  return kinds.filter((kind) => kind.length > 0);
}

/**
 * Who a follower pyramid draws from: the biggest channels, not the level's
 * earnings band — the famous streamers are rarely the top earners, and an Easy
 * pyramid of pros with a few thousand followers would be the hardest on the site.
 */
const FOLLOWER_POOL: Record<Difficulty, number> = { easy: 60, medium: 200, hard: Number.POSITIVE_INFINITY };

/**
 * Ten players from one category, close together in its ranking.
 *
 * Shares (money, followers): rank the level's players best
 * first, start at a random place in the top `start` share, and walk on, taking
 * the next player whose value is at least `gap` away from the last one taken —
 * the smaller of the two at most `1 - gap` of the bigger, whichever end is best.
 *
 * Dates (a birthday): the same walk, at least the level's `days` apart.
 *
 * Counts (finals, wins): the same, over the distinct values
 * rather than the players, one player per value. FNCS wins has fewer than ten
 * values to go round, so when the values run out a second player joins one of
 * them — at most `MAX_LEVEL_PAIRS` times, never three on one value.
 *
 * Players level on a value can go either way round, so a pair costs nothing;
 * it just gives the pyramid one fewer thing to know.
 */
const MAX_LEVEL_PAIRS = 3;

function drawPlayers(
  category: PlayerCategory,
  pool: readonly RosterPlayer[],
  difficulty: Difficulty,
  rng: Rng,
): Item[] | null {
  const { start, gap, days } = LEVELS[difficulty];
  const better = category.lowFirst ? -1 : 1;
  // Shuffled first, so who stands for a crowded value is a draw, not the alphabet.
  const ranked = shuffle(rng, pool)
    .map((player) => ({ player, value: category.value(player) }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => better * (b.value - a.value));
  if (ranked.length < SIZE) return null;
  const item = ({ player, value }: (typeof ranked)[number]): Item => ({
    id: player.id,
    name: player.name,
    value,
    display: category.display(value),
  });
  const from = (length: number) => Math.floor(rng() * Math.max(1, Math.floor(length * start)));

  if (category.kind === 'share' || category.kind === 'date') {
    const apart =
      category.kind === 'date'
        ? (a: number, b: number) => Math.abs(a - b) >= days
        : (a: number, b: number) => Math.min(a, b) <= Math.max(a, b) * (1 - gap);
    for (let attempt = 0; attempt < 12; attempt++) {
      const picked: typeof ranked = [];
      for (let i = from(ranked.length); i < ranked.length && picked.length < SIZE; i++) {
        const last = picked[picked.length - 1];
        if (!last || apart(ranked[i].value, last.value)) picked.push(ranked[i]);
      }
      if (picked.length === SIZE) return picked.map(item);
    }
    return null;
  }

  const byValue = new Map<number, typeof ranked>();
  for (const entry of ranked) byValue.set(entry.value, [...(byValue.get(entry.value) ?? []), entry]);
  const values = [...byValue.keys()];
  // Where the ten can still start and reach ten with the pairs allowed.
  const latest = values.length - (SIZE - MAX_LEVEL_PAIRS);
  if (latest < 0) return null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const chosen = values.slice(Math.min(from(values.length), latest)).slice(0, SIZE);
    const pairs = SIZE - chosen.length;
    const doubled = new Set(shuffle(rng, chosen.filter((value) => byValue.get(value)!.length >= 2)).slice(0, pairs));
    if (doubled.size < pairs) continue;
    return chosen.flatMap((value) => byValue.get(value)!.slice(0, doubled.has(value) ? 2 : 1)).map(item);
  }
  return null;
}

/**
 * How deep into a tournament's results the ten may come from: Easy the top 20,
 * Medium the top 30, Hard anywhere. Ten of the top ten every time made the
 * category a recital of the podium (the user, 1 Oct 2026: "it shouldn't be top
 * 10 always, could be random placements").
 */
const FIELD_DEPTH: Record<Difficulty, number> = { easy: 20, medium: 30, hard: Number.POSITIVE_INFINITY };

/** "aqua & nyhrox", "Japko, panzer & Setty" — the board labels' style. */
function teamLabel(names: string[]): string {
  const sorted = [...names].sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  return sorted.length <= 2 ? sorted.join(' & ') : `${sorted.slice(0, -1).join(', ')} & ${sorted[sorted.length - 1]}`;
}

/**
 * Ten random placements from the event's whole field, from `career_path.json`.
 * Only places whose whole team is on the roster: a team short of a member
 * cannot be named, and a placement nobody can name is not a fair item. Null
 * when the field is too thin to draw ten from, and the top ten stand in.
 */
function randomPlacements(
  event: string,
  teamSize: number,
  majors: Majors,
  names: ReadonlyMap<string, string>,
  difficulty: Difficulty,
  rng: Rng,
): Item[] | null {
  const pool = majors
    .fieldOf(event)
    .filter(({ placement, players }) =>
      placement <= FIELD_DEPTH[difficulty] && players.length === teamSize && players.every((id) => names.has(id)),
    );
  if (pool.length < SIZE) return null;
  return shuffle(rng, pool)
    .slice(0, SIZE)
    .sort((a, b) => a.placement - b.placement)
    .map(({ placement, players }) => ({
      id: [...players].sort().join('|'),
      name: teamLabel(players.map((id) => names.get(id)!)),
      value: placement,
      display: ordinal(placement),
    }));
}

/**
 * Ten finishers at one tournament, events picked from Tenaball's precomputed
 * boards: on a duos or trios event each item is the team. Easy asks about
 * Epic's LANs only, Medium adds the European and North American FNCS finals
 * since 2024, Hard every final there is a board for. With the majors loaded the
 * ten are drawn from the whole field (`randomPlacements`); without, the board's
 * top ten.
 */
function tournamentPuzzle(
  rankings: Rankings,
  difficulty: Difficulty,
  rng: Rng,
  majors: Majors | null,
  names: ReadonlyMap<string, string>,
  /** DreamHack and the big LANs Epic did not run, from their own boards and field. */
  lans = false,
  side: Majors | null = null,
): Puzzle | null {
  const boards = rankings.boards.filter((board) => {
    if (!board.id.startsWith('tournament:') || board.rows.length !== SIZE) return false;
    // Their own category, on Hard only (the user, 20 Dec 2026: "a difficult
    // leaderboard challenge"), so they neither crowd Epic's events nor vanish among them.
    const isSide = board.group.startsWith('DreamHack');
    if (lans || isSide) return lans && isSide;
    if (board.group === 'Tournaments') return true;
    if (difficulty === 'hard') return true;
    const year = Number(/\b(20\d\d)\b/.exec(board.title)?.[1] ?? 0);
    return difficulty === 'medium' && /Europe|North America/.test(board.group) && year >= 2024;
  });
  if (boards.length === 0) return null;
  const board = boards[Math.floor(rng() * boards.length)];
  const field = lans ? side : majors;
  const drawn = field
    ? randomPlacements(
        board.id.slice('tournament:'.length),
        membersOf(board.rows[0]).length,
        field,
        names,
        difficulty,
        rng,
      )
    : null;
  if (drawn) {
    return {
      id: board.id,
      group: 'Tournament',
      title: board.title.replace(/^Top 10 at /, 'Ten finishers at '),
      direction: 'Best finish at the top',
      lowFirst: true,
      items: drawn,
    };
  }
  return {
    id: board.id,
    group: 'Tournament',
    title: board.title,
    direction: 'Best finish at the top',
    lowFirst: true,
    items: board.rows.map((row) => ({
      id: membersOf(row)
        .map((member) => member.key)
        .join('|'),
      name: row.label,
      value: row.value,
      display: ordinal(row.value),
    })),
  };
}

/**
 * A pyramid on one player category at one level, or null when this draw cannot
 * make ten. Exported so the checks can try every category on every level.
 */
export function playerPuzzle(
  category: PlayerCategory,
  roster: Roster,
  difficulty: Difficulty,
  rng: Rng,
): Puzzle | null {
  const from = category.id.startsWith('followers:')
    ? [...roster.players].sort((a, b) => category.value(b) - category.value(a)).slice(0, FOLLOWER_POOL[difficulty])
    : LEVELS[difficulty].bands.flatMap((band) => roster.exactly(band));
  const items = drawPlayers(category, from, difficulty, rng);
  if (!items) return null;
  return {
    id: category.id,
    group: 'Players',
    title: category.title,
    direction: category.direction ?? 'Most at the top',
    lowFirst: Boolean(category.lowFirst),
    items,
  };
}

/**
 * A new pyramid.
 *
 * A kind of category first, all kinds equally likely — the player kinds that
 * are not hidden, and tournaments when `rankings` has loaded — then a category
 * inside it, then the ten. A draw that cannot make ten tries another category
 * rather than showing something lopsided. `avoid` is the last pyramid's category.
 */
export function generatePuzzle(
  roster: Roster,
  facts: Facts,
  rankings: Rankings | null,
  difficulty: Difficulty,
  seed: string = String(Date.now()),
  avoid: string | null = null,
  /** Every finish at every major: tournaments from the whole field. */
  majors: Majors | null = null,
  /** Fresh follower counts, when there are any — `data/socials.ts`. */
  socials: Socials | null = null,
  /**
   * DreamHack and the big LANs (`loadSideEvents`). Given, Hard gets them as
   * a category of their own; left out, as an older challenge link does, the
   * draw is what it was before they were added.
   */
  side: Majors | null = null,
): Puzzle | null {
  const rng = makeRng(seed);
  const kinds: (PlayerCategory[] | 'tournament' | 'lans')[] = playerCategories(roster, facts, socials)
    .map((kind) => kind.filter((category) => !category.hidden))
    .filter((kind) => kind.length > 0);
  if (rankings) kinds.push('tournament');
  if (rankings && side && difficulty === 'hard') kinds.push('lans');
  const names = new Map(roster.players.map((player) => [player.id, player.name]));

  for (let attempt = 0; attempt < 40; attempt++) {
    const kind = kinds[Math.floor(rng() * kinds.length)];
    if (kind === 'tournament' || kind === 'lans') {
      const puzzle = tournamentPuzzle(rankings!, difficulty, rng, majors, names, kind === 'lans', side);
      if (puzzle && puzzle.id !== avoid) return puzzle;
      continue;
    }
    const category = kind[Math.floor(rng() * kind.length)];
    if (category.id === avoid) continue;
    const puzzle = playerPuzzle(category, roster, difficulty, rng);
    if (puzzle) return puzzle;
  }
  return null;
}

// ------------------------------------------------------------------- play --

export interface GameState {
  puzzle: Puzzle;
  difficulty: Difficulty;
  /** The current arrangement, top of the pyramid first. */
  order: Item[];
  /** Items a check has confirmed in place. They cannot move again. */
  locked: ReadonlySet<string>;
  /** Items the last check found in the wrong place and that have not moved since. */
  wrong: ReadonlySet<string>;
  checks: number;
  lives: number;
  status: 'playing' | 'won' | 'lost';
  gaveUp: boolean;
  /** Items "Place one for me" put in place. */
  hints: number;
}

/**
 * "Place one for me": up to two a round, each moving one wrong item to its
 * place and locking it.
 *
 * The user, 19 Dec 2026: "some games are actually difficult". Ten values
 * nobody remembers to the dollar give nothing to reason from; one fixed point
 * does. Free on Easy, where checking is free too; a life on Medium, and never
 * the last one, which it would spend for nothing. Hard has a single life, so
 * its hint is free instead, and there is only one (the user, 20 Dec 2026:
 * "Box Fight and Pyramid have no hint on Hard… Add it").
 */
export const MAX_HINTS = 2;

/** Hints a round allows at a level: one on Hard, where it is free. */
export function maxHints(difficulty: Difficulty): number {
  return difficulty === 'hard' ? 1 : MAX_HINTS;
}

/** Lives a hint costs at a level: one on Medium, the only level with lives to spare. */
export function hintCost(difficulty: Difficulty): number {
  return difficulty === 'medium' ? 1 : 0;
}

/** Whether a level allows a hint at all: Hard's one life is never spare. */
export function hintsAllowed(difficulty: Difficulty): boolean {
  return LEVELS[difficulty].lives > hintCost(difficulty);
}

/** Whether a hint can be taken now: some left, a life to spare, and something out of place. */
export function canPlace(state: GameState): boolean {
  return (
    state.status === 'playing' &&
    state.hints < maxHints(state.difficulty) &&
    state.lives > hintCost(state.difficulty) &&
    state.order.some((_, position) => !rightAt(state.puzzle, state.order, position))
  );
}

/**
 * Puts one item where it belongs and locks it: the highest place in the
 * pyramid that is wrong, filled by an item of its value that is itself out of
 * place — one always exists, since that value's items outnumber its other
 * right places — so the hint never undoes a placement the player got right.
 * The item it displaces takes the vacated spot.
 */
export function placeOne(state: GameState): GameState {
  if (!canPlace(state)) return state;
  const { puzzle, order } = state;
  const at = order.findIndex((_, position) => !rightAt(puzzle, order, position));
  const from = order.findIndex(
    (item, position) => position !== at && item.value === puzzle.items[at].value && !rightAt(puzzle, order, position),
  );
  if (at < 0 || from < 0) return state;
  const next = [...order];
  [next[at], next[from]] = [order[from], order[at]];
  const locked = new Set(state.locked).add(order[from].id);
  const wrong = new Set(state.wrong);
  wrong.delete(order[from].id);
  wrong.delete(order[at].id);
  return {
    ...state,
    order: next,
    locked,
    wrong,
    hints: state.hints + 1,
    lives: state.lives - hintCost(state.difficulty),
  };
}

/**
 * Whether the item at `position` belongs there.
 *
 * Compared on the value, not the item, so players level on a value are right
 * in either order — the V1 tie rule.
 */
export function rightAt(puzzle: Puzzle, order: readonly Item[], position: number): boolean {
  return order[position].value === puzzle.items[position].value;
}

/** A shuffle with at most one item already in place, so the start gives nothing away. */
export function createGame(puzzle: Puzzle, difficulty: Difficulty, seed: string = String(Date.now())): GameState {
  const rng = makeRng(`${seed}:order`);
  let order = shuffle(rng, puzzle.items);
  for (let tries = 0; tries < 50; tries++) {
    const inPlace = order.filter((_, position) => rightAt(puzzle, order, position)).length;
    if (inPlace <= 1) break;
    order = shuffle(rng, puzzle.items);
  }
  return {
    puzzle,
    difficulty,
    order,
    locked: new Set(),
    wrong: new Set(),
    checks: 0,
    lives: LEVELS[difficulty].lives,
    status: 'playing',
    gaveUp: false,
    hints: 0,
  };
}

/** Swaps two positions. A locked item stays where it is, and so does a finished game. */
export function swap(state: GameState, a: number, b: number): GameState {
  if (state.status !== 'playing' || a === b) return state;
  const [first, second] = [state.order[a], state.order[b]];
  if (!first || !second || state.locked.has(first.id) || state.locked.has(second.id)) return state;
  const order = [...state.order];
  [order[a], order[b]] = [second, first];
  // A red mark was about the old position; after a move it says nothing.
  const wrong = new Set(state.wrong);
  wrong.delete(first.id);
  wrong.delete(second.id);
  return { ...state, order, wrong };
}

/**
 * Checks the whole pyramid.
 *
 * Everything in place locks; the rest is marked. All ten right wins. Anything
 * less costs a life where the level has them, and the last one ends the game.
 */
export function check(state: GameState): GameState {
  if (state.status !== 'playing') return state;
  const locked = new Set(state.locked);
  const wrong = new Set<string>();
  state.order.forEach((item, position) => {
    if (rightAt(state.puzzle, state.order, position)) locked.add(item.id);
    else wrong.add(item.id);
  });
  const checks = state.checks + 1;
  if (wrong.size === 0) return { ...state, locked, wrong, checks, status: 'won' };
  const lives = state.lives - 1;
  return { ...state, locked, wrong, checks, lives, status: lives <= 0 ? 'lost' : 'playing' };
}

export function giveUp(state: GameState): GameState {
  return state.status === 'playing' ? { ...state, status: 'lost', gaveUp: true } : state;
}

/** How many are in the right place right now. */
export function inPlace(state: GameState): number {
  return state.order.filter((_, position) => rightAt(state.puzzle, state.order, position)).length;
}

/** The round for the analytics: the pyramid, each item and whether it ended in its place. */
export function record(state: GameState): { outcome: Outcome; r: GamePayloads['pyramid'] } {
  return {
    outcome: state.status === 'won' ? 'won' : state.gaveUp ? 'gave-up' : 'lost',
    r: {
      puzzle: { id: state.puzzle.id, name: state.puzzle.title },
      items: state.order.map((item, position) => ({
        id: item.id,
        name: item.name,
        placed: rightAt(state.puzzle, state.order, position),
      })),
      checks: state.checks,
      hints: state.hints,
    },
  };
}
