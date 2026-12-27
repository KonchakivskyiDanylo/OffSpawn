import { matchPlayer, suggestPlayers } from '@/lib/text';
import { recordedRound } from './hl-rounds';
import { readRates, replay, tallyRates, withFame, writeAnswers, type Deal } from '@/games/higher-lower/deal';
import * as hl from '@/games/higher-lower/engine';
import { check, facts as factsFile, notes, roster } from './setup';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;

// ------------------------------------------------------------- 1. name search
// The one piece of shared logic every typing game depends on.
{
  const aqua = roster.players.filter((p) => p.name.toLowerCase() === 'aqua');
  notes.push(`search: ${aqua.length} players answer to "Aqua"`);
  for (const [input, expected] of [
    ['peterbo', 'Peterbot'],
    ['clix', 'Clix'],
  ] as const) {
    const found = matchPlayer(input, roster.players);
    check(found !== null, `search: "${input}" resolved to nothing (expected ${expected})`);
  }
  // An alias must find its player — this is the shxrk/Shark case.
  const withAlias = roster.players.find((p) => p.aliases.length > 0);
  if (withAlias) {
    const viaAlias = matchPlayer(withAlias.aliases[0], roster.players);
    check(
      viaAlias !== null,
      `search: alias "${withAlias.aliases[0]}" did not resolve (expected ${withAlias.name})`,
    );
  }
  check(suggestPlayers('cl', roster.players, 5).length > 0, 'search: two letters suggested nothing');
}

// --------------------------------------------------------- 2. Higher or Lower
// Played perfectly for forty rounds, five runs per level, checking the pairing
// keeps the promises the schedule makes: it opens on famous names, never
// leaves the level's cap, never deals a free tie, and once the schedule has
// reached "close" it never serves an obvious pair — the 1-versus-5 on round
// thirty that started all this. And that the answers cannot be read off the
// board: not by flipping the last one, not by the nought on the left.
// FNCS Finals reads `facts.json`, attached to the roster the way the page does it.
const DAY = '2026-12-27';
const contenders: hl.Contender[] = facts
  ? withFame(roster.players, facts, DAY).map((p) => ({ ...p, fncsFinals: facts.of(p.id).fncsApps }))
  : roster.players;
const hlCategories: hl.Category[] = facts
  ? ['age', 'earnings', 'yearEarnings', 'fncsWins', 'fncsFinals']
  : ['age', 'earnings', 'yearEarnings', 'fncsWins'];
/**
 * The run checks for one category over one set of players. `tag` names it in
 * the output — the category, or Placement and the event it is about.
 */
export function checkHigherLower(contenders: readonly hl.Contender[], category: hl.Category, tag: string = category) {
  // The engine's own fame order: recognition, or the count itself on a follower category.
  const ranked = hl.rankFor(contenders, category);
  const rank = new Map(ranked.map((player, index) => [player.id, index + 1]));
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    let rounds = 0;
    let onSchedule = 0;
    let ties = 0;
    let deepest = 0;
    // Consecutive answers that flipped direction, and shown noughts that went
    // up — the two ways Hard's FNCS Wins could be read without knowing anyone.
    let turns = 0;
    let flips = 0;
    let fromNought = 0;
    let noughtUp = 0;
    for (let run = 0; run < 5; run++) {
      let state = hl.createGame(contenders, category, difficulty, `hl-${tag}-${difficulty}-${run}`);
      check(state !== null, `higher-lower: could not start ${tag}/${difficulty}`);
      if (!state) continue;
      check(
        [state.current, state.challenger].every((player) => (rank.get(player.id) ?? Infinity) <= hl.WINDOW[difficulty].start),
        `higher-lower ${tag}/${difficulty}: round one was not two of the best known`,
      );

      let previous: hl.Answer | null = null;
      while (state.status === 'playing' && hl.roundOf(state) <= 40) {
        const round = hl.roundOf(state);
        const scheduled = hl.closenessFor(difficulty, round);
        const where = `${tag}/${difficulty} run ${run} round ${round}`;
        rounds++;
        if (hl.fitsBand(state.current, state.challenger, category, scheduled)) onSchedule++;
        deepest = Math.max(deepest, rank.get(state.challenger.id) ?? Infinity);

        check(
          (rank.get(state.challenger.id) ?? Infinity) <= hl.WINDOW[difficulty].cap,
          `higher-lower ${where}: ${state.challenger.name} is outside the level's cap`,
        );
        const truth = hl.correctAnswer(state);
        if (truth === 'equal') ties++;
        check(
          truth !== 'equal' || hl.hasEqualButton(category),
          `higher-lower ${where}: dealt a tie with no Equal button`,
        );
        if (previous && previous !== 'equal' && truth !== 'equal') {
          turns++;
          if (previous !== truth) flips++;
        }
        previous = truth;
        if (category === 'fncsWins' && state.current.fncsWins === 0) {
          fromNought++;
          if (truth === 'higher') noughtUp++;
        }
        if (category !== 'fncsWins' && (scheduled === 'close' || scheduled === 'very-close')) {
          check(
            !hl.fitsBand(state.current, state.challenger, category, 'obvious'),
            `higher-lower ${where}: served an obvious pair`,
          );
        }

        state = hl.submitAnswer(state, truth);
        check(state.status !== 'gameover', `higher-lower ${where}: perfect play lost`);
        if (state.status === 'gameover') break;
        state = hl.nextRound(state);
      }
    }
    const share = onSchedule / Math.max(rounds, 1);
    const flipped = flips / Math.max(turns, 1);
    notes.push(
      `higher-lower ${tag}/${difficulty}: ${rounds} rounds, ${Math.round(share * 100)}% in the ` +
        `scheduled band, deepest challenger #${deepest}, ${ties} ties, ` +
        `${Math.round(flipped * 100)}% of answers flipped direction`,
    );
    // An answer that just went up used to be followed by one going down: 93%
    // of Hard's FNCS answers flipped, so "the opposite of last time" won the
    // game. A fair coin flips half the time; three in four is the alarm.
    check(
      flipped < 0.75,
      `higher-lower ${tag}/${difficulty}: ${Math.round(flipped * 100)}% of answers flipped direction`,
    );
    // FNCS Wins has Equal on every level (13 Oct 2026), so a shown nought can be
    // equal and must sometimes be — it used to go up every time on Easy and
    // Medium, a free Higher in about one FNCS round in six.
    if (category === 'fncsWins') {
      check(fromNought > 0, `higher-lower fncsWins/${difficulty}: no nought was ever shown`);
      check(
        noughtUp < fromNought * 0.75,
        `higher-lower fncsWins/${difficulty}: ${noughtUp} of ${fromNought} shown noughts went up`,
      );
      notes.push(`higher-lower fncsWins/${difficulty}: ${noughtUp} of ${fromNought} shown noughts went up`);
    }
    // FNCS Wins runs on small integers and a few hundred title-holders, so its
    // bands are often unreachable and the nearest miss stands in — measured,
    // not held to a number.
    if (category !== 'fncsWins') {
      check(share >= 0.7, `higher-lower ${tag}/${difficulty}: only ${Math.round(share * 100)}% on schedule`);
    }
    // Legitimate ties must still not be the whole game.
    check(ties < rounds * 0.5, `higher-lower ${tag}/${difficulty}: ${ties} of ${rounds} rounds were ties`);
  }
}
for (const category of hlCategories) checkHigherLower(contenders, category);

// Placement counts down: 1st is higher than 10th, and nine places of fifty is
// a close pair. Runs over a real field are in section 12, once cell 5 has
// written an event's results.
{
  const [a, b] = roster.players;
  const first: hl.Contender = { ...a, placement: { place: 1, of: 50 } };
  const tenth: hl.Contender = { ...b, placement: { place: 10, of: 50 } };
  check(hl.valueOf(first, 'placement') > hl.valueOf(tenth, 'placement'), 'higher-lower placement: 1st is not higher than 10th');
  check(hl.fitsBand(first, tenth, 'placement', 'close'), 'higher-lower placement: 1st against 10th of 50 is not close');
  const placed = hl.withPlacements([a, b], { [a.id]: 3 });
  check(
    hl.eligible(placed, 'placement').length === 1 && placed[0].placement?.of === 3,
    'higher-lower placement: withPlacements attached the wrong finishes',
  );
}

// Age is Older or Younger by the birth dates, never a tie; Equal is FNCS Wins' alone.
{
  const [a, b] = roster.players.filter((p) => p.birthDate);
  const older: hl.Contender = { ...a, birthDate: '2003-03-01', age: 23 };
  const younger: hl.Contender = { ...b, birthDate: '2003-09-01', age: 23 };
  check(hl.valueOf(older, 'age') > hl.valueOf(younger, 'age'), 'higher-lower age: two 23-year-olds are not split by their birthdays');
  check(hl.valueOf(older, 'age') === hl.valueOf({ ...b, birthDate: '2003-03-01', age: 23 }, 'age'), 'higher-lower age: one birthday is not level with itself');
  check(hl.answerLabel('age', 'higher') === 'older' && hl.answerLabel('age', 'lower') === 'younger', 'higher-lower age: the answers do not read older and younger');
  check(
    (['age', 'earnings', 'yearEarnings', 'fncsFinals', 'placement', 'twitch', 'youtube'] as const).every((c) => !hl.hasEqualButton(c)) && hl.hasEqualButton('fncsWins'),
    'higher-lower: Equal is offered somewhere other than FNCS Wins',
  );
  // Earnings in the year is seasonal: on offer, and in Mixed, up to its last day and gone the day after.
  const offeredOn = (day: string) =>
    hl.CATEGORIES.filter((c) => !c.eventOnly && hl.isOffered(c, day)).map((c) => c.id).join();
  const last = hl.YEAR_EARNINGS_UNTIL;
  const after = new Date(Date.parse(`${last}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  check(offeredOn(last) === 'age,earnings,yearEarnings,fncsWins', `higher-lower: on ${last} the categories on offer are ${offeredOn(last)}`);
  check(offeredOn(after) === 'age,earnings,fncsWins', `higher-lower: on ${after} the categories on offer are ${offeredOn(after)}`);
  check(hl.mixedCategories(after).join() === offeredOn(after), 'higher-lower: Mixed draws from other than the categories on offer');
}

// Earnings in the year: only players with money that year, compared as money.
{
  const year = hl.eligible(roster.players, 'yearEarnings');
  check(year.length > 50, `higher-lower yearEarnings: only ${year.length} players earned in ${hl.EARNINGS_YEAR}`);
  check(year.every((p) => (p.earningsByYear[hl.EARNINGS_YEAR] ?? 0) > 0), 'higher-lower yearEarnings: a $0 year is in the pool');
  notes.push(`higher-lower yearEarnings: ${year.length} players with ${hl.EARNINGS_YEAR} prize money`);
}

// Mixed: every round a category the shown player has a value in, never the
// one just asked; each pair dealt by its own category's rules; and a seed is
// the same players in the same categories — what a challenge link relies on.
{
  const mix = hl.mixedCategories(hl.YEAR_EARNINGS_UNTIL);
  const rankings = new Map(mix.map((category) => [category, hl.rankFor(roster.players, category)]));
  const play = (difficulty: hl.Difficulty, seed: string, rounds = 40) => {
    let state = hl.createGame(roster.players, 'mixed', difficulty, seed, false, mix);
    const trail: string[] = [];
    const where = `higher-lower mixed/${difficulty}/${seed}`;
    check(state !== null && state.mixed !== null, `${where}: could not start`);
    if (!state) return { trail, used: new Set<string>(), inBand: 0, total: 0 };
    let previous: hl.Category | null = null;
    const used = new Set<string>();
    let inBand = 0;
    let total = 0;
    while (state.status === 'playing' && hl.roundOf(state) <= rounds) {
      const { category, current, challenger } = state;
      const round = hl.roundOf(state);
      trail.push(`${category}:${current.id}>${challenger.id}`);
      used.add(category);
      total++;
      check(category !== previous, `${where} round ${round}: ${category} twice in a row`);
      check(mix.includes(category), `${where} round ${round}: ${category} is not one Mixed draws from`);
      check(
        hl.eligible([current, challenger], category).length === 2,
        `${where} round ${round}: ${current.name} or ${challenger.name} has no ${category} value`,
      );
      const rank = rankings.get(category)!.findIndex((p) => p.id === challenger.id) + 1;
      check(rank > 0 && rank <= hl.WINDOW[difficulty].cap, `${where} round ${round}: ${challenger.name} is outside ${category}'s cap`);
      const truth = hl.correctAnswer(state);
      check(truth !== 'equal' || hl.hasEqualButton(category), `${where} round ${round}: a tie with no Equal button`);
      if (hl.fitsBand(current, challenger, category, hl.closenessFor(difficulty, round))) inBand++;
      previous = category;
      state = hl.submitAnswer(state, truth);
      check(state.status !== 'gameover', `${where} round ${round}: perfect play lost`);
      state = hl.nextRound(state);
    }
    return { trail, used, inBand, total };
  };
  for (const difficulty of ['easy', 'medium', 'hard'] as const) {
    let inBand = 0;
    let total = 0;
    const used = new Set<string>();
    for (let run = 0; run < 4; run++) {
      const seed = `hl-mixed-${difficulty}-${run}`;
      const first = play(difficulty, seed);
      const again = play(difficulty, seed);
      check(first.trail.join() === again.trail.join(), `higher-lower mixed/${difficulty}/${seed}: one seed dealt two runs`);
      inBand += first.inBand;
      total += first.total;
      first.used.forEach((category) => used.add(category));
    }
    check(used.size >= Math.min(3, mix.length), `higher-lower mixed/${difficulty}: only ${[...used].join(', ')} came up`);
    check(total > 0 && inBand / total >= 0.7, `higher-lower mixed/${difficulty}: only ${inBand} of ${total} rounds on schedule`);
    notes.push(`higher-lower mixed/${difficulty}: ${total} rounds, ${Math.round((inBand / Math.max(1, total)) * 100)}% on schedule, categories ${[...used].join(', ')}`);
  }
}


// FNCS Wins must now include players on nought.
{
  const pool = hl.eligible(roster.players, 'fncsWins');
  const zeroes = pool.filter((p) => p.fncsWins === 0).length;
  check(zeroes > 0, 'higher-lower: FNCS Wins still excludes players with no title');
  notes.push(`higher-lower fncsWins: ${pool.length} eligible, ${zeroes} on nought`);
}

// The levels' promises (27 Dec 2026): Easy has big gaps to round 12 and is never
// very close; only Hard has no easier round now and then.
{
  const rounds = Array.from({ length: 60 }, (_, i) => i + 1);
  check(rounds.slice(0, 12).every((r) => hl.closenessFor('easy', r) === 'obvious'), 'higher-lower: Easy closes in before round 13');
  check(rounds.every((r) => hl.closenessFor('easy', r) !== 'very-close'), 'higher-lower: Easy gets very close');
  check(hl.closenessFor('easy', 21) === 'moderate' && hl.closenessFor('easy', 32) === 'moderate' && hl.closenessFor('easy', 33) === 'close', 'higher-lower: Easy is off its schedule');
  check(rounds.slice(12).every((r) => hl.closenessFor('hard', r) === 'very-close'), 'higher-lower: Hard has a breather');
}

if (facts) {
  const players = withFame(roster.players, facts, DAY);

  // Nobody opens every run, which Bugha used to (89% of Career Earnings runs).
  for (const category of ['earnings', 'age', 'fncsWins'] as const) {
    const opened = new Map<string, number>();
    for (let i = 0; i < 60; i++) {
      const name = hl.createGame(players, category, 'easy', `open-${i}`)!.current.name;
      opened.set(name, (opened.get(name) ?? 0) + 1);
    }
    const [name, times] = [...opened].sort((a, b) => b[1] - a[1])[0];
    check(times <= 9 && opened.size >= 20, `higher-lower ${category}: ${name} opens ${times} of 60 runs, ${opened.size} different openers`);
  }
  // Easy stays with names people know.
  const known = hl.rankFor(players, 'earnings').slice(0, hl.WINDOW.easy.cap) as hl.Contender[];
  check(known.every((p) => (p.fame ?? 0) > 3), 'higher-lower: Easy reaches players few would know');

  // Of a few seeds, the run with the fewest players seen lately is dealt, and it is exactly that seed's run.
  {
    const deal = (seed: string) => hl.createGame(players, 'earnings', 'easy', seed);
    const seeds = ['a', 'b', 'c', 'd', 'e'];
    const first = deal('a')!;
    const next = hl.freshest(seeds, deal, [first.current.id, first.challenger.id])!;
    check(next.seed !== 'a' && next.current.id === deal(next.seed)!.current.id, 'higher-lower: a run seen a moment ago was dealt again');
    check(hl.freshest(seeds, deal, [])!.seed === 'a', 'higher-lower: with nothing to avoid the first seed is not taken');
  }

  // Real answers move a pair: one everybody misses is not an easy round, one play says little.
  {
    const find = (closeness: hl.Closeness) => {
      const ranked = hl.rankFor(players, 'earnings').slice(0, 60);
      for (const a of ranked) for (const b of ranked) if (a !== b && hl.fitsBand(a, b, 'earnings', closeness)) return [a, b] as const;
      throw new Error('no pair');
    };
    const [a, b] = find('obvious');
    const after = (seen: number, right: number) =>
      readRates(tallyRates(DAY, Array.from({ length: seen }, (_, i) => recordedRound(a, b, i < right)), roster.players));
    check(hl.fitsRound(a, b, 'earnings', 'obvious', after(3, 2)), 'higher-lower: three plays outweighed the gap');
    check(!hl.fitsRound(a, b, 'earnings', 'obvious', after(20, 6)), 'higher-lower: a pair missed 14 times in 20 still counts as obvious');
    const [c, d] = find('very-close');
    const easy = readRates(tallyRates(DAY, Array.from({ length: 30 }, () => recordedRound(c, d, true)), roster.players));
    check(!hl.fitsRound(c, d, 'earnings', 'very-close', easy) && hl.fitsRound(d, c, 'earnings', 'obvious', easy), 'higher-lower: a pair always called right still counts as very close');
    check(tallyRates(DAY, [{ id: 1, at: '', body: { r: { pairs: [null, { shown: 1 }, { shown: { id: a.id } }] } } } as never], roster.players).pairs.length === 0, 'higher-lower: a broken round was counted');
  }

  // The leaderboard's replay: the same deal and answers give the same score, and answers to no run give none.
  for (const category of ['mixed', 'earnings', 'age'] as const) {
    const deal: Deal = { seed: `replay-${category}`, category, level: 'medium', day: DAY, rated: false };
    let state = hl.createGame(players, category, 'medium', deal.seed, false, hl.mixedCategories(DAY))!;
    const answers: hl.Answer[] = [];
    for (let i = 0; i < 12; i++) {
      answers.push(hl.correctAnswer(state));
      state = hl.nextRound(hl.submitAnswer(state, answers[i]));
    }
    answers.push(hl.correctAnswer(state) === 'higher' ? 'lower' : 'higher');
    const sent = writeAnswers(answers);
    check(replay(players, deal, null, sent) === 12, `higher-lower ${category}: a run of 12 replayed as ${replay(players, deal, null, sent)}`);
    check(replay(players, deal, null, `${sent}h`) === null && replay(players, deal, null, 'x') === null, `higher-lower ${category}: answers after the end were taken`);
  }
}
