import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { addDays, dayKey, isDayKey } from '@/daily/day';
import { loadFacts } from '@/data/liquipedia/facts';
import { loadRoster } from '@/data/liquipedia/roster';
import { choicesOn, readRates, replay, tallyRates, withFame, type Deal, type RatesFile } from '@/games/higher-lower/deal';
import type { Contender, Rates } from '@/games/higher-lower/engine';
import { DIFFICULTIES } from '@/games/shared/difficulty';
import { HttpError } from './http-error';
import type { Account, HigherLowerScore, Store } from './store';

/**
 * Higher or Lower on the server: how past rounds went, which the pairing
 * reads, and the leaderboard (the user, 27 Dec 2026: "add leaderboard for
 * higher lower, because here it's actually interesting to see what is the
 * most").
 *
 * A board per category and level, of every account's best streak. The browser
 * never sends a score: it sends what the run was dealt from and the answers
 * given, and the run is dealt again here and played through. A run's start is
 * signed with the time, so one cannot be sent in faster than it can be played.
 * What remains is looking answers up, as on Deep Cut.
 */

/** Rows a board shows; your own is added below them when you are further down. */
const BOARD_ROWS = 25;
/** How far back a day's rates look. */
const RATES_DAYS = 180;
/** The first day with rates. */
const RATES_FROM = '2026-12-27';
/** The page holds every answer up for 1.1 s before the next pair, so a streak takes at least this long each. */
const ROUND_MS = 1_000;
/** A run left open longer than this is not taken. */
const RUN_MS = 24 * 60 * 60_000;
const SEED = /^[0-9a-f-]{36}$/;
const MOST_ANSWERS = 2_000;

/** Kept short: today, yesterday, and a few days friends' links name. */
function remembered<T>(most: number, make: (day: string) => Promise<T>): (day: string) => Promise<T> {
  const kept = new Map<string, Promise<T>>();
  return (day) => {
    let made = kept.get(day);
    if (!made) {
      made = make(day);
      made.catch(() => kept.delete(day));
      kept.set(day, made);
      while (kept.size > most) kept.delete(kept.keys().next().value!);
    }
    return made;
  };
}

let ratesFor: ((day: string) => Promise<{ file: RatesFile; rates: Rates }>) | null = null;

/** A day's rates: from the rounds finished before it, so they stay the same all day and ever after. */
async function dayRates(store: Store, day: string): Promise<{ file: RatesFile; rates: Rates }> {
  ratesFor ??= remembered(6, async (day) => {
    // A day more than asked for: the days are Berlin's, and the rows are cut to them below.
    const since = new Date(Date.parse(`${addDays(day, -RATES_DAYS)}T00:00:00Z`));
    const [rounds, roster] = await Promise.all([store.rounds(since, 'higher-lower'), loadRoster()]);
    const file = tallyRates(day, rounds.filter((row) => dayKey(new Date(row.at)) < day), roster.players);
    return { file, rates: readRates(file) };
  });
  return ratesFor(day);
}

export async function ratesOn(store: Store, day: string): Promise<RatesFile> {
  if (!isDayKey(day) || day < RATES_FROM || day > dayKey()) throw new HttpError(404, 'No rates for that day');
  return (await dayRates(store, day)).file;
}

const contendersOn = remembered<Contender[]>(2, async (day) => {
  const [roster, facts] = await Promise.all([loadRoster(), loadFacts()]);
  return withFame(roster.players, facts, day);
});

// -------------------------------------------------------------------- runs --

/** What signs a run's start. Made once and kept, so a restart does not void the runs going on. */
let secret: Promise<string> | null = null;
function signingKey(store: Store): Promise<string> {
  secret ??= (async () => {
    const kept = await store.setting('higher-lower-secret');
    if (typeof kept === 'string') return kept;
    const made = randomBytes(32).toString('hex');
    await store.setSetting('higher-lower-secret', made);
    return made;
  })();
  secret.catch(() => (secret = null));
  return secret;
}

function boardOf(category: unknown, level: unknown, day: string): Pick<Deal, 'category' | 'level'> {
  const choice = choicesOn(day).find((each) => each === category);
  const difficulty = DIFFICULTIES.find((each) => each === level);
  if (!choice || !difficulty) throw new HttpError(400, 'Not a leaderboard');
  return { category: choice, level: difficulty };
}

/** The deal a request names. Only a day that is on now, or was at midnight. */
function dealIn(body: Record<string, unknown>): Deal {
  const { seed, day, rated } = body;
  if (typeof seed !== 'string' || !SEED.test(seed) || typeof rated !== 'boolean') throw new HttpError(400, 'Not a run');
  if (day !== dayKey() && day !== addDays(dayKey(), -1)) throw new HttpError(400, 'That day is closed');
  return { seed, day, rated, ...boardOf(body.category, body.level, day) };
}

const mac = (key: string, deal: Deal, at: number) =>
  createHmac('sha256', key).update([deal.seed, deal.category, deal.level, deal.day, deal.rated, at].join('|')).digest('hex');

/** A run begins: its start time, signed. Nothing is stored. */
export async function startRun(store: Store, body: Record<string, unknown>): Promise<{ token: string }> {
  const deal = dealIn(body);
  const at = Date.now();
  return { token: `${at}.${mac(await signingKey(store), deal, at)}` };
}

/**
 * A finished run: played through again for its score, and kept when its
 * player is logged in and it beats their best. Without an account it only
 * learns the place it would take.
 */
export async function finishRun(store: Store, body: Record<string, unknown>, account: Account | null): Promise<Board> {
  const deal = dealIn(body);
  const [stamp, sent] = String(body.token).split('.');
  const at = Number(stamp);
  const right = mac(await signingKey(store), deal, at);
  if (!sent || sent.length !== right.length || !timingSafeEqual(Buffer.from(sent), Buffer.from(right))) {
    throw new HttpError(403, 'That run was not started here');
  }
  const { answers } = body;
  if (typeof answers !== 'string' || answers.length > MOST_ANSWERS) throw new HttpError(400, 'Not a run');
  const took = Date.now() - at;
  if (took > RUN_MS) throw new HttpError(409, 'That run was started too long ago');
  if (took < (answers.length - 1) * ROUND_MS) throw new HttpError(409, 'That run was too fast to be played');
  const rates = deal.rated ? (await dayRates(store, deal.day)).rates : null;
  const score = replay(await contendersOn(deal.day), deal, rates, answers);
  // The player data changes with an update of the site: a page opened before it dealt other players.
  if (score === null) throw new HttpError(409, 'The site was updated during this run, so it cannot be checked. Reload the page for the next one');
  if (account?.banned) throw new HttpError(403, 'This account cannot be on the leaderboard');
  if (account && score > 0) {
    await store.keepHigherLower({ account: account.id, name: account.name, category: deal.category, level: deal.level, score, at: new Date().toISOString() });
  }
  return board(store, deal.category, deal.level, account, score);
}

// ------------------------------------------------------------------- board --

export interface BoardRow {
  rank: number;
  name: string;
  score: number;
  you?: true;
}

export interface Board {
  players: number;
  rows: BoardRow[];
  /** The run just sent and the place its score has or would take. */
  run: { score: number; rank: number } | null;
}

/** Longest streak first; level scores share a rank, the earlier one on top. */
async function board(store: Store, category: string, level: string, account: Account | null, score?: number, limit = BOARD_ROWS): Promise<Board> {
  const all: HigherLowerScore[] = await store.higherLowerBoard(category, level);
  all.sort((a, b) => b.score - a.score || (a.at < b.at ? -1 : 1));
  const rankOf = (score: number) => 1 + all.filter((row) => row.score > score).length;
  return {
    players: all.length,
    rows: all
      .map((row) => ({ rank: rankOf(row.score), name: row.name, score: row.score, ...(row.account === account?.id ? { you: true as const } : {}) }))
      .filter((row, i) => i < limit || row.you),
    run: score === undefined ? null : { score, rank: rankOf(score) },
  };
}

export async function boardFor(store: Store, params: URLSearchParams, account: Account | null, limit?: number): Promise<Board> {
  // Any day's: a seasonal category's board can still be read, by the owner too, after its season.
  const { category, level } = boardOf(params.get('category'), params.get('level'), RATES_FROM);
  return board(store, category, level, account, undefined, limit);
}

/** Takes your own score off a board. */
export async function leaveBoard(store: Store, body: Record<string, unknown>, account: Account | null): Promise<Board> {
  if (!account) throw new HttpError(401, 'Log in first');
  const { category, level } = boardOf(body.category, body.level, RATES_FROM);
  await store.dropHigherLower(account.id, { category, level });
  return board(store, category, level, account);
}

/** The owner takes a score off a board, and with `ban` its account off every board, Deep Cut's too. */
export async function removeName(store: Store, body: Record<string, unknown>): Promise<boolean> {
  const { category, level } = boardOf(body.category, body.level, RATES_FROM);
  const row = (await store.higherLowerBoard(category, level)).find((each) => each.name === body.name);
  if (!row) return false;
  const account = body.ban === true ? await store.account(row.account) : null;
  if (account) {
    await store.saveAccount({ ...account, banned: true });
    await store.clearDeepCutName(account.id);
    await store.dropHigherLower(account.id);
  } else {
    await store.dropHigherLower(row.account, { category, level });
  }
  return true;
}
