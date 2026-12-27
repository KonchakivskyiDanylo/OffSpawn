import { type FunnelCount, type RoundRecord, type Stored } from './types';
import { type Count, type Dashboard, type Filter, matches, mix, of, outcomesOf, tally } from './aggregate/shared';
import { DAY, readable, traffic } from './aggregate/traffic';
import {
  bingo,
  cashOut,
  clueGames,
  connections,
  duoMatch,
  griefer,
  higherLower,
  linkUp,
  list,
  overview,
  pyramid,
  secrets,
  standings,
  tenaball,
  ticTacToe,
  trivia,
  wordleModes,
} from './aggregate/games';

export * from './aggregate/shared';
export { readSince } from './aggregate/traffic';
export * from './aggregate/players';

/**
 * Stored rounds -> the numbers on `/analytics`.
 *
 * Pure, and run on the server at request time, so the dashboard is always
 * live and there is no second copy of the data to keep in step. Every record
 * is read defensively: an old build or a hand-crafted POST can send anything,
 * and one bad row must cost that row, not the page.
 *
 * What each game reports follows the list of questions the dashboard was
 * built to answer — see the comment on each section of `aggregate/games.ts`.
 */

function series(rounds: Stored<RoundRecord>[], now: Date, allTime: boolean): Dashboard['series'] {
  const byDay = new Map<string, number>();
  for (const round of rounds) tally(byDay, String(round.at).slice(0, 10));
  const first = rounds.length ? Date.parse(rounds[0].at) : now.getTime();
  const span = allTime ? Math.min(180, Math.max(30, Math.ceil((now.getTime() - first) / DAY) + 1)) : 30;
  const out: Dashboard['series'] = [];
  for (let i = span - 1; i >= 0; i--) {
    const day = new Date(now.getTime() - i * DAY).toISOString().slice(0, 10);
    out.push({ day, rounds: byDay.get(day) ?? 0 });
  }
  return out;
}

/** Every value a filter field takes in these rounds, most used first. */
function options(rounds: Stored<RoundRecord>[]): Dashboard['options'] {
  const all = mix(rounds);
  const labels = (counts: Count[]) => counts.map((c) => c.label);
  return {
    events: labels(all.events),
    regions: labels(all.regions),
    difficulty: labels(all.difficulty),
    level: labels(all.level),
  };
}

/**
 * The whole dashboard for `rounds`.
 *
 * `rounds` may reach further back than `days` — see `readSince` — because the
 * daily chart always shows a month; everything else is cut to the range. The
 * filter applies to all of it, the dropdowns' `options` aside, which are read
 * off everything in range so a filter can always be widened again.
 *
 * Counting takes only a round's heading. What happened in it (`r`) is read
 * from `detail` alone, for the per-game tables: the server passes headings for
 * every round and whole rounds for the one game a page shows, or none. Left
 * out, `rounds` are whole and serve for both.
 */
export function aggregate(
  rounds: Stored<RoundRecord>[],
  {
    now = new Date(),
    days = 0,
    filter = {},
    funnel = [],
    detail = rounds,
  }: { now?: Date; days?: number; filter?: Filter; funnel?: FunnelCount[]; detail?: Stored<RoundRecord>[] } = {},
): Dashboard {
  const since = days > 0 ? now.getTime() - days * DAY : -Infinity;
  const readableRounds = readable(rounds);
  const recent = (round: Stored<RoundRecord>) => Date.parse(round.at) >= since || !round.at;
  const inRange = readableRounds.filter(recent);
  const passes = (round: Stored<RoundRecord>) => matches(round.body, filter);
  const valid = inRange.filter(passes);
  const whole = detail === rounds ? valid : readable(detail).filter((round) => recent(round) && passes(round));
  const daily = series(readableRounds.filter(passes), now, days <= 0);

  return {
    generated: now.toISOString(),
    range: days,
    filter,
    traffic: traffic(funnel, readableRounds, { now, days, filter, span: daily.map((d) => d.day) }),
    rounds: valid.length,
    outcomes: outcomesOf(valid),
    series: daily,
    mix: mix(valid),
    options: options(inRange),
    games: overview(valid),
    wordle: secrets(of(whole, 'wordle')),
    wordleModes: wordleModes(of(whole, 'wordle')),
    guessThePlayer: secrets(of(whole, 'guess-the-player')),
    careerPath: clueGames(of(whole, 'career-path')),
    whoAreYa: clueGames(of(whole, 'who-are-ya')),
    tenaball: tenaball(of(whole, 'tenaball')),
    list: list(of(whole, 'list')),
    pyramid: pyramid(of(whole, 'pyramid')),
    bingo: bingo(of(whole, 'bingo')),
    curveball: clueGames(of(whole, 'curveball')),
    orgChart: clueGames(of(whole, 'org-chart')),
    contextinho: secrets(of(whole, 'contextinho')),
    rewind: pyramid(of(whole, 'rewind')),
    irl: clueGames(of(whole, 'irl')),
    transferWindow: clueGames(of(whole, 'transfer-window')),
    whichLobby: clueGames(of(whole, 'which-lobby')),
    griefer: griefer(of(whole, 'impostor')),
    ticTacToe: ticTacToe(of(whole, 'tic-tac-toe')),
    connections: connections(of(whole, 'connections')),
    higherLower: higherLower(of(whole, 'higher-lower')),
    standings: standings(of(whole, 'standings')),
    cashOut: cashOut(of(whole, 'cash-out')),
    linkUp: linkUp(of(whole, 'link-up')),
    duoMatch: duoMatch(of(whole, 'duo-match')),
    trivia: trivia(of(whole, 'trivia')),
  };
}
