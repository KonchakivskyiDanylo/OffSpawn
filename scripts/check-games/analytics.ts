import { membersOf } from '@/data/liquipedia/rankings';
import { type CriteriaSource } from '@/games/shared/criteria';
import { makeRng } from '@/lib/rng';
import { aggregate, playerIndex, playerLens } from '@/analytics/aggregate';
import { MAX_RECORD_BYTES, RECORD_VERSION, type GameId, type RoundRecord, type Stored } from '@/analytics/types';
import * as hl from '@/games/higher-lower/engine';
import * as wordle from '@/games/wordle/engine';
import * as career from '@/games/career-path/engine';
import * as whoAreYa from '@/games/who-are-ya/engine';
import * as tenaball from '@/games/tenaball/engine';
import * as griefer from '@/games/impostor/engine';
import * as ttt from '@/games/tic-tac-toe/engine';
import * as connections from '@/games/connections/engine';
import * as gtp from '@/games/guess-the-player/engine';
import * as pyramid from '@/games/pyramid/engine';
import * as bingo from '@/games/bingo/engine';
import * as curveball from '@/games/curveball/engine';
import * as orgChart from '@/games/org-chart/engine';
import * as contextinho from '@/games/contextinho/engine';
import * as irl from '@/games/irl/engine';
import { submitGuess } from '@/games/shared/heart-round';
import * as transferWindow from '@/games/transfer-window/engine';
import * as whichLobby from '@/games/which-lobby/engine';
import * as rewind from '@/games/rewind/engine';
import { giveUp as clueGiveUp, guess as clueGuess, skip as clueSkip } from '@/games/shared/clue-round';
import { levelPlayers } from '@/games/shared/levels';
import { check, facts as factsFile, majors as majorsFile, notes, orgs, rankings, roster, teammates as teammatesFile } from './setup';
import { bios } from './october';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;
const majors = majorsFile;
const teammates = teammatesFile;

// --------------------------------------------------------- 13. analytics records
// One real round per game through its own engine, recorded the way the game
// records it, then aggregated — so a record that stops matching what the
// dashboard reads fails here rather than on the live page.
{
  const stored: Stored<RoundRecord>[] = [];
  const keep = <G extends GameId>(
    game: G,
    made: { outcome: RoundRecord['outcome']; r: RoundRecord<G>['r'] },
    setup: RoundRecord['setup'] = {},
  ) => {
    const body = { v: RECORD_VERSION, game, app: 'check', data: 'check', setup, ...made } as RoundRecord;
    const size = JSON.stringify(body).length;
    check(size < MAX_RECORD_BYTES, `analytics: a ${game} record is ${size} bytes`);
    stored.push({ id: stored.length + 1, at: new Date().toISOString(), body });
  };
  const pool = gtp.answerable(roster.players);
  const [secret, other] = [pool[0], pool[1]];

  // Fortnitedle: one wrong guess, then the answer.
  {
    let game = wordle.gameFor(secret);
    const first = wordle.submitGuess(game, 'Q'.repeat(game.answer.length));
    if (first.ok) game = first.state;
    const second = wordle.submitGuess(game, game.answer);
    if (second.ok) game = second.state;
    const made = wordle.record(game);
    check(made.outcome === 'won' && made.r.guesses === 2, `analytics: fortnitedle recorded ${made.outcome} in ${made.r.guesses}`);
    keep('wordle', made, { pick: 'random' });
  }

  // Guess the Player: given up after one guess.
  {
    const game = gtp.giveUp(gtp.submitGuess(gtp.gameFor(secret, 'direction'), other));
    const made = gtp.record(game);
    check(made.outcome === 'gave-up', `analytics: guess-the-player give-up recorded as ${made.outcome}`);
    keep('guess-the-player', made);
  }

  // Career Path: skip, wrong guess, right guess — and a second round given up.
  if (majors) {
    const who = majors.eligible(roster.players).find((p) => majors.resultsFor(p.id).length >= 6)!;
    let game = career.createGame(who, majors.resultsFor(who.id), 'order', majors, 'analytics')!;
    game = career.revealNext(game);
    game = career.submitGuess(game, other.id === who.id ? secret : other);
    game = career.submitGuess(game, who);
    const made = career.record(game);
    check(made.outcome === 'won', `analytics: career-path win recorded as ${made.outcome}`);
    check(
      made.r.steps.map((s) => (s.guess ? (s.correct ? 'right' : 'wrong') : 'skip')).join() === 'skip,wrong,right',
      `analytics: career-path steps read ${JSON.stringify(made.r.steps)}`,
    );
    check(
      made.r.steps.map((s) => s.clue).join() === '0,1,2',
      'analytics: career-path steps name the wrong clues',
    );
    keep('career-path', made, { pick: 'custom', region: 'Europe', mode: 'order' });
    const quit = career.record(career.giveUp(career.createGame(who, majors.resultsFor(who.id), 'order', majors, 'q')!));
    check(quit.outcome === 'gave-up', `analytics: career-path give-up recorded as ${quit.outcome}`);
    keep('career-path', quit);
  }

  // Who Are Ya: out of clues is a loss, not a give-up.
  if (teammates && facts) {
    const byId = new Map(roster.players.map((p) => [p.id, p]));
    const who = roster.players.find((p) => whoAreYa.usableClues(teammates.cluesFor(p.id, byId)).length >= 3)!;
    let game = whoAreYa.createGame(who, teammates.cluesFor(who.id, byId), 'easy', 'analytics')!;
    const wrongs = roster.players.filter((p) => p.id !== who.id);
    for (let i = 0; game.status === 'playing'; i++) game = whoAreYa.submitGuess(game, wrongs[i]);
    const made = whoAreYa.record(game);
    check(made.outcome === 'lost', `analytics: who-are-ya running out recorded as ${made.outcome}`);
    keep('who-are-ya', made);
  }

  // Tenaball: the first row found, then given up.
  if (rankings) {
    const board = rankings.boards[0];
    let game = tenaball.createGame(board, 'easy');
    for (const member of membersOf(board.rows[0])) game = tenaball.applyGuess(game, member.key, member.label).state;
    game = tenaball.giveUp(game);
    const made = tenaball.record(game);
    check(made.outcome === 'gave-up', `analytics: tenaball give-up recorded as ${made.outcome}`);
    check(
      made.r.answers.filter((a) => a.found).length === membersOf(board.rows[0]).length,
      'analytics: tenaball recorded the wrong answers as found',
    );
    keep('tenaball', made, { level: 'easy' });
  }

  // List has no engine; the record is built in the component, so build one the same way.
  keep('list', {
    outcome: 'lost',
    r: { list: { id: 'check', name: 'Check list' }, total: 3, found: [{ id: secret.id, name: secret.name }], missed: ['A', 'B'] },
  });

  if (facts && orgs) {
    const source: CriteriaSource = {
      players: roster.playersFor('medium', { minimum: 200, eligible: facts.eligible(3) }),
      facts,
      orgs,
    };

    // Griefer: one griefer picked and checked — a loss, with the misread on file.
    const round = griefer.createRound(source, 'analytics')!;
    const outsider = round.board.find((p) => !round.memberIds.has(p.id))!;
    const lost = griefer.check(griefer.toggle(griefer.createGame(round, 'all-at-once'), outsider));
    const made = griefer.record(lost);
    check(made.outcome === 'lost', `analytics: griefer loss recorded as ${made.outcome}`);
    check(
      made.r.cards.some((c) => c.player.id === outsider.id && c.picked && !c.fits),
      'analytics: griefer did not record the picked griefer',
    );
    keep('impostor', made, { mode: 'all-at-once' });

    // Tic Tac Toe: one player placed, then given up.
    const answers = roster.exactly('easy', { eligible: facts.eligible(3) });
    const board = ttt.generateBoard({ facts, orgs }, { answers, accepted: roster.players }, 'easy', 'analytics')!;
    let game = ttt.createGame(board, 'easy');
    const first = board.candidates[0][0][0];
    const placed = ttt.submit(game, first);
    game = placed.outcome.kind === 'choose' ? ttt.place(game, placed.outcome.cells[0], first).state : placed.state;
    const tt = ttt.record(ttt.giveUp(game));
    check(tt.outcome === 'gave-up' && tt.r.placed.length === 1, `analytics: tic-tac-toe recorded ${tt.outcome}, ${tt.r.placed.length} placed`);
    keep('tic-tac-toe', tt, { level: 'easy' });

    // Connections: one wrong four, then given up.
    const puzzle = connections.generatePuzzle(source, 'analytics')!;
    let cgame = connections.createGame(puzzle);
    const mixed = [...puzzle.groups[0].players.slice(0, 3), puzzle.groups[1].players[0]];
    for (const p of mixed) cgame = connections.toggle(cgame, p);
    cgame = connections.giveUp(connections.submit(cgame));
    const cm = connections.record(cgame);
    check(
      cm.outcome === 'gave-up' && cm.r.attempts.length === 1 && !cm.r.attempts[0].correct,
      `analytics: connections recorded ${cm.outcome} with ${cm.r.attempts.length} attempts`,
    );
    keep('connections', cm);
  }

  // Higher or Lower: one right, one wrong.
  {
    let game = hl.createGame(roster.players, 'earnings', 'easy', 'analytics')!;
    game = hl.nextRound(hl.submitAnswer(game, hl.correctAnswer(game)));
    game = hl.submitAnswer(game, hl.correctAnswer(game) === 'higher' ? 'lower' : 'higher');
    const made = hl.record(game);
    check(
      made.outcome === 'lost' && made.r.score === 1 && made.r.pairs.length === 2,
      `analytics: higher-lower recorded ${made.outcome}, score ${made.r.score}, ${made.r.pairs.length} pairs`,
    );
    keep('higher-lower', made, { level: 'easy', category: 'earnings' });
  }

  // Pyramid: one check with some wrong, then given up.
  if (facts) {
    const puzzle = pyramid.generatePuzzle(roster, facts, rankings, 'easy', 'analytics')!;
    let game = pyramid.createGame(puzzle, 'easy', 'analytics');
    game = pyramid.giveUp(pyramid.check(game));
    const made = pyramid.record(game);
    check(
      made.outcome === 'gave-up' && made.r.items.length === pyramid.SIZE && made.r.checks === 1,
      `analytics: pyramid recorded ${made.outcome}, ${made.r.items.length} items, ${made.r.checks} checks`,
    );
    keep('pyramid', made, { level: 'easy' });
  }

  // Bingo: one square marked, one wrong, then given up.
  if (facts && orgs) {
    const easy = roster.exactly('easy', { eligible: facts.eligible(3) });
    const board = bingo.generateBoard({ facts, orgs, teammates, roster: roster.players }, { answers: easy }, 'easy', 'analytics')!;
    let game = bingo.createGame(board, 'easy');
    while (!board.squares.some((sq) => sq.test(bingo.current(game)!))) game = bingo.skip(game);
    const first = bingo.current(game)!;
    game = bingo.place(game, board.squares.findIndex((sq) => sq.test(first)))!.state;
    const second = bingo.current(game)!;
    const wrong = board.squares.findIndex((sq, i) => !game.filled.has(i) && !sq.test(second));
    if (wrong >= 0) game = bingo.place(game, wrong)!.state;
    const made = bingo.record(bingo.giveUp(game));
    check(
      made.outcome === 'gave-up' && made.r.squares.length === bingo.SQUARES && made.r.placed.length === 1 && made.r.deck === board.deck.length,
      `analytics: bingo recorded ${made.outcome}, ${made.r.squares.length} squares, ${made.r.placed.length} placed`,
    );
    keep('bingo', made, { level: 'easy', mode: 'deck' });

    // A Timed round run out of time: the same shape, with no deck.
    const timed = bingo.generateBoard({ facts, orgs, teammates, roster: roster.players }, { answers: easy }, 'easy', 'analytics', 'timed')!;
    const skipped = bingo.skip(bingo.createGame(timed, 'easy'));
    const ran = bingo.record(bingo.tick(skipped, bingo.LEVELS.easy.seconds));
    check(
      ran.outcome === 'lost' && ran.r.deck === 0 && ran.r.dealt === 1 && ran.r.squares.length === bingo.SQUARES,
      `analytics: a timed bingo recorded ${ran.outcome}, a deck of ${ran.r.deck}, ${ran.r.dealt} dealt`,
    );
    keep('bingo', ran, { level: 'easy', mode: 'timed' });
  }

  // The October games: one round each, through their own engines.
  const stepsOf = (steps: { guess: unknown; correct: boolean }[]) =>
    steps.map((s) => (s.guess ? (s.correct ? 'right' : 'wrong') : 'skip')).join();
  {
    const who = levelPlayers(roster, 'easy', curveball.eligible)[0];
    let game = curveball.createGame(who);
    game = clueGuess(clueSkip(game), who.id === other.id ? secret : other);
    game = clueGuess(game, who);
    const made = curveball.record(game);
    check(made.outcome === 'won' && stepsOf(made.r.steps) === 'skip,wrong,right', `analytics: curveball recorded ${made.outcome}, ${stepsOf(made.r.steps)}`);
    check(made.r.clues.every((c) => /^\d{4} — /.test(c.name)), 'analytics: a curveball clue is not "year — value"');
    keep('curveball', made, { level: 'easy' });
  }
  {
    const who = levelPlayers(roster, 'easy', irl.eligible(bios))[0];
    const made = irl.record(clueGiveUp(irl.createGame(who, bios, { orgs, teammates, majors }, new Map(roster.players.map((p) => [p.id, p])))));
    check(made.outcome === 'gave-up' && made.r.clues[0].id === 'name', `analytics: irl recorded ${made.outcome}`);
    keep('irl', made, { level: 'easy' });
  }
  {
    const who = levelPlayers(roster, 'easy', transferWindow.eligible(bios))[0];
    let game = transferWindow.createGame(who, bios, orgs, facts);
    for (const wrong of roster.players.filter((p) => p.id !== who.id)) {
      if (game.status !== 'playing') break;
      game = submitGuess(game, wrong);
    }
    const made = transferWindow.record(game);
    check(made.outcome === 'lost', `analytics: transfer-window running out recorded as ${made.outcome}`);
    keep('transfer-window', made, { level: 'easy', mode: game.mode });
  }
  if (orgs) {
    const org = orgChart.orgPool(orgs, roster, 'easy')[0];
    const made = orgChart.record(submitGuess(orgChart.createGame(org, roster, bios, 'names', 'analytics'), org));
    check(made.outcome === 'won' && made.r.secret.id === org.id, `analytics: org-chart recorded ${made.outcome}`);
    keep('org-chart', made, { level: 'easy', mode: 'names' });
  }
  if (majors) {
    const lobby = whichLobby.lobbiesFor(majors, 'easy')[0];
    const made = whichLobby.record(
      clueGiveUp(whichLobby.createGame(lobby, majors, new Map(roster.players.map((p) => [p.id, p])), 'easy', 'analytics')),
    );
    check(made.outcome === 'gave-up' && made.r.secret.id === lobby.name, `analytics: which-lobby recorded ${made.outcome}`);
    check(!('lobby' in made.r.secret), 'analytics: which-lobby sent the whole lobby as the secret');
    keep('which-lobby', made, { level: 'easy' });
  }
  if (teammates) {
    const who = levelPlayers(roster, 'easy', contextinho.eligible(teammates))[0];
    const ranking = contextinho.rankAll(who, roster.players, contextinho.DEFAULT_WEIGHTS, { teammates, orgs, facts, majors });
    let game = contextinho.submitGuess(contextinho.createGame(who), who.id === other.id ? secret : other);
    const hint = contextinho.hintFor(game, ranking, ranking.size);
    if (hint) game = contextinho.submitGuess(game, hint, true);
    game = contextinho.submitGuess(game, who);
    const made = contextinho.record(game);
    check(made.outcome === 'won' && made.r.guesses[made.r.guesses.length - 1].id === who.id, `analytics: contextinho recorded ${made.outcome}`);
    check(made.r.hints === (hint ? 1 : 0), `analytics: contextinho recorded ${made.r.hints} hints`);
    keep('contextinho', made, { level: 'easy' });
  }
  if (facts) {
    const hand = rewind.deal(rewind.allMoments({ roster, facts, bios, orgs }), 'easy', makeRng('analytics'))!;
    const made = rewind.record(rewind.giveUp(rewind.check(rewind.createGame(hand, 'easy', 'analytics'))));
    check(
      made.outcome === 'gave-up' && made.r.items.length === hand.length && made.r.checks === 1,
      `analytics: rewind recorded ${made.outcome}, ${made.r.items.length} items`,
    );
    keep('rewind', made, { level: 'easy' });
  }

  // A malformed row must cost itself, not the dashboard.
  stored.push({ id: 999, at: new Date().toISOString(), body: { game: 'tenaball', r: null } as unknown as RoundRecord });

  const dash = aggregate(stored);
  const played = (id: GameId) => dash.games.find((g) => g.game === id)?.rounds ?? 0;

  // Starts were counted from 4 Oct 2026, rounds from the launch: a round
  // finished before the first count is a finish with no start, and the finish
  // rate leaves it out ("579 of 487 rounds started").
  {
    const hour = new Date().toISOString().slice(0, 13);
    const early = stored.slice(0, 2).map((round) => ({ ...round, at: '2026-09-29T12:00:00.000Z' }));
    const late = stored.slice(2, 3);
    const t = aggregate([...early, ...late], { days: 0, funnel: [{ hour, page: 'wordle', step: 'start', mode: 'unlimited', n: 1 }] }).traffic;
    check(
      t.totals.finished === 3 && t.totals.tracked === 1 && t.countingSince === hour,
      `analytics: rounds before the funnel read ${t.totals.tracked} tracked of ${t.totals.finished}`,
    );
  }
  check(played('wordle') === 1, `analytics: dashboard counts ${played('wordle')} fortnitedle rounds`);
  check(dash.wordle[0]?.solved === 1 && dash.wordle[0]?.avgGuesses === 2, 'analytics: fortnitedle row is wrong');
  if (majors) {
    check(played('career-path') === 2, `analytics: dashboard counts ${played('career-path')} career-path rounds`);
    const row = dash.careerPath[0];
    const solvedAt = row?.clues.find((c) => c.solved === 1);
    check(Boolean(solvedAt) && row.solved === 1 && row.avgClues === 3, 'analytics: career-path clue breakdown is wrong');
    const mix = dash.games.find((g) => g.game === 'career-path')!.mix;
    check(mix.regions[0]?.label === 'Europe', 'analytics: setup counts lost the region');
    const chosen = mix.source.find((s) => s.label === 'chosen')?.count;
    check(chosen === 1, `analytics: ${chosen} career-path rounds counted as Chosen, expected 1`);

    // Filters narrow everything at once, and a filter nothing matches is an
    // empty dashboard rather than an error.
    const europe = aggregate(stored, { filter: { region: 'Europe' } });
    check(europe.rounds === 1 && europe.careerPath.length === 1, `analytics: the Europe filter kept ${europe.rounds} rounds`);
    const nothing = aggregate(stored, { filter: { source: 'event' } });
    check(nothing.rounds === 0 && nothing.wordle.length === 0, 'analytics: an empty filter still counted rounds');

    // The player view: the Career Path secret, seen as the secret twice.
    const who = dash.careerPath[0];
    const lens = await playerLens(() => [stored], who.id);
    const asSecret = lens.rows.find((row) => row.game === 'career-path' && row.role === 'secret');
    check(asSecret?.rounds === 2 && asSecret.good === 1, `analytics: ${who.name}'s player view reads ${JSON.stringify(asSecret)}`);
  }
  const index = await playerIndex(() => [stored]);
  check(index.length > 0 && index.every((entry) => entry.rounds > 0), 'analytics: the player index is empty');
  check(!index.some((entry) => entry.id === 'check'), 'analytics: a list id leaked into the player index');
  if (rankings) check(dash.tenaball[0]?.gaveUp === 1, 'analytics: tenaball give-up not counted');
  check(dash.list[0]?.answers.length === 3, 'analytics: list answers not counted from found + missed');
  if (facts && orgs) {
    check(dash.griefer.misreads.length > 0, 'analytics: griefer misreads empty');
    check(dash.ticTacToe.length === 9, `analytics: tic-tac-toe has ${dash.ticTacToe.length} cells, not 9`);
    check(dash.connections.misgrouped.length === 4, 'analytics: connections misgrouped players not counted');
  }
  check(dash.higherLower.pairs.length === 2, 'analytics: higher-lower pairs not counted');
  check(dash.curveball[0]?.solved === 1 && dash.curveball[0]?.avgClues === 3, 'analytics: curveball row is wrong');
  check(dash.irl.length === 1 && dash.transferWindow.length === 1, 'analytics: irl or transfer-window not counted');
  if (orgs) check(dash.orgChart[0]?.solved === 1, 'analytics: org-chart not counted as solved');
  if (majors) check(dash.whichLobby.length === 1, 'analytics: which-lobby not counted');
  if (teammates) check(dash.contextinho[0]?.solved === 1, 'analytics: contextinho not counted as solved');
  if (facts) check((dash.rewind[0]?.answers.length ?? 0) >= rewind.LEVELS.easy.size, 'analytics: rewind moments not counted');
  // An org and a tournament are secrets, not players: neither may reach the player search.
  check(
    !index.some((entry) => entry.id.includes(' - ') || orgs?.get(entry.id)),
    'analytics: an org or a tournament leaked into the player index',
  );
  notes.push(`analytics: ${stored.length} records across ${dash.games.filter((g) => g.rounds).length} games aggregate cleanly`);
}
