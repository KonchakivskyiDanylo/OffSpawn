import { ref, type GamePayloads, type Outcome } from '@/analytics/types';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { moneyShort } from '@/lib/format';
import { countShort } from '@/data/socials';

/** Pure logic for Guess the Player. */

/**
 * Exact — age and the FNCS counts are simply right or wrong. Worth testing
 * because competitive players sit in a narrow age band and FNCS counts are
 * small. Direction — arrows on every number. Earnings always use this style.
 */
export type FeedbackMode = 'exact' | 'direction';

export const MAX_GUESSES = 8;

export type AttributeKey =
  | 'region'
  | 'country'
  | 'status'
  | 'age'
  | 'earnings'
  | 'fncsWins'
  | 'fncsFinals'
  | 'together'
  | 'twitch';

/**
 * Green or red, nothing between.
 *
 * There was an amber "close" — right region wrong country, within two years,
 * within 20% of the earnings — and it was taken out. The arrows already say
 * which way to go, and amber on top of them was a second, vaguer answer to
 * the same question.
 *
 * `unknown` is not a third answer but the absence of one: an event field can
 * deal a secret player with no published birthday, and every Age cell against
 * them is grey rather than a red that would claim the ages differ.
 */
export type CellState = 'hit' | 'miss' | 'unknown';

/**
 * What the two newer columns read, when their files have loaded.
 *
 * Optional because both files are generated and may be absent — a supported
 * state everywhere else — and the game still plays on the six roster columns.
 */
export interface Extras {
  /** FNCS grand finals a player has appeared in, from `facts.json`. */
  fncsFinals?: (playerId: string) => number;
  /** Whether two players were ever on one team at a major, from `career_path.json`. */
  together?: (a: string, b: string) => boolean;
  /** Twitch followers, while the server has fresh counts; null is no channel. */
  twitch?: (playerId: string) => number | null;
}

export interface AttributeResult {
  key: AttributeKey;
  label: string;
  /** The guessed player's value, as shown in the cell. */
  display: string;
  state: CellState;
  /** Set when the secret is higher/lower than the guess. */
  direction?: 'up' | 'down';
}

export interface GuessRow {
  player: RosterPlayer;
  attributes: AttributeResult[];
  correct: boolean;
}

export interface GameState {
  mode: FeedbackMode;
  secret: RosterPlayer;
  rows: GuessRow[];
  status: 'playing' | 'won' | 'lost';
  extras: Extras;
}

/**
 * A round on a secret player the caller has already chosen.
 *
 * The caller picks, because who comes up next is a rotation question (see
 * `games/shared/rotation.ts`) and the rules of the round are not.
 */
export function gameFor(secret: RosterPlayer, mode: FeedbackMode, extras: Extras = {}): GameState {
  return { mode, secret, rows: [], status: 'playing', extras };
}

/**
 * Players who can be the answer.
 *
 * Every column has to say something, so a player with no published birthday or
 * no earnings figure would hand back two blank cells and a shrug.
 */
export function answerable(players: readonly RosterPlayer[]): RosterPlayer[] {
  return players.filter((player) => player.age !== null && player.earningsKnown);
}

/**
 * Who an event field may ask about: everyone in it with an earnings figure.
 *
 * Eleven of the 101 at the 2026 Globals have no birthday on Liquipedia, and a
 * field that quietly never deals a tenth of its players is not the field.
 * For them the Age column says nothing (`unknown`) and the other six carry the
 * round.
 */
export function answerableInField(players: readonly RosterPlayer[]): RosterPlayer[] {
  return players.filter((player) => player.earningsKnown);
}

function numericResult(
  key: AttributeKey,
  label: string,
  display: string,
  guessValue: number,
  secretValue: number,
  mode: FeedbackMode,
): AttributeResult {
  if (guessValue === secretValue) return { key, label, display, state: 'hit' };
  if (mode === 'exact') return { key, label, display, state: 'miss' };
  return { key, label, display, state: 'miss', direction: secretValue > guessValue ? 'up' : 'down' };
}

/**
 * Whether the guess and the secret player have been teammates at a major.
 *
 * Yes or no since 27 Dec 2026 (the user: "no need to show how many
 * tournaments together… even better 1 major tournament together"). Before
 * that it was green on ten shared tournaments, and a red cell gave the count.
 * One major is as common for the known players (about nine such teammates
 * each) and is something people remember.
 */
function togetherResult(guess: RosterPlayer, secret: RosterPlayer, together: boolean): AttributeResult {
  const base = { key: 'together' as const, label: 'Teammates at a major' };
  if (guess.id === secret.id) return { ...base, display: '—', state: 'hit' };
  return { ...base, display: together ? 'Yes' : 'No', state: together ? 'hit' : 'miss' };
}

export function compare(
  guess: RosterPlayer,
  secret: RosterPlayer,
  mode: FeedbackMode,
  extras: Extras = {},
): AttributeResult[] {
  const guessAge = guess.age === null ? '—' : String(guess.age);
  const age: AttributeResult =
    secret.age === null
      ? // No birthday on the secret's page: nothing to compare against.
        { key: 'age', label: 'Age', display: guessAge, state: guess.id === secret.id ? 'hit' : 'unknown' }
      : guess.age === null
        ? // Any player can be guessed, and nearly half the roster has no
          // published birthday. That is a blank, not an age of nought.
          { key: 'age', label: 'Age', display: '—', state: 'miss' }
        : numericResult('age', 'Age', guessAge, guess.age, secret.age, mode);

  // Career earnings always show a direction: exact matching on a six-figure
  // number would never land.
  const earnings: AttributeResult =
    guess.earnings === secret.earnings
      ? { key: 'earnings', label: 'Earnings', display: moneyShort(guess.earnings), state: 'hit' }
      : {
          key: 'earnings',
          label: 'Earnings',
          display: moneyShort(guess.earnings),
          state: 'miss',
          direction: secret.earnings > guess.earnings ? 'up' : 'down',
        };

  const out: AttributeResult[] = [
    {
      key: 'region',
      label: 'Region',
      display: guess.region ?? '—',
      state: guess.region === secret.region ? 'hit' : 'miss',
    },
    {
      key: 'country',
      label: 'Country',
      display: guess.countryName ?? '—',
      // The region column beside it already says "right region, wrong country".
      state: guess.country === secret.country ? 'hit' : 'miss',
    },
    {
      key: 'status',
      label: 'Status',
      display: guess.status === 'active' ? 'Active' : 'Retired',
      state: (guess.status === 'active') === (secret.status === 'active') ? 'hit' : 'miss',
    },
    age,
    earnings,
    numericResult('fncsWins', 'FNCS wins', String(guess.fncsWins), guess.fncsWins, secret.fncsWins, mode),
  ];

  if (extras.fncsFinals) {
    const guessFinals = extras.fncsFinals(guess.id);
    out.push(
      numericResult(
        'fncsFinals',
        'FNCS finals',
        String(guessFinals),
        guessFinals,
        extras.fncsFinals(secret.id),
        mode,
      ),
    );
  }
  if (extras.together) out.push(togetherResult(guess, secret, extras.together(guess.id, secret.id)));
  if (extras.twitch) {
    // Always a direction, like earnings: nobody matches a follower count exactly.
    const mine = extras.twitch(guess.id) ?? 0;
    const theirs = extras.twitch(secret.id) ?? 0;
    out.push({
      key: 'twitch',
      label: 'Twitch',
      display: mine > 0 ? countShort(mine) : '—',
      state: mine === theirs ? 'hit' : 'miss',
      ...(mine === theirs ? {} : { direction: theirs > mine ? ('up' as const) : ('down' as const) }),
    });
  }
  return out;
}

export function submitGuess(state: GameState, guess: RosterPlayer): GameState {
  if (state.status !== 'playing') return state;
  if (state.rows.some((row) => row.player.id === guess.id)) return state;

  const correct = guess.id === state.secret.id;
  const rows = [
    ...state.rows,
    { player: guess, attributes: compare(guess, state.secret, state.mode, state.extras), correct },
  ];
  return {
    ...state,
    rows,
    status: correct ? 'won' : rows.length >= MAX_GUESSES ? 'lost' : 'playing',
  };
}

/** Ends the round unsolved, so the secret player can be revealed. */
export function giveUp(state: GameState): GameState {
  return state.status === 'playing' ? { ...state, status: 'lost' } : state;
}

/** Hearts still full: every wrong guess spends one, the right one does not. */
export function livesLeft(state: GameState): number {
  return MAX_GUESSES - state.rows.filter((row) => row.player.id !== state.secret.id).length;
}

/** The round as the analytics record it. Lost with guesses left means given up. */
export function record(state: GameState): { outcome: Outcome; r: GamePayloads['guess-the-player'] } {
  return {
    outcome:
      state.status === 'won' ? 'won' : state.rows.length >= MAX_GUESSES ? 'lost' : 'gave-up',
    r: { secret: ref(state.secret), guesses: state.rows.map((row) => ref(row.player)) },
  };
}
