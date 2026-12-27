import { GAME_IDS, type GameId, type Outcome, type RoundRecord, type Setup, type Stored } from '../types';

/** What the dashboard is made of, its filter, and the counting every part of it uses — see `../aggregate.ts`. */

// ------------------------------------------------------------------ shapes --

export interface Count {
  label: string;
  count: number;
}

/**
 * Where a round's players came from — the first question about how the site
 * is played.
 *
 *   random   the shared picker on Random, the default
 *   chosen   the shared picker on Choose: a region and a difficulty
 *   event    an event field was in force (the site-wide event mode)
 *   own      a game with no shared picker — Higher or Lower, Tic Tac Toe,
 *            Tenaball, List — on the whole roster, set up by its own level
 *            or category
 *   daily    the day's puzzle, the same for everyone (`setup.daily` is the day)
 */
export type Source = 'daily' | 'random' | 'chosen' | 'event' | 'own';
export const SOURCES: Source[] = ['daily', 'random', 'chosen', 'event', 'own'];

export function sourceOf(setup: Setup | undefined): Source {
  if (setup?.daily) return 'daily';
  if (setup?.event) return 'event';
  if (setup?.pick === 'random') return 'random';
  if (setup?.pick === 'custom') return 'chosen';
  return 'own';
}

/** The region a Chosen round narrowed to — `all` for Choose with no region — or null. */
function regionOf(setup: Setup | undefined): string | null {
  return sourceOf(setup) === 'chosen' ? (setup?.region ?? 'all') : null;
}

/** The fame band a Chosen round narrowed to, or null. Random always reads `any`, which says nothing. */
function difficultyOf(setup: Setup | undefined): string | null {
  return sourceOf(setup) === 'chosen' ? (setup?.difficulty ?? null) : null;
}

/**
 * How a set of rounds was set up, one tally per question.
 *
 * Every tally is over the rounds the question applies to: `regions` and
 * `difficulty` over Chosen rounds only, `events` over event rounds, `level`
 * over rounds that had one. Labels are the raw values (`europe`, `easy`,
 * `globals-2026`); the page names them.
 */
export interface Mix {
  rounds: number;
  /** In `SOURCES` order, zeros kept, so the four always line up. */
  source: Count[];
  events: Count[];
  regions: Count[];
  difficulty: Count[];
  /** A game's own Easy / Medium / Hard, and the level Fortnitedle played a round at. */
  level: Count[];
  /** A game's own mode: Order / Random, Exact / Direction… */
  mode: Count[];
  /** Higher or Lower's category. */
  category: Count[];
}

export interface GameOverview {
  game: GameId;
  rounds: number;
  outcomes: Record<Outcome, number>;
  mix: Mix;
}

// ----------------------------------------------------------------- filters --

/**
 * What the dashboard can be narrowed to. Every field is optional and they
 * combine: "Fortnitedle, Chosen, Europe, lost" is one filter.
 */
export interface Filter {
  game?: GameId;
  source?: Source;
  event?: string;
  /** A Chosen round's region, or `all` for Choose with every region. */
  region?: string;
  /** A Chosen round's difficulty. */
  difficulty?: string;
  level?: string;
  outcome?: Outcome;
}

export const FILTER_KEYS = ['game', 'source', 'event', 'region', 'difficulty', 'level', 'outcome'] as const;

/** A filter from a query string, dropping anything that is not a value the field can take. */
export function parseFilter(params: URLSearchParams): Filter {
  const filter: Filter = {};
  const text = (key: string) => {
    const value = params.get(key);
    return value && value.length <= 80 ? value : undefined;
  };
  const game = text('game');
  if (game && (GAME_IDS as readonly string[]).includes(game)) filter.game = game as GameId;
  const source = text('source');
  if (source && (SOURCES as string[]).includes(source)) filter.source = source as Source;
  const outcome = text('outcome');
  if (outcome && (OUTCOMES as string[]).includes(outcome)) filter.outcome = outcome as Outcome;
  for (const key of ['event', 'region', 'difficulty', 'level'] as const) {
    const value = text(key);
    if (value) filter[key] = value;
  }
  return filter;
}

export function matches(body: RoundRecord, filter: Filter): boolean {
  const setup = body.setup;
  if (filter.game && body.game !== filter.game) return false;
  if (filter.source && sourceOf(setup) !== filter.source) return false;
  if (filter.event && setup?.event !== filter.event) return false;
  if (filter.region && regionOf(setup) !== filter.region) return false;
  if (filter.difficulty && difficultyOf(setup) !== filter.difficulty) return false;
  if (filter.level && setup?.level !== filter.level) return false;
  if (filter.outcome && body.outcome !== filter.outcome) return false;
  return true;
}

/** Fortnitedle and Guess the Player: how each secret player went. */
export interface SecretRow {
  id: string;
  name: string;
  plays: number;
  solved: number;
  /** Over solved rounds only. */
  avgGuesses: number | null;
}

/** Fortnitedle: the rounds of one kind. */
export interface WordleMode {
  /** `anything` and `names-only` under Choose; `random`, `daily`, `event` and `challenge` for the rest. */
  mode: string;
  plays: number;
  solved: number;
  gaveUp: number;
  /** Over solved rounds only. */
  avgGuesses: number | null;
}

/** Career Path and Who Are Ya: the same, plus which clue did it. */
export interface ClueRow extends SecretRow {
  /** Over solved rounds: how many clues were showing. */
  avgClues: number | null;
  /**
   * Per clue: how many rounds were solved right after it, and how many
   * reached it at all. "2024 Globals 30/32" is solved 30 of 32 reached.
   */
  clues: { name: string; solved: number; skipped: number; wrong: number; reached: number }[];
  /** Wrong guesses made on this secret, most common first — who they get mistaken for. */
  mistakenFor: Count[];
}

/** Tenaball and List: one row per board or list. */
export interface BoardRow {
  id: string;
  name: string;
  plays: number;
  /** Mean share of the answers found, 0–1 — the difficulty. */
  avgShare: number;
  /** Rounds where everything was found: 10/10, or a cleared list. */
  perfect: number;
  gaveUp: number;
  /** Per answer: rounds it was found in, of rounds it was on the board. */
  answers: { name: string; found: number; seen: number }[];
  /** Tenaball only: wrong answers typed, most common first. */
  wrong: Count[];
}

export interface RuleRow {
  id: string;
  name: string;
  plays: number;
  won: number;
}

/** Griefer: a player misread under one rule. */
export interface Misread {
  rule: string;
  player: string;
  /** Whether they actually fit the rule. */
  fits: boolean;
  shown: number;
  /** Picked when they did not fit, or left when they did. */
  wrong: number;
}

/** Tic Tac Toe: one pair of rules. */
export interface CellRow {
  name: string;
  plays: number;
  filled: number;
  answers: Count[];
}

export interface GroupRow {
  name: string;
  plays: number;
  solved: number;
}

export interface PairRow {
  category: string;
  shown: string;
  hidden: string;
  seen: number;
  correct: number;
}

export interface RunRow {
  category: string;
  level: string;
  runs: number;
  avgScore: number;
  best: number;
}

/** How often one thing came up and how often people got it: a team in its place, a duo found. */
export interface HitRow {
  id: string;
  name: string;
  seen: number;
  hit: number;
}

/** Standings: one tournament's top ten put back in order. */
export interface StandingsRow {
  id: string;
  name: string;
  plays: number;
  /** Every team in its place. */
  solved: number;
  gaveUp: number;
  /** Out of 100. */
  avgScore: number;
  avgChecks: number;
  avgHints: number;
  /** Per team at this event: rounds it ended in its place, of rounds played. Worst first. */
  teams: HitRow[];
}

/** Cash Out: one category at one level. */
export interface CashOutRun {
  category: string;
  level: string;
  plays: number;
  avgScore: number;
  best: number;
  /** Rounds where the hint was taken at least once. */
  hinted: number;
}

/** Cash Out: one thing priced — a player's career total, or "player · year". */
export interface PricedRow {
  id: string;
  name: string;
  seen: number;
  /** Out of 100 a round. */
  avgPoints: number;
  medianGuess: number;
  /** The real number, as the latest round showed it. */
  actual: number;
  /** Median of guess ÷ actual: 2 is "twice too high", 0.5 "twice too low". */
  ratio: number;
}

/** Link Up: rounds at one level and one par (links in the shortest chain). */
export interface LinkUpLevel {
  level: string;
  par: number;
  plays: number;
  won: number;
  gaveUp: number;
  /** Over won rounds: links used beyond par. */
  avgOver: number | null;
  avgHints: number;
  avgWrong: number;
}

/** Duo Match: one event's board. */
export interface DuoEventRow {
  id: string;
  name: string;
  /** Duos, Trios, Squads — from the record's mode, or the team size. */
  mode: string;
  plays: number;
  won: number;
  avgMistakes: number;
  avgHints: number;
  teams: HitRow[];
}

/** Trivia: one question template, or one question. */
export interface AskedRow {
  kind: string;
  text: string;
  asked: number;
  right: number;
}

/** One slice's way from arriving to a finished round. */
export interface FunnelTotals {
  /** Page loads — someone arriving, from a link, a bookmark or a reload. */
  visits: number;
  /** Game pages opened; the home page is not counted. */
  opens: number;
  /** Game-page opens that led to at least one round. */
  engaged: number;
  /** Rounds started: a deal in unlimited play, the first move on a daily. */
  starts: number;
  /** Rounds finished — the recorded rounds. */
  finished: number;
  /**
   * Of those, the ones finished once starts were being counted — what the
   * finish rate sets against `starts`. Rounds were recorded from the launch
   * at the end of September, starts only from 4 Oct 2026, so a range reaching
   * back before that had more rounds finished than started.
   */
  tracked: number;
  /** Of those, won or cleared. */
  won: number;
}

/**
 * Opens, starts and finishes. Counts of page loads and opens, never of
 * people: one person opening Tenaball three times is three opens.
 *
 * Only the range, the game and daily-or-not apply here. The other filters are
 * about how a finished round was set up, which an open or a start does not
 * know, so they are left out rather than half-applied.
 */
export interface Traffic {
  totals: FunnelTotals;
  /** The period of the same length just before, for the deltas; null for all time. */
  previous: FunnelTotals | null;
  /** Per day, oldest first, on the same days as `Dashboard.series`. */
  days: ({ day: string } & FunnelTotals)[];
  /** Per game, busiest first, with its daily and unlimited halves. */
  games: { game: GameId; all: FunnelTotals; daily: FunnelTotals; unlimited: FunnelTotals }[];
  /** Where page loads land: `home` or a game's id. */
  landing: Count[];
  /** Page opens by weekday (0 = Monday) and hour, Berlin time: `hours[weekday][hour]`. */
  hours: number[][];
  /** The first UTC hour with a count, "YYYY-MM-DDTHH" — when `tracked` starts; empty with none. */
  countingSince: string;
}

export interface Dashboard {
  generated: string;
  /** The range the numbers cover, in days; 0 for all time. */
  range: number;
  filter: Filter;
  traffic: Traffic;
  /** Rounds in range that pass the filter. */
  rounds: number;
  outcomes: Record<Outcome, number>;
  /**
   * Rounds per day, oldest first: the last 30 days, or every day since the
   * first round for all time (at most 180). The filter applies; the range
   * does not, so a "Today" view still shows the month it sits in.
   */
  series: { day: string; rounds: number }[];
  mix: Mix;
  /** Values the filter can take, read off the stored rounds rather than listed. */
  options: { events: string[]; regions: string[]; difficulty: string[]; level: string[] };
  games: GameOverview[];
  wordle: SecretRow[];
  wordleModes: WordleMode[];
  guessThePlayer: SecretRow[];
  careerPath: ClueRow[];
  whoAreYa: ClueRow[];
  tenaball: BoardRow[];
  list: BoardRow[];
  /** Per category: how often each item ended in its place. */
  pyramid: BoardRow[];
  /** One row: every square that has come up, and how often it was marked. */
  bingo: BoardRow[];
  curveball: ClueRow[];
  /** The secret is an organisation, so these rows are orgs, not players. */
  orgChart: ClueRow[];
  contextinho: SecretRow[];
  /** Per deal: how often each event ended in its place. */
  rewind: BoardRow[];
  irl: ClueRow[];
  transferWindow: ClueRow[];
  /** The secret is a tournament, so these rows are events, not players. */
  whichLobby: ClueRow[];
  griefer: { rules: RuleRow[]; misreads: Misread[] };
  ticTacToe: CellRow[];
  connections: { groups: GroupRow[]; misgrouped: Count[] };
  higherLower: { runs: RunRow[]; pairs: PairRow[]; players: SecretRow[] };
  /**
   * Standings' tournaments, every team across them, and Head to Head (whose
   * `puzzle.id` starts "h2h:") apart: its runs by level and its hardest pairs.
   */
  standings: {
    events: StandingsRow[];
    teams: HitRow[];
    h2h: { level: string; plays: number; avgScore: number; best: number }[];
    pairs: HitRow[];
  };
  /** Cash Out's runs by category and level, and every thing priced — who fools people. */
  cashOut: { runs: CashOutRun[]; items: PricedRow[] };
  /**
   * Link Up by level and par, each pair of ends, the middle players chains
   * went through, and the names typed that were not a teammate.
   */
  linkUp: {
    levels: LinkUpLevel[];
    puzzles: { id: string; name: string; par: number; plays: number; won: number }[];
    middles: Count[];
    wrong: Count[];
  };
  /** Duo Match by team size, by event, and every team across events. */
  duoMatch: {
    modes: { mode: string; plays: number; won: number; avgMistakes: number }[];
    events: DuoEventRow[];
    teams: HitRow[];
  };
  /** Trivia by template (hardest first), by theme, and its hardest questions (asked three times or more). */
  trivia: {
    kinds: AskedRow[];
    themes: { id: string; name: string; plays: number; avgScore: number; asked: number; right: number }[];
    hardest: AskedRow[];
  };
}

// ----------------------------------------------------------------- helpers --

export const OUTCOMES: Outcome[] = ['won', 'lost', 'gave-up', 'cleared'];

export function tally(counts: Map<string, number>, key: string, by = 1): void {
  counts.set(key, (counts.get(key) ?? 0) + by);
}

export function top(counts: Map<string, number>, limit = 10): Count[] {
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
}

export function outcomesOf(rounds: Stored<RoundRecord>[]): Record<Outcome, number> {
  const out = Object.fromEntries(OUTCOMES.map((o) => [o, 0])) as Record<Outcome, number>;
  for (const { body } of rounds) if (OUTCOMES.includes(body.outcome)) out[body.outcome]++;
  return out;
}

export function mix(rounds: Stored<RoundRecord>[]): Mix {
  const source = new Map<string, number>(SOURCES.map((s) => [s, 0]));
  const tallies = {
    events: new Map<string, number>(),
    regions: new Map<string, number>(),
    difficulty: new Map<string, number>(),
    level: new Map<string, number>(),
    mode: new Map<string, number>(),
    category: new Map<string, number>(),
  };
  for (const { body } of rounds) {
    const setup = body.setup;
    tally(source, sourceOf(setup));
    if (setup?.event) tally(tallies.events, setup.event);
    const region = regionOf(setup);
    if (region) tally(tallies.regions, region);
    const difficulty = difficultyOf(setup);
    if (difficulty) tally(tallies.difficulty, difficulty);
    if (setup?.level) tally(tallies.level, setup.level);
    if (setup?.mode) tally(tallies.mode, setup.mode);
    if (setup?.category) tally(tallies.category, setup.category);
  }
  return {
    rounds: rounds.length,
    source: SOURCES.map((s) => ({ label: s, count: source.get(s) ?? 0 })),
    events: top(tallies.events, 50),
    regions: top(tallies.regions, 50),
    difficulty: top(tallies.difficulty, 10),
    level: top(tallies.level, 10),
    mode: top(tallies.mode, 20),
    category: top(tallies.category, 20),
  };
}

export function mean(total: number, n: number): number | null {
  return n > 0 ? Math.round((total / n) * 100) / 100 : null;
}

export function of<G extends GameId>(rounds: Stored<RoundRecord>[], game: G): Stored<RoundRecord<G>>[] {
  return rounds.filter((round) => round.body?.game === game) as Stored<RoundRecord<G>>[];
}

/** Runs `fn` per round and drops the rounds it throws on. */
export function each<T>(rounds: T[], fn: (round: T) => void): void {
  for (const round of rounds) {
    try {
      fn(round);
    } catch {
      /* malformed record — skipped, see the header comment */
    }
  }
}
