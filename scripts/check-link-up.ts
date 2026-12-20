/**
 * Fairness check for Link Up.
 *
 * Run with: npx tsx scripts/check-link-up.ts
 *
 * Builds the teammate graph from the real `career_path.json` and roster, then
 * generates a few hundred puzzles per level and asserts what makes each one
 * fair: par is the real shortest chain, the two ends never played together,
 * the ends and the middle sit in the level's fame bands (on Hard: two famous
 * ends and a known way between them), the end screen's shortest chain and
 * the hints are real and go through known names, and a challenge link
 * rebuilds the same puzzle.
 */
import { loadMajors } from '@/data/liquipedia/majors';
import { loadRoster } from '@/data/liquipedia/roster';
import {
  bestPath,
  buildGraph,
  createGame,
  distances,
  generatePuzzle,
  hintTarget,
  LEVELS,
  LIVES,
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
import {
  bestScope,
  canGoPerfect,
  canHint,
  canStart,
  CHAIN_LEVELS,
  chainChallenge,
  chainLinks,
  chainRecord,
  createChain,
  current,
  nameNext,
  openTeammates,
  PERFECT,
  randomStart,
  startFromChallenge,
  startPool,
  stuck,
  takeChainHint,
  teammatesOf,
  type ChainLevel,
  type ChainState,
} from '@/games/link-up/chain';
import { decodeChallenge, encodeChallenge, option } from '@/lib/challenge';
import { ordinal } from '@/lib/format';
import { makeRng } from '@/lib/rng';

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
type Rule = { ends: string[]; pars: number[]; middle: string[] };

/** Unordered pairs a rule allows, by par, and how many starts it has. */
function pairs({ ends, pars, middle }: Rule) {
  const counts = new Map<number, number>(pars.map((par) => [par, 0]));
  const starts = [...graph.players.keys()].filter((id) => ends.includes(tier(id)));
  const seen = new Set<string>();
  for (const from of starts) {
    const open = distances(graph, from);
    const via = distances(graph, from, (id) => middle.includes(tier(id)));
    for (const [to, d] of open) {
      if (!counts.has(d) || via.get(to) !== d || !ends.includes(tier(to))) continue;
      const key = from < to ? `${from}|${to}` : `${to}|${from}`;
      if (seen.has(key)) continue;
      seen.add(key);
      counts.set(d, counts.get(d)! + 1);
    }
  }
  return { starts: starts.length, counts };
}
const show = ({ starts, counts }: ReturnType<typeof pairs>) =>
  `${starts} starts · ${[...counts].map(([par, n]) => `par ${par}: ${n}`).join(' · ')}`;

console.log('\n=== possible puzzles (unordered pairs) ===');
for (const difficulty of ['easy', 'medium', 'hard'] as Difficulty[]) {
  const found = pairs(LEVELS[difficulty]);
  console.log(`  ${difficulty}: ${show(found)}`);
  check([...found.counts.values()].every((n) => n >= 100), `${difficulty}: fewer than 100 puzzles at some par`);
}
// The other rules Hard could have had, for comparison: a famous-only middle
// (stricter), and Medium ends as well (wider, only needed if Hard ran short).
console.log(`  hard, famous middle only: ${show(pairs({ ends: ['easy'], pars: [3, 4], middle: ['easy'] }))}`);
console.log(
  `  hard, Medium ends too:    ${show(pairs({ ends: ['easy', 'medium'], pars: [3, 4], middle: ['easy', 'medium'] }))}`,
);
// How much the new Hard repeats Medium: Medium's par-3 pairs with two famous ends.
{
  const medium3 = pairs({ ...LEVELS.medium, pars: [3] }).counts.get(3)!;
  const shared = pairs({ ...LEVELS.hard, pars: [3] }).counts.get(3)!;
  console.log(`  overlap: ${shared} of Medium's ${medium3} par-3 pairs have two famous ends (${((100 * shared) / medium3).toFixed(0)}%)`);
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
  let middles = 0;
  let famousMiddles = 0;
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

    for (const id of [from, to]) {
      check(LEVELS[difficulty].ends.includes(tier(id)), `${where}: ${nameOf(id)} (${tier(id)}) is outside the level's ends`);
    }
    if (difficulty === 'hard') check(tier(from) === 'easy' && tier(to) === 'easy', `${where}: an end is not famous`);

    const path = bestPath(graph, from, to);
    check(path !== null && path.length === par + 1, `${where}: the shortest chain shown is not par`);
    if (path) {
      check(
        path.every((id, i) => i === 0 || linked(graph, path[i - 1], id)),
        `${where}: the shortest chain shown has a broken link`,
      );
      check(
        path.slice(1, -1).every((id) => middle.includes(tier(id))),
        `${where}: no shortest chain through ${middle.join('/')} players`,
      );
      middles += path.length - 2;
      famousMiddles += path.slice(1, -1).filter((id) => tier(id) === 'easy').length;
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
      // ... and only through the level's known names, so a hint never asks for a deep cut.
      check(
        hinted.chain.slice(1, -1).every((id) => middle.includes(tier(id))),
        `${where}: the hints lead through someone outside ${middle.join('/')}`,
      );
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
      `${famousMiddles}/${middles} middles famous · ` +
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

// ================================================================= chain --
// Chain mode: a teammate, then a teammate of theirs, and on, nobody twice.
// Simulated from 300 starts per level with three players — one who always
// takes the best-connected open teammate (greedy), one who takes any open
// teammate (random), and a fan who only knows famous and known names and
// says "I'm stuck" when none is left — every accepted link checked against
// the event's own field.
console.log('\n=== chain ===');
{
  const realTeam = (a: string, b: string) =>
    sharedEvents(graph, a, b).some((shared) =>
      majors.fieldOf(shared.event).some(
        (finish) => finish.placement === shared.placement && finish.players.includes(a) && finish.players.includes(b),
      ),
    );
  const open = (state: ChainState) => openTeammates(graph, state.chain, current(state));
  const onward = (state: ChainState, id: string) => openTeammates(graph, [...state.chain, id], id).length;

  type Strategy = (state: ChainState, rng: () => number) => string | null;
  const strategies: Record<string, Strategy> = {
    greedy: (state) =>
      open(state).sort((a, b) => onward(state, b) - onward(state, a) || (a < b ? -1 : 1))[0] ?? null,
    random: (state, rng) => {
      const options = open(state);
      return options.length ? options[Math.floor(rng() * options.length)] : null;
    },
    'known names only': (state) =>
      open(state)
        .filter((id) => tier(id) !== 'hard')
        .sort((a, b) => onward(state, b) - onward(state, a) || (a < b ? -1 : 1))[0] ?? null,
  };

  /** Plays one run to its end, checking every step. */
  const play = (start: string, level: ChainLevel, strategy: Strategy, rng: () => number) => {
    let state = createChain(start, level);
    for (let step = 0; step < PERFECT + 5 && state.status === 'playing'; step++) {
      const next = strategy(state, rng);
      if (!next) {
        state = stuck(state);
        break;
      }
      const before = state;
      state = nameNext(graph, state, next);
      check(state.last?.kind === 'linked', `chain from ${nameOf(start)}: open teammate ${nameOf(next)} refused`);
      check(realTeam(current(before), next), `chain: ${nameOf(current(before))}–${nameOf(next)} is not a real team at a major`);
      check(state.lives === LIVES, `chain from ${nameOf(start)}: a right name cost a life`);
    }
    check(state.status === 'done', `chain from ${nameOf(start)}: the run never ended`);
    check(new Set(state.chain).size === state.chain.length, `chain from ${nameOf(start)}: someone twice`);
    check(chainLinks(state) <= PERFECT, `chain from ${nameOf(start)}: past ${PERFECT} links`);
    if (state.end === 'perfect') check(chainLinks(state) === PERFECT, `chain: perfect at ${chainLinks(state)} links`);
    if (state.end === 'dead-end') {
      check(open(state).length === 0, `chain: dead end at ${nameOf(current(state))} with teammates still open`);
    } else if (state.end !== 'perfect') {
      check(state.end === 'stuck', `chain: ended as ${state.end} with no wrong name`);
    }
    return state;
  };

  const buckets = (lengths: number[]) => {
    const edges = [0, 5, 10, 15, 20, PERFECT];
    return edges
      .map((low, i) => {
        const high = i + 1 < edges.length ? edges[i + 1] : Infinity;
        const n = lengths.filter((x) => x >= low && x < high).length;
        return `${high === Infinity ? `${low}` : `${low}–${high - 1}`}: ${n}`;
      })
      .join(' · ');
  };
  const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

  for (const level of CHAIN_LEVELS) {
    const pool = level === 'pick' ? [...graph.players.keys()].sort() : startPool(graph, level);
    check(pool.length >= 50, `chain ${level}: only ${pool.length} starts`);
    for (const id of pool) {
      check(canStart(graph, id), `chain ${level}: ${nameOf(id)} cannot start`);
      if (level === 'pick') continue;
      check(teammatesOf(graph, id).some((mate) => tier(mate) !== 'hard'), `chain ${level}: ${nameOf(id)} has no known teammate`);
      check(canGoPerfect(graph, id), `chain ${level}: no perfect chain from ${nameOf(id)}`);
    }
    const starts: string[] = [];
    for (let i = 0; i < PER_LEVEL; i++) {
      const seed = `check:chain:${level}:${i}`;
      if (level === 'pick') {
        starts.push(pool[Math.floor(makeRng(seed)() * pool.length)]);
        continue;
      }
      const start = randomStart(graph, level, seed);
      check(start !== null && pool.includes(start), `chain ${level}: seed ${i} dealt no start from the pool`);
      check(randomStart(graph, level, seed) === start, `chain ${level}: seed ${i} is not deterministic`);
      if (start) {
        check(randomStart(graph, level, seed, start) !== start, `chain ${level}: avoid dealt the same start again`);
        starts.push(start);
      }
    }
    const tiers = { easy: 0, medium: 0, hard: 0 };
    for (const id of starts) tiers[tier(id)]++;
    console.log(
      `  ${level}: ${pool.length} starts in the pool; ${new Set(starts).size} different dealt ` +
        `(${tiers.easy} famous, ${tiers.medium} known, ${tiers.hard} deep cut)`,
    );
    for (const [label, strategy] of Object.entries(strategies)) {
      const rng = makeRng(`check:chain:${level}:${label}`);
      const runs = starts.map((start) => play(start, level, strategy, rng));
      const lengths = runs.map(chainLinks);
      const ends = { perfect: 0, 'dead-end': 0, stuck: 0, lives: 0 };
      for (const run of runs) ends[run.end!]++;
      console.log(
        `    ${label.padEnd(16)} median ${String(median(lengths)).padStart(2)} · ${buckets(lengths)} · ` +
          `perfect ${ends.perfect}, dead end ${ends['dead-end']}, stuck ${ends.stuck}`,
      );
    }
  }

  // Why the cap: the same greedy walk with no cap, from the famous starts.
  {
    const uncapped = startPool(graph, 'easy').map((start) => {
      const used = new Set([start]);
      let at = start;
      for (;;) {
        const options = teammatesOf(graph, at).filter((id) => !used.has(id));
        if (!options.length) break;
        const free = (id: string) => teammatesOf(graph, id).filter((mate) => !used.has(mate) && mate !== id).length;
        at = options.sort((a, b) => free(b) - free(a) || (a < b ? -1 : 1))[0];
        used.add(at);
      }
      return used.size - 1;
    });
    console.log(
      `  uncapped greedy from the ${uncapped.length} Easy starts: median ${median(uncapped)}, ` +
        `longest ${Math.max(...uncapped)} links — hence a perfect chain at ${PERFECT}`,
    );
  }

  // Rules on one run from a famous start.
  const start = startPool(graph, 'easy')[0];
  const mates = teammatesOf(graph, start);
  const stranger = [...graph.players.keys()].find((id) => id !== start && !mates.includes(id))!;
  let state = createChain(start, 'easy');
  state = nameNext(graph, state, stranger);
  check(state.lives === LIVES - 1 && state.last?.kind === 'wrong', 'chain rules: a stranger does not cost a life');
  state = nameNext(graph, state, stranger);
  check(state.lives === LIVES - 1 && state.last?.kind === 'again', 'chain rules: the same miss costs twice');
  state = nameNext(graph, state, start);
  check(state.lives === LIVES - 2 && state.last?.kind === 'used', 'chain rules: naming the start again is free');
  check(!canHint(graph, state), 'chain rules: a hint is offered on the last life');
  check(takeChainHint(graph, state) === state, 'chain rules: a hint was bought with the last life');
  state = stuck(state);
  check(state.status === 'done' && state.end === 'stuck', "chain rules: I'm stuck does not end the run");
  check(chainRecord(state, nameOf).outcome === 'gave-up', "chain rules: I'm stuck is not recorded as gave-up");

  // The hint: a life for the country and first letter of an open teammate, once per player.
  let hinted = takeChainHint(graph, createChain(start, 'easy'));
  check(hinted.lives === LIVES - 1 && hinted.hints === 1 && hinted.hint !== null, 'chain hint: did not cost a life');
  check(hinted.hint !== null && mates.includes(hinted.hint.id), 'chain hint: not a teammate');
  check(takeChainHint(graph, hinted) === hinted, 'chain hint: a second hint for the same player');
  hinted = nameNext(graph, hinted, hinted.hint!.id);
  check(hinted.last?.kind === 'linked' && hinted.status === 'playing', 'chain hint: the hinted name does not link');

  // Out of lives.
  let lost = createChain(start, 'easy');
  const strangers = [...graph.players.keys()].filter((id) => id !== start && !mates.includes(id)).slice(0, LIVES);
  for (const id of strangers) lost = nameNext(graph, lost, id);
  check(lost.status === 'done' && lost.end === 'lives' && chainRecord(lost, nameOf).outcome === 'lost', 'chain: three misses do not end it');

  // A dead end: a player whose only teammate is the one before them. It ends the run, kindly.
  const loner = [...graph.players.keys()].sort().find((id) => teammatesOf(graph, id).length === 1)!;
  const only = teammatesOf(graph, loner)[0];
  const dead = nameNext(graph, createChain(only, 'pick'), loner);
  check(
    dead.status === 'done' && dead.end === 'dead-end' && dead.lives === LIVES && chainLinks(dead) === 1,
    `chain dead end: ${nameOf(only)} → ${nameOf(loner)} did not end kindly`,
  );
  check(chainRecord(dead, nameOf).outcome === 'cleared', 'chain dead end: not recorded as cleared');
  const loners = [...graph.players.keys()].filter((id) => teammatesOf(graph, id).length === 1).length;
  console.log(`  dead ends: ${loners} players have one major teammate, so naming one ends the run (e.g. ${nameOf(only)} → ${nameOf(loner)})`);

  // Perfect: the greedy walk from a famous start reaches 25 and stops there, won.
  const perfect = play(start, 'easy', strategies.greedy, makeRng('perfect'));
  check(perfect.end === 'perfect' && chainRecord(perfect, nameOf).outcome === 'won', 'chain: greedy from a famous start is not perfect');
  const record = chainRecord(perfect, nameOf).r;
  check(record.mode === 'chain' && record.score === PERFECT && record.chain.length === PERFECT + 1, 'chain record: wrong shape');

  // Challenge links: through the real encoding, the friend starts from the same player at the same level.
  for (const level of CHAIN_LEVELS) {
    const from = level === 'pick' ? 'Peterbot' : startPool(graph, level)[3];
    const sent = { ...chainChallenge(createChain(from, level)), b: '14 links' };
    const got = decodeChallenge(encodeChallenge(sent));
    check(startFromChallenge(graph, got) === from, `chain challenge ${level}: does not rebuild the start`);
    check(option(got, 'level', CHAIN_LEVELS, 'easy') === level, `chain challenge ${level}: level lost`);
    check(parseKey(got!.s) === null, `chain challenge ${level}: Connect would open it as a puzzle`);
  }
  // Old Connect links have no mode: Chain leaves them alone, Connect still opens them.
  const old = generatePuzzle(graph, 'easy', 'check:old-link')!;
  const oldLink = decodeChallenge(encodeChallenge({ s: puzzleKey(old), o: { level: 'easy' }, b: '2 links (par 2) ⭐⭐⭐' }));
  check(startFromChallenge(graph, oldLink) === null, 'chain challenge: an old Connect link opened Chain');
  const [a, b] = parseKey(oldLink!.s)!;
  check(puzzleFor(graph, a, b, 'easy') !== null, 'chain challenge: an old Connect link no longer opens');
  check(startFromChallenge(graph, { s: 'Not_A_Player', o: { mode: 'chain' } }) === null, 'chain challenge: unknown start accepted');
  check(
    bestScope(createChain('Peterbot', 'pick')) !== bestScope(createChain('Peterbot', 'easy')),
    'chain best: a picked start shares a best with its level',
  );
}

console.log('\n=== event captions ===');
console.log(`  ${labels.size} events, e.g. ${[...labels].sort().filter((_, i) => i % 15 === 0).join(' · ')}`);

if (problems.length > 0) {
  console.log(`\n=== ${problems.length} PROBLEM(S) ===`);
  for (const problem of problems) console.log('  ✗ ' + problem);
  process.exit(1);
}
console.log('\n✓ all Link Up checks passed');
