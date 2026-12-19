/**
 * Duo Match: every level deals fair, solvable boards from the real data.
 *
 * Run with: npx tsx scripts/check-duo-match.ts
 *
 * Loads the roster and `career_path.json` off disk, lists the events each
 * level deals from, deals a few hundred boards per level and checks each one:
 * twelve different players and twelve different handles in six real duos,
 * from the level's events and placement range, the Easy ones all names people
 * know, and a challenge link that deals the identical board again. Then plays
 * boards through the engine — a perfect run, wrong pairs, the hint, running
 * out of lives — and, when the 150 MB `placements.json` is there, checks every
 * duo the game can deal against Liquipedia's own rows.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMajors } from '@/data/liquipedia/majors';
import { loadRoster } from '@/data/liquipedia/roster';
import { decodeChallenge, encodeChallenge } from '@/lib/challenge';
import {
  buildIndex,
  canHint,
  candidates,
  createGame,
  dealBoard,
  DUOS,
  eventsFor,
  giveUp,
  LEVEL_IDS,
  LEVELS,
  partnerOf,
  record,
  scoreText,
  shareLines,
  takeHint,
  today,
  tryPair,
  unpaired,
  type Board,
  type GameState,
  type Level,
} from '@/games/duo-match/engine';

const BOARDS = 400;

let failures = 0;
function fail(message: string): void {
  failures++;
  if (failures <= 25) console.error(`  ✗ ${message}`);
}
function assert(condition: unknown, message: string): void {
  if (!condition) fail(message);
}

const roster = await loadRoster();
const majors = await loadMajors();
const on = today();
const index = buildIndex(majors, roster, on);
const tierOf = new Map(roster.players.map((player) => [player.id, player.tier]));

console.log(`Duo Match — data ${majors.generated}, today ${on}`);
console.log(`${index.events.length} duo events played, ${index.skipped.length} left out:`);
const reasons = new Map<string, string[]>();
for (const { name, reason } of index.skipped) reasons.set(reason, [...(reasons.get(reason) ?? []), name]);
for (const [reason, names] of reasons) console.log(`  ${reason}: ${names.length} (${names.slice(0, 3).join('; ')}${names.length > 3 ? '; …' : ''})`);

// ------------------------------------------------------------ the events --

for (const level of LEVEL_IDS) {
  const { regions, lans, depth } = LEVELS[level];
  const dealt = eventsFor(index, level);
  const shape = index.events.filter((event) =>
    event.kind === 'lan' ? lans : regions === null || regions.includes(event.region ?? ''),
  );
  const short = shape.filter((event) => !dealt.includes(event));
  const lanCount = dealt.filter((event) => event.kind === 'lan').length;
  console.log(
    `\n${level}: ${dealt.length} events (${lanCount} LANs, ${dealt.length - lanCount} finals), top ${depth}, ${LEVELS[level].lives} lives`,
  );
  const sizes = dealt.map((event) => candidates(event, level).length);
  console.log(`  duos to draw from per event: min ${Math.min(...sizes)}, max ${Math.max(...sizes)}`);
  if (short.length > 0) {
    console.log(`  left out for want of six duos${LEVELS[level].famous ? ' of known names' : ''}:`);
    for (const event of short) console.log(`    ${event.title} (${candidates(event, level).length})`);
  }
  assert(dealt.length >= 5, `${level}: only ${dealt.length} events`);
  for (const event of dealt) {
    assert(event.date <= on, `${event.name} is in the future`);
    assert(majors.fieldOf(event.name)[0]?.placement === 1, `${event.name} has no 1st place`);
  }
}

// ------------------------------------------------------------ the boards --

/** Every placement at every event, as "event|placement" -> the players on it. */
const field = new Map<string, string[]>();
for (const event of index.events) {
  for (const { placement, players } of majors.fieldOf(event.name)) field.set(`${event.name}|${placement}`, players);
}

function checkBoard(board: Board, level: Level, label: string): void {
  const { depth, famous } = LEVELS[level];
  assert(eventsFor(index, level).some((event) => event.name === board.event.name), `${label}: event not in the level`);
  assert(board.duos.length === DUOS, `${label}: ${board.duos.length} duos`);
  assert(board.tiles.length === DUOS * 2, `${label}: ${board.tiles.length} tiles`);
  const ids = board.duos.flatMap((duo) => duo.players.map((player) => player.id));
  assert(new Set(ids).size === DUOS * 2, `${label}: a player is in two duos`);
  assert(
    new Set(board.tiles.map((tile) => tile.name.toLowerCase())).size === DUOS * 2,
    `${label}: two tiles share a handle`,
  );
  assert(
    [...board.tiles.map((tile) => tile.id)].sort().join() === [...ids].sort().join(),
    `${label}: the tiles are not the duos' players`,
  );
  for (const duo of board.duos) {
    assert(duo.placement >= 1 && duo.placement <= depth, `${label}: ${duo.placement} is outside the top ${depth}`);
    const real = field.get(`${board.event.name}|${duo.placement}`) ?? [];
    assert(
      real.length === 2 && duo.players.every((player) => real.includes(player.id)),
      `${label}: ${duo.players.map((p) => p.name).join(' & ')} did not finish ${duo.placement} together`,
    );
    if (famous) {
      assert(
        duo.players.every((player) => tierOf.get(player.id) !== 'hard'),
        `${label}: Easy board has a hard-tier player in ${duo.players.map((p) => p.name).join(' & ')}`,
      );
    }
  }
  for (let i = 1; i < board.duos.length; i++) {
    assert(board.duos[i - 1].placement < board.duos[i].placement, `${label}: duos out of placement order`);
  }

  // The challenge link, through the same encoding a real link uses.
  const decoded = decodeChallenge(
    encodeChallenge({ s: board.event.name, o: { level, seed: board.seed }, b: '6/6, no mistakes' }),
  );
  const again =
    decoded && typeof decoded.o?.seed === 'string'
      ? dealBoard(index, decoded.o.level as Level, decoded.o.seed, decoded.s)
      : null;
  const same =
    again !== null &&
    again.event.name === board.event.name &&
    again.tiles.map((tile) => tile.id).join() === board.tiles.map((tile) => tile.id).join() &&
    again.duos.map((duo) => duo.placement).join() === board.duos.map((duo) => duo.placement).join();
  assert(same, `${label}: the challenge link deals a different board`);
}

const used = new Map<Level, Map<string, number>>();
for (const level of LEVEL_IDS) {
  const events = new Map<string, number>();
  used.set(level, events);
  const recent: string[] = [];
  let repeats = 0;
  for (let i = 0; i < BOARDS; i++) {
    const board = dealBoard(index, level, `check:${level}:${i}`, null, recent);
    if (!board) {
      fail(`${level} #${i}: no board`);
      continue;
    }
    if (recent.includes(board.event.name)) repeats++;
    recent.unshift(board.event.name);
    recent.length = Math.min(recent.length, 8);
    events.set(board.event.name, (events.get(board.event.name) ?? 0) + 1);
    checkBoard(board, level, `${level} #${i} ${board.event.title}`);
  }
  const counts = [...events.values()];
  console.log(
    `\n${level}: ${BOARDS} boards over ${events.size} events (each ${Math.min(...counts)}–${Math.max(...counts)} times), ${repeats} repeats within eight`,
  );
  assert(repeats === 0, `${level}: an event came up again within eight boards`);
}

// Every qualifying event at every level deals, not just the ones the draw hit.
for (const level of LEVEL_IDS) {
  for (const event of eventsFor(index, level)) {
    for (const seed of ['a', 'b', 'c']) {
      const board = dealBoard(index, level, seed, event.name);
      if (!board) fail(`${level}: ${event.name} does not deal`);
      else checkBoard(board, level, `${level} ${event.title} seed ${seed}`);
    }
  }
}

// A challenge for an event the level does not deal is refused, not dealt from another.
assert(dealBoard(index, 'medium', 'x', 'Fortnite World Cup Finals - Duos') === null, 'Medium dealt the World Cup');
assert(dealBoard(index, 'easy', 'x', 'No Such Event') === null, 'an unknown event dealt a board');

// ------------------------------------------------------------- the play --

let played = 0;
for (const level of LEVEL_IDS) {
  for (let i = 0; i < 100; i++) {
    const board = dealBoard(index, level, `play:${level}:${i}`)!;
    const label = `${level} play #${i}`;

    // A perfect run: five pairs, and the sixth locks itself.
    let state: GameState = createGame(board);
    for (let d = 0; d < DUOS - 1; d++) {
      const [a, b] = board.duos[d].players;
      const step = tryPair(state, b.id, a.id);
      assert(step.result === 'right', `${label}: a real duo was refused`);
      state = step.state;
    }
    assert(state.status === 'won' && state.found.length === DUOS, `${label}: five found did not finish the round`);
    assert(scoreText(state) === '6/6, no mistakes', `${label}: score "${scoreText(state)}"`);
    assert(shareLines(state)[1] === '🟩'.repeat(DUOS), `${label}: share row ${shareLines(state)[1]}`);
    assert(record(state).outcome === 'won', `${label}: recorded as ${record(state).outcome}`);

    // Wrong pairs: a life each, the same pair again free, the last life ends it.
    state = createGame(board);
    const [x] = board.duos[0].players;
    const [y] = board.duos[1].players;
    let step = tryPair(state, x.id, y.id);
    assert(step.result === 'wrong' && step.state.lives === LEVELS[level].lives - 1, `${label}: a wrong pair was free`);
    step = tryPair(step.state, y.id, x.id);
    assert(step.result === 'repeat' && step.state.mistakes === 1, `${label}: the same wrong pair cost again`);
    state = step.state;
    const wrongs: [string, string][] = [];
    for (let a = 0; a < board.tiles.length && wrongs.length < 10; a++) {
      for (let b = a + 1; b < board.tiles.length && wrongs.length < 10; b++) {
        const [p, q] = [board.tiles[a], board.tiles[b]];
        if (partnerOf(board, p.id).id !== q.id) wrongs.push([p.id, q.id]);
      }
    }
    for (const [p, q] of wrongs) {
      if (state.status !== 'playing') break;
      state = tryPair(state, p, q).state;
    }
    assert(state.status === 'lost' && !state.gaveUp, `${label}: out of lives did not end the round`);
    assert(record(state).outcome === 'lost', `${label}: a lost round recorded as ${record(state).outcome}`);
    assert(state.mistakes === LEVELS[level].lives, `${label}: lost after ${state.mistakes} mistakes`);

    // The hint: about the selected player, a partner with a flag, the level's price, once.
    state = createGame(board);
    const asked = board.tiles.find((tile) => partnerOf(board, tile.id).country !== null);
    if (asked) {
      const hinted = takeHint(state, asked.id);
      assert(hinted.hint?.player === asked.id, `${label}: the hint was not about the selected player`);
      assert(hinted.lives === state.lives - LEVELS[level].hintCost, `${label}: the hint cost ${state.lives - hinted.lives}`);
      assert(!canHint(hinted), `${label}: a second hint was allowed`);
      const unasked = takeHint(state, null);
      assert(
        unasked.hint !== null && partnerOf(board, unasked.hint.player).country !== null,
        `${label}: the game's own hint showed no flag`,
      );
      // Finding the hinted duo takes the hint off the board.
      const after = tryPair(hinted, hinted.hint!.player, hinted.hint!.partner).state;
      assert(after.hint === null && after.hints === 1, `${label}: the hint outlived its duo`);
    }
    if (LEVELS[level].hintCost > 0) {
      const last = { ...createGame(board), lives: LEVELS[level].hintCost };
      assert(!canHint(last), `${label}: a hint was allowed on the last life`);
    }

    // Giving up.
    state = giveUp(tryPair(createGame(board), board.duos[2].players[0].id, board.duos[2].players[1].id).state);
    assert(state.status === 'lost' && record(state).outcome === 'gave-up', `${label}: giving up`);
    assert(unpaired(state).length === (DUOS - 1) * 2, `${label}: ${unpaired(state).length} left after giving up`);
    played++;
  }
}
console.log(`\nplayed ${played} rounds through the engine: perfect, out of lives, hint, give up`);

// ---------------------------------------------- against Liquipedia's rows --

/**
 * `career_path.json` keeps one placement per player per event, so two duos
 * tied on a placement, each with one player Liquipedia has a page for, would
 * look like a duo of two strangers. Checked against the raw rows: every duo
 * any level can deal must be one row with exactly those two players.
 */
const placementsFile = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '../liquipedia_data/clean_data/fortnite/placements.json',
);
if (existsSync(placementsFile)) {
  const pageOf = new Map<string, string[]>();
  for (const player of roster.players) {
    for (const key of [player.id.replace(/_/g, ' '), player.name]) pageOf.set(key, [...(pageOf.get(key) ?? []), player.id]);
  }
  const dealable = new Set(LEVEL_IDS.flatMap((level) => eventsFor(index, level).map((event) => event.name)));
  const rows = new Map<string, string[][]>();
  type Row = { tournament?: string; placement?: string; participants?: { player?: string }[] };
  for (const row of JSON.parse(readFileSync(placementsFile, 'utf8')) as Row[]) {
    if (!row.tournament || !dealable.has(row.tournament)) continue;
    const place = /^(\d+)/.exec(String(row.placement ?? ''))?.[1];
    if (!place) continue;
    const key = `${row.tournament}|${place}`;
    rows.set(key, [...(rows.get(key) ?? []), (row.participants ?? []).map((p) => p.player ?? '')]);
  }
  let checked = 0;
  for (const level of LEVEL_IDS) {
    for (const event of eventsFor(index, level)) {
      for (const duo of candidates(event, level)) {
        const found = (rows.get(`${event.name}|${duo.placement}`) ?? []).filter(
          (names) =>
            names.length === 2 &&
            duo.players.every((player) => names.some((name) => (pageOf.get(name) ?? []).includes(player.id))),
        );
        const onPlace = rows.get(`${event.name}|${duo.placement}`)?.length ?? 0;
        assert(
          found.length === 1 && onPlace === 1,
          `${event.title} ${duo.placement}: ${duo.players.map((p) => p.name).join(' & ')} is not one row of two (${onPlace} rows on that place)`,
        );
        checked++;
      }
    }
  }
  console.log(`checked ${checked} dealable duos (per level) against placements.json: each is one row of exactly those two`);
} else {
  console.log('placements.json not here; skipped the check against the raw rows');
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll Duo Match checks passed.');
