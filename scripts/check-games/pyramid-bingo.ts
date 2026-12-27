import { type RosterPlayer } from '@/data/liquipedia/roster';
import { loadSideEvents } from '@/data/liquipedia/majors';
import { getGame } from '@/games/registry';
import { isNested, NEAR_NESTED } from '@/games/shared/criteria';
import { makeRng, shuffle } from '@/lib/rng';
import * as pyramid from '@/games/pyramid/engine';
import * as bingo from '@/games/bingo/engine';
import { check, facts, majors, notes, orgs, rankings, roster, teammates } from './setup';

// ------------------------------------------------------------------ Pyramid
if (facts) {
  /** Swaps a game into the right order, the way a player would. */
  const solve = (game: pyramid.GameState): pyramid.GameState => {
    for (let i = 0; i < pyramid.SIZE; i++) {
      const j = game.order.findIndex((item, k) => k >= i && item.value === game.puzzle.items[i].value);
      game = pyramid.swap(game, i, j);
    }
    return game;
  };
  /** One pyramid, whatever made it: ten in order, a fair start, and the tie rule. Returns its level pairs. */
  const checkPuzzle = (puzzle: pyramid.Puzzle, level: pyramid.Difficulty, seed: string): number => {
    const tag = `pyramid ${level}: "${puzzle.title}"`;
    const values = puzzle.items.map((item) => item.value);
    check(puzzle.items.length === pyramid.SIZE, `${tag} has ${puzzle.items.length} items`);
    check(new Set(puzzle.items.map((item) => item.id)).size === pyramid.SIZE, `${tag} repeats an item`);
    // Best first: most at the top, or the smallest for a finish or an age.
    check(
      values.every((value, i) => i === 0 || (puzzle.lowFirst ? value >= values[i - 1] : value <= values[i - 1])),
      `${tag} is not in order`,
    );
    if (puzzle.id.startsWith('tournament:')) check(new Set(values).size === pyramid.SIZE, `${tag} has two teams on one place`);
    // Never three on one value; a share category never level, and never a coin flip.
    const perValue = new Map<number, number>();
    for (const value of values) perValue.set(value, (perValue.get(value) ?? 0) + 1);
    check(Math.max(...perValue.values()) <= 2, `${tag} has three players on one value`);
    if (puzzle.id === 'age') {
      const days = pyramid.LEVELS[level].days;
      check(values.every((value, i) => i === 0 || Math.abs(value - values[i - 1]) >= days), `${tag} has two birthdays under ${days} days apart`);
    }
    if (puzzle.id.startsWith('earnings')) {
      const gap = pyramid.LEVELS[level].gap;
      check(
        values.every((value, i) => i === 0 || Math.min(value, values[i - 1]) <= Math.max(value, values[i - 1]) * (1 - gap) + 1e-9),
        `${tag} has two values closer than ${gap * 100}%`,
      );
    }

    // The start gives nothing away; sorted and checked, it wins on the first check.
    const fresh = pyramid.createGame(puzzle, level, `o-${seed}`);
    check(pyramid.inPlace(fresh) <= 1, `${tag} starts with ${pyramid.inPlace(fresh)} in place`);
    const won = pyramid.check(solve(fresh));
    check(won.status === 'won' && won.checks === 1, `${tag} sorted right read ${won.status}`);
    // A level pair is right either way round.
    const pair = values.findIndex((value, i) => i > 0 && value === values[i - 1]);
    if (pair > 0) {
      const flipped = pyramid.check(pyramid.swap(solve(fresh), pair - 1, pair));
      check(flipped.status === 'won', `${tag} refused a level pair the other way round`);
    }
    return [...perValue.values()].filter((n) => n === 2).length;
  };

  for (const level of ['easy', 'medium', 'hard'] as const) {
    let built = 0;
    let pairs = 0;
    let deep = 0;
    const kinds = new Map<string, number>();
    for (let seed = 0; seed < 40; seed++) {
      const puzzle = pyramid.generatePuzzle(roster, facts, rankings, level, `p-${level}-${seed}`, null, majors);
      if (!puzzle) continue;
      built++;
      const kind = puzzle.id.replace(/:\d{4}$/, ':year').replace(/^tournament:.*/, 'tournament');
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      // Tournaments draw ten from the field, not the top ten every time.
      if (kind === 'tournament' && puzzle.items.some((item, i) => item.value !== i + 1)) deep++;
      pairs += checkPuzzle(puzzle, level, String(seed));
    }
    check(built >= 38, `pyramid ${level}: only ${built} of 40 seeds made a pyramid`);
    if (majors && kinds.get('tournament')) {
      check(deep > 0, `pyramid ${level}: every tournament pyramid was the top ten`);
    }
    notes.push(
      `pyramid ${level}: ${built}/40 built, ${pairs} level pairs; ` +
        [...kinds].sort((a, b) => b[1] - a[1]).map(([kind, n]) => `${kind} ${n}`).join(', '),
    );
  }

  // DreamHack and the big LANs (20 Dec 2026): their own category on Hard only,
  // never among Epic's events, and every one a proper pyramid.
  {
    const side = await loadSideEvents();
    if (side && rankings) {
      let lans = 0;
      let deep = 0;
      for (let seed = 0; seed < 200; seed++) {
        const level = (['easy', 'medium', 'hard'] as const)[seed % 3];
        const puzzle = pyramid.generatePuzzle(roster, facts, rankings, level, `dh-${seed}`, null, majors, null, side);
        if (!puzzle) continue;
        const board = rankings.boards.find((each) => each.id === puzzle.id);
        const isSide = Boolean(board?.group.startsWith('DreamHack'));
        check(!isSide || level === 'hard', `pyramid ${level}: drew DreamHack's "${puzzle.title}"`);
        if (!isSide) continue;
        lans++;
        if (puzzle.items.some((item, i) => item.value !== i + 1)) deep++;
        checkPuzzle(puzzle, level, `dh-${seed}`);
      }
      check(lans >= 3, `pyramid hard: only ${lans} DreamHack & LANs pyramids in 67 deals`);
      check(deep > 0, 'pyramid hard: every DreamHack pyramid was the top ten, never the field');
      // Without the side file a Hard deal never reaches those boards.
      for (let seed = 0; seed < 60; seed++) {
        const puzzle = pyramid.generatePuzzle(roster, facts, rankings, 'hard', `dh-old-${seed}`, null, majors);
        const board = rankings.boards.find((each) => each.id === puzzle?.id);
        check(!board?.group.startsWith('DreamHack'), 'pyramid hard: a DreamHack board without the side file');
      }
      notes.push(`pyramid DreamHack & LANs: ${lans} of ~67 Hard deals, ${deep} drawn from the field`);
    }
  }

  // Every player category in the draw builds on every level, not just the ones
  // the forty seeds above happen to pick; the hidden ones are never drawn.
  {
    const categories = pyramid.playerCategories(roster, facts, null).flat();
    const hidden = new Set(categories.filter((category) => category.hidden).map((category) => category.id));
    // The user, 14 Oct 2026: "remove category lan appearances for now".
    check(hidden.has('lan-apps'), 'pyramid: LAN appearances is back in the draw');
    for (let seed = 0; seed < 300; seed++) {
      const level = (['easy', 'medium', 'hard'] as const)[seed % 3];
      const puzzle = pyramid.generatePuzzle(roster, facts, rankings, level, `h-${seed}`, null, majors);
      check(!puzzle || !hidden.has(puzzle.id), `pyramid ${level}: drew the hidden "${puzzle?.title}"`);
    }
    const rates: string[] = [];
    for (const category of categories) {
      if (category.hidden) continue;
      const built = (['easy', 'medium', 'hard'] as const).map((level) => {
        let n = 0;
        for (let seed = 0; seed < 20; seed++) {
          const puzzle = pyramid.playerPuzzle(category, roster, level, makeRng(`c-${category.id}-${level}-${seed}`));
          if (!puzzle) continue;
          n++;
          checkPuzzle(puzzle, level, `c-${seed}`);
        }
        return n;
      });
      check(built.every((n) => n === 20), `pyramid: "${category.title}" built ${built.join('/')} of 20 on Easy/Medium/Hard`);
      if (!category.id.startsWith('earnings:')) rates.push(`${category.id} ${built.join('/')}`);
    }
    // Of the categories tried on 14 Oct 2026 only age stayed.
    check(categories.some((category) => category.id === 'age' && !category.hidden), 'pyramid: no age category');
    for (const id of ['fncs-podiums', 'fncs-top10s', 'globals-avg']) {
      check(!categories.some((category) => category.id === id), `pyramid: "${id}" is back`);
    }
    notes.push(`pyramid categories, built of 20 on Easy/Medium/Hard: ${rates.join(', ')}; hidden: ${[...hidden].join(', ')}`);
  }

  // Lives: Hard ends on the first imperfect check, Medium on the second, Easy never.
  const puzzle = pyramid.generatePuzzle(roster, facts, rankings, 'easy', 'lives')!;
  const unsorted = (level: pyramid.Difficulty) => {
    let game = pyramid.createGame(puzzle, level, 'lives');
    // Make sure it is not already right.
    if (pyramid.inPlace(game) === pyramid.SIZE) game = pyramid.swap(game, 0, 1);
    return game;
  };
  check(pyramid.check(unsorted('hard')).status === 'lost', 'pyramid: hard survived an imperfect check');
  const medium = pyramid.check(unsorted('medium'));
  check(medium.status === 'playing' && medium.lives === 1, 'pyramid: medium lost on the first imperfect check');
  check(pyramid.check(medium).status === 'lost', 'pyramid: medium survived a second imperfect check');
  let easy = unsorted('easy');
  for (let i = 0; i < 5; i++) easy = pyramid.check(easy);
  check(easy.status === 'playing', 'pyramid: easy ran out of checks');
  // What a check locks stays put; what it marks wrong loses the mark once moved.
  const locked = [...easy.locked][0];
  if (locked) {
    const at = easy.order.findIndex((item) => item.id === locked);
    const other = easy.order.findIndex((item) => !easy.locked.has(item.id));
    check(pyramid.swap(easy, at, other) === easy, 'pyramid: a locked player moved');
  }
  // Three hints on any level, each one player's number and nothing else.
  for (const level of ['easy', 'medium', 'hard'] as const) {
    let hinted = unsorted(level);
    const before = hinted;
    for (const item of before.order.slice(0, 5)) {
      hinted = pyramid.showValue(hinted, item.id);
      hinted = pyramid.showValue(hinted, item.id);
    }
    check(hinted.shown.size === 3 && pyramid.hintsLeft(hinted) === 0, `pyramid ${level}: ${hinted.shown.size} hints, not 3`);
    check(hinted.order === before.order && hinted.lives === before.lives && hinted.locked.size === 0, `pyramid ${level}: a hint did more than show a number`);
    check(pyramid.record(hinted).r.hints === 3, `pyramid ${level}: the hints are not recorded`);
  }
  if (locked) check(pyramid.showValue(easy, locked) === easy, 'pyramid: a hint was spent on a locked player');
  const [a, b] = easy.order.map((item, i) => (easy.wrong.has(item.id) ? i : -1)).filter((i) => i >= 0);
  if (b !== undefined) {
    const moved = pyramid.swap(easy, a, b);
    check(!moved.wrong.has(easy.order[a].id), 'pyramid: a moved player kept its red mark');
  }
}

// -------------------------------------------------------------------- Bingo
if (facts && orgs) {
  const source = { facts, orgs, teammates, roster: roster.players };
  const eligible = facts.eligible(3);
  const bandOf = (level: bingo.Difficulty) => bingo.LEVELS[level].bands.flatMap((band) => roster.exactly(band, { eligible }));
  for (const level of ['easy', 'medium', 'hard'] as const) {
    const answers = bandOf(level);
    const kinds = new Map<string, number>();
    let built = 0;
    let decoys = 0;
    for (let seed = 0; seed < 25; seed++) {
      const board = bingo.generateBoard(source, { answers }, level, `bingo-${level}-${seed}`);
      if (!board) continue;
      built++;
      const tag = `bingo ${level}: card ${seed}`;
      check(board.squares.length === bingo.SQUARES, `${tag} has ${board.squares.length} squares`);
      check(new Set(board.squares.map((sq) => sq.id)).size === bingo.SQUARES, `${tag} repeats a square`);
      const perKind = new Map<string, number>();
      for (const sq of board.squares) {
        perKind.set(sq.kind, (perKind.get(sq.kind) ?? 0) + 1);
        kinds.set(sq.kind, (kinds.get(sq.kind) ?? 0) + 1);
      }
      check(Math.max(...perKind.values()) <= 2, `${tag} has three squares of one kind`);
      const most = Math.max(...answers.map((player) => board.squares.filter((sq) => sq.test(player)).length));
      check(most <= bingo.MAX_REACH, `${tag} lets one player fit ${most} squares`);
      for (let i = 0; i < board.squares.length; i++) {
        for (let j = i + 1; j < board.squares.length; j++) {
          check(!isNested(board.squares[i], board.squares[j], NEAR_NESTED), `${tag}: "${board.squares[i].short}" and "${board.squares[j].short}" are nearly the same`);
        }
      }
      // The deck: the level's size, no one twice, every square covered, and a full
      // card in it that survives losing any one player.
      check(board.deck.length === bingo.LEVELS[level].deck, `${tag} deals ${board.deck.length} players`);
      check(new Set(board.deck.map((p) => p.id)).size === board.deck.length, `${tag} deals a player twice`);
      board.squares.forEach((sq) => {
        const cover = board.deck.filter((p) => sq.test(p)).length;
        check(cover >= bingo.LEVELS[level].cover, `${tag}: "${sq.short}" has ${cover} players in the deck`);
      });
      check(bingo.robust(board.squares, board.deck), `${tag} has a player the full card cannot do without`);
      decoys += board.deck.filter((p) => !board.squares.some((sq) => sq.test(p))).length;
      const full = bingo.fullCard(board.squares, board.deck);

      // A perfect round: each player the full card needs goes to their square, the rest are skipped.
      if (full) {
        const plan = new Map([...full].map(([square, player]) => [player.id, square]));
        let game = bingo.createGame(board, level);
        while (game.status === 'playing') {
          const player = bingo.current(game)!;
          const square = plan.get(player.id);
          game = square === undefined ? bingo.skip(game) : bingo.place(game, square)!.state;
        }
        check(
          game.filled.size === bingo.SQUARES && bingo.lines(game).length === bingo.LINES.length && game.wrong.length === 0,
          `${tag}: a perfect round filled ${game.filled.size} squares`,
        );
        check(bingo.outcomeOf(game) === 'won', `${tag}: a full card read ${bingo.outcomeOf(game)}`);
      }
    }
    check(built >= 24, `bingo ${level}: only ${built} of 25 seeds made a card`);
    notes.push(`bingo ${level}: ${built}/25 cards, ${bingo.LEVELS[level].deck}-player decks with ${(decoys / Math.max(built, 1)).toFixed(1)} who fit nothing; ${[...kinds].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  }

  // A wrong square costs the player and the next one; skipping costs nothing; the deck running out ends it.
  const board = bingo.generateBoard(source, { answers: bandOf('hard') }, 'hard', 'bingo-lives')!;
  const wrongSquare = (game: bingo.GameState) =>
    board.squares.findIndex((sq, i) => !game.filled.has(i) && !sq.test(bingo.current(game)!));
  let game = bingo.createGame(board, 'hard');
  while (game.status === 'playing' && wrongSquare(game) < 0) game = bingo.skip(game);
  if (game.status === 'playing') {
    const missed = bingo.place(game, wrongSquare(game))!;
    check(missed.outcome.kind === 'wrong' && missed.outcome.lost?.id === board.deck[game.turn + 1]?.id && bingo.livesLeft(missed.state) === null, 'bingo: a wrong square did not cost the next player');
    check(missed.state.turn === game.turn + 2 && bingo.current(missed.state)?.id === board.deck[game.turn + 2]?.id, 'bingo: a wrong square did not skip the next player');
    // On the last player there is no next one to lose.
    let last = bingo.createGame(board, 'hard');
    while (last.turn < board.deck.length - 1) last = bingo.skip(last);
    const end = bingo.place(last, Math.max(0, wrongSquare(last)))!.state;
    check(end.status === 'over' && end.turn === board.deck.length, `bingo: the last player ended on turn ${end.turn}`);
  }
  let skipped = bingo.createGame(board, 'hard');
  while (skipped.status === 'playing') skipped = bingo.skip(skipped);
  check(skipped.skipped === board.deck.length && skipped.turn === board.deck.length, 'bingo: skipping cost something');
  check(bingo.outcomeOf(skipped) === 'lost', `bingo: skipping the whole deck read ${bingo.outcomeOf(skipped)}`);
  check(bingo.timeLeft(game) === null && bingo.tick(bingo.createGame(board, 'hard'), 1e6).status === 'playing', 'bingo: a Deck round has a clock');

  // The user's sizes and clocks (14 Oct 2026: "40-35-30", and "60-90-120" with
  // the easier level given the longer clock), and the rules panel saying so.
  const levels = ['easy', 'medium', 'hard'] as const;
  check(
    levels.map((level) => bingo.LEVELS[level].deck).join() === '40,35,30',
    `bingo: decks of ${levels.map((level) => bingo.LEVELS[level].deck).join('/')}, not 40/35/30`,
  );
  check(
    levels.map((level) => bingo.LEVELS[level].seconds).join() === '120,105,90',
    `bingo: clocks of ${levels.map((level) => bingo.LEVELS[level].seconds).join('/')}s, not 120/105/90`,
  );
  const clockText = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const difficultyRules = getGame('bingo')?.sections?.find((section) => section.title === 'Difficulty')?.items ?? [];
  levels.forEach((level, i) => {
    const { deck, seconds, lives } = bingo.LEVELS[level];
    const line = difficultyRules[i] ?? '';
    check(
      line.includes(String(deck)) && line.includes(clockText(seconds)) && line.includes(`${lives} hearts`),
      `bingo: the rules' ${level} line does not say ${deck} players, ${clockText(seconds)} and ${lives} hearts`,
    );
  });

  // Timed and Endless: no deck, the band to draw from, and a good round wins.
  // Each player who fits goes on the open square with the fewest answers in
  // the band, the rest are skipped, four deals a second.
  for (const level of levels) {
    const answers = bandOf(level);
    const deals: number[] = [];
    let repeats = 0;
    for (let seed = 0; seed < 12; seed++) {
      const mode = seed % 2 ? 'endless' : 'timed';
      const tag = `bingo ${level} ${mode}: card ${seed}`;
      const board = bingo.generateBoard(source, { answers }, level, `bingo-stream-${level}-${seed}`, mode);
      if (!board) {
        check(false, `${tag} was not built`);
        continue;
      }
      check(
        board.mode === mode && board.deck.length === 0 && board.band.length === answers.length && board.squares.length === bingo.SQUARES,
        `${tag}: ${board.squares.length} squares, a deck of ${board.deck.length}, a band of ${board.band.length}`,
      );
      board.candidates.forEach((who, i) =>
        check(who.length >= bingo.LEVELS[level].answers, `${tag}: "${board.squares[i].short}" has ${who.length} answers in the band`),
      );
      let game = bingo.createGame(board, level);
      const seen = new Set<string>();
      let previous: string | null = null;
      while (game.status === 'playing') {
        game = bingo.tick(game, game.turn / 4);
        const player = bingo.current(game);
        if (!player) break;
        check(player.id !== previous, `${tag}: ${player.name} was dealt twice in a row`);
        if (seen.has(player.id)) repeats++;
        seen.add(player.id);
        previous = player.id;
        const fits = bingo.fitting(game, player).sort((a, b) => board.candidates[a].length - board.candidates[b].length);
        game = fits.length ? bingo.place(game, fits[0])!.state : bingo.skip(game);
      }
      check(bingo.outcomeOf(game) === 'won' && game.wrong.length === 0, `${tag}: a good round ended ${bingo.outcomeOf(game)} on ${game.filled.size} squares`);
      check(
        bingo.score(game) === (mode === 'timed' ? Math.round(game.elapsed * 10) / 10 : game.turn),
        `${tag}: a full card scored ${bingo.score(game)}`,
      );
      check(bingo.record(game).r.deck === 0 && bingo.record(game).r.dealt === game.turn, `${tag}: the record says a deck of ${bingo.record(game).r.deck}`);
      deals.push(game.turn);
    }
    deals.sort((a, b) => a - b);
    notes.push(
      `bingo ${level} stream: a good round fills the card in ${deals[0]}–${deals[deals.length - 1]} players (median ${deals[deals.length >> 1]}), ${repeats} repeats in all; clock ${clockText(bingo.LEVELS[level].seconds)}`,
    );

    /*
     * The lean towards open squares: with one open, most players fit it but not
     * all, so a skip still matters; never the same player twice in a row. The
     * open squares are picked at random, the rest filled with anyone.
     */
    const shares: string[] = [];
    for (const open of [1, 2, 4]) {
      let fit = 0;
      let drawn = 0;
      for (let seed = 0; seed < 6; seed++) {
        const board = bingo.generateBoard(source, { answers }, level, `bingo-share-${level}-${seed}`, 'endless')!;
        const rng = makeRng(`bingo-share-${level}-${open}-${seed}`);
        const shut = shuffle(rng, board.squares.map((_, i) => i)).slice(open);
        const filled = new Map<number, RosterPlayer>(shut.map((square) => [square, answers[0]]));
        let previous: RosterPlayer | null = null;
        for (let i = 0; i < 500; i++) {
          const player: RosterPlayer = bingo.drawNext(board, filled, previous, rng)!;
          check(player.id !== previous?.id, `bingo ${level}: the stream dealt ${player.name} twice in a row`);
          if (board.squares.some((square, index) => !filled.has(index) && square.test(player))) fit++;
          drawn++;
          previous = player;
        }
      }
      const share = fit / drawn;
      check(share >= bingo.fitShare(open) - 0.05 && share < 0.95, `bingo ${level}: with ${open} open, ${(share * 100).toFixed(0)}% of the stream fits one`);
      if (open === 1) check(share >= 0.65 && share <= 0.85, `bingo ${level}: with one square open ${(share * 100).toFixed(0)}% fit it, not about three in four`);
      shares.push(`${open} open ${(share * 100).toFixed(0)}% (at least ${(bingo.fitShare(open) * 100).toFixed(0)}%)`);
    }
    notes.push(`bingo ${level} stream: fitting share ${shares.join(', ')}`);

    // The clock: still playing a tenth before the end, over at it, and no move after.
    const timed = bingo.generateBoard(source, { answers }, level, `bingo-clock-${level}`, 'timed')!;
    const seconds = bingo.LEVELS[level].seconds;
    const fresh = bingo.createGame(timed, level);
    const nearly = bingo.tick(fresh, seconds - 0.1);
    const late = bingo.tick(nearly, seconds);
    check(bingo.timeLeft(fresh) === seconds && nearly.status === 'playing', `bingo ${level}: the clock is ${bingo.timeLeft(fresh)}s, or ended early`);
    check(
      late.status === 'over' && late.timedOut && bingo.timeLeft(late) === 0 && bingo.outcomeOf(late) === 'lost',
      `bingo ${level}: the clock ran out and the round read ${late.status}, ${bingo.outcomeOf(late)}`,
    );
    check(bingo.place(late, 0) === null && bingo.skip(late) === late, `bingo ${level}: a move after the clock ran out was taken`);
    // A wrong square takes its seconds, counts them in the score, and can end the round.
    const miss = (from: bingo.GameState) => {
      let at = from;
      const wrong = () => timed.squares.findIndex((sq, i) => !at.filled.has(i) && !sq.test(bingo.current(at)!));
      while (wrong() < 0) at = bingo.skip(at);
      return bingo.place(at, wrong())!.state;
    };
    const paid = miss(fresh);
    check(bingo.livesLeft(paid) === null && bingo.timeLeft(paid) === seconds - bingo.WRONG_SECONDS && paid.status === 'playing', `bingo ${level}: a wrong square left ${bingo.timeLeft(paid)}s`);
    const spent = miss(bingo.tick(fresh, seconds - 1));
    check(spent.status === 'over' && spent.timedOut && bingo.outcomeOf(spent) === 'lost', `bingo ${level}: a wrong square in the last second did not end it`);
    const endless = bingo.createGame(bingo.generateBoard(source, { answers }, level, `bingo-clock-${level}`, 'endless')!, level);
    check(bingo.timeLeft(endless) === null && bingo.tick(endless, 1e6).status === 'playing', `bingo ${level}: Endless has a clock`);
  }

  // A stream's lives: every player put on a square they do not fit, until they are gone.
  {
    const board = bingo.generateBoard(source, { answers: bandOf('hard') }, 'hard', 'bingo-stream-lives', 'endless')!;
    let game = bingo.createGame(board, 'hard');
    for (let turn = 0; game.status === 'playing' && turn < 500; turn++) {
      const player = bingo.current(game)!;
      const wrong = board.squares.findIndex((sq, i) => !game.filled.has(i) && !sq.test(player));
      game = wrong < 0 ? bingo.skip(game) : bingo.place(game, wrong)!.state;
    }
    check(
      game.status === 'over' && game.wrong.length === bingo.LEVELS.hard.lives && bingo.outcomeOf(game) === 'lost',
      `bingo: an Endless round of wrong squares ended ${game.status} after ${game.wrong.length} misses`,
    );
  }

  // "10+ events with X" says which X when the handle is shared anywhere on the
  // roster (the user, 14 Oct 2026: three players are called Chap). The shared
  // "Won FNCS with X" judges against the level's band only, so it is noted
  // rather than failed here.
  if (teammates) {
    const sharing = (name: string) => roster.players.filter((p) => p.name.toLowerCase() === name.toLowerCase()).length;
    const anchorOf = (rule: { short: string }) => rule.short.replace(/^(10\+ events with|Won FNCS with) /, '');
    for (const level of levels) {
      const named = bingo
        .bingoCriteria({ ...source, players: bandOf(level) }, bingo.LEVELS[level].answers)
        .filter((rule) => rule.kind === 'played-with' || rule.kind === 'fncs-with');
      const vague = named.filter((rule) => sharing(anchorOf(rule)) > 1);
      const own = vague.filter((rule) => rule.kind === 'played-with');
      check(own.length === 0, `bingo ${level}: ${own.map((rule) => `"${rule.short}"`).join(', ')} does not say which player`);
      const which = named.filter((rule) => rule.short.endsWith(')')).map(anchorOf);
      notes.push(
        `bingo ${level}: ${named.length} squares naming a player, ${which.length} saying which (${[...new Set(which)].join(', ') || 'none'})` +
          (vague.length ? `; shared and not saying which: ${vague.map((rule) => `"${rule.short}"`).join(', ')}` : ''),
      );
    }
  }
}
