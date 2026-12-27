import { RANDOM_MIX } from '@/games/shared/pool';
import { buildCriteria, hasNestedPair, NEAR_NESTED, type CriteriaSource, type PlayerCriterion } from '@/games/shared/criteria';
import { makeRng, shuffle } from '@/lib/rng';
import * as griefer from '@/games/impostor/engine';
import * as ttt from '@/games/tic-tac-toe/engine';
import * as connections from '@/games/connections/engine';
import { check, facts as factsFile, notes, orgs, roster, skipped } from './setup';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;

// ---------------------------------------------- 8-10. the criteria-based games
if (facts && orgs) {
  const players = roster.playersFor('medium', { minimum: 200, eligible: facts.eligible(3) });
  const source: CriteriaSource = { players, facts, orgs };
  const criteria = buildCriteria(source, { minMatches: 4, maxShare: 0.5 });
  notes.push(`criteria: ${criteria.length} usable over a ${players.length}-player pool`);

  const kinds = new Map<string, number>();
  for (const criterion of criteria) kinds.set(criterion.kind, (kinds.get(criterion.kind) ?? 0) + 1);
  for (const [kind, count] of [...kinds].sort((a, b) => b[1] - a[1])) notes.push(`  ${kind}: ${count}`);

  // The old dataset could only really answer "country" and "region". If that is
  // true again, the criteria games are back to being flag-reading exercises.
  const identity = (kinds.get('country') ?? 0) + (kinds.get('region') ?? 0);
  check(
    identity < criteria.length * 0.5,
    `criteria: ${identity} of ${criteria.length} are country/region — too few real questions`,
  );

  // ---- Griefer
  let grieferOk = 0;
  for (let seed = 0; seed < 60; seed++) {
    const round = griefer.createRound(source, `g-${seed}`);
    if (!round) continue;
    grieferOk++;
    check(round.memberIds.size >= 2, `griefer: round ${seed} has ${round.memberIds.size} players who fit`);
    check(
      round.memberIds.size < round.board.length,
      `griefer: round ${seed} has no griefers at all`,
    );
    for (const player of round.board) {
      check(
        round.criterion.test(player) === round.memberIds.has(player.id),
        `griefer: round ${seed} mislabels ${player.name}`,
      );
    }
    // Perfect play: select exactly the ones who fit.
    let game = griefer.createGame(round, 'all-at-once');
    for (const player of round.board) {
      if (round.memberIds.has(player.id)) game = griefer.toggle(game, player);
    }
    check(griefer.check(game).status === 'won', `griefer: round ${seed} rejected a perfect selection`);
  }
  check(grieferOk >= 50, `griefer: only ${grieferOk} of 60 seeds produced a board`);

  // ---- Tic Tac Toe
  // Built the way the game builds it: the board around one level's fame band,
  // the guess box open to the whole roster.
  const bands = { easy: ['easy'], medium: ['easy', 'medium'], hard: ['easy', 'medium', 'hard'] } as const;
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    const answers = bands[difficulty].flatMap((band) =>
      roster.exactly(band, { eligible: facts.eligible(3) }),
    );
    const pools = { answers, accepted: roster.players };
    const answerIds = new Set(answers.map((p) => p.id));
    let boards = 0;
    let offers = 0;
    let autoPlaced = 0;
    // Placed players from outside the level's band. The band builds the board;
    // it must never decide who you are allowed to answer with.
    let outsiders = 0;
    let nearNested = 0;
    // Boards where a crowd of players fits most of the cells.
    let overReach = 0;
    // Boards carrying one of the rules added 27 Sep 2026, by kind.
    const added = new Map<string, number>();
    for (let seed = 0; seed < 25; seed++) {
      const board = ttt.generateBoard({ facts, orgs }, pools, difficulty, `t-${difficulty}-${seed}`);
      if (!board) continue;
      boards++;
      if (ttt.overReach(board, ttt.LEVELS[difficulty].reach) > ttt.MAX_OVER) overReach++;
      for (const kind of new Set([...board.rows, ...board.cols].map((axis) => axis.kind))) {
        if (['fncs-count', 'fncs-back-to-back', 'fncs-with', 'lan-podium'].includes(kind)) {
          added.set(kind, (added.get(kind) ?? 0) + 1);
        }
      }
      // No two axes nearly the same rule — "Won NA FNCS" beside "North America".
      const axes = [...board.rows, ...board.cols];
      for (let i = 0; i < axes.length; i++) {
        for (let j = i + 1; j < axes.length; j++) {
          const [small, large] =
            axes[i].matches.length <= axes[j].matches.length ? [axes[i], axes[j]] : [axes[j], axes[i]];
          const inside = small.matches.filter((p) => large.test(p)).length;
          if (inside >= small.matches.length * ttt.NEAR_NESTED) nearNested++;
        }
      }
      // The level's promise: enough answers from its own band in every cell.
      for (const row of board.candidates) {
        for (const cell of row) {
          const known = cell.filter((p) => answerIds.has(p.id)).length;
          check(
            known >= ttt.LEVELS[difficulty].answers,
            `tic-tac-toe ${difficulty}: board ${seed} has a cell with ${known} answers from its band`,
          );
        }
      }

      // Play it in a scrambled order, submitting whoever fits some empty cell.
      // This is the path that used to dead-end: a player offered two cells,
      // one of which stranded a third.
      let game = ttt.createGame(board, difficulty);
      // One pass is enough: a cell only ever closes, so anyone who fits an
      // open cell now was offered it on their turn.
      const order = shuffle(makeRng(`t-order-${seed}`), board.candidates.flat(2));
      for (const candidate of order) {
        if (game.status !== 'playing') break;
        if ([...game.filled.values()].some((p) => p.id === candidate.id)) continue;
        const open = board.rows.some((row, r) =>
          board.cols.some(
            (col, c) => !game.filled.has(ttt.cellKey(r, c)) && row.test(candidate) && col.test(candidate),
          ),
        );
        if (!open) continue;
        const result = ttt.submit(game, candidate);
        check(
          result.outcome.kind !== 'deadlock',
          `tic-tac-toe ${difficulty}: board ${seed} refused ${candidate.name}, who fits an open cell`,
        );
        if (result.outcome.kind === 'placed') {
          autoPlaced++;
          if (!answerIds.has(candidate.id)) outsiders++;
          game = result.state;
        } else if (result.outcome.kind === 'choose') {
          offers++;
          // Every offered cell has to be one the move can actually go to.
          for (const cell of result.outcome.cells) {
            const tried = ttt.place(game, cell, candidate);
            check(
              tried.outcome.kind === 'placed',
              `tic-tac-toe ${difficulty}: board ${seed} offered ${candidate.name} a cell that strands another`,
            );
          }
          game = ttt.place(game, result.outcome.cells[0], candidate).state;
          if (!answerIds.has(candidate.id)) outsiders++;
        }
      }
      check(
        game.status === 'won',
        `tic-tac-toe ${difficulty}: board ${seed} could not be completed (${game.filled.size}/9)`,
      );
      check(game.mistakes === 0, `tic-tac-toe ${difficulty}: board ${seed} charged a mistake on perfect play`);
    }
    check(boards >= 22, `tic-tac-toe ${difficulty}: only ${boards} of 25 seeds produced a board`);
    if (difficulty !== 'hard') {
      check(outsiders > 0, `tic-tac-toe ${difficulty}: nobody from outside the band was ever placed`);
    }
    check(nearNested === 0, `tic-tac-toe ${difficulty}: ${nearNested} pairs of near-identical axes`);
    check(overReach <= 1, `tic-tac-toe ${difficulty}: ${overReach} boards have more than ${ttt.MAX_OVER} players fitting over ${ttt.LEVELS[difficulty].reach} cells`);

    // Ten boards in a row, the way the game deals them: the last three boards' rules kept out.
    let recent: string[] = [];
    let repeats = 0;
    const rules = new Set<string>();
    for (let round = 0; round < 10; round++) {
      const board = ttt.generateBoard({ facts, orgs }, pools, difficulty, `run-${difficulty}-${round}`, recent);
      if (!board) continue;
      const ids = [...board.rows, ...board.cols].map((axis) => axis.id);
      repeats += ids.filter((id) => recent.slice(0, 6).includes(id)).length;
      ids.forEach((id) => rules.add(id));
      recent = [...ids, ...recent].slice(0, 18);
    }
    notes.push(`tic-tac-toe ${difficulty}: 10 boards in a row use ${rules.size} rules, ${repeats} repeated from the board before`);
    notes.push(
      `tic-tac-toe ${difficulty}: ${boards}/25 boards over a ${answers.length}-player band, ` +
        `${autoPlaced} placed by typing alone, ${offers} asked which cell, ` +
        `${outsiders} placed from outside the band; new rules on ` +
        ([...added].map(([kind, n]) => `${n} (${kind})`).join(', ') || 'none'),
    );
  }

  // Nobody reads "won in Europe" off a Globals any more — and a Globals is not
  // an FNCS title for the year either.
  {
    const all = buildCriteria({ players: roster.players, facts, orgs }, { minMatches: 1, maxShare: 1 });
    const eu = all.find((criterion) => criterion.id === 'won-fncs:Europe');
    const y2023 = all.find((criterion) => criterion.id === 'won-fncs-in:2023');
    const cooper = roster.players.find((p) => p.name === 'Cooper' && facts.of(p.id).wins.global > 0);
    check(Boolean(eu), 'criteria: no "Won EU FNCS" rule');
    if (eu && cooper) {
      check(!eu.test(cooper), 'criteria: Cooper counts as an EU FNCS winner for the Copenhagen Globals');
    }
    if (y2023 && cooper) {
      check(!y2023.test(cooper), 'criteria: Cooper counts as a 2023 FNCS winner for the Globals');
    }

    // The rules added for Tic Tac Toe on 27 Sep 2026.
    const exact = [0, 1, 2, 3].map((n) => all.find((criterion) => criterion.id === `fncs-count:${n}`));
    const four = all.find((criterion) => criterion.id === 'fncs-count:4+');
    check(exact.every(Boolean) && Boolean(four), 'criteria: an exact FNCS count rule is missing');
    const counted = exact.reduce((sum, criterion) => sum + (criterion?.matches.length ?? 0), 0) + (four?.matches.length ?? 0);
    check(counted === roster.players.length, `criteria: the FNCS count rules cover ${counted} of ${roster.players.length}`);

    const peterbot = all.find((criterion) => criterion.id === 'fncs-with:Peterbot');
    const partners = peterbot?.matches.map((p) => p.id).sort().join(', ');
    check(partners === 'Bylah, Cold, Pollo, Ritual', `criteria: Peterbot's FNCS partners read ${partners ?? 'nothing'}`);
    const anchors = all.filter((criterion) => criterion.kind === 'fncs-with');
    notes.push(`criteria: "won an FNCS with" anchors — ${anchors.map((c) => c.short.replace('Won FNCS with ', '')).join(', ')}`);

    // "Won FNCS C2S4" (31 Oct 2026): a rule per round, named the way the scene
    // says it, holding every region's winners — and a Globals is in none of them.
    const rounds = all.filter((criterion) => criterion.kind === 'won-fncs-round');
    check(rounds.length >= 25, `criteria: only ${rounds.length} "won an FNCS round" rules`);
    check(new Set(rounds.map((c) => c.short)).size === rounds.length, 'criteria: two FNCS round rules share a name');
    const c2s4 = rounds.find((criterion) => criterion.short === 'Won FNCS C2S4');
    check(c2s4?.matches.length === 21, `criteria: "Won FNCS C2S4" has ${c2s4?.matches.length ?? 'no'} winners, not 7 regions' trios`);
    check(rounds.some((c) => c.short === 'Won FNCS 2023 Major 1'), 'criteria: no "Won FNCS 2023 Major 1" rule');
    if (cooper) check(rounds.every((c) => !c.test(cooper) || facts.of(cooper.id).fncsWinYears.length > 0), 'criteria: Cooper won an FNCS round for the Globals');
    notes.push(`criteria: ${rounds.length} FNCS round rules — ${rounds.map((c) => c.short.replace('Won FNCS ', '')).join(', ')}`);

    const backToBack = all.find((criterion) => criterion.id === 'fncs-back-to-back');
    check(Boolean(backToBack), 'criteria: no back-to-back FNCS rule');
    notes.push(`criteria: ${backToBack?.matches.length ?? 0} back-to-back FNCS winners`);
    // Majors back to back is its own rule (15 Oct 2026): Scroll and Skyboy won
    // EU's Major 1 and 2 of 2026 but lost the Summit between them.
    const majorsBackToBack = all.find((criterion) => criterion.id === 'majors-back-to-back');
    check(Boolean(majorsBackToBack), 'criteria: no back-to-back majors rule');
    if (roster.players.some((p) => p.id === 'Scroll')) {
      check(facts.backToBackWinners().has('Scroll') && !facts.majorBackToBackWinners().has('Scroll'), 'criteria: Scroll should have won the FNCS back to back and not majors');
    }
    notes.push(`criteria: ${majorsBackToBack?.matches.length ?? 0} back-to-back major winners`);

    // Podium needs the appendix cell's `podium`; a file from before it has none.
    const podiums = roster.players.some((p) => facts.of(p.id).podium.length > 0);
    const podium = all.find((criterion) => criterion.id === 'lan-podium');
    if (podiums) {
      check(Boolean(podium), 'criteria: facts.json has podiums but no "LAN podium" rule');
      const winners = all.find((criterion) => criterion.id === 'lan-winner');
      if (podium && winners) {
        check(winners.matches.every((p) => podium.test(p)), 'criteria: a LAN winner is not on a LAN podium');
      }
      notes.push(`criteria: ${podium?.matches.length ?? 0} players with a LAN podium`);
    } else {
      skipped.push('LAN podium (facts.json has no podium yet — run the appendix cell)');
    }
  }

  const easyPools = {
    answers: roster.exactly('easy', { eligible: facts.eligible(3) }),
    accepted: roster.players,
  };

  // A player who fits nothing must be rejected, not placed.
  {
    const board = ttt.generateBoard({ facts, orgs }, easyPools, 'easy', 'reject');
    if (board) {
      const game = ttt.createGame(board, 'easy');
      const misfit = players.find(
        (p) => !board.rows.some((row) => row.test(p)) && !board.cols.some((col) => col.test(p)),
      );
      if (misfit) {
        const result = ttt.submit(game, misfit);
        check(result.outcome.kind === 'rejected', `tic-tac-toe: ${misfit.name} fits nothing but was not rejected`);
      }
    }
  }

  // Hard must end the board once nine guesses cannot fill nine cells.
  {
    const board = ttt.generateBoard({ facts, orgs }, easyPools, 'hard', 'hard');
    if (board) {
      let game = ttt.createGame(board, 'hard');
      const misfit = players.find(
        (p) => !board.rows.some((row) => row.test(p)) && !board.cols.some((col) => col.test(p)),
      );
      if (misfit) {
        game = ttt.submit(game, misfit).state;
        check(game.status === 'lost', 'tic-tac-toe: hard survived a wasted guess');
      }
    }
  }

  // The grid builder (/analytics/grid) reads a board the way the generator
  // builds one: a generated board has nothing to say against it, the same
  // rule twice does, and a builder link rebuilds the same six rules.
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    const answers = ttt.BANDS[difficulty].flatMap((band) => roster.exactly(band, { eligible: facts.eligible(3) }));
    const pools = { answers, accepted: roster.players };
    let flagged = 0;
    for (let seed = 0; seed < 10; seed++) {
      const board = ttt.generateBoard({ facts, orgs }, pools, difficulty, `inspect-${difficulty}-${seed}`);
      if (!board) continue;
      const report = ttt.inspectBoard(board, pools, difficulty);
      if (report.problems.length && report.problems.some((p) => !/players fit more than/.test(p))) flagged++;
      if (seed === 0) {
        const twice = ttt.inspectBoard({ rows: board.rows, cols: [board.rows[0], ...board.cols.slice(1)] }, pools, difficulty);
        check(twice.problems.some((p) => p.includes('used twice')), `grid builder ${difficulty}: a rule used twice went unflagged`);
        const spec = ttt.readGridSpec(JSON.stringify({ rows: board.rows.map((r) => r.id), cols: board.cols.map((c) => c.id), level: difficulty }));
        const again = spec && ttt.boardFrom({ facts, orgs }, pools, spec.rows, spec.cols, spec.level);
        check(Boolean(again) && again!.rows.every((rule, i) => rule.id === board.rows[i].id), `grid builder ${difficulty}: a Play link did not rebuild its grid`);
      }
    }
    // The generator may relax a promise when nothing else builds; the reach cap
    // gives way first, so only the other promises are held here.
    check(flagged <= 1, `grid builder ${difficulty}: ${flagged} of 10 generated boards break a promise`);

    // The rules added 14 Oct 2026: every level has the user's picks, and only
    // Hard has the deep ones (Div Cups, Performance Evaluations, a year's money).
    const rules = ttt.boardRules({ facts, orgs }, pools, difficulty);
    const kinds = new Set(rules.map((rule) => rule.kind));
    const picks = ['fncs-format', 'fncs-years', 'young-winner', 'world-cup', 'globals-played'] as const;
    check(picks.every((kind) => kinds.has(kind)), `box fight ${difficulty}: missing ${picks.filter((kind) => !kinds.has(kind)).join(', ')}`);
    const deep = rules.filter((rule) => rule.deep).length;
    check(difficulty === 'hard' ? deep >= 10 : deep === 0, `box fight ${difficulty}: ${deep} deep rules`);
  }

  // ---- Connections
  // On a chosen tier, and on Random over the whole roster with the fame mix
  // the game passes there — the pool most people play and the one where an
  // exclusive draw would otherwise be all deep cuts.
  const everyone: CriteriaSource = {
    players: (['easy', 'medium', 'hard'] as const).flatMap((tier) =>
      roster.exactly(tier, { eligible: facts.eligible(3) }),
    ),
    facts,
    orgs,
  };
  for (const setup of [
    { name: 'medium', source, mix: undefined, seeds: 40, least: 35 },
    { name: 'random', source: everyone, mix: RANDOM_MIX, seeds: 20, least: 18 },
  ]) {
    const inPlay = buildCriteria(setup.source, { minMatches: 4, maxShare: 0.5 });
    let puzzles = 0;
    const tiers = { easy: 0, medium: 0, hard: 0 };
    for (let seed = 0; seed < setup.seeds; seed++) {
      const where = `connections ${setup.name}: puzzle ${seed}`;
      const puzzle = connections.generatePuzzle(setup.source, `c-${seed}`, setup.mix);
      if (!puzzle) continue;
      puzzles++;
      check(puzzle.board.length === 16, `${where} has ${puzzle.board.length} tiles`);
      const ids = new Set(puzzle.board.map((p) => p.id));
      check(ids.size === 16, `${where} repeats a player`);
      for (const player of puzzle.board) tiers[player.tier]++;

      let game = connections.createGame(puzzle);
      for (const group of puzzle.groups) {
        for (const player of group.players) game = connections.toggle(game, player);
        game = connections.submit(game);
      }
      check(game.status === 'won', `${where} rejected its own groups`);
      check(game.mistakes === 0, `${where} charged a mistake on perfect play`);
      check(connections.livesLeft(game) === connections.MAX_MISTAKES, `${where} lost a life`);

      // One way to split the sixteen.
      const ways = connections.solutions(puzzle, setup.source);
      check(ways === 1, `${where} splits ${ways} ways, not 1`);
      // And no group lands on a fifth player — five Poles beside a Poland group.
      const crowded = connections.crowded(puzzle, setup.source);
      check(crowded.length === 0, `${where} has a fifth player for "${crowded.join('", "')}"`);
      // "Has won a major" beside "has won an FNCS title": 164 of 165 in both.
      const groups = puzzle.groups.map((group) => inPlay.find((c) => c.id === group.id));
      if (groups.every((c) => c !== undefined)) {
        check(
          !hasNestedPair(groups as PlayerCriterion[], NEAR_NESTED),
          `${where} has two nearly identical groups (${puzzle.groups.map((g) => g.label).join(' / ')})`,
        );
      }
    }
    check(
      puzzles >= setup.least,
      `connections ${setup.name}: only ${puzzles} of ${setup.seeds} seeds produced a board`,
    );
    const dealt = Math.max(puzzles * 16, 1);
    notes.push(
      `connections ${setup.name}: ${puzzles} of ${setup.seeds} seeds produced a board; tiles ` +
        `${Math.round((tiers.easy / dealt) * 100)}% easy, ${Math.round((tiers.medium / dealt) * 100)}% medium, ` +
        `${Math.round((tiers.hard / dealt) * 100)}% hard`,
    );
  }

  // Five hearts, a hint for each group and one heart left after all four; a wrong four then ends it.
  {
    const puzzle = connections.generatePuzzle(source, 'hints');
    if (puzzle) {
      let game = connections.createGame(puzzle);
      for (let i = 0; i < 6; i++) game = connections.revealConnection(game);
      check(new Set(game.revealed).size === 4 && game.revealed.length === 4, `connections: ${game.revealed.length} hints, not one per group`);
      check(connections.livesLeft(game) === 1 && game.status === 'playing', 'connections: the four hints did not leave one heart');
      let solved = game;
      for (const group of puzzle.groups) {
        for (const player of group.players) solved = connections.toggle(solved, player);
        solved = connections.submit(solved);
      }
      check(solved.status === 'won', 'connections: a board with every hint cannot be won');
      for (const group of puzzle.groups) game = connections.toggle(game, group.players[0]);
      check(connections.submit(game).status === 'lost', 'connections: the last heart was not spent');
      // A solved group is never the one a hint names.
      let first = connections.createGame(puzzle);
      for (const player of puzzle.groups[0].players) first = connections.toggle(first, player);
      first = connections.revealConnection(connections.submit(first));
      check(first.revealed.join() === puzzle.groups[1].id, 'connections: a hint named a solved group');
    }
  }

  // A near miss must report how many belonged to one group.
  {
    const puzzle = connections.generatePuzzle(source, 'near');
    if (puzzle) {
      let game = connections.createGame(puzzle);
      for (const player of puzzle.groups[0].players.slice(0, 3)) game = connections.toggle(game, player);
      game = connections.toggle(game, puzzle.groups[1].players[0]);
      game = connections.submit(game);
      check(game.near === 3, `connections: a three-of-four guess reported near=${game.near}`);
    }
  }
}
