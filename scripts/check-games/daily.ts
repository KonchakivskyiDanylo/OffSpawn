import * as wordle from '@/games/wordle/engine';
import * as career from '@/games/career-path/engine';
import * as tenaball from '@/games/tenaball/engine';
import { buildCriteria as buildListCriteria } from '@/games/list/criteria';
import * as contextinho from '@/games/contextinho/engine';
import * as daily from '@/daily/day';
import * as dailyProgress from '@/daily/progress';
import { clueGrid, clueResult, snapClues } from '@/daily/clue-round';
import { knownPlayers } from '@/daily/fame';
import { freezeDay, generateDaily, missingFrom, playersIn } from '@/daily/generate';
import { DAILY_FROM, DAILY_GAMES, gamesOn, isDailyOn, LIVE_DAILY, puzzleId, type DailySet } from '@/daily/types';
import * as hlDaily from '@/games/higher-lower/daily';
import * as cxDaily from '@/games/contextinho/daily';
import { SECRET_GAMES } from '@/daily/generate';
import * as wordleDaily from '@/games/wordle/daily';
import * as careerDaily from '@/games/career-path/daily';
import * as whoDaily from '@/games/who-are-ya/daily';
import * as tenaballDaily from '@/games/tenaball/daily';
import * as listDaily from '@/games/list/daily';
import * as reuse from '@/daily/reuse';
import * as tttDaily from '@/games/tic-tac-toe/daily';
import { check, facts, majors, notes, orgs, rankings, roster, skipped, socials, teammates } from './setup';

// ------------------------------------------------------------ 12c. the daily puzzles
// The day turns over at midnight in Berlin, summer time or not; a month of days
// in a row comes out whole, never repeats a secret or a board, and every
// puzzle rebuilds into a round the perfect player can finish.
{
  check(daily.dayKey(Date.parse('2026-10-04T21:59:00Z')) === '2026-10-04', 'daily: 23:59 CEST is not still the 4th');
  check(daily.dayKey(Date.parse('2026-10-04T22:00:00Z')) === '2026-10-05', 'daily: 00:00 CEST is not the 5th');
  check(daily.dayKey(Date.parse('2026-12-01T22:59:00Z')) === '2026-12-01', 'daily: 23:59 CET is not still the 1st');
  check(daily.dayKey(Date.parse('2026-12-01T23:00:00Z')) === '2026-12-02', 'daily: 00:00 CET is not the 2nd');
  check(daily.startOf('2026-10-26') === Date.parse('2026-10-25T23:00:00Z'), 'daily: the day after summer time ends starts at the wrong hour');
  check(daily.startOf('2027-03-29') === Date.parse('2027-03-28T22:00:00Z'), 'daily: the day after summer time starts begins at the wrong hour');
  const evening = Date.parse('2026-10-25T22:30:00Z');
  check(daily.msUntilNextDay(evening) === 30 * 60_000, `daily: half an hour to midnight read ${daily.msUntilNextDay(evening)}ms`);
  check(daily.puzzleNumber(daily.DAILY_START) === 1 && daily.puzzleNumber(daily.addDays(daily.DAILY_START, 9)) === 10, 'daily: puzzle numbers are off');
  // Each game counts from its own first day: Fortnitedle's #1 is 19 Oct, the day Tenite was on #15.
  check(
    daily.puzzleNumber(DAILY_FROM.wordle, 'wordle') === 1 &&
      daily.puzzleNumber(DAILY_FROM.wordle, 'tenaball') === daily.puzzleNumber(DAILY_FROM.wordle) &&
      daily.puzzleDay(3, 'higher-lower') === daily.addDays(DAILY_FROM['higher-lower'], 2),
    'daily: a game does not number its puzzles from its own first day',
  );
  if (LIVE_DAILY.length > 0) {
    check(
      gamesOn(daily.addDays(DAILY_FROM.wordle, -1)).every((game) => DAILY_FROM[game] < DAILY_FROM.wordle) &&
        gamesOn(DAILY_FROM.wordle).includes('wordle') &&
        !gamesOn(DAILY_FROM.wordle).includes('tic-tac-toe'),
      'daily: a day has a puzzle for a game that had not started, or for Box Fight',
    );
  } else {
    // Dailies switched off (12 Nov 2026): no day serves a puzzle and every game plays
    // unlimited. The machinery below is still built and checked, through DAILY_GAMES.
    const someday = daily.addDays(daily.DAILY_START, 400);
    check(
      gamesOn(someday).length === 0 && DAILY_GAMES.every((game) => !isDailyOn(game, someday)),
      'daily: dailies are off, but a day still serves a puzzle',
    );
  }

  // Streaks count days played in a row, up to today or, before today's is played, yesterday.
  const days = ['2026-10-01', '2026-10-02', '2026-10-03', '2026-10-05'];
  const streak = (today: string) => dailyProgress.statsOf(days, today);
  check(streak('2026-10-05').streak === 1 && streak('2026-10-06').streak === 1 && streak('2026-10-07').streak === 0, 'daily: the streak does not count up to today or yesterday');
  check(streak('2026-10-04').streak === 3 && streak('2026-10-05').best === 3, 'daily: the streak or best run is miscounted');

  // The archive: a day's round survives the next day starting, an earlier day
  // played late is kept beside it, and a late day counts as played but never
  // mends a streak. Run against a stand-in localStorage.
  {
    const store = new Map<string, string>();
    const g = globalThis as { window?: unknown };
    g.window = {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => void store.set(key, String(value)),
        removeItem: (key: string) => void store.delete(key),
      },
    };
    try {
      const [d5, d6, d7] = ['2026-10-05', '2026-10-06', '2026-10-07'];
      const at = (day: string, board: string) => dailyProgress.savedRound<{ n: number }>('tenaball', day, { board })?.n;
      dailyProgress.saveRound('tenaball', d6, { board: 'six' }, { n: 6 });
      dailyProgress.saveRound('tenaball', d7, { board: 'seven' }, { n: 7 });
      check(at(d6, 'six') === 6 && at(d7, 'seven') === 7, `daily archive: a round was lost when the next day began (${at(d6, 'six')}, ${at(d7, 'seven')})`);
      dailyProgress.saveRound('tenaball', d5, { board: 'five' }, { n: 5 });
      dailyProgress.saveRound('tenaball', d5, { board: 'five' }, { n: 55 });
      check(at(d5, 'five') === 55 && at(d6, 'six') === 6 && at(d7, 'seven') === 7, 'daily archive: an earlier day played late overwrote another');
      check(at(d5, 'other') === undefined, 'daily archive: a round came back onto a different puzzle');
      check([d5, d6, d7].every((day) => dailyProgress.savedDays('tenaball').has(day)), 'daily archive: savedDays misses a day');

      dailyProgress.logResult('tenaball', d6, { outcome: 'won', score: '10/10' });
      dailyProgress.logResult('tenaball', d7, { outcome: 'lost', score: '4/10' });
      dailyProgress.logResult('tenaball', d5, { outcome: 'won', score: '9/10' }, true);
      dailyProgress.logResult('tenaball', d5, { outcome: 'lost', score: '0/10' });
      const log = dailyProgress.readLog('tenaball');
      check(log[d5]?.late === true && log[d5].score === '9/10' && !log[d6]?.late, 'daily archive: a late day is not marked late, or was logged twice');
      const stats = dailyProgress.gameStats(log, d7);
      check(stats.played === 3 && stats.won === 2 && stats.streak === 2 && stats.best === 2, `daily archive: late day miscounted — ${JSON.stringify(stats)}`);
    } finally {
      delete g.window;
    }
  }

  if (facts && orgs && rankings && majors && teammates) {
    const data = { roster, majors, teammates, facts, orgs, rankings, socials };
    const byId = new Map(roster.players.map((player) => [player.id, player]));
    const lists = buildListCriteria(roster, facts, null, orgs, teammates, socials);
    const history: DailySet[] = [];
    let day = daily.DAILY_START;
    const DAYS = 30;
    for (let i = 0; i < DAYS; i++, day = daily.addDays(day, 1)) {
      const set = generateDaily(day, data, history, DAILY_GAMES);
      history.push(set);
      const p = set.puzzles;
      const missing = DAILY_GAMES.filter((game) => !p[game]);
      check(missing.length === 0, `daily ${day}: no puzzle for ${missing.join(', ')}`);
      if (i === 0) {
        check(JSON.stringify(generateDaily(day, data, [], DAILY_GAMES)) === JSON.stringify(set), `daily ${day}: two makings of the same day differ`);
      }

      // Fortnitedle: the answer typed straight away wins in one, and shares one row.
      const w = p.wordle && wordleDaily.restoreDaily(p.wordle, roster, null);
      check(Boolean(w), `daily ${day}: Fortnitedle did not rebuild`);
      if (w) {
        const won = wordle.submitGuess(w, w.answer);
        check(won.ok && won.state.status === 'won' && wordleDaily.result(won.ok ? won.state : w).score === '1/6', `daily ${day}: Fortnitedle's answer did not win in one`);
        if (won.ok) check(wordleDaily.shareGrid(won.state).join('') === '🟩'.repeat(w.answer.length), `daily ${day}: Fortnitedle's share grid is wrong`);
      }

      // Career Path and Who Are Ya: the descriptor's clues come back in order, and a saved round comes back too.
      const cp = p['career-path'] && careerDaily.restoreDaily(p['career-path'], majors, byId, null);
      check(Boolean(cp) && cp!.clues.map((c) => c.result.tournament.name).join('|') === p['career-path']!.clues.join('|'), `daily ${day}: Career Path did not rebuild its clues`);
      if (cp) {
        const skipped = career.revealNext(cp);
        const back = careerDaily.restoreDaily(p['career-path']!, majors, byId, snapClues(skipped));
        check(back?.revealed === 2, `daily ${day}: a saved Career Path round did not come back`);
        const solved = career.submitGuess(skipped, cp.secret);
        check(clueResult(solved).score === `2/${cp.clues.length}` && clueGrid(solved)[0].startsWith('⬛🟩'), `daily ${day}: Career Path's result reads ${clueResult(solved).score} ${clueGrid(solved).join('/')}`);
      }
      const wy = p['who-are-ya'] && whoDaily.restoreDaily(p['who-are-ya'], teammates, byId, null);
      check(Boolean(wy) && wy!.clues.map((c) => c.player.id).join('|') === p['who-are-ya']!.clues.join('|'), `daily ${day}: Who Are Ya did not rebuild its clues`);

      // No secret player twice on one day — the one-player games only (Tenite's names do not count).
      const secrets = DAILY_GAMES.flatMap((game) => playersIn(game, p[game]));
      check(
        secrets.length === SECRET_GAMES.length && new Set(secrets).size === secrets.length,
        `daily ${day}: one player is the secret in two games`,
      );

      // Contextinho: a secret with a career on record, a round that comes back
      // from a save, and the answer guessed first scores one guess, a 🎯.
      const cx = p.contextinho && cxDaily.restoreDaily(p.contextinho, byId, null);
      check(
        Boolean(cx) && majors.resultsFor(cx!.secret.id).length + facts.earlyResultsFor(cx!.secret.id).length >= cxDaily.DAILY_MIN_EVENTS,
        `daily ${day}: Contextinho did not rebuild, or its secret has too little on record`,
      );
      if (cx) {
        const other = roster.players.find((player) => player.id !== cx.secret.id && player.region === cx.secret.region)!;
        const once = contextinho.submitGuess(cx, other, true);
        const back = cxDaily.restoreDaily(p.contextinho!, byId, cxDaily.snapshot(once));
        check(back?.guesses.length === 1 && back.hints === 1 && back.guesses[0].player.id === other.id, `daily ${day}: a saved Contextinho round did not come back`);
        const won = contextinho.submitGuess(cx, cx.secret);
        const ranking = contextinho.rankAll(cx.secret, roster.players, contextinho.DEFAULT_WEIGHTS, { teammates, orgs, facts, majors });
        check(
          cxDaily.result(won).score === '1 guess' && cxDaily.shareGrid(won, ranking).join('') === '🎯',
          `daily ${day}: Contextinho's answer reads ${cxDaily.result(won).score} ${cxDaily.shareGrid(won, ranking).join('/')}`,
        );
      }

      // Higher or Lower: ten pairs of well-known players that rebuild, play to
      // the end through a wrong answer, come back from a snapshot, and pin.
      const hl = p['higher-lower'] && hlDaily.restoreDaily(p['higher-lower'], byId, null);
      check(
        Boolean(hl) && hlDaily.pairsIn(hl!) === hlDaily.DAILY_ROUNDS && hl!.chain.every((player) => knownPlayers(roster).has(player.id)),
        `daily ${day}: Higher or Lower did not rebuild ten pairs of well-known players`,
      );
      if (hl) {
        let perfect = hl;
        for (let i = 0; i < hlDaily.pairsIn(hl); i++) perfect = hlDaily.answer(perfect, hlDaily.truthAt(hl, i));
        check(
          hlDaily.finished(perfect) && hlDaily.result(perfect).score === '10/10' && hlDaily.result(perfect).outcome === 'won' &&
            hlDaily.shareGrid(perfect).join('') === '🟩'.repeat(10),
          `daily ${day}: Higher or Lower's right answers read ${hlDaily.result(perfect).score} ${hlDaily.shareGrid(perfect).join('/')}`,
        );
        const opposite = (answer: string) => (answer === 'higher' ? 'lower' : 'higher');
        const slipped = hlDaily.answer(hl, opposite(hlDaily.truthAt(hl, 0)));
        check(!hlDaily.finished(slipped) && !hlDaily.rightAt(slipped, 0), `daily ${day}: a wrong Higher or Lower answer ended the day`);
        const back = hlDaily.restoreDaily(p['higher-lower']!, byId, hlDaily.snapshot(slipped));
        check(back?.answers.length === 1 && hlDaily.scoreOf(back) === 0, `daily ${day}: a saved Higher or Lower round did not come back`);
        const ties = hl.chain.slice(1).filter((_player, i) => hlDaily.truthAt(hl, i) === 'equal').length;
        check(hl.category === 'fncsWins' || ties === 0, `daily ${day}: Higher or Lower dealt a tie on ${hl.category}`);
        const pinned = hlDaily.freezeDaily(p['higher-lower']!, roster);
        check(
          Boolean(pinned?.frozen) && pinned!.frozen!.length === hl.chain.length && hlDaily.freezeDaily(pinned!, roster) === null &&
            puzzleId(pinned) === puzzleId(p['higher-lower']),
          `daily ${day}: Higher or Lower did not pin its numbers, pinned twice, or would orphan a saved round`,
        );
        if (pinned?.frozen && hl.category !== 'age') {
          // The pinned numbers win over today's data: turn the first pair round and the answer turns with it.
          const frozen = [...pinned.frozen];
          [frozen[0], frozen[1]] = [frozen[1], frozen[0]];
          const swapped = hlDaily.restoreDaily({ ...pinned, frozen }, byId, null)!;
          check(hlDaily.truthAt(swapped, 0) !== hlDaily.truthAt(hl, 0) || frozen[0] === frozen[1], `daily ${day}: a pinned Higher or Lower day rebuilt from today's data`);
        }
      }

      // Tenaball: rebuilds, and a snapshot taken mid-round comes back the same.
      const tb = p.tenaball && tenaballDaily.restoreDaily(p.tenaball, rankings, roster, socials, majors, null, facts);
      check(
        Boolean(tb) && tb!.difficulty === 'hard' && tb!.lives === tenaball.DAILY_LIVES && tb!.maxLives === tenaball.DAILY_LIVES,
        `daily ${day}: Tenaball did not rebuild on Hard with ${tenaball.DAILY_LIVES} lives`,
      );
      if (tb) {
        const first = tenaball.slotsIn(tb)[0].members[0];
        const one = tenaball.applyGuess(tb, first.key, first.label).state;
        const wrong = tenaball.applyGuess(one, '__nobody__', 'Nobody').state;
        const back = tenaballDaily.restoreDaily(p.tenaball!, rankings, roster, socials, majors, tenaballDaily.snapshot(wrong), facts);
        check(back?.lives === wrong.lives && back?.found.size === wrong.found.size && tenaball.namedIn(back, 1).has(first.key), `daily ${day}: a saved Tenaball round did not come back`);
        const grid = tenaballDaily.shareGrid(wrong);
        check(grid.length === 3, `daily ${day}: Tenaball's share grid is not two rows and the lives`);
        check([...grid[2]].filter((ch) => ch === '🖤').length === 1, `daily ${day}: Tenaball's share grid does not show one life lost`);
        // A round saved on the old three lives: still going, it gets the two new
        // ones; finished, it keeps its hearts out of three.
        const old = { ...tenaballDaily.snapshot(wrong), lives: 2, maxLives: undefined };
        const resumed = tenaballDaily.restoreDaily(p.tenaball!, rankings, roster, socials, majors, old, facts);
        check(resumed?.lives === 4 && resumed.maxLives === tenaball.DAILY_LIVES, `daily ${day}: an old three-life Tenaball round did not get its two new lives`);
        const ended = tenaballDaily.restoreDaily(p.tenaball!, rankings, roster, socials, majors, { ...old, lives: 0, status: 'lost' }, facts);
        check(ended?.lives === 0 && ended.maxLives === tenaball.HARD_LIVES, `daily ${day}: a finished three-life Tenaball round changed its hearts`);

        // Pinned on its day: the board plays from the descriptor, whatever the
        // data says later, and a round saved before the pin still comes back.
        const pinned = tenaballDaily.freezeDaily(p.tenaball!, rankings, roster, socials, majors, day, facts)!;
        check(
          Boolean(pinned?.frozen) && tenaballDaily.freezeDaily(pinned, rankings, roster, socials, majors, day, facts) === null,
          `daily ${day}: Tenite's board did not pin, or pinned twice`,
        );
        const moved = { ...pinned.frozen!, rows: pinned.frozen!.rows.map((row, i) => (i === 0 ? { ...row, display: 'pinned' } : row)) };
        const fromPin = tenaballDaily.restoreDaily({ ...pinned, frozen: moved }, rankings, roster, socials, majors, null, facts);
        check(fromPin?.board.rows[0].display === 'pinned', `daily ${day}: a pinned Tenite day rebuilt from today's data`);
        check(
          !pinned.frozen!.id.startsWith('tournament:') ? pinned.frozen!.asOf !== undefined : pinned.frozen!.asOf === undefined,
          `daily ${day}: Tenite's pinned board ${pinned.frozen!.id} has the wrong "as of"`,
        );
        check(
          puzzleId(pinned) === puzzleId(p.tenaball) && puzzleId(pinned) === puzzleId(JSON.parse(JSON.stringify(p.tenaball))),
          `daily ${day}: pinning Tenite's board would orphan a round saved before it`,
        );
      }

      // List: the list exists and fits the daily's bounds.
      const list = p.list && lists.find((entry) => entry.id === p.list!.list);
      check(Boolean(list) && list!.answers.length >= 10 && list!.answers.length <= 60, `daily ${day}: List's list is missing or out of bounds`);

      // Tic Tac Toe: the six rules rebuild a grid nine different players can fill.
      const tt = p['tic-tac-toe'] && tttDaily.restoreDaily(p['tic-tac-toe'], roster, facts, orgs, socials, byId, null);
      check(Boolean(tt) && tt!.difficulty === tttDaily.DAILY_LEVEL, `daily ${day}: Tic Tac Toe did not rebuild`);
      if (tt) check(tt.board.candidates.flat().every((cell) => cell.length >= 1), `daily ${day}: Tic Tac Toe has an empty cell`);
    }
    // Higher or Lower changes category every day, and a player sits out a week at least.
    const categories = history.map((set) => set.puzzles['higher-lower']?.category);
    check(categories.every((category, i) => i === 0 || category !== categories[i - 1]), `daily: Higher or Lower had one category two days running`);
    const hlAgain = history.flatMap((set, i) =>
      (set.puzzles['higher-lower']?.players ?? []).filter((id) =>
        history.slice(Math.max(0, i - 7), i).some((before) => before.puzzles['higher-lower']?.players.includes(id)),
      ),
    );
    check(hlAgain.length === 0, `daily: Higher or Lower brought back ${hlAgain.slice(0, 3).join(', ')} within a week`);
    // A daily that starts later is filled into a day already kept: the kept
    // puzzle stays, and the new ones keep clear of its players.
    {
      const later = daily.addDays(day, 1);
      const kept = generateDaily(later, data, history, ['tenaball']);
      const filled = generateDaily(later, data, history, missingFrom(kept), kept);
      const live = gamesOn(later);
      const owners = live.flatMap((game) => playersIn(game, filled.puzzles[game]));
      check(
        puzzleId(filled.puzzles.tenaball) === puzzleId(kept.puzzles.tenaball) &&
          live.every((game) => filled.puzzles[game]) &&
          new Set(owners).size === owners.length,
        `daily ${later}: filling in a kept day changed it, missed a game, or put a player in two games`,
      );
      // Pinning a day pins Tenite's board, and Higher or Lower's numbers too.
      const withPairs = generateDaily(later, data, history, ['higher-lower'], filled);
      const frozenDay = freezeDay(withPairs, data, later);
      check(
        Boolean(frozenDay?.puzzles.tenaball?.frozen && frozenDay.puzzles['higher-lower']?.frozen),
        `daily ${later}: pinning a day did not pin both Tenite's board and Higher or Lower's numbers`,
      );
    }
    const window = (game: 'wordle' | 'career-path' | 'who-are-ya' | 'contextinho') => history.map((set) => set.puzzles[game]?.secret);
    const allSecrets = [...window('wordle'), ...window('career-path'), ...window('who-are-ya'), ...window('contextinho')];
    check(new Set(allSecrets).size === allSecrets.length, `daily: a secret player came back within ${DAYS} days`);
    const boards = history.map((set) => set.puzzles.tenaball?.board);
    const listIds = history.map((set) => set.puzzles.list?.list);
    check(new Set(boards).size === DAYS && new Set(listIds).size === DAYS, `daily: a Tenaball board or a List came back within ${DAYS} days`);
    // Neighbouring days look different: no kind twice within KIND_GAP days, no Tenaball family within FAMILY_GAP.
    const boardById = new Map(tenaballDaily.dailyBoards(rankings, roster, socials, majors, facts).map((board) => [board.id, board]));
    const listById = new Map(lists.map((entry) => [entry.id, entry]));
    const clashes = (ids: (string | undefined)[], key: (id: string) => string | null, gap: number) =>
      ids.flatMap((id, i) =>
        ids.slice(Math.max(0, i - gap), i).flatMap((before, k) => {
          const a = id && key(id);
          return a && before && key(before) === a ? [`${history[Math.max(0, i - gap) + k].day}/${history[i].day} ${a}`] : [];
        }),
      );
    const near = [
      ...clashes(boards, (id) => tenaballDaily.kindOf(boardById.get(id)!), reuse.KIND_GAP),
      ...clashes(boards, (id) => tenaballDaily.familyOf(boardById.get(id)!), reuse.FAMILY_GAP),
      ...clashes(listIds, (id) => listDaily.kindOf(listById.get(id)!), reuse.KIND_GAP),
    ];
    check(near.length === 0, `daily: neighbouring days look alike — ${near.slice(0, 4).join('; ')}`);
    // A board with the same answers rests SAME_REST days, a changed one CHANGED_REST.
    {
      const same = (days: number) => reuse.resting([{ daysAgo: days, id: 'b', sig: 'x' }], () => 'x', Infinity).has('b');
      const moved = (days: number) => reuse.resting([{ daysAgo: days, id: 'b', sig: 'x' }], () => 'y', Infinity).has('b');
      check(
        same(reuse.SAME_REST) && !same(reuse.SAME_REST + 1) && moved(reuse.CHANGED_REST) && !moved(reuse.CHANGED_REST + 1),
        'daily: a board does not come back after its rest',
      );
    }
    const onStatus = boards.filter((id) => id && /(^|[-:])active([-:]|$)/.test(id));
    check(onStatus.length === 0, `daily: Tenaball boards that rank on active status — ${onStatus.join(', ')}`);
    const known = knownPlayers(roster);
    const famous = allSecrets.filter((id) => known.has(id!)).length;
    check(famous === allSecrets.length, `daily: ${allSecrets.length - famous} secret players are not well known`);
    notes.push(`daily: ${DAYS} days made — ${new Set(allSecrets).size} different secret players, ${allSecrets.filter((id) => byId.get(id!)?.tier === 'easy').length} of them famous`);
  } else {
    skipped.push('daily puzzles (needs facts, orgs, rankings, career_path and teammates)');
  }
}
