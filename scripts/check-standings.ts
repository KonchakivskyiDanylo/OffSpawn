/**
 * Standings: every level deals fair, solvable boards from the real data.
 *
 * Run with: npx tsx scripts/check-standings.ts
 *
 * Loads the roster and `career_path.json` off disk, says which events each
 * level deals from and which were left out and why, deals a few hundred boards
 * per level and checks each one: ten distinct, whole teams in 1st-to-10th
 * order, a shuffle with no more than two already in place, and a challenge
 * link that deals the identical board again. Plays boards through the engine
 * — checks, arrows, drags, hints, scoring, running out of checks — and deals
 * Head to Head runs, none of whose pairs may be level.
 */
import { loadMajors } from '@/data/liquipedia/majors';
import { loadRoster } from '@/data/liquipedia/roster';
import { decodeChallenge, encodeChallenge } from '@/lib/challenge';
import {
  answered,
  buildEvents,
  check,
  choose,
  createH2H,
  createSort,
  drawEvent,
  drawPairs,
  emojiRow,
  FIELD_DEPTH,
  giveUp,
  h2hPool,
  h2hRecord,
  h2hScore,
  hint,
  inLevel,
  inPlace,
  LEVELS,
  MAX_HINTS,
  MAX_START_IN_PLACE,
  moveTo,
  nextPair,
  nudge,
  PAIRS,
  rightSide,
  score,
  SIZE,
  sortPool,
  sortRecord,
  swap,
  todayIso,
  type Difficulty,
  type SortState,
} from '@/games/standings/engine';

const BOARDS = 300;
const RUNS = 200;
const LEVEL_IDS: Difficulty[] = ['easy', 'medium', 'hard'];

let failures = 0;
function fail(message: string): void {
  failures++;
  if (failures <= 25) console.error(`  ✗ ${message}`);
}
function assert(condition: unknown, message: string): void {
  if (!condition) fail(message);
}

const [roster, majors] = await Promise.all([loadRoster(), loadMajors()]);
const today = todayIso();
const events = buildEvents(majors, roster, today);
const rosterIds = new Set(roster.players.map((player) => player.id));
const TEAM_SIZE: Record<string, number> = { Solo: 1, Duo: 2, Trio: 3, Squad: 4 };

console.log(`Standings check — data ${majors.generated}, today ${today}`);
console.log(`${majors.tournaments.length} majors in career_path.json, ${events.length} played with a winner on record.`);

// ------------------------------------------------------------ the events --

const future = majors.tournaments.filter((tournament) => tournament.date > today);
const noWinner = majors.tournaments.filter(
  (tournament) => tournament.date <= today && majors.fieldOf(tournament.name)[0]?.placement !== 1,
);
if (future.length) console.log(`  skipped, dated after today: ${future.length} (${[...new Set(future.map((t) => t.name.replace(/:.*$/, '')))].join(', ')})`);
if (noWinner.length) console.log(`  skipped, no 1st place on record: ${noWinner.map((t) => t.name).join('; ')}`);

const incomplete = events.filter((event) => !event.complete);
if (incomplete.length) {
  console.log(`  not a board (a top-10 place missing or not whole on the roster): ${incomplete.length}`);
  for (const event of incomplete) {
    const size = TEAM_SIZE[event.mode];
    const why = Array.from({ length: SIZE }, (_, index) => index + 1)
      .filter((placement) => !event.teams.some((team) => team.placement === placement))
      .map((placement) => {
        const players = majors.fieldOf(event.name).find((row) => row.placement === placement)?.players ?? [];
        if (players.length === 0) return `${placement}: nobody`;
        if (players.length !== size) return `${placement}: ${players.length} players for a ${event.mode}`;
        return `${placement}: ${players.filter((id) => !rosterIds.has(id)).join(', ')} not on the roster`;
      });
    console.log(`    ${event.title} — ${why.join('; ')}`);
  }
}

for (const event of events) {
  assert(event.date <= today, `${event.name} is dated ${event.date}, after today`);
  assert(event.teams.every((team) => team.placement <= FIELD_DEPTH), `${event.name} has a team past ${FIELD_DEPTH}`);
  assert(
    new Set(event.teams.map((team) => team.placement)).size === event.teams.length,
    `${event.name} has two teams on one place`,
  );
  for (const team of event.teams) {
    assert(team.members.length === TEAM_SIZE[event.mode], `${event.name} ${team.name}: ${team.members.length} members for a ${event.mode}`);
    assert(team.members.every((member) => rosterIds.has(member.id)), `${event.name} ${team.name}: a member not on the roster`);
    assert(team.name.length > 0, `${event.name}: a team with no name`);
  }
  assert(event.title && !/Grand Finals/.test(event.title), `${event.name}: title "${event.title}"`);
}

console.log('\nEvents per level (Standings boards · Head to Head):');
for (const level of LEVEL_IDS) {
  const boards = sortPool(events, level);
  const pairs = h2hPool(events, level);
  console.log(`  ${level.padEnd(6)} ${String(boards.length).padStart(3)} boards · ${String(pairs.length).padStart(3)} H2H events`);
  assert(boards.length >= 10, `${level}: only ${boards.length} events to deal from`);
  assert(pairs.length >= PAIRS, `${level}: only ${pairs.length} Head to Head events`);
}
// Easy names its events in full so a wrong one is easy to spot.
console.log(`  easy: ${sortPool(events, 'easy').map((event) => event.title).join(' · ')}`);
const easyLeftOut = events.filter((event) => event.complete && inLevel(event, 'medium') && !inLevel(event, 'easy') && event.year >= 2024 && /Europe|North America/.test(event.region ?? ''));
console.log(`  2024+ EU/NA finals kept off Easy for fame: ${easyLeftOut.map((event) => `${event.title} (${event.fame.toFixed(2)})`).join(' · ') || 'none'}`);
for (const event of sortPool(events, 'hard')) {
  assert(sortPool(events, 'easy').every((easy) => inLevel(easy, 'medium')), 'an Easy event is not on Medium');
  if (inLevel(event, 'medium')) assert(inLevel(event, 'hard'), `${event.name} on Medium, not Hard`);
}

// ---------------------------------------------------------------- boards --

function checkBoard(state: SortState, label: string): void {
  const { answer, order } = state;
  assert(answer.length === SIZE, `${label}: ${answer.length} teams`);
  assert(new Set(answer.map((team) => team.id)).size === SIZE, `${label}: a team twice`);
  assert(
    answer.every((team, index) => team.placement === index + 1),
    `${label}: answer not 1st to 10th (${answer.map((team) => team.placement).join(',')})`,
  );
  const ids = new Set(answer.map((team) => team.id));
  assert(order.length === SIZE && order.every((team) => ids.has(team.id)), `${label}: the shuffle is not the same ten`);
  assert(new Set(order.map((team) => team.id)).size === SIZE, `${label}: the shuffle repeats a team`);
  assert(inPlace(state) <= MAX_START_IN_PLACE, `${label}: starts with ${inPlace(state)} in place`);
}

const startInPlace = [0, 0, 0];
for (const level of LEVEL_IDS) {
  const pool = new Set(sortPool(events, level).map((event) => event.name));
  const seen = new Set<string>();
  const recent: string[] = [];
  for (let n = 0; n < BOARDS; n++) {
    const seed = `${level}-${n}`;
    const event = drawEvent(events, level, seed, recent);
    if (!event) {
      fail(`${level} #${n}: no event`);
      continue;
    }
    assert(pool.has(event.name), `${level} #${n}: ${event.name} is not on this level`);
    assert(!recent.includes(event.name), `${level} #${n}: ${event.name} again within the last few`);
    recent.unshift(event.name);
    recent.length = Math.min(recent.length, 5);
    seen.add(event.name);
    const state = createSort(event, level, seed);
    checkBoard(state, `${level} #${n} ${event.name}`);
    startInPlace[Math.min(2, inPlace(state))]++;

    // The challenge link: event name and seed, through the real encoder.
    const link = decodeChallenge(encodeChallenge({ s: event.name, o: { level, mode: 'sort', seed }, b: '84/100' }));
    const again = link ? events.find((each) => each.name === link.s && each.complete) : null;
    if (!link || !again) fail(`${level} #${n}: the challenge did not rebuild ${event.name}`);
    else {
      const rebuilt = createSort(again, link.o!.level as Difficulty, String(link.o!.seed));
      assert(
        rebuilt.order.map((team) => team.id).join() === state.order.map((team) => team.id).join(),
        `${level} #${n}: the challenge dealt a different shuffle`,
      );
      assert(rebuilt.checksLeft === state.checksLeft, `${level} #${n}: the challenge has other checks`);
    }
  }
  console.log(`  ${level}: ${BOARDS} boards dealt over ${seen.size} events`);
}
console.log(`  shuffles starting with 0 / 1 / 2 in place: ${startInPlace.join(' / ')}`);
// Every board on every event, not only the ones the draws hit.
for (const event of events.filter((each) => each.complete)) {
  for (let n = 0; n < 5; n++) checkBoard(createSort(event, 'hard', `all-${n}`), `${event.name} #${n}`);
}

// ------------------------------------------------------------------ play --

/** Sorts the board with drags, as a player who knew the answer would. */
function solve(state: SortState): SortState {
  let next = state;
  for (let position = 0; position < SIZE; position++) {
    const from = next.order.findIndex((team) => team.placement === position + 1);
    next = moveTo(next, from, position);
  }
  return next;
}

const sample = sortPool(events, 'medium');
let played = 0;
for (let n = 0; n < 200; n++) {
  const event = sample[n % sample.length];
  const label = `${event.title} #${n}`;

  // A perfect order wins on the first check with 100.
  const perfect = check(solve(createSort(event, 'hard', `p${n}`)));
  assert(perfect.status === 'won', `${label}: a perfect order did not win`);
  assert(score(perfect) === 100, `${label}: a perfect order scored ${score(perfect)}`);
  assert(emojiRow(perfect) === '🟩'.repeat(SIZE), `${label}: perfect row ${emojiRow(perfect)}`);
  assert(sortRecord(perfect).outcome === 'won' && sortRecord(perfect).r.items.every((item) => item.placed), `${label}: record of a win`);

  // A check locks what is right and points every other team the right way.
  const start = createSort(event, 'medium', `c${n}`);
  const checked = check(start);
  for (const [position, team] of checked.order.entries()) {
    const right = team.placement === position + 1;
    assert(right === checked.locked.has(team.id), `${label}: ${team.name} locked ${checked.locked.has(team.id)} at ${position + 1}`);
    const clue = checked.clues.get(team.id);
    if (right) assert(!clue, `${label}: an arrow on a team in place`);
    else {
      assert(clue?.at === position, `${label}: an arrow from the wrong row`);
      assert(clue?.dir === (team.placement < position + 1 ? 'up' : 'down'), `${label}: ${team.name} at ${position + 1} pointed ${clue?.dir}, finished ${team.placement}`);
    }
  }
  assert(checked.status === 'playing' && checked.checksLeft === LEVELS.medium.checks - 1, `${label}: one check spent`);

  // Locked rows do not move: a drag steps over them, a swap or nudge refuses them.
  const lockedAt = checked.order.flatMap((team, position) => (checked.locked.has(team.id) ? [position] : []));
  const free = checked.order.flatMap((team, position) => (checked.locked.has(team.id) ? [] : [position]));
  if (free.length >= 2) {
    const dragged = moveTo(checked, free[free.length - 1], free[0]);
    for (const position of lockedAt) assert(dragged.order[position].id === checked.order[position].id, `${label}: a drag moved a locked team`);
    assert(dragged.order[free[0]].id === checked.order[free[free.length - 1]].id, `${label}: the drag did not land`);
    const nudged = nudge(checked, free[1], -1);
    assert(nudged.order[free[0]].id === checked.order[free[1]].id, `${label}: ▲ did not step over the locked rows`);
  }
  for (const position of lockedAt) {
    const other = free[0] ?? 0;
    assert(swap(checked, position, other) === checked, `${label}: a swap moved a locked team`);
  }

  // Hints: each locks one more team in place, at most three, and costs 5 of its 10.
  let hinted = createSort(event, 'hard', `h${n}`);
  for (let k = 0; k < MAX_HINTS + 1; k++) {
    const before = hinted.locked.size;
    const next = hint(hinted);
    if (k >= MAX_HINTS) assert(next === hinted, `${label}: a hint past ${MAX_HINTS}`);
    else if (next.status === 'playing') {
      assert(next.locked.size === before + 1 && next.hints === k + 1, `${label}: hint ${k + 1} did not lock one team`);
      const team = next.order.find((each) => next.hinted.has(each.id) && !hinted.hinted.has(each.id))!;
      assert(next.order.indexOf(team) === team.placement - 1, `${label}: the hinted team is not in its place`);
    }
    hinted = next;
  }
  const solvedWithHints = check(solve(hinted));
  if (solvedWithHints.status === 'won') {
    assert(score(solvedWithHints) === 100 - 5 * solvedWithHints.hinted.size, `${label}: ${solvedWithHints.hinted.size} hints scored ${score(solvedWithHints)}`);
  }

  // Out of checks: Hard's one check, on a board that is still shuffled.
  const hard = check(createSort(event, 'hard', `l${n}`));
  assert(hard.status === 'lost', `${label}: Hard's one wrong check did not end the round`);
  assert(score(hard) >= 0 && score(hard) <= 100, `${label}: score ${score(hard)}`);
  assert(giveUp(createSort(event, 'easy', `g${n}`)).gaveUp, `${label}: give up`);
  // Easy never runs out.
  let easy = createSort(event, 'easy', `e${n}`);
  for (let k = 0; k < 20; k++) easy = check(easy);
  assert(easy.status === 'playing' || easy.status === 'won', `${label}: Easy ran out of checks`);
  played++;
}
console.log(`\nPlayed ${played} boards through checks, drags, hints and scoring.`);

// Scoring by distance: 10, 6, 3, 1, 0.
{
  const event = sample[0];
  const solved = solve(createSort(event, 'easy', 'score'));
  const shifted = moveTo(solved, 0, 3); // 1st down three, 2nd-4th up one.
  assert(score(shifted) === 1 + 6 * 3 + 10 * 6, `scoring: expected 79, got ${score(shifted)}`);
  assert(emojiRow(shifted) === '⬛🟨🟨🟨🟩🟩🟩🟩🟩🟩', `scoring: row ${emojiRow(shifted)}`);
}

// ---------------------------------------------------------- head to head --

console.log('\nHead to Head:');
for (const level of LEVEL_IDS) {
  const [least, most] = LEVELS[level].gap;
  const seenEvents = new Set<string>();
  let gaps = 0;
  for (let n = 0; n < RUNS; n++) {
    const seed = `h2h-${level}-${n}`;
    const pairs = drawPairs(events, level, seed);
    if (!pairs) {
      fail(`${level} run ${n}: no pairs`);
      continue;
    }
    assert(pairs.length === PAIRS, `${level} run ${n}: ${pairs.length} pairs`);
    for (const { event, a, b } of pairs) {
      seenEvents.add(event.name);
      const gap = Math.abs(a.placement - b.placement);
      gaps += gap;
      assert(a.placement !== b.placement, `${level} run ${n}: a level pair at ${event.name} (${a.placement})`);
      assert(a.id !== b.id, `${level} run ${n}: a team against itself`);
      assert(gap >= least && gap <= most, `${level} run ${n}: ${gap} places apart`);
      assert(a.placement <= FIELD_DEPTH && b.placement <= FIELD_DEPTH, `${level} run ${n}: past the top ${FIELD_DEPTH}`);
      assert(inLevel(event, level), `${level} run ${n}: ${event.name} is not on this level`);
    }
    assert(new Set(pairs.map((pair) => pair.event.name)).size === PAIRS, `${level} run ${n}: an event twice`);

    // The challenge: the seed and the level deal the same ten pairs.
    const link = decodeChallenge(encodeChallenge({ s: seed, o: { level, mode: 'h2h' }, b: '7/10' }));
    const again = link ? drawPairs(events, link.o!.level as Difficulty, link.s) : null;
    const key = (list: typeof pairs) => list.map((pair) => `${pair.event.name}|${pair.a.id}|${pair.b.id}`).join();
    assert(again && key(again) === key(pairs), `${level} run ${n}: the challenge dealt other pairs`);

    // Play it: the right side every time scores ten, and the run ends after the tenth.
    let run = createH2H(pairs, level, seed);
    for (let k = 0; k < PAIRS; k++) {
      const pair = run.pairs[run.index];
      run = choose(run, rightSide(pair, 'a') ? 'a' : 'b');
      assert(answered(run), `${level} run ${n}: pair ${k + 1} not answered`);
      assert(choose(run, 'a') === run, `${level} run ${n}: a second tap counted`);
      run = nextPair(run);
    }
    assert(run.status === 'over' && h2hScore(run) === PAIRS, `${level} run ${n}: a perfect run scored ${h2hScore(run)}`);
    const record = h2hRecord(run);
    assert(record.outcome === 'cleared' && record.r.puzzle.id === `h2h:${seed}` && record.r.items.length === PAIRS, `${level} run ${n}: record`);
  }
  console.log(`  ${level}: ${RUNS} runs over ${seenEvents.size} events, pairs ${(gaps / (RUNS * PAIRS)).toFixed(1)} places apart on average`);
}

console.log(failures ? `\n${failures} failure(s).` : '\nAll Standings checks passed.');
process.exit(failures ? 1 : 0);
