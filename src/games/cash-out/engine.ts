import type { GamePayloads, Outcome, Ref } from '@/analytics/types';
import type { MajorResult, Majors } from '@/data/liquipedia/majors';
import type { FameTier, Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { ordinal, plural } from '@/lib/format';
import { makeRng, pick, type Rng } from '@/lib/rng';

/**
 * Pure logic for Cash Out: "The Price Is Right" for competitive Fortnite.
 *
 * Five pros, one number each — their prize money, over a career or in one
 * year — and a guess on a log scale. Scored on how many times off the guess
 * is rather than how many dollars, so being $50K out on Bugha's career and
 * $5K out on a $10K player count the same.
 *
 * Asked for on 19 Dec 2026 (the user: "Price is right I like as well, but
 * better name").
 */

export const ROUNDS = 5;

/** The slider's ends. The richest career on record is under $4M, so $10M is room to overshoot. */
export const MIN_GUESS = 100;
export const MAX_GUESS = 10_000_000;

/** Nothing smaller is asked about: a $125 career is a typo-sized number, not a question. */
export const MIN_AMOUNT = 1_000;

/**
 * Within this share of the real number scores the full 100. 10% until
 * 20 Dec 2026; narrowed once guesses went to three figures, so the third one
 * earns something (the user: "I like 5% for cash out scoring").
 */
export const EXACT_BAND = 0.05;
/** This many times too high or too low, or worse, scores 0. */
export const ZERO_AT = 5;
/** A round with the hint taken scores this share of what it would have. */
export const HINT_SHARE = 0.8;

export type Level = 'easy' | 'medium' | 'hard';
export type Category = 'mix' | 'career' | 'year';
/** What one round asks: a career total, or one calendar year. */
export type Kind = Exclude<Category, 'mix'>;

export const LEVELS: readonly Level[] = ['easy', 'medium', 'hard'];
export const CATEGORIES: readonly Category[] = ['mix', 'career', 'year'];

export const CATEGORY_LABEL: Record<Category, string> = {
  mix: 'Mix',
  career: 'Career earnings',
  year: 'Earnings in one year',
};

export const LEVEL_LABEL: Record<Level, string> = { easy: '🟢 Easy', medium: '🟡 Medium', hard: '🔴 Hard' };

/** Who each level asks about, by the roster's fame band. Hard is everyone. */
const BANDS: Record<Level, FameTier[]> = {
  easy: ['easy'],
  medium: ['easy', 'medium'],
  hard: ['easy', 'medium', 'hard'],
};

// ------------------------------------------------------------------ pools --

const fits = (amount: number) => amount >= MIN_AMOUNT && amount <= MAX_GUESS;

/** The years a player can be asked about: $1,000 or more won in it. */
export function yearsOf(player: RosterPlayer): number[] {
  return Object.entries(player.earningsByYear)
    .filter(([, amount]) => fits(amount))
    .map(([year]) => Number(year))
    .sort((a, b) => a - b);
}

const poolCache = new WeakMap<Roster, Map<string, RosterPlayer[]>>();

/**
 * Who a level can ask about in one kind of round. Kept per roster: Hard is
 * the whole roster, and every new game would otherwise sift it again.
 */
export function poolFor(roster: Roster, level: Level, kind: Kind): RosterPlayer[] {
  let byKey = poolCache.get(roster);
  if (!byKey) poolCache.set(roster, (byKey = new Map()));
  const key = `${level}:${kind}`;
  let pool = byKey.get(key);
  if (!pool) {
    const players = BANDS[level].flatMap((band) => roster.exactly(band));
    pool =
      kind === 'career'
        ? players.filter((player) => player.earningsKnown && fits(player.earnings))
        : players.filter((player) => yearsOf(player).length > 0);
    byKey.set(key, pool);
  }
  return pool;
}

// ------------------------------------------------------------------ hints --

/**
 * Regional FNCS finals, told apart from the LANs that carry the name — the
 * Globals, the Summit, the 2022 Invitational — so a year's count matches what
 * the roster's `fncsWins` counts. Read off the event name because the majors
 * file has no kind column; the count is capped at `fncsWins` all the same.
 */
const isRegionalFncs = (name: string) => /FNCS/i.test(name) && !/Global|Summit|Invitational 20\d\d/i.test(name);

let played: { majors: Majors; today: string; names: Set<string> } | null = null;

/**
 * Majors that have happened: dated on or before today and with a winner. The
 * file already lists FNRC 2027 qualifiers dated next year, and a "best finish"
 * at an event that has not been played would be nonsense.
 */
function playedEvents(majors: Majors, today: string): Set<string> {
  if (played?.majors !== majors || played.today !== today) {
    const names = new Set(
      majors.tournaments
        .filter((event) => event.date <= today && majors.fieldOf(event.name).some((place) => place.placement === 1))
        .map((event) => event.name),
    );
    played = { majors, today, names };
  }
  return played.names;
}

/**
 * "3rd at FNCS 2024 - Major 2: Europe", or for a finish reached more than
 * once, how often and the biggest of them — the one a fan is likeliest to know.
 */
function bestFinish(results: readonly MajorResult[]): string {
  const best = Math.min(...results.map((result) => result.placement));
  const at = results
    .filter((result) => result.placement === best)
    .sort(
      (a, b) =>
        (b.tournament.prizePool ?? 0) - (a.tournament.prizePool ?? 0) ||
        (a.tournament.date < b.tournament.date ? 1 : -1),
    );
  return at.length === 1
    ? `${ordinal(best)} at ${at[0].tournament.shortName}`
    : `${ordinal(best)}, ${at.length} times — the biggest at ${at[0].tournament.shortName}`;
}

export interface Fact {
  kind: 'fncs' | 'major' | 'year';
  text: string;
}

/**
 * Everything a hint can say about one round: FNCS titles, the best major
 * finish and the best year — about that year, on a year round. None of them
 * is a dollar figure, so a hint narrows the guess without handing it over.
 * FNCS titles only when there are some: "no titles" is true of nearly
 * everyone and tells nobody anything. With no majors file there is no major fact.
 */
export function factsFor(player: RosterPlayer, year: number | null, majors: Majors | null, today: string): Fact[] {
  const facts: Fact[] = [];
  const years = Object.entries(player.earningsByYear)
    .map(([y, amount]) => ({ year: Number(y), amount }))
    .sort((a, b) => b.amount - a.amount || a.year - b.year);
  const results = majors
    ? majors.resultsFor(player.id).filter((result) => playedEvents(majors, today).has(result.tournament.name))
    : null;

  if (player.fncsWins > 0) {
    if (year === null) {
      facts.push({ kind: 'fncs', text: `FNCS titles: ${player.fncsWins}` });
    } else if (results) {
      const won = Math.min(
        player.fncsWins,
        results.filter(
          (result) =>
            result.placement === 1 && result.tournament.year === year && isRegionalFncs(result.tournament.name),
        ).length,
      );
      facts.push({
        kind: 'fncs',
        text: won
          ? `Won ${plural(won, 'FNCS title')} in ${year} (${player.fncsWins} in all)`
          : `No FNCS title in ${year} (${player.fncsWins} in all)`,
      });
    }
  }

  if (results) {
    if (results.length === 0) {
      facts.push({ kind: 'major', text: 'Has never played a major' });
    } else if (year === null) {
      facts.push({ kind: 'major', text: `Best major finish: ${bestFinish(results)}` });
    } else {
      const inYear = results.filter((result) => result.tournament.year === year);
      facts.push({
        kind: 'major',
        text: inYear.length
          ? `Best major finish in ${year}: ${bestFinish(inYear)}`
          : `Played no majors in ${year} (${results.length} in other years)`,
      });
    }
  }

  const best = years[0];
  if (best) {
    const count = plural(years.length, 'year');
    if (year === null) {
      facts.push({
        kind: 'year',
        text: years.length === 1 ? `All of it was won in ${best.year}` : `Best year: ${best.year}, of ${count} with prize money`,
      });
    } else {
      facts.push({
        kind: 'year',
        text:
          years.length === 1
            ? `${year} is the only year they won prize money`
            : best.year === year
              ? `${year} was their best year, of ${count} with prize money`
              : `Their best year was ${best.year}, not ${year}`,
      });
    }
  }
  return facts;
}

// ---------------------------------------------------------------- puzzles --

export interface Round {
  player: RosterPlayer;
  kind: Kind;
  /** The year asked about, on a year round. */
  year: number | null;
  /** The real number. */
  actual: number;
  /** What the hint reveals, drawn from `factsFor` when the puzzle is dealt. */
  hint: Fact;
}

export interface Puzzle {
  /** Everything random comes from this, so a challenge link deals the same five. */
  seed: string;
  level: Level;
  category: Category;
  rounds: Round[];
}

/** Today as "YYYY-MM-DD", the bound on which majors count as played. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/** A short random seed for a new game — it goes in the challenge link. */
export function newSeed(): string {
  return Math.random().toString(36).slice(2, 8);
}

/**
 * Five rounds from one seed.
 *
 * In Mix each round tosses a coin for its kind. A player, drawn evenly from the
 * level's pool, is never asked about twice in a game, even once for a career
 * and once for a year. On a year round the year is drawn evenly from the ones
 * they won $1,000 or more in. The hint comes from its own stream of the seed,
 * so a missing majors file changes the hints and never the five players.
 */
export function generatePuzzle(
  roster: Roster,
  majors: Majors | null,
  level: Level,
  category: Category,
  seed: string,
  today: string = todayIso(),
): Puzzle | null {
  const rng = makeRng(seed);
  const pools: Record<Kind, RosterPlayer[]> = {
    career: category === 'year' ? [] : poolFor(roster, level, 'career'),
    year: category === 'career' ? [] : poolFor(roster, level, 'year'),
  };
  const used = new Set<string>();
  const rounds: Round[] = [];
  for (let index = 0; index < ROUNDS; index++) {
    const kind: Kind = category === 'mix' ? (rng() < 0.5 ? 'career' : 'year') : category;
    const fresh = pools[kind].filter((player) => !used.has(player.id));
    if (fresh.length === 0) return null;
    const player = pick(rng, fresh);
    used.add(player.id);
    const year = kind === 'year' ? pick(rng, yearsOf(player)) : null;
    const actual = year === null ? player.earnings : player.earningsByYear[year];
    const facts = factsFor(player, year, majors, today);
    const hintRng: Rng = makeRng(`${seed}:hint:${index}`);
    const hint = facts.length ? pick(hintRng, facts) : { kind: 'year' as const, text: 'Nothing more on record' };
    rounds.push({ player, kind, year, actual, hint });
  }
  return { seed, level, category, rounds };
}

// ---------------------------------------------------------------- scoring --

/**
 * A guess's score before any hint, 0–100: the lot within 5%, then falling
 * evenly with how many times off it is — on a log scale, so twice too high and
 * half too low cost the same — down to nothing at five times off.
 */
export function rawScore(guess: number, actual: number): number {
  if (!(guess > 0) || !(actual > 0)) return 0;
  if (Math.abs(guess - actual) <= EXACT_BAND * actual) return 100;
  return Math.round(100 * Math.max(0, 1 - Math.abs(Math.log(guess / actual)) / Math.log(ZERO_AT)));
}

/** What a round scores: the raw score, cut to 80% when the hint was taken. */
export function points(guess: number, actual: number, hinted: boolean): number {
  const raw = rawScore(guess, actual);
  return hinted ? Math.round(raw * HINT_SHARE) : raw;
}

/** The one-word verdict over a reveal, from the raw score. */
export function reaction(raw: number): string {
  if (raw >= 100) return 'Bang on';
  if (raw >= 75) return 'Close';
  if (raw >= 40) return 'In the ballpark';
  return 'Way off';
}

const times = (ratio: number) => `${ratio < 10 ? ratio.toFixed(1).replace(/\.0$/, '') : Math.round(ratio)}×`;

/**
 * "18% too high", "3.2× too low", "within 1%". Inside the full-points band it
 * still says how far, so a three-figure guess shows what its third figure
 * bought: "2% too low" rather than one "within 5%" for everything close.
 */
export function howFar(guess: number, actual: number): string {
  if (guess === actual) return 'to the dollar';
  const ratio = guess / actual;
  if (Math.abs(ratio - 1) < 0.01) return 'within 1%';
  if (ratio > 1) return ratio < 2 ? `${Math.round((ratio - 1) * 100)}% too high` : `${times(ratio)} too high`;
  const under = actual / guess;
  return under < 2 ? `${Math.round((1 - ratio) * 100)}% too low` : `${times(under)} too low`;
}

/** One square per round for the share text. */
export function square(score: number): string {
  if (score >= 90) return '🟩';
  if (score >= 60) return '🟨';
  if (score >= 30) return '🟧';
  return '🟥';
}

// ------------------------------------------------------------------ input --

/** A guess held to the slider's range, in whole dollars. */
export function clampGuess(value: number): number {
  if (!Number.isFinite(value)) return MIN_GUESS;
  return Math.min(MAX_GUESS, Math.max(MIN_GUESS, Math.round(value)));
}

/**
 * How many significant figures a guess keeps: $1,250,000, $205,000, $12,300,
 * $1,850. Two used to be the limit, and "$1.25M" could not be said at all —
 * only $1.2M or $1.3M (the owner, 20 Dec 2026: "why not have like 1 mil 250").
 */
export const FIGURES = 3;
/** The slider's own, coarser: it is for the size, and − and + do the rest. */
export const SLIDER_FIGURES = 2;

/** The size of the last figure kept: at three figures, 10 for $12,300 and 10,000 for $1.25M. */
export function unitOf(value: number, figures: number = FIGURES): number {
  return 10 ** Math.max(0, String(Math.round(value)).length - figures);
}

/**
 * Rounded to `figures` significant figures and held to the range. Counted on
 * the digits, not with `log10`, which lands a hair under a power of ten often
 * enough to matter.
 */
export function snap(value: number, figures: number = FIGURES): number {
  const clamped = clampGuess(value);
  const unit = unitOf(clamped, figures);
  return clampGuess(Math.round(clamped / unit) * unit);
}

/** The slider's positions, evenly spread over the five decades from $100 to $10M. */
export const SLIDER_STEPS = 1000;
const DECADES = Math.log10(MAX_GUESS / MIN_GUESS);

/** Where a value sits on the log scale, 0 at $100 and 1 at $10M. */
export function scaleOf(value: number): number {
  return Math.log10(clampGuess(value) / MIN_GUESS) / DECADES;
}

export function toSlider(value: number): number {
  return Math.round(SLIDER_STEPS * scaleOf(value));
}

/**
 * A slider position as a guess, at two figures. A finger has a few hundred
 * pixels for five decades, so no slider can land on $1,250,000; it reads
 * $1.2M or $1.3M, and the − and + buttons take it the rest of the way.
 */
export function fromSlider(position: number): number {
  return snap(MIN_GUESS * 10 ** ((DECADES * position) / SLIDER_STEPS), SLIDER_FIGURES);
}

/**
 * The guess after the thumb moves from `from` to `to` (a drag, or an arrow
 * key). Usually just `fromSlider(to)`; but a three-figure guess sits between
 * two-figure ones, and from $1.34M the next step right reads $1.3M. A guess
 * never moves against the thumb, so it waits until the thumb passes it.
 */
export function slideTo(guess: number, from: number, to: number): number {
  const value = fromSlider(to);
  const against = (to > from && value < guess) || (to < from && value > guess);
  return against ? guess : value;
}

/** Where every round's slider starts: the middle of the scale, about $32,000. */
export const START_GUESS = fromSlider(SLIDER_STEPS / 2);

/**
 * The next three-figure value up or down — the − and + buttons: $1.2M to
 * $1.21M, $12,300 to $12,400. From $100,000 down is $99,900, not $99,000,
 * which is why the unit going down is the one below the value.
 */
export function nudge(value: number, direction: 1 | -1): number {
  const current = clampGuess(value);
  const snapped = snap(current);
  if (direction === 1) return snapped > current ? snapped : snap(snapped + unitOf(snapped));
  return snapped < current ? snapped : snap(snapped - unitOf(snapped - 1));
}

/** What one press of − or + moves from `value`, for its label: "$10K" at $1.25M. */
export function nudgeSize(value: number, direction: 1 | -1): number {
  return Math.abs(nudge(value, direction) - clampGuess(value));
}

/**
 * A typed guess as it will be locked in: the amount as typed, held to the
 * range and to three figures, so "1,234,567" is $1,230,000 and "1.25m" stays
 * $1,250,000. Null for anything that is not an amount.
 */
export function typedGuess(text: string): number | null {
  const parsed = parseMoney(text);
  return parsed === null ? null : snap(parsed);
}

/**
 * Compact, to the figures a guess has: $1.25M, $205K, $12.3K, $1.85K, $950.
 * `moneyShort` rounds thousands to whole ones, which would show a $12,300
 * guess as $12K beside a real $12,000 and hide what was different.
 */
export function moneyFigures(value: number): string {
  const rounded = snap(value);
  const scaled = (divisor: number, unit: string) => {
    const digits = rounded / divisor;
    const fixed = digits.toFixed(digits >= 100 ? 0 : digits >= 10 ? 1 : 2);
    return `$${fixed.includes('.') ? fixed.replace(/\.?0+$/, '') : fixed}${unit}`;
  };
  if (rounded >= 1_000_000) return scaled(1_000_000, 'M');
  if (rounded >= 1_000) return scaled(1_000, 'K');
  return `$${rounded}`;
}

const UNITS = new Map<string, number>([
  ['', 1],
  ['k', 1e3],
  ['thousand', 1e3],
  ['m', 1e6],
  ['mn', 1e6],
  ['mil', 1e6],
  ['mill', 1e6],
  ['million', 1e6],
]);

/**
 * A typed guess: "250k", "1.2m", "$40,000", "2 million". Null for anything
 * that is not an amount. A comma before one or two digits and a unit is read
 * as a decimal point ("1,2m"), as half of Europe writes it; anywhere else it
 * separates thousands.
 */
export function parseMoney(text: string): number | null {
  const squeezed = text
    .toLowerCase()
    .replace(/usd|\$|\s/g, '')
    .replace(/^(\d+),(\d{1,2})(?=[a-z])/, '$1.$2');
  const match = /^(\d[\d,]*(?:\.\d*)?|\.\d+)([a-z]*)$/.exec(squeezed);
  if (!match) return null;
  const unit = UNITS.get(match[2]);
  if (unit === undefined) return null;
  const value = Number(match[1].replace(/,/g, '')) * unit;
  return Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

// ------------------------------------------------------------------- play --

export interface Answer {
  guess: number;
  /** Before the hint's cut. */
  raw: number;
  points: number;
  hinted: boolean;
}

export interface GameState {
  puzzle: Puzzle;
  /** One per round locked in, in order. */
  answers: Answer[];
  /** The hint is showing on the round in play. */
  hinted: boolean;
  /** The last answer's reveal is on screen, waiting for Next. */
  reveal: boolean;
}

export function createGame(puzzle: Puzzle): GameState {
  return { puzzle, answers: [], hinted: false, reveal: false };
}

/** All five locked in — the round is over for the record, even with the last reveal still up. */
export function isFinished(state: GameState): boolean {
  return state.answers.length === state.puzzle.rounds.length;
}

/** The end screen: finished and past the last reveal. */
export function isOver(state: GameState): boolean {
  return isFinished(state) && !state.reveal;
}

/** The round on screen: the one being guessed, or the one just revealed. */
export function currentIndex(state: GameState): number {
  return state.reveal ? state.answers.length - 1 : state.answers.length;
}

export function takeHint(state: GameState): GameState {
  if (state.reveal || isFinished(state) || state.hinted) return state;
  return { ...state, hinted: true };
}

export function lockIn(state: GameState, guess: number): GameState {
  if (state.reveal || isFinished(state)) return state;
  const round = state.puzzle.rounds[state.answers.length];
  // Held to the range and to three figures, whatever the screen passed in.
  const clamped = snap(guess);
  const answer: Answer = {
    guess: clamped,
    raw: rawScore(clamped, round.actual),
    points: points(clamped, round.actual, state.hinted),
    hinted: state.hinted,
  };
  return { ...state, answers: [...state.answers, answer], hinted: false, reveal: true };
}

/** On past the reveal: to the next player, or to the end screen after the fifth. */
export function advance(state: GameState): GameState {
  return state.reveal ? { ...state, reveal: false } : state;
}

export function total(state: GameState): number {
  return state.answers.reduce((sum, answer) => sum + answer.points, 0);
}

export function hintsTaken(state: GameState): number {
  return state.answers.filter((answer) => answer.hinted).length;
}

export function maxTotal(state: GameState): number {
  return state.puzzle.rounds.length * 100;
}

/** "412/500" — the score as the share text and a challenge link carry it. */
export function scoreText(state: GameState): string {
  return `${total(state)}/${maxTotal(state)}`;
}

/** A round as the record and the end table name it: the player, or "player · year". */
export function itemRef(round: Round): Ref {
  return round.year === null
    ? { id: round.player.id, name: round.player.name }
    : { id: `${round.player.id} · ${round.year}`, name: `${round.player.name} · ${round.year}` };
}

/** The share text's result: the setup and score, then a square per round. */
export function shareLines(state: GameState): [string, string] {
  const { category, level } = state.puzzle;
  return [
    `${CATEGORY_LABEL[category]} · ${LEVEL_LABEL[level]} — ${scoreText(state)}`,
    state.answers.map((answer) => square(answer.points)).join(''),
  ];
}

/** The game for the analytics: every round's real number, the guess and the points. */
export function record(state: GameState): { outcome: Outcome; r: GamePayloads['cash-out'] } {
  const { category, rounds } = state.puzzle;
  return {
    outcome: 'cleared',
    r: {
      category: { id: category, name: CATEGORY_LABEL[category] },
      answers: state.answers.map((answer, index) => ({
        item: itemRef(rounds[index]),
        actual: rounds[index].actual,
        guess: answer.guess,
        points: answer.points,
      })),
      score: total(state),
      hints: hintsTaken(state),
    },
  };
}
