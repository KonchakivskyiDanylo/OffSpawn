import { addDays, dayKey } from '@/daily/day';
import { loadFacts } from '@/data/liquipedia/facts';
import { loadOrgs } from '@/data/liquipedia/orgs';
import { loadRoster } from '@/data/liquipedia/roster';
import { answersFor, pointsOf, scoresFor, shareOf, type Answer, type Counts } from '@/games/deep-cut/engine';
import { SECONDS } from '@/games/deep-cut/play';
import { questionsFor, ROUNDS } from '@/games/deep-cut/questions';
import { HttpError } from './http-error';
import type { Account, DeepCutRun, Store } from './store';

/**
 * Deep Cut on the server: the picks each question gets, and the day's
 * leaderboard (the user, 24 Dec 2026: "What about making a leaderboard for
 * daily challenge? I think it's time").
 *
 * The browser never sends a score. It says "question 3 is on my screen" and
 * "my answer is X"; the server keeps the clock, checks X against the same data
 * and works out the points. So nobody can post a made-up 700 — what remains is
 * looking answers up, or practising logged out in another browser first.
 *
 * A dive is known by a random id its browser made. It is nobody's until its
 * player is logged in (`accounts.ts`); then it goes on the board under the
 * account's name, one dive a day.
 */

/** For the trip to the server: an answer sent on the last second still counts. */
const GRACE_MS = 4_000;
/** Rows a board shows; your own is added below them when you are further down. */
const BOARD_ROWS = 25;

const RUN_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const countKey = (day: string, round: number) => `deep-cut:${day}:${round}`;
const asCounts = (picks: Record<string, number>): Counts => ({
  total: Object.values(picks).reduce((a, b) => a + b, 0),
  picks,
});

/** Today's, or yesterday's for someone who began before midnight. */
export function mustBeOpen(day: string): void {
  if (day !== dayKey() && day !== addDays(dayKey(), -1)) throw new HttpError(400, 'That day is closed');
}

function runId(value: unknown): string {
  if (typeof value !== 'string' || !RUN_ID.test(value)) throw new HttpError(400, 'Not a dive');
  return value;
}

function roundNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value >= ROUNDS) {
    throw new HttpError(400, 'Not a question');
  }
  return value;
}

/** The right answers to each of a day's questions, worked out once. Two days are ever open. */
const answerSets = new Map<string, Promise<Answer[][]>>();
function answersOn(day: string): Promise<Answer[][]> {
  let made = answerSets.get(day);
  if (!made) {
    made = Promise.all([loadRoster(), loadFacts(), loadOrgs()]).then(([roster, facts, orgs]) =>
      questionsFor(day).map((question) => answersFor(question, { roster, facts, orgs }, day)),
    );
    made.catch(() => answerSets.delete(day));
    answerSets.set(day, made);
    while (answerSets.size > 3) answerSets.delete(answerSets.keys().next().value!);
  }
  return made;
}

/** Every question's picks that day, in order. */
export async function dayCounts(store: Store, day: string): Promise<{ rounds: Counts[] }> {
  const rounds = await Promise.all(Array.from({ length: ROUNDS }, (_, round) => store.counts(countKey(day, round))));
  return { rounds: rounds.map(asCounts) };
}

async function runOf(store: Store, id: string, day: string): Promise<DeepCutRun | null> {
  const run = await store.deepCutRun(id);
  if (run && run.day !== day) throw new HttpError(409, 'That dive is from another day');
  return run;
}

/**
 * A question came on screen: its clock starts, once. Questions the server never
 * heard about (a dropped request) are passed over as unanswered; one already
 * passed cannot be opened again.
 */
export async function startRound(store: Store, day: string, body: Record<string, unknown>): Promise<void> {
  const id = runId(body.run);
  const round = roundNumber(body.round);
  const run = (await runOf(store, id, day)) ?? { id, day, account: null, name: null, points: 0, closed: false, at: '', rounds: [] };
  if (round === run.rounds.length - 1) return;
  if (run.closed || round < run.rounds.length) throw new HttpError(409, 'That question is over');
  const rounds = [...run.rounds];
  while (rounds.length < round) rounds.push({ started: 0, pick: null, points: 0 });
  rounds.push({ started: Date.now(), pick: null, points: 0 });
  await store.saveDeepCutRun({ ...run, rounds, at: new Date().toISOString() });
}

/** A right answer: counted once per dive, scored, and the question's counts sent back with the points. */
export async function answerRound(
  store: Store,
  day: string,
  body: Record<string, unknown>,
): Promise<Counts & { points: number; share: number }> {
  const id = runId(body.run);
  const round = roundNumber(body.round);
  const run = await runOf(store, id, day);
  const open = run?.rounds[round];
  if (!run || !open || run.closed || round !== run.rounds.length - 1 || open.pick) {
    throw new HttpError(409, 'That question is not open');
  }
  if (Date.now() > open.started + SECONDS * 1000 + GRACE_MS) throw new HttpError(409, 'Out of time');
  const answers = (await answersOn(day))[round];
  const pick = answers.find((answer) => answer.player.id === body.pick)?.player.id;
  if (!pick) throw new HttpError(422, 'Not a right answer');
  const key = countKey(day, round);
  await store.bump(key, pick);
  const counts = asCounts(await store.counts(key));
  const share = shareOf(pick, answers, counts);
  const points = pointsOf(pick, answers, counts);
  const rounds = run.rounds.map((r, i) => (i === round ? { ...r, pick, points } : r));
  await store.saveDeepCutRun({
    ...run,
    rounds,
    points: rounds.reduce((n, r) => n + r.points, 0),
    at: new Date().toISOString(),
  });
  return { ...counts, points, share };
}

export interface BoardRow {
  rank: number;
  name: string;
  points: number;
  you?: true;
}

export interface Board {
  players: number;
  rows: BoardRow[];
  /**
   * Your own dive when it was sent along and is finished: its place, or the one
   * it would take. `off`: it was on the board and taken off, so it does not go
   * back on by itself.
   */
  you: {
    rank: number;
    name: string | null;
    points: number;
    /** Each question's points as they stand, null where no answer of yours arrived. */
    rounds: (number | null)[];
    off?: true;
  } | null;
}

/**
 * A dive's points by the day's picks so far, rather than by the picks there
 * were when each answer came in: early and late divers are scored alike, and
 * the scores stand once the day's last answer is in.
 */
async function scorer(store: Store, day: string): Promise<(run: DeepCutRun) => { points: number; rounds: (number | null)[] }> {
  const [answers, { rounds: counts }] = await Promise.all([answersOn(day), dayCounts(store, day)]);
  const scores = answers.map((each, round) => scoresFor(each, counts[round]));
  return (run) => {
    // An answer the data no longer has (an old day, after an update) keeps the points it was given.
    const rounds = run.rounds.map((r, i) => (r.pick ? (scores[i]?.get(r.pick) ?? r.points) : null));
    return { points: rounds.reduce<number>((n, points) => n + (points ?? 0), 0), rounds };
  };
}

/** The day's board, deepest first; level scores share a rank, the earlier one on top. */
export async function boardFor(store: Store, day: string, id?: unknown, limit = BOARD_ROWS): Promise<Board> {
  const score = await scorer(store, day);
  const runs = (await store.deepCutBoard(day)).map((run) => ({ ...run, points: score(run).points })).sort((a, b) => b.points - a.points || (a.at < b.at ? -1 : 1));
  const rankOf = (points: number) => 1 + runs.filter((run) => run.points > points).length;
  const mine = id === undefined ? null : await runOf(store, runId(id), day);
  const now = mine && score(mine);
  const rows = runs.map((run) => ({
    rank: rankOf(run.points),
    name: run.name!,
    points: run.points,
    ...(run.id === mine?.id ? { you: true as const } : {}),
  }));
  return {
    players: runs.length,
    rows: rows.filter((row, i) => i < limit || row.you),
    you:
      mine && now && mine.rounds.length === ROUNDS
        ? {
            rank: rankOf(now.points),
            name: mine.name,
            points: now.points,
            rounds: now.rounds,
            ...(mine.name === null && (mine.account || mine.removed) ? { off: true as const } : {}),
          }
        : null,
  };
}

/** Puts a finished dive on the board under its player's name. */
export async function joinBoard(store: Store, day: string, id: unknown, account: Account | null): Promise<void> {
  if (!account) throw new HttpError(401, 'Log in to join the leaderboard');
  const run = await runOf(store, runId(id), day);
  if (!run || run.rounds.length < ROUNDS) throw new HttpError(409, 'Finish the dive first');
  if (run.removed || account.banned) throw new HttpError(403, 'This dive cannot be on the board');
  if (run.account && run.account !== account.id) throw new HttpError(409, 'This dive belongs to another account');
  // Closed: with a place on the board, the last question takes no more answers.
  if (!(await store.saveDeepCutRun({ ...run, account: account.id, name: account.name, closed: true }))) {
    throw new HttpError(409, 'Your account already has a dive that day, and only the first one counts');
  }
}

/** Takes a dive off the board. The dive's id is enough: it is the browser that played it. */
export async function leaveBoard(store: Store, day: string, id: unknown): Promise<void> {
  const run = await runOf(store, runId(id), day);
  if (run?.name) await store.saveDeepCutRun({ ...run, name: null });
}

/** The owner takes a dive off a board for good, and with `ban` its account off every board, past and to come. */
export async function removeName(store: Store, day: string, name: unknown, ban: boolean): Promise<boolean> {
  const run = (await store.deepCutBoard(day)).find((each) => each.name === name);
  if (!run) return false;
  await store.saveDeepCutRun({ ...run, name: null, removed: true });
  const account = ban && run.account ? await store.account(run.account) : null;
  if (account) {
    await store.saveAccount({ ...account, banned: true });
    await store.clearDeepCutName(account.id);
    await store.dropHigherLower(account.id);
  }
  return true;
}
