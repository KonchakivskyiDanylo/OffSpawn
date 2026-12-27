import { ordinal } from '@/lib/format';
import * as wordle from '@/games/wordle/engine';
import * as career from '@/games/career-path/engine';
import { LIVES } from '@/games/shared/lives';
import * as whoAreYa from '@/games/who-are-ya/engine';
import * as wordleDaily from '@/games/wordle/daily';
import { check, facts as factsFile, majors as majorsFile, notes, pools, roster, teammates as teammatesFile } from './setup';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;
const majors = majorsFile;
const teammates = teammatesFile;

// ------------------------------------------------------------- 3. Fortnitedle
{
  const pool = wordle.eligible(roster.players);
  check(pool.length > 0, 'fortnitedle: no eligible answers');
  notes.push(`fortnitedle: ${pool.length} usable handles`);

  let withDigits = 0;
  for (const secret of pool) {
    const game = wordle.gameFor(secret);
    check(game.answer.length >= 3, `fortnitedle: ${secret.name} reduced to "${game.answer}"`);
    const schedule = wordle.revealSchedule(game.answer);
    if (schedule.size === 0) continue;
    withDigits++;
    for (const [position, after] of schedule) {
      check(
        after >= 0 && after <= wordle.MAX_GUESSES,
        `fortnitedle: ${secret.name} reveals position ${position} after ${after} guesses`,
      );
    }
    // Every digit must be out by the last guess, or it was never a fair puzzle.
    const last = Math.max(...schedule.values());
    check(
      last < wordle.MAX_GUESSES,
      `fortnitedle: ${secret.name} hides a digit until guess ${last} of ${wordle.MAX_GUESSES}`,
    );
  }
  notes.push(`fortnitedle: ${withDigits} answers contain a digit`);

  // The documented schedule, exactly: nothing before guess 3, nothing after 5.
  const cases: [string, string][] = [
    ['TH0MASHD', '3'],
    ['A1B2C', '3,4'],
    ['A309', '3,4,5'],
    ['LEO2004', '3,4,5,5'],
  ];
  for (const [answer, expected] of cases) {
    const got = [...wordle.revealSchedule(answer).values()].join();
    check(got === expected, `fortnitedle: ${answer} should reveal after ${expected}, got ${got}`);
  }
  check(
    Math.min(...wordle.revealSchedule('A309').values()) >= wordle.FIRST_REVEAL,
    'fortnitedle: a digit leaked before the first reveal guess',
  );

  // A perfect solve.
  const game = wordle.gameFor(pool[0]);
  const solved = wordle.submitGuess(game, pool[0].name);
  check(solved.ok && solved.state.status === 'won', 'fortnitedle: the exact answer did not win');

  // Player names only (Choose, 13 Oct 2026): a made-up string is refused and
  // costs no guess, a real name of the right length is taken, and every
  // possible answer is itself a name. Off, anything the right length goes.
  {
    const names = wordle.playerNames(roster.players);
    check(pool.every((p) => names.has(wordle.gameFor(p).answer)), 'fortnitedle: an answer is missing from the player names');
    const secret = pool.find((p) => p.name.length >= 5 && /^[A-Za-z]+$/.test(p.name))!;
    const strict = wordle.gameFor(secret, null, true);
    const madeUp = 'QWERTYUIOPAS'.slice(0, strict.answer.length);
    const real = [...names].find((name) => name.length === strict.answer.length && name !== strict.answer)!;
    check(!names.has(madeUp), `fortnitedle: ${madeUp} is somebody's name, pick another test string`);
    const refused = wordle.submitGuess(strict, madeUp, names);
    check(!refused.ok, `fortnitedle: names-only took ${madeUp}`);
    const taken = wordle.submitGuess(strict, real, names);
    check(taken.ok && taken.state.guesses.length === 1, `fortnitedle: names-only refused the real name ${real}`);
    check(wordle.submitGuess(strict, strict.answer, names).ok, 'fortnitedle: names-only refused the answer itself');
    check(wordle.submitGuess(wordle.gameFor(secret), madeUp).ok, 'fortnitedle: a normal round refused a made-up guess');
    const byLength = [3, 6, 9, 12].map((n) => `${n}: ${[...names].filter((name) => name.length === n).length}`);
    notes.push(`fortnitedle names-only: ${names.size} names, by length ${byLength.join(', ')}`);
  }

  // The digit help, three guesses into a round on a digit answer: every level,
  // Random (no level) and the daily say only that there is a digit — no digit
  // shown, no # and no key coloured (the user, 8 Oct 2026).
  const digital = pool.find((p) => wordle.revealSchedule(wordle.gameFor(p).answer).size > 0);
  if (digital) {
    const help = (level: 'easy' | 'medium' | 'hard' | null, guesses = 3) => {
      let state = wordle.gameFor(digital, level);
      const filler = ['Q', 'X', 'Z', 'J', 'V'].slice(0, guesses).map((c) => c.repeat(state.answer.length));
      for (const guess of filler) {
        const next = wordle.submitGuess(state, guess);
        if (next.ok) state = next.state;
      }
      const shown = [...wordle.revealedDigits(state).values()];
      const keyed = [...wordle.keyboardState(state)].filter(([key, s]) => /\d/.test(key) && s === 'correct');
      return { shown, keyed: keyed.length, announced: wordle.digitAnnounced(state) };
    };
    for (const level of ['easy', 'medium', 'hard', null, wordleDaily.DAILY_LEVEL] as const) {
      const got = help(level);
      check(
        got.shown.length === 0 && got.keyed === 0 && got.announced,
        `fortnitedle ${level ?? 'random'}: ${digital.name} — digit announced ${got.announced}, ${got.shown.length} shown, ${got.keyed} keys`,
      );
      check(!help(level, 2).announced, `fortnitedle ${level ?? 'random'}: ${digital.name}'s digit was announced before guess 3`);
    }
    const letters = pool.find((p) => wordle.revealSchedule(wordle.gameFor(p).answer).size === 0)!;
    let plain = wordle.gameFor(letters, null);
    for (const guess of ['Q', 'X', 'Z'].map((c) => c.repeat(plain.answer.length))) {
      const next = wordle.submitGuess(plain, guess);
      if (next.ok) plain = next.state;
    }
    check(!wordle.digitAnnounced(plain), `fortnitedle random: ${letters.name}, all letters, was said to have a digit`);
  }
}

// ------------------------------------------------------------ 4. Career Path
// Every answerable player, both modes, two seeds each. What is asserted is
// what the clue picker promises: the ten describe one player and nobody else,
// the opening never hands over a signature result for a known name, Order
// reads by date, and a hand is never five of the same finish.
if (majors) {
  const answerable = majors.eligible(roster.players);
  check(answerable.length > 0, 'career-path: nobody is answerable');
  // Players whose whole record a partner shares. No hand can tell them apart,
  // so they are held to everything below except describing one player.
  const twinned = new Set(
    answerable
      .filter((p) => career.alsoFits(majors.resultsFor(p.id), p.id, majors).size > 0)
      .map((p) => p.id),
  );
  notes.push(
    `career-path: ${answerable.length} answerable, ${twinned.size} of them share a partner's whole ` +
      `record, ${majors.tournaments.length} majors`,
  );
  const guard = { easy: 3, medium: 2, hard: 0 } as const;

  for (const mode of ['order', 'random'] as const) {
    let hands = 0;
    let bands = 0;
    let samey = 0;
    let varied = 0;
    let long = 0;
    // Random builds up: where the last clue finished, and hands that end on a
    // clue far less telling than one before it.
    const lastPlaces: number[] = [];
    let flat = 0;
    for (const secret of answerable) {
      const results = majors.resultsFor(secret.id);
      const [first, second] = ['a', 'b'].map((seed) =>
        career.createGame(secret, results, mode, majors, `cp-${mode}-${seed}-${secret.id}`),
      );
      if (!first || !second) {
        check(false, `career-path: could not start on ${secret.name}`);
        continue;
      }
      for (const game of [first, second]) {
        hands++;
        const clues = game.clues.map((clue) => clue.result);
        check(clues.length <= career.MAX_CLUES, `career-path: ${secret.name} got ${clues.length} clues`);
        check(
          clues.length === Math.min(career.MAX_CLUES, results.length),
          `career-path: ${secret.name} got ${clues.length} clues from ${results.length} results`,
        );

        const others = career.alsoFits(clues, secret.id, majors);
        check(
          others.size === 0 || twinned.has(secret.id),
          `career-path ${mode}: ${secret.name}'s clues also describe ${[...others].slice(0, 2).join(', ')}`,
        );

        // A known name never opens on the result that gives them away — as far
        // as the career has ordinary results to open on instead.
        const ordinary = clues.filter((clue) => !career.isSignature(clue) && !career.isWorldCup(clue)).length;
        const opening = Math.min(guard[secret.tier], ordinary);
        if (results.length > career.MAX_CLUES || mode === 'random') {
          check(
            clues.slice(0, opening).every((clue) => !career.isSignature(clue)),
            `career-path ${mode}: ${secret.name} opens on a signature result`,
          );
        }

        // The World Cup comes last whenever it was, and a top 10 there is always in.
        const world = clues.filter(career.isWorldCup).length;
        const rest = clues.slice(0, clues.length - world);
        check(!rest.some(career.isWorldCup), `career-path ${mode}: ${secret.name}'s World Cup is not last`);
        check(
          results.every((result) => !career.isWorldCup(result) || result.placement > 10 || clues.includes(result)),
          `career-path ${mode}: ${secret.name}'s World Cup top 10 was left out`,
        );
        if (mode === 'order') {
          for (let i = 1; i < rest.length; i++) {
            check(
              rest[i - 1].tournament.date <= rest[i].tournament.date,
              `career-path: ${secret.name}'s story is out of order at clue ${i}`,
            );
          }
        } else {
          // The last clue is within the jitter of the most telling in the hand,
          // and no clue comes before one less telling by more than the jitter.
          const told = rest.length ? rest.map(career.telling) : [0];
          lastPlaces.push(clues[clues.length - 1].placement);
          const reversed = told.some((value, i) => told.slice(i + 1).some((later) => value - later > career.RAMP_JITTER + 1e-9));
          if (Math.max(...told) - told[told.length - 1] > career.RAMP_JITTER + 1e-9 || reversed) flat++;
        }

        bands += new Set(clues.map((clue) => career.finishBand(clue.placement))).size;
        const same = Math.max(
          ...[...new Set(clues.map((clue) => clue.placement))].map(
            (place) => clues.filter((clue) => clue.placement === place).length,
          ),
        );
        // Only a hand with a choice counts: a five-major career of five wins
        // is what it is.
        if (same >= 5 && results.length > career.MAX_CLUES) samey++;

        const solved = career.submitGuess(game, secret);
        check(solved.status === 'won', `career-path: correct guess did not win on ${secret.name}`);
        check(
          solved.revealed === game.clues.length,
          `career-path: winning on ${secret.name} left ${solved.revealed}/${game.clues.length} clues hidden`,
        );
      }
      if (results.length > 15) {
        long++;
        const key = (game: career.GameState) =>
          game.clues.map((clue) => clue.result.tournament.name).sort().join('|');
        if (key(first) !== key(second)) varied++;
      }
    }
    check(samey === 0, `career-path ${mode}: ${samey} hands repeat one placement five times`);
    notes.push(
      `career-path ${mode}: ${hands} hands, ${(bands / Math.max(hands, 1)).toFixed(1)} finish bands each, ` +
        `${varied}/${long} long careers dealt a different hand on a second meeting`,
    );
    if (mode === 'random') {
      // A guarded opening can pull one ordinary clue forward, which is the only
      // way a hand breaks the ramp; a handful of all-win careers do.
      check(flat <= hands * 0.01, `career-path random: ${flat} of ${hands} hands do not build up`);
      const sorted = [...lastPlaces].sort((a, b) => a - b);
      const share = (top: number) => Math.round((100 * lastPlaces.filter((place) => place <= top).length) / Math.max(1, lastPlaces.length));
      notes.push(
        `career-path random: the last clue is a top 3 in ${share(3)}% of hands, top 10 in ${share(10)}%, ` +
          `median ${ordinal(sorted[Math.floor(sorted.length / 2)] ?? 0)}; ${flat} hands break the ramp`,
      );
    }
  }

  // The round the old picker served: Bugha opening on the World Cup.
  const bugha = answerable.find((p) => p.name === 'Bugha');
  if (bugha) {
    const game = career.createGame(bugha, majors.resultsFor(bugha.id), 'order', majors, 'bugha');
    const opening = game?.clues[0]?.result;
    notes.push(`career-path: Bugha's Order path opens on ${opening?.tournament.shortName} (${opening?.placement})`);
    check(
      !opening?.tournament.name.startsWith('Fortnite World Cup') && Boolean(game?.clues.at(-1)?.result.tournament.name.startsWith('Fortnite World Cup')),
      "career-path: Bugha's path does not keep the World Cup for last",
    );
  }

  // Five hearts, however many clues: a wrong guess costs one and brings the next
  // clue, a skip is free, a hint costs one and never the last.
  const [secret, ...others] = answerable;
  const wrongs = (game: career.GameState, n: number) =>
    others.slice(0, n).reduce((state, other) => career.submitGuess(state, other), game);
  for (const results of [majors.resultsFor(secret.id).slice(0, 1), majors.resultsFor(secret.id)]) {
    const game = career.createGame(secret, results, 'order', majors, 'hearts')!;
    const nearly = wrongs(game, LIVES - 1);
    check(nearly.status === 'playing' && career.heartsLeft(nearly) === 1, `career-path: ${LIVES - 1} wrong guesses on ${results.length} clues left ${career.heartsLeft(nearly)} hearts`);
    check(nearly.revealed === Math.min(game.clues.length, LIVES), 'career-path: a wrong guess did not bring the next clue');
    check(career.takeCountryHint(nearly) === nearly, 'career-path: a hint was sold for the last heart');
    const over = wrongs(game, LIVES);
    check(over.status === 'lost' && over.revealed === game.clues.length && career.record(over).outcome === 'lost', 'career-path: a round outlived its hearts');
    check(career.submitGuess(nearly, secret).status === 'won', 'career-path: the last heart cannot win');
    check(career.record(career.giveUp(nearly)).outcome === 'gave-up', 'career-path: giving up was recorded as running out');
    let skipped = game;
    for (let i = 0; i < 20; i++) skipped = career.revealNext(skipped);
    check(skipped.status === 'playing' && career.heartsLeft(skipped) === LIVES && career.cluesLeft(skipped) === 0, 'career-path: skipping cost a heart or ended the round');
    const told = career.takeCountryHint(game);
    check(career.heartsLeft(told) === LIVES - 1 && told.revealed === 1 && career.record(told).r.country === true, 'career-path: the nationality hint is not one heart');
  }

  // The teammate hint: offered on a team result showing, never on a solo one,
  // once per result but as often as there are hearts, and it names a whole team
  // — the right number of partners, the secret not among them.
  {
    const sizes: Record<string, number> = { Duo: 1, Trio: 2, Squad: 3 };
    let named = 0;
    let teamResults = 0;
    for (const player of answerable) {
      for (const result of majors.resultsFor(player.id)) {
        const mates = career.teammatesAt(result, player.id, majors);
        const size = sizes[result.tournament.mode ?? ''];
        if (!size) {
          check(mates === null, `career-path: a teammate hint on ${player.name}'s solo ${result.tournament.name}`);
          continue;
        }
        teamResults++;
        if (!mates) continue;
        named++;
        check(mates.length === size && !mates.includes(player.id), `career-path: ${player.name}'s teammates at ${result.tournament.name} read ${mates.join(', ')}`);
      }
    }
    check(named >= teamResults * 0.8, `career-path: only ${named} of ${teamResults} team results can name the teammates`);
    notes.push(`career-path: teammate hint names ${named} of ${teamResults} team results (${((100 * named) / teamResults).toFixed(1)}%)`);

    const hand = career.createGame(secret, majors.resultsFor(secret.id), 'random', majors, 'hint')!;
    const open = career.revealNext(career.revealNext(hand));
    const at = open.clues.findIndex((_clue, i) => career.canHint(open, i, majors));
    if (at >= 0) {
      const hinted = career.showTeammates(open, at, majors);
      check(career.heartsLeft(hinted) === LIVES - 1, 'career-path: the teammate hint did not cost a heart');
      check(hinted.hints.length === 1, 'career-path: the hint was not spent');
      check(career.showTeammates(hinted, at, majors) === hinted, 'career-path: one result hinted twice');
      check(career.record(hinted).r.hints?.[0] === at, 'career-path: the hint is not recorded');
    }
    // Asked for on every result, somebody's hand runs the hearts down to one and no further.
    let most = 0;
    for (const player of answerable.slice(0, 60)) {
      let state = career.createGame(player, majors.resultsFor(player.id), 'random', majors, 'hint')!;
      while (career.cluesLeft(state)) state = career.revealNext(state);
      for (let i = 0; i < state.clues.length; i++) state = career.showTeammates(state, i, majors);
      check(career.heartsLeft(state) >= 1 && state.status === 'playing', `career-path: hints ended ${player.name}'s round`);
      most = Math.max(most, state.hints.length);
    }
    check(most === LIVES - 1, `career-path: at most ${most} teammate hints on ${LIVES} hearts`);
    const hidden = hand.clues.findIndex((clue, i) => i >= hand.revealed && career.teammatesAt(clue.result, secret.id, majors));
    if (hidden >= 0) check(!career.canHint(hand, hidden, majors), 'career-path: a hint on a result not showing yet');
  }

  // An event field reaches its short careers; the roster does not.
  for (const pool of pools.pools) {
    const inPool = roster.players.filter((p) => pool.players.includes(p.id));
    const reached = majors.inField(inPool).length;
    const long = majors.eligible(inPool).length;
    check(reached >= long, `career-path: ${pool.label} lost players to the field rule`);
    notes.push(`career-path ${pool.label}: ${reached} of ${inPool.length} answerable (${long} with ${majors.minAppearances}+ majors)`);
  }
}

// ------------------------------------------------------------- 5. Who Are Ya
if (teammates && facts) {
  const byId = new Map(roster.players.map((p) => [p.id, p]));
  const answerable = roster.players.filter(
    (p) =>
      whoAreYa.usableClues(teammates.cluesFor(p.id, byId)).length >= whoAreYa.MIN_CLUES &&
      facts.of(p.id).apps >= whoAreYa.MIN_TOURNAMENTS,
  );
  check(answerable.length > 0, 'who-are-ya: nobody is answerable');
  notes.push(
    `who-are-ya: ${answerable.length} answerable (${whoAreYa.MIN_CLUES}+ teammates, ${whoAreYa.MIN_TOURNAMENTS}+ majors)`,
  );

  let early = 0;
  for (const mode of ['easy', 'hard', 'random'] as const) {
    for (const secret of answerable.slice(0, 120)) {
      const clues = teammates.cluesFor(secret.id, byId);
      const game = whoAreYa.createGame(secret, clues, mode, `wy-${mode}-${secret.id}`);
      check(game !== null, `who-are-ya: could not start on ${secret.name}`);
      if (!game) continue;
      check(
        !game.clues.some((clue) => clue.player.id === secret.id),
        `who-are-ya: ${secret.name} is listed as their own teammate`,
      );
      check(
        game.clues.every((clue) => clue.events >= whoAreYa.MIN_SHARED),
        `who-are-ya: ${secret.name}'s hand has a teammate under ${whoAreYa.MIN_SHARED} shared tournaments`,
      );
      // The number one teammate: last in the two ramped orders, and never in
      // the first four of Random.
      const top = game.clues.findIndex((clue) => clue.player.id === clues[0].player.id);
      if (mode === 'random') {
        if (top < Math.min(whoAreYa.TOP_HELD_BACK, game.clues.length - 1)) early++;
      } else {
        check(top === game.clues.length - 1, `who-are-ya ${mode}: ${secret.name}'s top teammate is not last`);
      }
      const solved = whoAreYa.submitGuess(game, secret);
      check(solved.status === 'won', 'who-are-ya: correct guess did not win');
      check(
        solved.revealed === game.clues.length,
        `who-are-ya: winning on ${secret.name} left ${solved.revealed}/${game.clues.length} clues hidden`,
      );
    }
  }
  check(early === 0, `who-are-ya random: the top teammate came in the first ${whoAreYa.TOP_HELD_BACK} clues ${early} times`);

  // Five hearts on any hand; the country hint and one count per teammate asked: a heart each, never the last.
  const secret = answerable.find((p) => p.countryName !== null)!;
  const others = roster.players.filter((p) => p.id !== secret.id);
  for (const size of [2, 50]) {
    const hand = whoAreYa.createGame(secret, teammates.cluesFor(secret.id, byId).slice(0, size), 'random', 'hearts')!;
    const wrongs = (n: number) => others.slice(0, n).reduce((state, p) => whoAreYa.submitGuess(state, p), hand);
    check(hand.clues.length <= whoAreYa.MAX_CLUES, `who-are-ya: a hand of ${hand.clues.length}`);
    check(wrongs(LIVES - 1).status === 'playing' && whoAreYa.heartsLeft(wrongs(LIVES - 1)) === 1, 'who-are-ya: a hand ended before its hearts');
    check(wrongs(LIVES).status === 'lost', 'who-are-ya: a hand outlived its hearts');
    check(whoAreYa.record(whoAreYa.giveUp(wrongs(1))).outcome === 'gave-up', 'who-are-ya: giving up read as running out');
    const both = whoAreYa.showCount(whoAreYa.takeCountryHint(hand), 0);
    check(whoAreYa.heartsLeft(both) === LIVES - 2 && both.revealed === 1, 'who-are-ya: the hints did not cost a heart each');
    check(whoAreYa.showsCount(both, 0) && !whoAreYa.showsCount(both, 1) && !whoAreYa.showsCount(hand, 0), 'who-are-ya: the count hint showed another teammate');
    check(whoAreYa.record(both).r.hints === 2 && whoAreYa.record(both).r.hinted?.join() === 'country,count', 'who-are-ya: the hints are not recorded');
    check(whoAreYa.showCount(both, 0) === both && whoAreYa.showCount(hand, 1) === hand, 'who-are-ya: a count sold twice, or for a teammate not showing');
    let all = hand;
    while (whoAreYa.cluesLeft(all)) all = whoAreYa.revealNext(all);
    for (let i = 0; i < all.clues.length; i++) all = whoAreYa.showCount(all, i);
    check(all.hints.length === Math.min(all.clues.length, LIVES - 1) && whoAreYa.heartsLeft(all) >= 1, `who-are-ya: ${all.hints.length} counts on ${LIVES} hearts`);
    if (whoAreYa.heartsLeft(all) === 1) check(whoAreYa.takeCountryHint(all) === all, 'who-are-ya: a hint was sold for the last heart');
  }
}
