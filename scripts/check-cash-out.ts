/**
 * Checks for Cash Out.
 *
 * Run with: npx tsx scripts/check-cash-out.ts
 *
 * Deals a few hundred games at every level and in every category from the
 * real export and asserts what makes a game fair: every number asked about is
 * known and at least $1,000, nobody comes up twice in one game, every hint is
 * a fact that does not print the answer and names no major that has not been
 * played yet, and a challenge link deals the same five. Then the scoring, the
 * typed-amount parser, three-figure guesses (− and + reach every one, the
 * slider never traps a keyboard) and the slider at their edges.
 */
import { decodeChallenge, encodeChallenge, option } from '@/lib/challenge';
import { loadMajors } from '@/data/liquipedia/majors';
import { loadRoster } from '@/data/liquipedia/roster';
import { money, moneyShort } from '@/lib/format';
import {
  CATEGORIES,
  clampGuess,
  createGame,
  fromSlider,
  howFar,
  generatePuzzle,
  isFinished,
  isOver,
  advance,
  LEVELS,
  lockIn,
  MAX_GUESS,
  MIN_AMOUNT,
  MIN_GUESS,
  moneyFigures,
  nudge,
  nudgeSize,
  parseMoney,
  points,
  poolFor,
  rawScore,
  record,
  ROUNDS,
  shareLines,
  slideTo,
  SLIDER_STEPS,
  snap,
  START_GUESS,
  takeHint,
  todayIso,
  toSlider,
  total,
  typedGuess,
  type Puzzle,
} from '@/games/cash-out/engine';

const GAMES_PER_SETUP = 300;

let failures = 0;
function check(condition: unknown, message: string): void {
  if (!condition) {
    failures++;
    if (failures <= 30) console.error(`  ✗ ${message}`);
  }
}

const roster = await loadRoster();
const majors = await loadMajors();
const today = todayIso();

// ------------------------------------------------------------------ pools --

console.log('Pools (players who can come up):');
for (const level of LEVELS) {
  const career = poolFor(roster, level, 'career');
  const year = poolFor(roster, level, 'year');
  const playerYears = year.reduce(
    (sum, player) => sum + Object.values(player.earningsByYear).filter((amount) => amount >= MIN_AMOUNT).length,
    0,
  );
  console.log(`  ${level.padEnd(6)} career ${String(career.length).padStart(5)}   one year ${String(year.length).padStart(5)} players, ${playerYears} player-years`);
  check(career.length >= ROUNDS * 4, `${level}: career pool too small (${career.length})`);
  check(year.length >= ROUNDS * 4, `${level}: year pool too small (${year.length})`);
}
const skipped = roster.players.filter((player) => !(player.earningsKnown && player.earnings >= MIN_AMOUNT));
console.log(`  left out: ${skipped.length} roster players under $${MIN_AMOUNT.toLocaleString('en-US')} on record`);

// ---------------------------------------------------------------- puzzles --

const playedEvents = new Set(
  majors.tournaments
    .filter((event) => event.date <= today && majors.fieldOf(event.name).some((place) => place.placement === 1))
    .map((event) => event.shortName),
);
const futureEvents = majors.tournaments.filter((event) => !playedEvents.has(event.shortName)).map((event) => event.shortName);

const sameDeal = (a: Puzzle, b: Puzzle) =>
  a.rounds.length === b.rounds.length &&
  a.rounds.every(
    (round, index) =>
      round.player.id === b.rounds[index].player.id &&
      round.year === b.rounds[index].year &&
      round.actual === b.rounds[index].actual &&
      round.hint.text === b.rounds[index].hint.text,
  );

console.log('\nGames:');
for (const level of LEVELS) {
  for (const category of CATEGORIES) {
    const hintKinds = { fncs: 0, major: 0, year: 0 };
    let years = 0;
    let smallest = Number.POSITIVE_INFINITY;
    let biggest = 0;
    let dealt = 0;
    for (let n = 0; n < GAMES_PER_SETUP; n++) {
      const seed = `check-${level}-${category}-${n}`;
      const puzzle = generatePuzzle(roster, majors, level, category, seed, today);
      check(puzzle, `${level}/${category}/${seed}: no game dealt`);
      if (!puzzle) continue;
      dealt++;
      check(puzzle.rounds.length === ROUNDS, `${seed}: ${puzzle.rounds.length} rounds`);

      const ids = puzzle.rounds.map((round) => round.player.id);
      check(new Set(ids).size === ids.length, `${seed}: a player twice (${ids.join(', ')})`);

      for (const round of puzzle.rounds) {
        const { player } = round;
        const where = `${seed}: ${player.name}${round.year ? ` ${round.year}` : ''}`;
        check(category === 'mix' || round.kind === category, `${where}: a ${round.kind} round in ${category}`);
        check(player.earningsKnown, `${where}: earnings not known`);
        check(round.actual >= MIN_AMOUNT && round.actual <= MAX_GUESS, `${where}: ${round.actual} out of range`);
        if (round.year === null) {
          check(round.actual === player.earnings, `${where}: career number is not the career total`);
        } else {
          years++;
          check(round.actual === player.earningsByYear[round.year], `${where}: year number is not that year's`);
          check(round.actual <= player.earnings, `${where}: one year above the career total`);
        }
        const band = level === 'easy' ? ['easy'] : level === 'medium' ? ['easy', 'medium'] : ['easy', 'medium', 'hard'];
        check(band.includes(player.tier), `${where}: ${player.tier} player on ${level}`);

        // The hint narrows the guess; it must never print it.
        hintKinds[round.hint.kind]++;
        const hint = round.hint.text;
        check(hint.length > 0, `${where}: empty hint`);
        check(!hint.includes('$'), `${where}: hint has a dollar figure: ${hint}`);
        check(
          !hint.includes(money(round.actual)) && !hint.includes(moneyShort(round.actual)),
          `${where}: hint prints the answer: ${hint}`,
        );
        for (const name of futureEvents) {
          check(!hint.includes(` at ${name}`), `${where}: hint names an unplayed event: ${hint}`);
        }
        smallest = Math.min(smallest, round.actual);
        biggest = Math.max(biggest, round.actual);
      }

      // The challenge link: encoded, decoded and dealt again, the same five.
      const link = decodeChallenge(encodeChallenge({ s: puzzle.seed, o: { level, category }, b: '412/500' }));
      check(link, `${seed}: challenge does not decode`);
      if (link) {
        const again = generatePuzzle(
          roster,
          majors,
          option(link, 'level', LEVELS, 'easy'),
          option(link, 'category', CATEGORIES, 'mix'),
          link.s,
          today,
        );
        check(again && sameDeal(puzzle, again), `${seed}: challenge link deals a different game`);
      }

      // Without the majors file the players stay the same; only the hints may change.
      if (n < 20) {
        const bare = generatePuzzle(roster, null, level, category, seed, today);
        check(
          bare && bare.rounds.every((round, index) => round.player.id === puzzle.rounds[index].player.id && round.year === puzzle.rounds[index].year),
          `${seed}: the majors file changes who is dealt`,
        );
      }

      // Played through: perfect guesses with a hint on the first round.
      let game = createGame(puzzle);
      for (const [index, round] of puzzle.rounds.entries()) {
        if (index === 0) game = takeHint(game);
        game = lockIn(game, round.actual);
        game = advance(game);
      }
      check(isFinished(game) && isOver(game), `${seed}: not over after five`);
      check(total(game) === 480, `${seed}: perfect game with one hint scored ${total(game)}, not 480`);
      const { r, outcome } = record(game);
      check(outcome === 'cleared' && r.answers.length === ROUNDS && r.hints === 1 && r.score === 480, `${seed}: bad record`);
      // The hinted perfect round scores 80, which is a yellow square.
      check(shareLines(game)[1] === '🟨🟩🟩🟩🟩', `${seed}: share row ${shareLines(game)[1]}`);
      // A guess is locked in at three figures, whatever reaches it.
      const odd = lockIn(createGame(puzzle), 1_234_567).answers[0];
      check(odd.guess === 1_230_000, `${seed}: $1,234,567 locked in as ${odd.guess}`);
    }
    console.log(
      `  ${level.padEnd(6)} ${category.padEnd(6)} ${dealt}/${GAMES_PER_SETUP} dealt, ${years} year rounds, ` +
        `numbers ${money(smallest)}–${money(biggest)}, hints fncs ${hintKinds.fncs} / major ${hintKinds.major} / year ${hintKinds.year}`,
    );
  }
}
console.log(`  unplayed majors kept out of hints: ${futureEvents.length} (${[...new Set(futureEvents.map((name) => name.replace(/:.*/, '')))].join(', ')})`);

// ---------------------------------------------------------------- scoring --

console.log('\nScoring:');
const cases: [string, number, number, boolean, number][] = [
  ['exact', 100_000, 100_000, false, 100],
  ['5% high', 105_000, 100_000, false, 100],
  ['5% low', 95_000, 100_000, false, 100],
  ['just over 5%', 105_001, 100_000, false, 97],
  ['10% high', 110_000, 100_000, false, 94],
  ['2x high', 200_000, 100_000, false, 57],
  ['2x low', 50_000, 100_000, false, 57],
  ['5x high', 500_000, 100_000, false, 0],
  ['5x low', 20_000, 100_000, false, 0],
  ['10x high', 1_000_000, 100_000, false, 0],
  ['guess 0', 0, 100_000, false, 0],
  ['actual 0', 100_000, 0, false, 0],
  ['exact, hinted', 100_000, 100_000, true, 80],
  ['2x high, hinted', 200_000, 100_000, true, 46],
];
for (const [name, guess, actual, hinted, want] of cases) {
  const got = points(guess, actual, hinted);
  check(got === want, `scoring ${name}: ${got}, want ${want}`);
}
// Symmetric on the log scale, and never rising as the guess moves away.
for (const factor of [1.2, 1.5, 2, 3, 4.9]) {
  check(rawScore(100_000 * factor, 100_000) === rawScore(100_000 / factor, 100_000), `scoring not symmetric at ${factor}x`);
}
let previous = 101;
for (let guess = 100_000; guess <= 600_000; guess += 5_000) {
  const score = rawScore(guess, 100_000);
  check(score <= previous, `scoring rises at ${guess}`);
  previous = score;
}
console.log(`  ${cases.length} cases, symmetry and monotonicity`);

// ------------------------------------------------------------------ input --

console.log('\nInput:');
const parses: [string, number | null][] = [
  ['250k', 250_000],
  ['250K', 250_000],
  ['1.2m', 1_200_000],
  ['1.2M', 1_200_000],
  ['1.25m', 1_250_000],
  ['1,250,000', 1_250_000],
  ['$1,250,000', 1_250_000],
  ['205k', 205_000],
  ['$1850', 1_850],
  ['12,300', 12_300],
  ['$40,000', 40_000],
  ['40,000', 40_000],
  ['$ 3,858,272', 3_858_272],
  ['2 million', 2_000_000],
  ['1.25 million', 1_250_000],
  ['1,2m', 1_200_000],
  ['1,25m', 1_250_000],
  ['.5m', 500_000],
  ['12000', 12_000],
  ['abc', null],
  ['', null],
  ['0', null],
  ['k', null],
  ['12x', null],
  ['5constructor', null],
  ['1.2.3', null],
];
for (const [text, want] of parses) {
  const got = parseMoney(text);
  check(got === want, `parse "${text}": ${got}, want ${want}`);
}
// What a typed amount locks in: as typed, to three figures at most.
const typed: [string, number | null][] = [
  ['1.25m', 1_250_000],
  ['1,250,000', 1_250_000],
  ['205k', 205_000],
  ['$1850', 1_850],
  ['12,345', 12_300],
  ['1,234,567', 1_230_000],
  ['12.34k', 12_300],
  ['$ 3,858,272', 3_860_000],
  ['50', MIN_GUESS],
  ['20m', MAX_GUESS],
  ['abc', null],
];
for (const [text, want] of typed) {
  const got = typedGuess(text);
  check(got === want, `typed "${text}" locks in ${got}, want ${want}`);
}

check(fromSlider(0) === MIN_GUESS && fromSlider(1000) === MAX_GUESS, 'slider ends are not $100 and $10M');
check(clampGuess(5) === MIN_GUESS && clampGuess(5e9) === MAX_GUESS, 'clamp');
const snaps: [number, number][] = [
  [12_345, 12_300],
  [344_999, 345_000],
  [1_249_999, 1_250_000],
  [1_254_999, 1_250_000],
  [204_600, 205_000],
  [1_849, 1_850],
  [99_950, 100_000],
  [3_858_272, 3_860_000],
  [999, 999],
  [50, 100],
];
for (const [value, want] of snaps) check(snap(value) === want, `snap ${value}: ${snap(value)}, want ${want}`);
check(snap(1_249_999, 2) === 1_200_000, 'two-figure snap');
// The thumb keeps its own position (a snapped guess is coarser than a step at
// the bottom of each decade), so what matters is that the guess keeps moving
// as the thumb does — an arrow key at a time — and that a value moved onto the
// thumb (typed, or − and +) reads back as itself.
let longestFlat = 0;
let flat = 0;
for (let position = 0; position <= 1000; position++) {
  const value = fromSlider(position);
  const digits = String(value).replace(/0+$/, '');
  check(digits.length <= 2, `slider ${position} gives ${value}, more than two figures`);
  check(fromSlider(toSlider(value)) === value, `slider ${position} -> ${value} -> back to ${fromSlider(toSlider(value))}`);
  if (position > 0) {
    check(value >= fromSlider(position - 1), `slider goes down at ${position}`);
    flat = value === fromSlider(position - 1) ? flat + 1 : 0;
    longestFlat = Math.max(longestFlat, flat);
  }
}
check(longestFlat < 10, `the guess stands still for ${longestFlat} slider steps`);
const nudges: [number, 1 | -1, number][] = [
  [12_000, 1, 12_100],
  [12_000, -1, 11_900],
  [99_900, 1, 100_000],
  [100_000, -1, 99_900],
  [1_000, -1, 999],
  [1_200_000, 1, 1_210_000],
  [1_240_000, 1, 1_250_000],
  [1_260_000, -1, 1_250_000],
  [123_456, 1, 124_000],
  [123_456, -1, 123_000],
  [9_990_000, 1, MAX_GUESS],
  [MAX_GUESS, -1, 9_990_000],
  [MIN_GUESS, 1, 101],
  [MIN_GUESS, -1, MIN_GUESS],
  [MAX_GUESS, 1, MAX_GUESS],
];
for (const [value, direction, want] of nudges) {
  check(nudge(value, direction) === want, `nudge ${value} ${direction}: ${nudge(value, direction)}, want ${want}`);
}
check(nudgeSize(1_250_000, 1) === 10_000 && nudgeSize(100_000, -1) === 100, 'nudge sizes');

// − and + walk every three-figure value from $100 to $10M, one at a time, both ways.
const ladder = [MIN_GUESS];
while (ladder[ladder.length - 1] < MAX_GUESS && ladder.length < 10_000) {
  ladder.push(nudge(ladder[ladder.length - 1], 1));
}
check(ladder.length === 4501, `− and + reach ${ladder.length} values, want 4,501 (900 a decade)`);
check(ladder.every((value, i) => i === 0 || value > ladder[i - 1]), '+ does not always go up');
check(ladder.every((value) => snap(value) === value), 'a + step lands off three figures');
check(ladder.every((value, i) => i === 0 || nudge(value, -1) === ladder[i - 1]), '− does not retrace +');
for (const want of [1_250_000, 205_000, 12_300, 1_850]) check(ladder.includes(want), `${money(want)} cannot be reached`);

// The thumb after − and +: an arrow key never moves the guess against it, and
// keeps going until the guess moves on — the old keyboard trap, at three figures.
let longestWait = 0;
for (const start of ladder) {
  for (const direction of [1, -1] as const) {
    let position = toSlider(start);
    let guess = start;
    let presses = 0;
    while (guess === start && presses < 50) {
      const next = Math.min(SLIDER_STEPS, Math.max(0, position + direction));
      if (next === position) break;
      const value = slideTo(guess, position, next);
      check(direction === 1 ? value >= guess : value <= guess, `slider moves ${money(start)} against the thumb`);
      guess = value;
      position = next;
      presses++;
    }
    const stuck = guess === start && !(direction === 1 ? start === MAX_GUESS : start === MIN_GUESS) && position !== (direction === 1 ? SLIDER_STEPS : 0);
    check(!stuck, `an arrow key cannot move ${money(start)} ${direction === 1 ? 'up' : 'down'}`);
    longestWait = Math.max(longestWait, presses);
  }
}

const shorts: [number, string][] = [
  [1_250_000, '$1.25M'],
  [205_000, '$205K'],
  [12_300, '$12.3K'],
  [1_850, '$1.85K'],
  [12_000, '$12K'],
  [950, '$950'],
  [1_000_000, '$1M'],
  [3_858_272, '$3.86M'],
  [999_999, '$1M'],
  [MAX_GUESS, '$10M'],
];
for (const [value, want] of shorts) check(moneyFigures(value) === want, `moneyFigures ${value}: ${moneyFigures(value)}, want ${want}`);

const far: [number, number, string][] = [
  [1_250_000, 1_250_000, 'to the dollar'],
  [1_255_000, 1_250_000, 'within 1%'],
  [1_200_000, 1_250_000, '4% too low'],
  [1_350_000, 1_250_000, '8% too high'],
  [3_000_000, 1_000_000, '3× too high'],
];
for (const [guess, actual, want] of far) check(howFar(guess, actual) === want, `howFar ${guess} vs ${actual}: ${howFar(guess, actual)}`);

check(START_GUESS === 32_000, `start guess ${START_GUESS}`);
console.log(
  `  ${parses.length} parses, ${typed.length} typed guesses, ${snaps.length} snaps, ${nudges.length} nudges; ` +
    `1,001 slider positions, the guess still for at most ${longestFlat + 1} in a row; ` +
    `− and + reach all ${ladder.length} three-figure values; after them an arrow key moves the guess within ${longestWait} presses`,
);

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll Cash Out checks passed.');
process.exit(failures ? 1 : 0);
