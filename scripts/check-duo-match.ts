/**
 * Duo Match: every level and team size deals fair, solvable boards from the
 * real data.
 *
 * Run with: npx tsx scripts/check-duo-match.ts
 *
 * Loads the roster and `career_path.json` off disk, lists the events each
 * level deals per team size (duos, trios, squads), deals a few hundred boards
 * per level and size and checks each one: the right number of different
 * players and different handles in real teams of the right size, from the
 * level's events and placement range, the Easy ones all names people know,
 * and a challenge link that deals the identical board again (old links
 * without a mode still deal duos). Then plays boards through the engine — a
 * perfect run, wrong groups, "one away", the hint, running out of lives,
 * giving up — and, when the 150 MB `placements.json` is there, checks every
 * team the game can deal against Liquipedia's own rows.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadMajors } from '@/data/liquipedia/majors';
import { loadRoster } from '@/data/liquipedia/roster';
import { decodeChallenge, encodeChallenge, option } from '@/lib/challenge';
import { makeRng, sample } from '@/lib/rng';
import {
  buildIndex,
  canHint,
  candidates,
  createGame,
  dealBoard,
  eventsFor,
  giveUp,
  LEVEL_IDS,
  LEVELS,
  MIN_EVENTS,
  MODE_IDS,
  MODES,
  modesFor,
  record,
  scoreText,
  shareLines,
  takeHint,
  teammatesOf,
  TIED,
  teamOf,
  today,
  tryGroup,
  unplaced,
  type Board,
  type GameState,
  type Level,
  type Mode,
  type ModeChoice,
} from '@/games/duo-match/engine';

const BOARDS = 300;
const PLAYS = 35;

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
const byMode = MODE_IDS.map((mode) => `${index.events.filter((event) => event.mode === mode).length} ${mode}`);
const solo = majors.tournaments.filter((t) => t.mode === 'Solo').length;
console.log(`${index.events.length} team events played (${byMode.join(', ')}); ${solo} solo events never come up; ${index.skipped.length} left out:`);
const reasons = new Map<string, string[]>();
for (const { name, reason } of index.skipped) reasons.set(reason, [...(reasons.get(reason) ?? []), name]);
for (const [reason, names] of reasons) console.log(`  ${reason}: ${names.length} (${names.slice(0, 3).join('; ')}${names.length > 3 ? '; …' : ''})`);
assert(
  index.events.every((event) => event.teams.every((team) => team.players.length === MODES[event.mode].size)),
  'a team of the wrong size made the index',
);

// ------------------------------------------------------------ the events --

for (const level of LEVEL_IDS) {
  const { regions, lans, depth } = LEVELS[level];
  const offered = modesFor(index, level);
  console.log(`\n${level}: top ${depth}, ${LEVELS[level].lives} lives; offers ${offered.join(', ')}; Any deals ${eventsFor(index, level, 'any').length} events`);
  for (const mode of MODE_IDS) {
    const dealt = eventsFor(index, level, mode);
    const shape = index.events.filter(
      (event) => event.mode === mode && (event.kind === 'lan' ? lans : regions === null || regions.includes(event.region ?? '')),
    );
    const short = shape.filter((event) => !dealt.includes(event));
    const lanCount = dealt.filter((event) => event.kind === 'lan').length;
    const sizes = dealt.map((event) => candidates(event, level).length);
    console.log(
      `  ${mode}: ${dealt.length} events (${lanCount} LANs, ${dealt.length - lanCount} finals)${dealt.length ? `, ${MODES[mode].size}-player teams to draw from per event: ${Math.min(...sizes)}–${Math.max(...sizes)}` : ''}${offered.includes(mode) ? '' : ' — not offered on its own'}`,
    );
    if (short.length > 0) {
      console.log(
        `    short of ${MODES[mode].teams} ${MODES[mode].team}s${LEVELS[level].famous ? ' of known names' : ''}: ${short.map((event) => `${event.title} (${candidates(event, level).length})`).join('; ')}`,
      );
    }
    assert(offered.includes(mode) === dealt.length >= MIN_EVENTS, `${level} ${mode}: offered does not match the count`);
    for (const event of dealt) {
      assert(event.date <= on, `${event.name} is in the future`);
      assert(majors.fieldOf(event.name)[0]?.placement === 1, `${event.name} has no 1st place`);
    }
  }
  assert(offered.includes('duos') && offered.includes('trios'), `${level}: duos or trios not offered`);
  assert(
    eventsFor(index, level, 'any').length === MODE_IDS.reduce((sum, mode) => sum + eventsFor(index, level, mode).length, 0),
    `${level}: Any is not every event of every size`,
  );
}
assert(modesFor(index, 'hard').includes('squads') && modesFor(index, 'medium').includes('squads'), 'squads not offered on Medium and Hard');

// ------------------------------------------------------------ the boards --

/** Every placement at every event, as "event|placement" -> the players on it. */
const field = new Map<string, string[]>();
for (const event of index.events) {
  for (const { placement, players } of majors.fieldOf(event.name)) field.set(`${event.name}|${placement}`, players);
}

function checkBoard(board: Board, level: Level, mode: ModeChoice, label: string): void {
  const { depth, famous } = LEVELS[level];
  const shape = MODES[board.event.mode];
  assert(mode === 'any' || board.event.mode === mode, `${label}: asked for ${mode}, dealt ${board.event.mode}`);
  assert(eventsFor(index, level, mode).some((event) => event.name === board.event.name), `${label}: event not in the level`);
  assert(board.teams.length === shape.teams, `${label}: ${board.teams.length} teams`);
  assert(board.tiles.length === shape.teams * shape.size, `${label}: ${board.tiles.length} tiles`);
  const ids = board.teams.flatMap((team) => team.players.map((player) => player.id));
  assert(new Set(ids).size === shape.teams * shape.size, `${label}: a player is on the board twice`);
  assert(
    new Set(board.tiles.map((tile) => tile.name.toLowerCase())).size === board.tiles.length,
    `${label}: two tiles share a handle`,
  );
  assert(
    [...board.tiles.map((tile) => tile.id)].sort().join() === [...ids].sort().join(),
    `${label}: the tiles are not the teams' players`,
  );
  for (const team of board.teams) {
    assert(team.players.length === shape.size, `${label}: a team of ${team.players.length}`);
    assert(team.placement >= 1 && team.placement <= depth, `${label}: ${team.placement} is outside the top ${depth}`);
    const real = field.get(`${board.event.name}|${team.placement}`) ?? [];
    assert(
      real.length === shape.size && team.players.every((player) => real.includes(player.id)),
      `${label}: ${team.players.map((p) => p.name).join(' & ')} did not finish ${team.placement} together`,
    );
    if (famous) {
      assert(
        team.players.every((player) => tierOf.get(player.id) !== 'hard'),
        `${label}: Easy board has a hard-tier player in ${team.players.map((p) => p.name).join(' & ')}`,
      );
    }
  }
  for (let i = 1; i < board.teams.length; i++) {
    assert(board.teams[i - 1].placement < board.teams[i].placement, `${label}: teams out of placement order`);
  }

  // The challenge link, through the same encoding a real link uses.
  const decoded = decodeChallenge(
    encodeChallenge({ s: board.event.name, o: { level, seed: board.seed, mode: board.event.mode }, b: '4/4, no mistakes' }),
  );
  const again =
    decoded && typeof decoded.o?.seed === 'string'
      ? dealBoard(
          index,
          option(decoded, 'level', LEVEL_IDS, 'easy'),
          option(decoded, 'mode', MODE_IDS, 'duos'),
          decoded.o.seed,
          decoded.s,
        )
      : null;
  const same =
    again !== null &&
    again.event.name === board.event.name &&
    again.tiles.map((tile) => tile.id).join() === board.tiles.map((tile) => tile.id).join() &&
    again.teams.map((team) => team.placement).join() === board.teams.map((team) => team.placement).join();
  assert(same, `${label}: the challenge link deals a different board`);

  // A link from before trios carries no mode: it is a duo link, and deals duos only.
  const old = decodeChallenge(encodeChallenge({ s: board.event.name, o: { level, seed: board.seed } }));
  const oldBoard = old ? dealBoard(index, level, option(old, 'mode', MODE_IDS, 'duos'), board.seed, old.s) : null;
  if (board.event.mode === 'duos') {
    assert(oldBoard?.tiles.map((tile) => tile.id).join() === board.tiles.map((tile) => tile.id).join(), `${label}: an old duo link deals a different board`);
  } else {
    assert(oldBoard === null, `${label}: a mode-less link dealt a ${board.event.mode} board`);
  }
}

const choices: ModeChoice[] = ['any', ...MODE_IDS];
for (const level of LEVEL_IDS) {
  const offered = modesFor(index, level);
  for (const mode of choices) {
    if (mode !== 'any' && !offered.includes(mode)) continue;
    const events = new Map<string, number>();
    const sizes = new Map<Mode, number>();
    const recent: string[] = [];
    let repeats = 0;
    for (let i = 0; i < BOARDS; i++) {
      const board = dealBoard(index, level, mode, `check:${level}:${mode}:${i}`, null, recent);
      if (!board) {
        fail(`${level} ${mode} #${i}: no board`);
        continue;
      }
      if (recent.includes(board.event.name)) repeats++;
      recent.unshift(board.event.name);
      recent.length = Math.min(recent.length, 8);
      events.set(board.event.name, (events.get(board.event.name) ?? 0) + 1);
      sizes.set(board.event.mode, (sizes.get(board.event.mode) ?? 0) + 1);
      checkBoard(board, level, mode, `${level} ${mode} #${i} ${board.event.title}`);
    }
    const counts = [...events.values()];
    const pool = eventsFor(index, level, mode).length;
    console.log(
      `${level} ${mode}: ${BOARDS} boards over ${events.size} events (each ${Math.min(...counts)}–${Math.max(...counts)} times), ${repeats} repeats within eight${mode === 'any' ? `; ${[...sizes].map(([m, n]) => `${n} ${m}`).join(', ')}` : ''}`,
    );
    // With fewer than nine events a repeat within eight cannot be helped.
    if (pool > 8) assert(repeats === 0, `${level} ${mode}: an event came up again within eight boards`);
  }
}

// Every qualifying event at every level deals, not just the ones the draw hit.
let everyEvent = 0;
for (const level of LEVEL_IDS) {
  for (const event of eventsFor(index, level, 'any')) {
    for (const seed of ['a', 'b', 'c']) {
      const board = dealBoard(index, level, event.mode, seed, event.name);
      if (!board) fail(`${level}: ${event.name} does not deal`);
      else checkBoard(board, level, event.mode, `${level} ${event.title} seed ${seed}`);
      everyEvent++;
    }
  }
}
console.log(`dealt every qualifying event at every level three times: ${everyEvent} boards`);

// A challenge for an event the level or size does not deal is refused, not dealt from another.
assert(dealBoard(index, 'medium', 'duos', 'x', 'Fortnite World Cup Finals - Duos') === null, 'Medium dealt the World Cup');
assert(dealBoard(index, 'easy', 'duos', 'x', 'No Such Event') === null, 'an unknown event dealt a board');
const trioEvent = eventsFor(index, 'hard', 'trios')[0];
assert(dealBoard(index, 'hard', 'duos', 'x', trioEvent.name) === null, 'a duo link dealt a trio event');
assert(dealBoard(index, 'hard', 'trios', 'x', trioEvent.name) !== null, 'a trio link did not deal');

// ------------------------------------------------------------- the play --

/** Wrong groups for a board: `size` tiles not all from one team, each once. */
function wrongGroups(board: Board, count: number, seed: string): string[][] {
  const { size } = MODES[board.event.mode];
  const rng = makeRng(seed);
  const out = new Map<string, string[]>();
  for (let tries = 0; tries < 5000 && out.size < count; tries++) {
    const group = sample(rng, board.tiles, size).map((tile) => tile.id);
    if (new Set(group.map((id) => teamOf(board, id))).size === 1) continue;
    out.set([...group].sort().join('|'), group);
  }
  return [...out.values()];
}

let played = 0;
const tally = new Map<string, number>();
for (const level of LEVEL_IDS) {
  for (const mode of MODE_IDS) {
    if (eventsFor(index, level, mode).length === 0) continue;
    for (let i = 0; i < PLAYS; i++) {
      const board = dealBoard(index, level, mode, `play:${level}:${mode}:${i}`)!;
      const { size, teams, label: modeLabel } = MODES[mode];
      const label = `${level} ${mode} play #${i}`;

      // A perfect run: all but one team, and the last locks itself.
      let state: GameState = createGame(board);
      for (let t = 0; t < teams - 1; t++) {
        const step = tryGroup(state, [...board.teams[t].players].reverse().map((p) => p.id));
        assert(step.result === 'right', `${label}: a real team was refused`);
        state = step.state;
      }
      assert(state.status === 'won' && state.found.length === teams, `${label}: ${teams - 1} found did not finish the round`);
      assert(scoreText(state) === `${teams}/${teams}, no mistakes`, `${label}: score "${scoreText(state)}"`);
      assert(shareLines(state)[0].includes(`${modeLabel} · ${board.event.title}`), `${label}: share headline ${shareLines(state)[0]}`);
      assert(shareLines(state)[1] === '🟩'.repeat(teams), `${label}: share row ${shareLines(state)[1]}`);
      const won = record(state);
      assert(won.outcome === 'won' && won.r.mode === mode && won.r.duos.length === teams, `${label}: recorded ${won.outcome} ${won.r.mode}`);
      assert(won.r.duos.every((team) => team.players.length === size && team.found), `${label}: recorded teams`);

      // Selections of the wrong size, or with a placed player, do nothing.
      assert(tryGroup(createGame(board), board.teams[0].players.slice(1).map((p) => p.id)).result === 'invalid', `${label}: a short group was checked`);
      const afterOne = tryGroup(createGame(board), board.teams[0].players.map((p) => p.id)).state;
      assert(
        tryGroup(afterOne, [board.teams[0].players[0].id, ...board.teams[1].players.slice(1).map((p) => p.id)]).result === 'invalid',
        `${label}: a placed player was checked again`,
      );

      // One away: all but one from a team, the last from another.
      const nearly = [...board.teams[0].players.slice(0, size - 1).map((p) => p.id), board.teams[1].players[0].id];
      let step = tryGroup(createGame(board), nearly);
      assert(step.result === 'wrong' && step.close === size > 2, `${label}: one away ${step.close}`);
      assert(step.state.lives === LEVELS[level].lives - 1, `${label}: a wrong group was free`);
      step = tryGroup(step.state, [...nearly].reverse());
      assert(step.result === 'repeat' && step.state.mistakes === 1, `${label}: the same wrong group cost again`);
      if (size === 4) {
        const split = [...board.teams[0].players.slice(0, 2), ...board.teams[1].players.slice(0, 2)].map((p) => p.id);
        assert(!tryGroup(createGame(board), split).close, `${label}: two and two called one away`);
      }

      // Wrong groups until the lives run out.
      state = createGame(board);
      for (const group of wrongGroups(board, 12, `${label}:wrong`)) {
        if (state.status !== 'playing') break;
        state = tryGroup(state, group).state;
      }
      assert(state.status === 'lost' && !state.gaveUp, `${label}: out of lives did not end the round`);
      assert(record(state).outcome === 'lost', `${label}: a lost round recorded as ${record(state).outcome}`);
      assert(state.mistakes === LEVELS[level].lives, `${label}: lost after ${state.mistakes} mistakes`);

      // The hint: about the selected player, a teammate with a flag, the level's price, once.
      state = createGame(board);
      const asked = board.tiles.find((tile) => teammatesOf(board, tile.id).some((mate) => mate.country !== null));
      if (asked) {
        const hinted = takeHint(state, asked.id);
        assert(hinted.hint?.player === asked.id, `${label}: the hint was not about the selected player`);
        const mate = hinted.hint ? board.tiles.find((tile) => tile.id === hinted.hint!.teammate) : undefined;
        assert(
          mate && mate.id !== asked.id && teamOf(board, mate.id) === teamOf(board, asked.id) && mate.country !== null,
          `${label}: the hint's teammate is not a flagged teammate`,
        );
        assert(hinted.lives === state.lives - LEVELS[level].hintCost, `${label}: the hint cost ${state.lives - hinted.lives}`);
        assert(!canHint(hinted), `${label}: a second hint was allowed`);
        const unasked = takeHint(state, null);
        assert(
          unasked.hint !== null && teamOf(board, unasked.hint.teammate) === teamOf(board, unasked.hint.player),
          `${label}: the game's own hint showed no teammate`,
        );
        // Finding the hinted team takes the hint off the board.
        const team = board.teams[teamOf(board, hinted.hint!.player)].players.map((p) => p.id);
        const after = tryGroup(hinted, team).state;
        assert(after.hint === null && after.hints === 1, `${label}: the hint outlived its team`);
      }
      if (LEVELS[level].hintCost > 0) {
        const last = { ...createGame(board), lives: LEVELS[level].hintCost };
        assert(!canHint(last), `${label}: a hint was allowed on the last life`);
      }

      // Giving up.
      state = giveUp(tryGroup(createGame(board), board.teams[1].players.map((p) => p.id)).state);
      assert(state.status === 'lost' && record(state).outcome === 'gave-up', `${label}: giving up`);
      assert(unplaced(state).length === (teams - 1) * size, `${label}: ${unplaced(state).length} left after giving up`);
      played++;
      tally.set(`${level} ${mode}`, (tally.get(`${level} ${mode}`) ?? 0) + 1);
    }
  }
}
console.log(
  `\nplayed ${played} rounds through the engine (perfect, one away, out of lives, hint, give up): ${[...tally].map(([k, n]) => `${k} ${n}`).join(', ')}`,
);
assert(played >= 300, `only ${played} rounds played`);

// ---------------------------------------------- against Liquipedia's rows --

/**
 * `career_path.json` keeps one placement per player per event, so two teams
 * tied on a placement, each with only some players Liquipedia has a page
 * for, could look like one team of strangers. Checked against the raw rows:
 * every team any level can deal must be one row with exactly those players.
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
  const dealable = new Set(index.events.map((event) => event.name));
  const rows = new Map<string, string[][]>();
  type Row = { tournament?: string; placement?: string; participants?: { player?: string }[] };
  for (const row of JSON.parse(readFileSync(placementsFile, 'utf8')) as Row[]) {
    if (!row.tournament || !dealable.has(row.tournament)) continue;
    const place = /^(\d+)/.exec(String(row.placement ?? ''))?.[1];
    if (!place) continue;
    const key = `${row.tournament}|${place}`;
    rows.set(key, [...(rows.get(key) ?? []), (row.participants ?? []).map((p) => p.player ?? '')]);
  }
  const checked = new Map<Mode, number>();
  for (const level of LEVEL_IDS) {
    for (const event of eventsFor(index, level, 'any')) {
      const { size } = MODES[event.mode];
      for (const team of candidates(event, level)) {
        const found = (rows.get(`${event.name}|${team.placement}`) ?? []).filter(
          (names) =>
            names.length === size &&
            team.players.every((player) => names.some((name) => (pageOf.get(name) ?? []).includes(player.id))),
        );
        const onPlace = rows.get(`${event.name}|${team.placement}`)?.length ?? 0;
        assert(
          found.length === 1 && onPlace === 1,
          `${event.title} ${team.placement}: ${team.players.map((p) => p.name).join(' & ')} is not one row of ${size} (${onPlace} rows on that place)`,
        );
        checked.set(event.mode, (checked.get(event.mode) ?? 0) + 1);
      }
    }
  }
  // Every full team of known players career_path.json has, tied or not: the
  // ties among them must be exactly the engine's TIED list.
  const ids = new Set(roster.players.map((player) => player.id));
  const tied = new Set<string>();
  for (const event of index.events) {
    for (const { placement, players } of majors.fieldOf(event.name)) {
      if (placement > 50 || players.length !== MODES[event.mode].size || !players.every((id) => ids.has(id))) continue;
      if ((rows.get(`${event.name}|${placement}`)?.length ?? 0) > 1) tied.add(`${event.name}|${placement}`);
    }
  }
  for (const key of tied) assert(TIED.has(key), `${key} is tied on Liquipedia: add it to TIED`);
  for (const key of TIED) assert(tied.has(key), `${key} is in TIED but no longer tied`);
  console.log(`ties on Liquipedia among full teams: ${[...tied].join('; ') || 'none'} (all in TIED, left out)`);
  console.log(
    `checked dealable teams (per level) against placements.json, each one row of exactly those players: ${[...checked].map(([m, n]) => `${n} ${m}`).join(', ')}`,
  );
} else {
  console.log('placements.json not here; skipped the check against the raw rows');
}

if (failures > 0) {
  console.error(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log('\nAll Duo Match checks passed.');
