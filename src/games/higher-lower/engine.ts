import { ref, type GamePayloads, type Outcome } from '@/analytics/types';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import type { Difficulty } from '@/games/shared/difficulty';
import { makeRng, pick, sample, shuffle, type Rng } from '@/lib/rng';
import { EARNINGS_YEAR, YEAR_EARNINGS_UNTIL } from './meta';

/** Pure game logic for Higher or Lower — no React, no DOM. */

export type Category =
  | 'age'
  | 'earnings'
  | 'yearEarnings'
  | 'fncsWins'
  | 'fncsFinals'
  | 'placement'
  | 'twitch'
  | 'youtube';

/**
 * What the setup picks: one category for the whole run, or Mixed, where every
 * round asks a different one (see `MIXED`).
 */
export type Choice = Category | 'mixed';

export { EARNINGS_YEAR, YEAR_EARNINGS_UNTIL };

/** The follower categories: offered only while the server has fresh counts (`data/socials.ts`). */
export const SOCIAL_CATEGORIES: readonly Category[] = ['twitch', 'youtube'];
const social = (category: Category) => SOCIAL_CATEGORIES.includes(category);
/** Compared as a share of the bigger figure — money and followers — rather than in plain units. */
const relative = (category: Category) => category === 'earnings' || category === 'yearEarnings' || social(category);
export type Answer = 'higher' | 'lower' | 'equal';

/**
 * A roster player, plus the values the roster row does not carry.
 *
 * FNCS grand finals played live in `facts.json`, which this game otherwise
 * never loads. The page fetches it the first time the category is picked and
 * attaches the count; a player without one has no FNCS Finals value.
 *
 * A placement is the player's finish at the event in force, from its pool
 * (see `withPlacements`). `of` is the last place anyone in the field has, so a
 * gap can be read as a share of the field.
 */
export type Contender = RosterPlayer & {
  fncsFinals?: number;
  placement?: { place: number; of: number };
  /** How well known they are (`deal.ts`); on every player of a pool or on none. Without it, career earnings stand in. */
  fame?: number;
  /** Followers and subscribers, attached by the page from the server's counts. */
  twitch?: number;
  youtube?: number;
};

export type { Difficulty };

/**
 * Only FNCS Wins has an Equal button, on every level — and once it is on the
 * board, using it is compulsory: two players on the same count of titles, none
 * included, are level (the user, 13 Oct 2026). Nothing else is ever dealt a tie
 * (see `answersDealt`). Age is compared by birth date and earnings to the
 * dollar, where level is a coincidence nobody could know, so both are always
 * one way or the other; a tie would accept either direction if one were dealt.
 */
export function hasEqualButton(category: Category): boolean {
  return category === 'fncsWins';
}

/** The answer as its button says it: Age asks older or younger. */
export function answerLabel(category: Category, answer: Answer): string {
  if (category === 'age' && answer !== 'equal') return answer === 'higher' ? 'older' : 'younger';
  return answer;
}

export type Status = 'playing' | 'revealed' | 'gameover' | 'cleared';

export interface CategoryMeta {
  id: Category;
  label: string;
  hint: string;
  /** Sentence used in the prompt, e.g. "Career Earnings". */
  title: string;
  /** Only offered in event mode: it is a question about that event's results. */
  eventOnly?: boolean;
  /**
   * Not offered for now. FNCS Finals and the two follower counts (the user,
   * 13 Oct 2026: focus on Age, Career Earnings and FNCS Wins, "much more
   * interesting"). Their code and checks stay; drop the flag to bring one back.
   */
  hidden?: boolean;
  /** Offered up to and including this day ("YYYY-MM-DD"), then gone — see `YEAR_EARNINGS_UNTIL`. */
  until?: string;
  /**
   * The round's question in words, shown big above the pair in Mixed, where
   * the category changes every round and nobody should be caught out by it.
   */
  question: string;
}

export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'age',
    label: 'Age',
    hint: 'Older or younger? By birthday, to the day.',
    title: 'Age',
    question: 'Who is older?',
  },
  {
    id: 'earnings',
    label: 'Career Earnings',
    hint: 'Total prize money won across their career.',
    title: 'Career Earnings',
    question: 'Who has earned more?',
  },
  {
    id: 'yearEarnings',
    label: `Earnings in ${EARNINGS_YEAR}`,
    hint: `Prize money won in ${EARNINGS_YEAR} alone. Players who won nothing that year are left out.`,
    title: `Earnings in ${EARNINGS_YEAR}`,
    question: `Who earned more in ${EARNINGS_YEAR}?`,
    until: YEAR_EARNINGS_UNTIL,
  },
  {
    id: 'fncsWins',
    label: 'FNCS Wins',
    hint: 'FNCS grand finals won, across every season and region. Players with none are included.',
    title: 'FNCS Wins',
    question: 'Who has more FNCS wins?',
  },
  {
    id: 'fncsFinals',
    label: 'FNCS Finals',
    hint: 'FNCS grand finals reached — the regional finals, plus the Globals and the other FNCS LANs.',
    title: 'FNCS Finals',
    question: 'Who has reached more FNCS finals?',
    hidden: true,
  },
  {
    id: 'placement',
    label: 'Placement',
    hint: 'Where each player finished at this event. 1st is the highest.',
    title: 'Placement',
    question: 'Who placed higher?',
    eventOnly: true,
  },
  {
    id: 'twitch',
    label: 'Twitch Followers',
    hint: 'Followers on their Twitch channel, as Twitch counts them today.',
    title: 'Twitch Followers',
    question: 'Who has more Twitch followers?',
    hidden: true,
  },
  {
    id: 'youtube',
    label: 'YouTube Subscribers',
    hint: 'Subscribers to their YouTube channel, rounded the way YouTube shows them.',
    title: 'YouTube Subscribers',
    question: 'Who has more YouTube subscribers?',
    hidden: true,
  },
];

/** Whether the setup offers `item` on `today` ("YYYY-MM-DD"): not hidden, and not past its season. */
export function isOffered(item: CategoryMeta, today: string): boolean {
  return !item.hidden && (item.until === undefined || today <= item.until);
}

/**
 * The categories a Mixed run draws from on `today`: every one the setup offers
 * on the whole scene. Not Placement, a question about one event's field, and
 * not the hidden ones — FNCS Finals needs a 577 KB file the page loads on
 * demand, and the follower counts may not be there at all. Earnings in the
 * year joins while it is in season.
 */
export function mixedCategories(today: string): Category[] {
  return CATEGORIES.filter((item) => !item.eventOnly && isOffered(item, today)).map((item) => item.id);
}

const YEAR_MS = 365.2425 * 24 * 60 * 60 * 1000;
/** One fixed "today" per page, so two players born on the same day are exactly level. */
const NOW = Date.now();

/**
 * Age to the day, in years: Older or Younger is decided by the birth dates, so
 * two players a few months apart are not a tie (the user, 13 Oct 2026: "age is
 * almost impossible to have the players from the same date"). The card still
 * shows whole years, with the birthday under it.
 */
function exactAge(player: Contender): number {
  const born = player.birthDate ? Date.parse(player.birthDate) : NaN;
  return Number.isNaN(born) ? (player.age ?? 0) : (NOW - born) / YEAR_MS;
}

export function valueOf(player: Contender, category: Category): number {
  if (category === 'age') return exactAge(player);
  if (category === 'fncsWins') return player.fncsWins;
  if (category === 'fncsFinals') return player.fncsFinals ?? 0;
  // Places count down, so the place is negated: 1st is the highest value and
  // Higher means the better finish.
  if (category === 'placement') return -(player.placement?.place ?? 0);
  if (category === 'twitch') return player.twitch ?? 0;
  if (category === 'youtube') return player.youtube ?? 0;
  if (category === 'yearEarnings') return player.earningsByYear[EARNINGS_YEAR] ?? 0;
  return player.earnings;
}

/**
 * The field with each player's finish attached, from an event pool's
 * `placements`. Players the results do not name are left as they are, and
 * `eligible` keeps them out of a Placement run.
 */
export function withPlacements(
  players: readonly Contender[],
  placements: Readonly<Record<string, number>> | undefined,
): Contender[] {
  const places = Object.values(placements ?? {});
  if (places.length === 0) return [...players];
  const of = Math.max(...places);
  return players.map((player) => {
    const place = placements?.[player.id];
    return place === undefined ? player : { ...player, placement: { place, of } };
  });
}

/**
 * Players usable for a category — guards against missing data.
 *
 * FNCS Wins deliberately keeps players on nought. Only 284 of the 5,678
 * players have ever won one, so excluding the rest left a pool where everyone
 * was a champion and the question was "which champion won more" — and it threw
 * away the best round the category has: a name you know on one title against a
 * name you do not on one title.
 *
 * FNCS Finals does not, for the reason FNCS Wins must hold on to its noughts
 * so carefully: 2,362 players have never reached a final, and a shown nought
 * can only go up. Earnings leaves out the players on no money the same way.
 */
export function eligible<T extends Contender>(players: readonly T[], category: Category): T[] {
  return players.filter((player) => {
    if (category === 'age') return player.age !== null;
    if (category === 'fncsWins') return true;
    if (category === 'fncsFinals') return (player.fncsFinals ?? 0) > 0;
    if (category === 'placement') return player.placement !== undefined;
    // Only players with prize money that year: a $0 year is not a figure, it is
    // a player who did not play, and it could only ever go up.
    if (social(category) || category === 'yearEarnings') return valueOf(player, category) > 0;
    return player.earningsKnown && player.earnings > 0;
  });
}

// ------------------------------------------------------------- pairing --

/*
 * How a pair is chosen.
 *
 * Two dials, turned by the round you are on and the level you picked:
 *
 *   who     the challenger comes from the N best-known players of the pool,
 *           and N grows every round. Round one is top 60 against top 60 — the
 *           names everyone knows — and the level decides how fast the window
 *           opens and how far it may go.
 *   how     the gap between the two values has to land in a band — obvious,
 *           moderate, close, very close — and the band tightens on a fixed
 *           schedule, faster on harder levels.
 *
 * The pairing it replaces had the second dial and not the first: it drew from
 * everyone in the level's fame tier at once, so "obvious" meant a big gap
 * between two players you had never heard of, and a 15-year-old on $0 against
 * a 30-year-old nobody was an easy round on paper and a coin toss in practice.
 * Obvious is a big gap between names you know.
 */

/** How close a pair's values are. */
export type Closeness = 'obvious' | 'moderate' | 'close' | 'very-close';

export const CLOSENESS_ICON: Record<Closeness, string> = {
  obvious: '🟢',
  moderate: '🟡',
  close: '🟠',
  'very-close': '🔴',
};

/** The easiest first. */
const STEPS: readonly Closeness[] = ['obvious', 'moderate', 'close', 'very-close'];

/**
 * How long each level stays on a closeness: [closeness, its last round].
 *
 * Easy was impossible past round 20 (the user, 27 Dec 2026: "it becomes hard
 * instantly"): it went to close at 17 and very close at 21. Now it is on big
 * gaps to 12, moderate ones to 28 and then close, and never very close.
 * Medium is a shorter version that does get there. Hard is as it was.
 */
const SCHEDULE: Record<Difficulty, [Closeness, number][]> = {
  easy: [['obvious', 12], ['moderate', 28], ['close', Infinity]],
  medium: [['obvious', 6], ['moderate', 14], ['close', 26], ['very-close', Infinity]],
  hard: [['obvious', 4], ['moderate', 8], ['close', 12], ['very-close', Infinity]],
};

/** Every so many rounds one is a step easier: a breather. Never on Hard. */
const BREATHER: Record<Difficulty, number> = { easy: 4, medium: 5, hard: 0 };

export function closenessFor(difficulty: Difficulty, round: number): Closeness {
  const step = STEPS.indexOf(SCHEDULE[difficulty].find(([, last]) => round <= last)![0]);
  const breather = BREATHER[difficulty] > 0 && round % BREATHER[difficulty] === 0;
  return STEPS[Math.max(0, breather ? step - 1 : step)];
}

/**
 * The gap each closeness stands for, as [at least, less than].
 *
 * Earnings are relative — $40k against $50k and $2.0M against $2.5M are the
 * same question — so "obvious" is one player on at most half the other's
 * money. Age is in years, to the day, and the FNCS counts in titles and
 * finals, where a relative gap would call nought-against-one the widest pair on
 * the board.
 *
 * Very close on FNCS Wins is level or one apart, and it must not be level
 * alone: with very close meaning ties only, every FNCS round past the twelfth
 * was a tie and Hard became "press Equal forever" — 134 of 200 rounds in a test
 * run.
 */
const BANDS: Record<Category, Record<Closeness, [number, number]>> = {
  earnings: {
    obvious: [0.5, Infinity],
    moderate: [0.25, 0.5],
    close: [0.1, 0.25],
    'very-close': [0, 0.1],
  },
  // One year's money is money: relative, like the career.
  yearEarnings: {
    obvious: [0.5, Infinity],
    moderate: [0.25, 0.5],
    close: [0.1, 0.25],
    'very-close': [0, 0.1],
  },
  age: {
    obvious: [4.5, Infinity],
    moderate: [3, 4.5],
    close: [2, 3],
    'very-close': [0, 2],
  },
  fncsWins: {
    obvious: [3, Infinity],
    moderate: [2, 3],
    close: [1, 2],
    'very-close': [0, 2],
  },
  // Whole finals. The top earners have reached ten to thirty of them, so FNCS
  // Wins' three-apart would call 12 against 15 obvious.
  fncsFinals: {
    obvious: [8, Infinity],
    moderate: [4, 8],
    close: [2, 4],
    'very-close': [0, 2],
  },
  // Followers are relative like money: 100K against 200K is the question 1M against 2M is.
  twitch: {
    obvious: [0.5, Infinity],
    moderate: [0.25, 0.5],
    close: [0.1, 0.25],
    'very-close': [0, 0.1],
  },
  youtube: {
    obvious: [0.5, Infinity],
    moderate: [0.25, 0.5],
    close: [0.1, 0.25],
    'very-close': [0, 0.1],
  },
  // A share of the field, like earnings: ten places apart is a wide gap among
  // 33 trios and a narrow one among 100 solo players. In a field of 50 duos
  // obvious is 20+ places apart and very close is under 5.
  placement: {
    obvious: [0.4, Infinity],
    moderate: [0.2, 0.4],
    close: [0.1, 0.2],
    'very-close': [0, 0.1],
  },
};

/**
 * How far apart two players are, in the category's own unit — a share of the
 * bigger figure for earnings, years for age, titles or finals for the FNCS, a
 * share of the field for placement.
 */
export function gapBetween(a: Contender, b: Contender, category: Category): number {
  const x = valueOf(a, category);
  const y = valueOf(b, category);
  if (category === 'placement') return Math.abs(x - y) / (a.placement?.of ?? 1);
  if (!relative(category)) return Math.abs(x - y);
  const hi = Math.max(x, y);
  return hi <= 0 ? 0 : Math.abs(x - y) / hi;
}

/**
 * Whether a pair's gap lands in a closeness band.
 *
 * A pair on nought fits every band. It is not a close call between two title
 * counts: it is "has this player ever won one?", the only question a shown
 * nought can ask other than a free Higher. Held to the band, it could only be
 * dealt on Hard from round 13, and every nought shown before then was a round
 * with one possible answer.
 */
export function fitsBand(
  a: RosterPlayer,
  b: RosterPlayer,
  category: Category,
  closeness: Closeness,
): boolean {
  if (category === 'fncsWins' && a.fncsWins === 0 && b.fncsWins === 0) return true;
  const gap = gapBetween(a, b, category);
  const [low, high] = BANDS[category][closeness];
  return gap >= low && gap < high;
}

/** How often a gap in each band is called right, before anyone has played it: what real answers are blended with. */
const PRIOR: Record<Closeness, number> = { obvious: 0.9, moderate: 0.78, close: 0.66, 'very-close': 0.55 };
/** From this chance up a pair feels like that closeness: halfway between the priors. */
const FEELS: [Closeness, number][] = [['obvious', 0.84], ['moderate', 0.72], ['close', 0.605], ['very-close', 0]];
/** Answers' worth of trust in the gap: at ten plays a pair's own percentage counts for half, at thirty for three quarters. */
const TRUST = 10;

/**
 * How past rounds went, one side of the difficulty of a pair (`deal.ts` makes
 * it, from the rounds the site has stored). Few pairs have been played ten
 * times, so there are two readings: the pair's own, and how much more or less
 * often than expected each player is called right in that category, which
 * fills up far sooner.
 */
export interface Rates {
  /** `playerKey` → how far their rounds are from expected, already shrunk toward 0. */
  players: ReadonlyMap<string, number>;
  /** `pairKey` → [times asked, times right]. */
  pairs: ReadonlyMap<string, readonly [number, number]>;
}

export const playerKey = (category: Category, id: string) => `${category}|${id}`;
/** One key whichever of the two was shown. */
export const pairKey = (category: Category, a: string, b: string) =>
  a < b ? `${category}|${a}|${b}` : `${category}|${b}|${a}`;

/** The chance of calling a pair right by its gap alone. */
export function priorFor(a: Contender, b: Contender, category: Category): number {
  return PRIOR[STEPS.find((step) => fitsBand(a, b, category, step)) ?? 'very-close'];
}

const feels = (chance: number) => FEELS.find(([, from]) => chance >= from)![0];

/**
 * Whether a pair is as hard as `closeness` asks: by its gap, unless real
 * answers say it is easier or harder than its gap looks.
 */
export function fitsRound(a: Contender, b: Contender, category: Category, closeness: Closeness, rates: Rates | null): boolean {
  if (rates) {
    const prior = priorFor(a, b, category);
    const lean = (rates.players.get(playerKey(category, a.id)) ?? 0) + (rates.players.get(playerKey(category, b.id)) ?? 0);
    const [seen, right] = rates.pairs.get(pairKey(category, a.id, b.id)) ?? [0, 0];
    const expected = Math.min(0.97, Math.max(0.5, prior + lean));
    const felt = feels((right + TRUST * expected) / (seen + TRUST));
    if (felt !== feels(prior)) return felt === closeness;
  }
  return fitsBand(a, b, category, closeness);
}

/**
 * The fame window: how many of the pool's best-known players the challenger may come
 * from, by round.
 *
 * By recognition — titles, LANs, names everyone knows — rather than by money
 * (the user, 27 Dec 2026: "there should be much popular people in easy"). The
 * 150th is still someone a follower of the scene knows, the 500th a regular
 * with some $77K, the 1,500th a deep cut who has still earned about $20K.
 * `cap` is where each level stops, so Easy never leaves the known names,
 * Medium may get obscure but not extremely, and Hard starts on known names
 * and ends anywhere above the players with next to nothing on record.
 */
export const WINDOW: Record<Difficulty, { start: number; grow: number; cap: number }> = {
  easy: { start: 60, grow: 5, cap: 150 },
  medium: { start: 60, grow: 12, cap: 500 },
  hard: { start: 60, grow: 20, cap: 1500 },
};

export function windowFor(difficulty: Difficulty, round: number): number {
  const { start, grow, cap } = WINDOW[difficulty];
  return Math.min(cap, start + grow * (round - 1));
}

/** The answer `hidden` gives against `shown`. */
function answerBetween(hidden: RosterPlayer, shown: RosterPlayer, category: Category): Answer {
  const a = valueOf(hidden, category);
  const b = valueOf(shown, category);
  return a > b ? 'higher' : a < b ? 'lower' : 'equal';
}

/**
 * The answers a category may be dealt.
 *
 * Ties only where there is an Equal button, which is FNCS Wins alone: without
 * one a tie accepts either answer and is a free point rather than a question.
 * So two players born on the same day, two careers level to the dollar, two
 * duo partners on one place and two channels YouTube rounds alike never meet.
 */
function answersDealt(category: Category): Answer[] {
  return hasEqualButton(category) ? ['higher', 'lower', 'equal'] : ['higher', 'lower'];
}

/**
 * Who could be dealt against `current` in `round`, grouped by the answer each
 * would give: the unused players in the fame window whose gap lands in the
 * scheduled band, or failing that the three nearest misses. At the very top of
 * the roster there may be no "obvious" pair at all — the top twenty span $1.2M
 * to $3.8M — and the nearest miss is still the most obvious question those
 * names can ask. `inBand` says which of the two it was.
 *
 * If the window has nobody left it widens to the level's cap, and nobody left
 * inside the cap is `null`: a cleared run. Easy never borrows an unknown to
 * keep going.
 */
function offers(
  ranked: readonly RosterPlayer[],
  shown: ReadonlySet<string>,
  current: RosterPlayer,
  category: Category,
  difficulty: Difficulty,
  round: number,
  rates: Rates | null,
): { by: Map<Answer, RosterPlayer[]>; inBand: boolean } | null {
  const answers = answersDealt(category);
  const allowed = (player: RosterPlayer) =>
    !shown.has(player.id) && answers.includes(answerBetween(player, current, category));

  const { cap } = WINDOW[difficulty];
  let from: RosterPlayer[] = [];
  for (const limit of [windowFor(difficulty, round), cap]) {
    from = ranked.slice(0, limit).filter(allowed);
    if (from.length > 0) break;
  }
  if (from.length === 0) return null;

  const closeness = closenessFor(difficulty, round);
  let dealt = from.filter((player) => fitsRound(player, current, category, closeness, rates));
  const inBand = dealt.length > 0;
  if (!inBand) {
    const [low, high] = BANDS[category][closeness];
    const miss = (player: RosterPlayer) => {
      const gap = gapBetween(player, current, category);
      return gap < low ? low - gap : gap - high;
    };
    dealt = [...from].sort((a, b) => miss(a) - miss(b)).slice(0, 3);
  }

  const by = new Map<Answer, RosterPlayer[]>();
  for (const player of dealt) {
    const answer = answerBetween(player, current, category);
    const bucket = by.get(answer);
    if (bucket) bucket.push(player);
    else by.set(answer, [player]);
  }
  return { by, inBand };
}

/**
 * Whether a round asked from `player` would have more than one answer.
 *
 * A round the shown number answers by itself is not a question. Without an
 * Equal button a nought can only go up, and on FNCS Wins, where "obvious"
 * means three titles apart, so can a one or a two: 35% of Easy's FNCS rounds
 * had a nought on the left and a player who had to have more.
 *
 * Only a round inside its band counts. The nearest misses usually sit on both
 * sides, and counting them steered every Earnings run to open on a player with
 * no obvious partner in the top twenty — round one was off schedule in all 60
 * test runs, against 8 before.
 */
function isOpen(
  ranked: readonly RosterPlayer[],
  shown: ReadonlySet<string>,
  player: RosterPlayer,
  category: Category,
  difficulty: Difficulty,
  round: number,
  rates: Rates | null,
): boolean {
  const next = offers(ranked, shown, player, category, difficulty, round, rates);
  return next !== null && next.inBand && next.by.size > 1;
}

/**
 * Whether showing `player` next would leave only obvious pairs: nobody unused
 * in the level's cap within less than an obvious gap of them.
 */
function deadEnd(
  ranked: readonly RosterPlayer[],
  shown: ReadonlySet<string>,
  player: RosterPlayer,
  category: Category,
  difficulty: Difficulty,
): boolean {
  const [obvious] = BANDS[category].obvious;
  // Two, not one: with a single partner left the walk is in a corridor, and
  // the round after that partner is the obvious one.
  const cap = Math.min(ranked.length, WINDOW[difficulty].cap);
  let partners = 0;
  for (let i = 0; i < cap && partners < 2; i++) {
    const other = ranked[i];
    if (other.id !== player.id && !shown.has(other.id) && gapBetween(other, player, category) < obvious) partners++;
  }
  return partners < 2;
}

/**
 * The unused player in the level's cap nearest `current` short of an obvious
 * gap who is not a dead end, or null. Deterministic, so a seed still deals
 * one run.
 */
function nearestLive(
  ranked: readonly RosterPlayer[],
  shown: ReadonlySet<string>,
  current: RosterPlayer,
  category: Category,
  difficulty: Difficulty,
): RosterPlayer | null {
  const [obvious] = BANDS[category].obvious;
  const answers = answersDealt(category);
  return (
    ranked
      .slice(0, WINDOW[difficulty].cap)
      .filter(
        (player) =>
          !shown.has(player.id) &&
          answers.includes(answerBetween(player, current, category)) &&
          gapBetween(player, current, category) < obvious,
      )
      .sort((a, b) => gapBetween(a, current, category) - gapBetween(b, current, category))
      .find((player) => !deadEnd(ranked, shown, player, category, difficulty)) ?? null
  );
}

/**
 * Players checked with `isOpen` per round, at most. Each check scans the fame
 * window, which reaches a few thousand on Hard, so a round samples rather than
 * checking everyone.
 */
const LOOKAHEAD = 24;

/**
 * Below this many players, a direction is the edge of the roster.
 *
 * A run is a walk — each answer moves the shown value — and an even walk
 * wanders off into the thin ends. Age climbed past 33 — the top 710 earners
 * hold 21 players that old — used them all up and had to fall back to 41
 * against 33 on a very-close round. So the draw is even until one side is down
 * to its last few, and then follows the players back toward the middle.
 *
 * Not on FNCS Wins. Its thin end is the handful of multi-title champions, and
 * following the players away from them brought back "three titles? lower" —
 * 76% of Easy's answers could be called from the shown number. Running out of
 * champions costs it a nearest-miss round, which its bands, measured rather
 * than held, already allow. A gentle lean everywhere was tried first and was
 * worse on both counts: on FNCS Wins it walked straight back into the noughts.
 */
const THIN = 12;

/**
 * Equal's weight beside the two directions together, when both are on offer:
 * one round in five. When a direction is impossible it is an even draw
 * against the other instead.
 */
const EQUAL_SHARE = 0.25;

/**
 * Of `players`, the ones from the region this run has shown least.
 *
 * An event field is lopsided — 46 of the 2026 Globals' 101 are European — and
 * the fame window is cut by earnings, so a run over a field was Europe and
 * North America with the odd guest. On in event mode only; the whole scene
 * makes no promise about regions.
 */
function leastShown(
  players: RosterPlayer[],
  ranked: readonly RosterPlayer[],
  shown: ReadonlySet<string>,
): RosterPlayer[] {
  const count = new Map<string, number>();
  for (const player of ranked) {
    if (shown.has(player.id)) count.set(player.region ?? '', (count.get(player.region ?? '') ?? 0) + 1);
  }
  const times = (player: RosterPlayer) => count.get(player.region ?? '') ?? 0;
  const fewest = Math.min(...players.map(times));
  return players.filter((player) => times(player) === fewest);
}

/**
 * Picks the challenger for `round` against `current`: the answer first, then a
 * player who gives it.
 *
 * Letting the answer fall out of the draw leaked it. A player who has just gone
 * up sits above most of the window, so the next answer was usually "lower" and
 * the one after that usually "higher". On FNCS Wins it locked Hard into
 * 1-0-1-0-1-0: nought against nought was banned, so a shown nought could only
 * go up, and a shown one nearly always went down to the noughts that fill the
 * window. Nine answers in ten could be called from the shown number and the
 * last answer without knowing either player.
 *
 * So Higher and Lower are an even draw away from the edges (`THIN`), Equal
 * comes up rarely enough that Hard does not turn back into "press Equal
 * forever" (`EQUAL_SHARE`), and a shown nought, which cannot go lower, is an
 * even draw between Higher and Equal.
 *
 * Within the answer, a player who leaves the next round open is preferred
 * (`isOpen`); when nobody does, the round takes what it has.
 */
function chooseChallenger(
  ranked: readonly RosterPlayer[],
  shown: ReadonlySet<string>,
  current: RosterPlayer,
  category: Category,
  difficulty: Difficulty,
  round: number,
  rng: Rng,
  rates: Rates | null,
  spread = false,
  /**
   * What the next round may ask, for the `isOpen` preference: this category
   * again in a one-category run; in Mixed every other category of the run,
   * open in any one of them being enough.
   */
  ahead: readonly Ranking[] = [{ category, ranked }],
): RosterPlayer | null {
  const offered = offers(ranked, shown, current, category, difficulty, round, rates);
  if (!offered) return null;
  const { by, inBand } = offered;
  // Nobody in the band: one of the nearest misses, as it always was. Choosing
  // among them by answer or by `isOpen` picks the farther ones — it served vic0
  // on $984k against aqua on $2.2M on a very-close round, passing over a closer
  // miss because the round after it was shut.
  //
  // One thing is still avoided: a dead end, a miss with nobody left in the
  // level's cap it could be paired with short of an obvious gap. Earnings in
  // 2026 found it — its top twenty run $459k down to $140k, an Easy run that
  // climbed there used them up, and every round after was obvious. Only a
  // dead end is passed over, so a run that never meets one is dealt as before.
  // So is an obvious miss once the schedule has left obvious, when a closer
  // one is there: the three nearest can be far apart in that thin top.
  if (!inBand) {
    const misses = [...by.values()].flat();
    const alive = misses.filter((player) => !deadEnd(ranked, shown, player, category, difficulty));
    const kept = alive.length > 0 ? alive : misses;
    const [obvious] = BANDS[category].obvious;
    const fair =
      closenessFor(difficulty, round) === 'obvious'
        ? kept
        : kept.filter((player) => gapBetween(player, current, category) < obvious);
    return pick(rng, fair.length > 0 ? fair : kept);
  }

  const up = by.get('higher')?.length ?? 0;
  const down = by.get('lower')?.length ?? 0;
  const edge = category !== 'fncsWins' && Math.min(up, down) < THIN;
  const lean = up && down ? (edge ? up / (up + down) : 0.5) : up ? 1 : 0;
  const weight = (answer: Answer) =>
    answer === 'higher' ? lean : answer === 'lower' ? 1 - lean : up && down ? EQUAL_SHARE : 1;
  const weighted = [...by.keys()].map((answer) => ({ answer, weight: weight(answer) }));
  let roll = rng() * weighted.reduce((sum, entry) => sum + entry.weight, 0);
  const { answer } = weighted.find((entry) => (roll -= entry.weight) < 0) ?? weighted[weighted.length - 1];

  const tried = sample(rng, by.get(answer)!, LOOKAHEAD);
  const open = tried.filter((player) =>
    ahead.some(
      (next) =>
        eligible([player], next.category).length > 0 &&
        isOpen(next.ranked, new Set(shown).add(player.id), player, next.category, difficulty, round + 1, rates),
    ),
  );
  // Every player the answer offers is a dead end: the round would be on
  // schedule and the next one obvious. The nearest player who is not one is
  // the better question. Never happens where the players are dense.
  if (open.length === 0 && tried.every((player) => deadEnd(ranked, shown, player, category, difficulty))) {
    const escape = nearestLive(ranked, shown, current, category, difficulty);
    if (escape) return escape;
  }
  const choice = open.length > 0 ? open : tried;
  return pick(rng, spread ? leastShown(choice, ranked, shown) : choice);
}

/** A category and its players, biggest name first — the order the fame window is cut from. */
export interface Ranking {
  category: Category;
  ranked: readonly RosterPlayer[];
}

export interface GameState {
  /** The category the pair on the board is asked in. In Mixed it changes every round. */
  category: Category;
  difficulty: Difficulty;
  /** `category`'s pool, biggest name first — the order the fame window is cut from. */
  ranked: RosterPlayer[];
  /**
   * A Mixed run's categories, each with its own ranking, in a fixed order so
   * the seed always reads them the same way; null for a one-category run.
   */
  mixed: Ranking[] | null;
  /** Everyone shown this run, so nobody comes round twice. */
  shown: ReadonlySet<string>;
  current: RosterPlayer;
  challenger: RosterPlayer;
  score: number;
  status: Status;
  lastAnswer: Answer | null;
  /**
   * Every pair answered this run, how, and in which category (Mixed asks a
   * different one each round). Read by the analytics only — the per-pair and
   * per-player hit rates that could one day choose the pairs by how often
   * people actually get them right.
   */
  history: { shown: RosterPlayer; hidden: RosterPlayer; category: Category; answer: Answer; correct: boolean }[];
  /**
   * Seed for this run. Each round derives its own RNG from it, so pairing is
   * reproducible from the run seed and the score alone and nothing has to carry
   * a mutable generator through the state. In Mixed it draws the categories
   * too, so a seed is the same players in the same categories.
   */
  seed: string;
  /** How past rounds went, when the run was dealt with it. A seed deals the same run only with the same rates. */
  rates: Rates | null;
  /** Prefer the region this run has shown least — on in event mode. See `leastShown`. */
  spread: boolean;
}

/** The round being asked: one more than the rounds already scored. */
export function roundOf(state: GameState): number {
  return state.score + 1;
}

/**
 * How well known a player is, for the fame window: their recognition
 * (`deal.ts`) — except on followers, where the famous names are the big
 * channels. A pool without it (the daily's) goes by earnings, and by that
 * year's on one year's earnings.
 */
export function fameOf(player: Contender, category: Category): number {
  if (social(category)) return valueOf(player, category);
  return player.fame ?? (category === 'yearEarnings' ? valueOf(player, category) : player.earnings);
}

/** `players` who have a value in `category`, biggest name first. */
export function rankFor(players: readonly RosterPlayer[], category: Category): RosterPlayer[] {
  return [...eligible(players, category)].sort((a, b) => fameOf(b, category) - fameOf(a, category));
}

/**
 * Mixed: every round a different category (the owner, 19 Dec 2026). The
 * round's category is drawn by the run's seed from the run's categories the
 * shown player has a value in, never the one just asked, and the challenger is
 * then dealt by that category's own rules — its fame window and closeness
 * schedule, at the round the streak has reached — so each round is as fair as
 * in a one-category run. A category with nobody left to deal is passed over
 * for the next in the draw; with none left the run is cleared.
 */
function dealMixed(
  mixed: readonly Ranking[],
  shown: ReadonlySet<string>,
  current: RosterPlayer,
  previous: Category | null,
  difficulty: Difficulty,
  round: number,
  rng: Rng,
  rates: Rates | null,
  spread: boolean,
): { ranking: Ranking; challenger: RosterPlayer } | null {
  const options = mixed.filter(
    (ranking) => ranking.category !== previous && eligible([current], ranking.category).length > 0,
  );
  for (const ranking of shuffle(rng, options)) {
    const ahead = mixed.filter((next) => next.category !== ranking.category);
    const challenger = chooseChallenger(
      ranking.ranked,
      shown,
      current,
      ranking.category,
      difficulty,
      round,
      rng,
      rates,
      spread,
      ahead,
    );
    if (challenger) return { ranking, challenger };
  }
  return null;
}

/**
 * Starts a run over `players` — the whole roster, or an event's field.
 *
 * The level is not a fame tier cut from the roster any more. It is the
 * schedule above: how fast the fame window opens and how fast the gap closes.
 *
 * `choice` is one category, or Mixed over `mix` (`mixedCategories`, which the
 * page passes for the day it is played on, so a seasonal category leaves Mixed
 * when its season ends). Mixed needs two categories with players in them.
 */
export function createGame(
  players: readonly RosterPlayer[],
  choice: Choice,
  difficulty: Difficulty,
  seed: string = String(Date.now()),
  spread = false,
  mix: readonly Category[] = mixedCategories(new Date(NOW).toISOString().slice(0, 10)),
  rates: Rates | null = null,
): GameState | null {
  if (choice === 'mixed') return createMixed(players, mix, difficulty, seed, spread, rates);
  const category = choice;
  const ranked = rankFor(players, category);
  if (ranked.length < 2) return null;

  const rng = makeRng(`${seed}:0`);
  const current = pickOpening(ranked, category, difficulty, rng, rates);
  const challenger = chooseChallenger(
    ranked,
    new Set([current.id]),
    current,
    category,
    difficulty,
    1,
    rng,
    rates,
    spread,
  );
  if (!challenger) return null;

  return {
    category,
    difficulty,
    ranked,
    mixed: null,
    shown: new Set([current.id, challenger.id]),
    current,
    challenger,
    score: 0,
    status: 'playing',
    lastAnswer: null,
    history: [],
    seed,
    rates,
    spread,
  };
}

/**
 * Round one's known side: anyone in the opening window with a pair on
 * schedule there. It used to be held to `isOpen`, and only a player with an
 * obvious partner both above and below passes that: on Earnings that was
 * Bugha, on 89% of runs.
 */
function pickOpening(
  ranked: readonly RosterPlayer[],
  category: Category,
  difficulty: Difficulty,
  rng: Rng,
  rates: Rates | null,
): RosterPlayer {
  const opening = ranked.slice(0, windowFor(difficulty, 1));
  const fair = opening.filter((player) => offers(ranked, new Set([player.id]), player, category, difficulty, 1, rates)?.inBand);
  return pick(rng, fair.length > 0 ? fair : opening);
}

/** Mixed's first round: a category drawn first, then its opening pair as a one-category run would deal it. */
function createMixed(
  players: readonly RosterPlayer[],
  mix: readonly Category[],
  difficulty: Difficulty,
  seed: string,
  spread: boolean,
  rates: Rates | null,
): GameState | null {
  const mixed = [...new Set(mix)]
    .map((category) => ({ category, ranked: rankFor(players, category) }))
    .filter((ranking) => ranking.ranked.length >= 2);
  if (mixed.length < 2) return null;

  const rng = makeRng(`${seed}:0`);
  for (const ranking of shuffle(rng, mixed)) {
    const { category, ranked } = ranking;
    const current = pickOpening(ranked, category, difficulty, rng, rates);
    const ahead = mixed.filter((next) => next.category !== category);
    const challenger = chooseChallenger(ranked, new Set([current.id]), current, category, difficulty, 1, rng, rates, spread, ahead);
    if (!challenger) continue;
    return {
      category,
      difficulty,
      ranked: [...ranked],
      mixed,
      shown: new Set([current.id, challenger.id]),
      current,
      challenger,
      score: 0,
      status: 'playing',
      lastAnswer: null,
      history: [],
      seed,
      rates,
      spread,
    };
  }
  return null;
}

/** The correct answer for the current pair. */
export function correctAnswer(state: GameState): Answer {
  const a = valueOf(state.challenger, state.category);
  const b = valueOf(state.current, state.category);
  if (a > b) return 'higher';
  if (a < b) return 'lower';
  return 'equal';
}

export function isCorrect(state: GameState, answer: Answer): boolean {
  const truth = correctAnswer(state);
  // Without an Equal button a tie has to accept either direction.
  if (!hasEqualButton(state.category) && truth === 'equal') {
    return answer === 'higher' || answer === 'lower';
  }
  return answer === truth;
}

/** Applies an answer: reveals the hidden value, and scores or ends the run. */
export function submitAnswer(state: GameState, answer: Answer): GameState {
  if (state.status !== 'playing') return state;
  const correct = isCorrect(state, answer);
  return {
    ...state,
    history: [
      ...state.history,
      { shown: state.current, hidden: state.challenger, category: state.category, answer, correct },
    ],
    lastAnswer: answer,
    score: correct ? state.score + 1 : state.score,
    status: correct ? 'revealed' : 'gameover',
  };
}

/**
 * Ends the run on the spot, revealing the hidden value.
 *
 * `gameover` rather than `cleared`: giving up is not clearing the pool, and the
 * board reads the difference — the run-over banner shows what the answer was.
 */
export function giveUp(state: GameState): GameState {
  return state.status === 'playing' ? { ...state, status: 'gameover' } : state;
}

/**
 * Moves to the next pair. The revealed player slides across and becomes the
 * known side, so no player is ever shown twice in a run, and the new challenger
 * is chosen for the round the streak has reached.
 */
export function nextRound(state: GameState): GameState {
  if (state.status !== 'revealed') return state;

  const current = state.challenger;
  const round = roundOf(state);
  const rng = makeRng(`${state.seed}:${state.score}`);
  if (state.mixed) {
    const dealt = dealMixed(state.mixed, state.shown, current, state.category, state.difficulty, round, rng, state.rates, state.spread);
    if (!dealt) return { ...state, status: 'cleared' };
    return {
      ...state,
      category: dealt.ranking.category,
      ranked: [...dealt.ranking.ranked],
      current,
      challenger: dealt.challenger,
      shown: new Set(state.shown).add(dealt.challenger.id),
      lastAnswer: null,
      status: 'playing',
    };
  }
  const challenger = chooseChallenger(
    state.ranked,
    state.shown,
    current,
    state.category,
    state.difficulty,
    round,
    rng,
    state.rates,
    state.spread,
  );
  // No pair left worth asking about — the run is cleared, not stuck.
  if (!challenger) return { ...state, status: 'cleared' };

  return {
    ...state,
    current,
    challenger,
    shown: new Set(state.shown).add(challenger.id),
    lastAnswer: null,
    status: 'playing',
  };
}

/** The players a perfect run would show in its first `rounds` rounds. */
function opensWith(state: GameState, rounds: number): string[] {
  const ids = [state.current.id, state.challenger.id];
  for (let at = state; ids.length <= rounds; ids.push(at.challenger.id)) {
    at = nextRound(submitAnswer(at, correctAnswer(at)));
    if (at.status !== 'playing') break;
  }
  return ids;
}

/**
 * Of the runs these seeds deal, the one whose first rounds show the fewest
 * players seen lately (`recent`, latest first). Choosing between seeds rather
 * than steering the deal keeps a seed one run for everybody, which challenge
 * links and the leaderboard's replay rely on.
 */
export function freshest(
  seeds: readonly string[],
  deal: (seed: string) => GameState | null,
  recent: readonly string[],
): GameState | null {
  if (recent.length === 0) return deal(seeds[0]);
  const weight = new Map(recent.map((id, i) => [id, 1 - i / (recent.length * 2)]));
  let best: { run: GameState; seen: number } | null = null;
  for (const seed of seeds) {
    const run = deal(seed);
    if (!run) continue;
    const seen = opensWith(run, FRESH_ROUNDS).reduce((sum, id) => sum + (weight.get(id) ?? 0), 0);
    if (!best || seen < best.seen) best = { run, seen };
    if (seen === 0) break;
  }
  return best?.run ?? null;
}

const FRESH_ROUNDS = 8;

/**
 * A run played out perfectly for `rounds` rounds: the players in the order
 * they come, the first one shown and each of the rest the next challenger.
 * The daily puzzle is one of these, dealt once on the server, so it keeps
 * everything the pairing promises — names you know first, the gaps closing,
 * the answer drawn before the player. Null if the pool runs dry first.
 */
export function dealChain(
  players: readonly RosterPlayer[],
  category: Category,
  difficulty: Difficulty,
  rounds: number,
  seed: string,
): RosterPlayer[] | null {
  let state = createGame(players, category, difficulty, seed);
  if (!state) return null;
  const chain = [state.current, state.challenger];
  while (chain.length <= rounds) {
    state = nextRound(submitAnswer(state, correctAnswer(state)));
    if (state.status !== 'playing') return null;
    chain.push(state.challenger);
  }
  return chain;
}

/**
 * The run as the analytics record it.
 *
 * `cleared` is its own outcome: the pool ran dry, which is a win. A game over
 * with no answer given is the Give up button.
 */
export function record(state: GameState): { outcome: Outcome; r: GamePayloads['higher-lower'] } {
  return {
    outcome:
      state.status === 'cleared' ? 'cleared' : state.lastAnswer === null ? 'gave-up' : 'lost',
    r: {
      score: state.score,
      pairs: state.history.map((pair) => ({
        shown: ref(pair.shown),
        hidden: ref(pair.hidden),
        answer: pair.answer,
        correct: pair.correct,
        category: pair.category,
      })),
    },
  };
}
