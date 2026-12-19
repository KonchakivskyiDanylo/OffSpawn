/**
 * Fairness check for Link Up.
 *
 * Run with: npx tsx scripts/check-link-up.ts
 *
 * Builds the teammate graph from the real `career_path.json` and roster, then
 * generates a few hundred puzzles per level and asserts what makes each one
 * fair: par is the real shortest chain, the two ends never played together,
 * the ends and the middle sit in the level's fame bands, the end screen's
 * shortest chain is a real one, and a challenge link rebuilds the same puzzle.
 */
import { loadMajors } from '@/data/liquipedia/majors';
import { loadRoster } from '@/data/liquipedia/roster';
import {
  bestPath,
  buildGraph,
  createGame,
  distances,
  generatePuzzle,
  HARD_END_LINKS,
  hintTarget,
  LEVELS,
  linked,
  name,
  parseKey,
  puzzleFor,
  puzzleKey,
  sharedEvents,
  stars,
  takeHint,
  type Difficulty,
  type Graph,
} from '@/games/link-up/engine';
import { ordinal } from '@/lib/format';

const PER_LEVEL = 300;
const problems: string[] = [];
const check = (ok: boolean, message: string) => {
  if (!ok && problems.length < 40) problems.push(message);
};

const [roster, majors] = await Promise.all([loadRoster(), loadMajors()]);

let started = performance.now();
const graph = buildGraph(majors, roster);
const buildMs = performance.now() - started;

const tier = (id: string) => graph.players.get(id)!.tier;
const nameOf = (id: string) => graph.players.get(id)?.name ?? id;
const byTier = { easy: 0, medium: 0, hard: 0 };
for (const player of graph.players.values()) byTier[player.tier]++;
const labels = new Set([...graph.played.values()].flatMap((list) => list.map((shared) => shared.label)));

console.log('=== graph ===');
console.log(`  ${graph.players.size} players (${byTier.easy} easy, ${byTier.medium} medium, ${byTier.hard} hard)`);
console.log(`  ${graph.edges} teammate links from ${graph.events} team events; ${graph.ties} tied places skipped`);
console.log(`  built in ${buildMs.toFixed(0)} ms`);

// Every link is mutual and carries its events best first.
for (const [a, mine] of graph.links) {
  for (const [b, together] of mine) {
    check(sharedEvents(graph, b, a).length === together.length, `link ${a}–${b} is not mutual`);
    check(
      together.every((shared, i) => i === 0 || together[i - 1].placement <= shared.placement),
      `link ${a}–${b}: events not best first`,
    );
  }
}
// No event from the future.
const today = new Date().toISOString().slice(0, 10);
for (const list of graph.played.values()) {
  for (const shared of list) check(shared.date <= today, `${shared.event} is dated ${shared.date}, after today`);
}

// ------------------------------------------------------- pairs per level --
const ends = (difficulty: Difficulty, id: string, other: boolean) =>
  LEVELS[difficulty].ends.includes(tier(id)) ||
  (other && difficulty === 'hard' && (graph.links.get(id)?.size ?? 0) >= HARD_END_LINKS);

console.log('\n=== possible puzzles (unordered pairs) ===');
for (const difficulty of ['easy', 'medium', 'hard'] as Difficulty[]) {
  const { pars, middle } = LEVELS[difficulty];
  const counts = new Map<number, number>(pars.map((par) => [par, 0]));
  const starts = [...graph.players.keys()].filter((id) => ends(difficulty, id, false));
  const seen = new Set<string>();
  for (const from of starts) {
    const open = distances(graph, from);
    const via = middle ? distances(graph, from, (id) => middle.includes(tier(id))) : open;
    for (const [to, d] of open) {
      if (!counts.has(d) || via.get(to) !== d || !ends(difficulty, to, true)) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      counts.set(d, counts.get(d)! + 1);
    }
  }
  console.log(
    `  ${difficulty}: ${starts.length} starts · ${[...counts].map(([par, n]) => `par ${par}: ${n}`).join(' · ')}`,
  );
  check([...counts.values()].every((n) => n >= 100), `${difficulty}: fewer than 100 puzzles at some par`);
}

// ------------------------------------------------------------ generation --
const describe = (g: Graph, path: string[]) =>
  path
    .map((id, i) => {
      if (i === 0) return nameOf(id);
      const shared = sharedEvents(g, path[i - 1], id)[0];
      return `—[${shared.label} · ${ordinal(shared.placement)}]→ ${nameOf(id)}`;
    })
    .join(' ');

console.log('\n=== generated ===');
for (const difficulty of ['easy', 'medium', 'hard'] as Difficulty[]) {
  const { pars, middle } = LEVELS[difficulty];
  const parCount = new Map<number, number>();
  const distinct = new Set<string>();
  let slowest = 0;
  let total = 0;
  let failed = 0;
  let deepCuts = 0;
  const samples: string[] = [];
  for (let i = 0; i < PER_LEVEL; i++) {
    const seed = `check:${difficulty}:${i}`;
    started = performance.now();
    const puzzle = generatePuzzle(graph, difficulty, seed);
    const ms = performance.now() - started;
    slowest = Math.max(slowest, ms);
    total += ms;
    if (!puzzle) {
      failed++;
      continue;
    }
    const { from, to, par } = puzzle;
    distinct.add(puzzleKey(puzzle));
    parCount.set(par, (parCount.get(par) ?? 0) + 1);
    const where = `${difficulty} ${nameOf(from)} → ${nameOf(to)}`;

    // Same seed, same puzzle.
    const again = generatePuzzle(graph, difficulty, seed);
    check(again !== null && puzzleKey(again) === puzzleKey(puzzle), `${where}: not deterministic`);

    check(pars.includes(par), `${where}: par ${par} outside the level`);
    check(distances(graph, from).get(to) === par, `${where}: par ${par} is not the BFS distance`);
    check(distances(graph, to).get(from) === par, `${where}: par differs the other way round`);
    check(!linked(graph, from, to), `${where}: the ends played together`);

    const hardEnds = [from, to].filter((id) => !LEVELS[difficulty].ends.includes(tier(id)));
    if (difficulty === 'hard') {
      check(hardEnds.length <= 1, `${where}: both ends are deep cuts`);
      for (const id of hardEnds) {
        check((graph.links.get(id)?.size ?? 0) >= HARD_END_LINKS, `${where}: ${nameOf(id)} has too few teammates`);
      }
      deepCuts += hardEnds.length;
    } else {
      check(hardEnds.length === 0, `${where}: an end outside ${LEVELS[difficulty].ends.join('/')}`);
    }

    const path = bestPath(graph, from, to);
    check(path !== null && path.length === par + 1, `${where}: the shortest chain shown is not par`);
    if (path) {
      check(
        path.every((id, i) => i === 0 || linked(graph, path[i - 1], id)),
        `${where}: the shortest chain shown has a broken link`,
      );
      if (middle) {
        check(
          path.slice(1, -1).every((id) => middle.includes(tier(id))),
          `${where}: no shortest chain through ${middle.join('/')} players`,
        );
      }
      if (samples.length < 5) samples.push(`par ${par}: ${describe(graph, path)}`);

      // Playing the shown chain wins at par with three stars.
      let state = createGame(puzzle);
      for (const id of path.slice(1, -1)) state = name(graph, state, id);
      check(state.status === 'won' && stars(state) === 3, `${where}: playing the shortest chain does not win at par`);

      // Following the hints all the way also wins, at par.
      let hinted = createGame(puzzle);
      for (let step = 0; step < 10 && hinted.status === 'playing'; step++) {
        const target = hintTarget(graph, hinted);
        check(target !== null, `${where}: no hint at step ${step}`);
        if (!target) break;
        hinted = takeHint(graph, hinted);
        hinted = name(graph, hinted, target);
      }
      check(hinted.status === 'won' && hinted.chain.length === par + 1, `${where}: the hints do not lead to par`);
    }

    // A challenge link's payload rebuilds the same puzzle.
    const parsed = parseKey(puzzleKey(puzzle));
    const rebuilt = parsed ? puzzleFor(graph, parsed[0], parsed[1], difficulty) : null;
    check(
      rebuilt !== null && rebuilt.from === from && rebuilt.to === to && rebuilt.par === par,
      `${where}: the challenge payload does not rebuild it`,
    );
  }
  check(failed === 0, `${difficulty}: ${failed} of ${PER_LEVEL} seeds made no puzzle`);
  check(slowest < 200, `${difficulty}: slowest generation ${slowest.toFixed(0)} ms`);
  console.log(
    `  ${difficulty}: ${PER_LEVEL - failed}/${PER_LEVEL} made, ${distinct.size} different · ` +
      `${[...parCount].sort().map(([par, n]) => `par ${par}: ${n}`).join(', ')} · ` +
      (difficulty === 'hard' ? `${deepCuts} deep-cut ends · ` : '') +
      `avg ${(total / PER_LEVEL).toFixed(1)} ms, slowest ${slowest.toFixed(0)} ms`,
  );
  for (const sample of samples) console.log(`    ${sample}`);
}

// A wrong name costs a life once; a teammate who also played with the far end closes the chain.
{
  const puzzle = generatePuzzle(graph, 'easy', 'check:rules')!;
  const path = bestPath(graph, puzzle.from, puzzle.to)!;
  const stranger = [...graph.players.keys()].find(
    (id) => id !== puzzle.from && id !== puzzle.to && !linked(graph, puzzle.from, id),
  )!;
  let state = name(graph, createGame(puzzle), stranger);
  check(state.lives === 2 && state.last?.kind === 'wrong', 'rules: a wrong name does not cost a life');
  state = name(graph, state, stranger);
  check(state.lives === 2 && state.last?.kind === 'again', 'rules: the same wrong name costs twice');
  state = name(graph, state, path[1]);
  check(state.status === 'won' && state.chain.length === 3, 'rules: the chain does not close by itself');
}

// Bad challenge payloads are refused rather than played.
check(parseKey('nobody') === null, 'challenge: a key with no separator parsed');
check(puzzleFor(graph, 'Not_A_Player', 'Bugha', 'easy') === null, 'challenge: an unknown player made a puzzle');

console.log('\n=== event captions ===');
console.log(`  ${labels.size} events, e.g. ${[...labels].sort().filter((_, i) => i % 15 === 0).join(' · ')}`);

if (problems.length > 0) {
  console.log(`\n=== ${problems.length} PROBLEM(S) ===`);
  for (const problem of problems) console.log('  ✗ ' + problem);
  process.exit(1);
}
console.log('\n✓ all Link Up checks passed');
