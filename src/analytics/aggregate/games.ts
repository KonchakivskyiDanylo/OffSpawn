import { GAME_IDS, type GamePayloads, type RoundRecord, type Stored } from '../types';
import {
  type AskedRow,
  type BoardRow,
  type CashOutRun,
  type CellRow,
  type ClueRow,
  type Dashboard,
  type DuoEventRow,
  each,
  type GameOverview,
  type GroupRow,
  type HitRow,
  type LinkUpLevel,
  mean,
  type Misread,
  mix,
  of,
  outcomesOf,
  type PairRow,
  type RuleRow,
  type RunRow,
  type SecretRow,
  type StandingsRow,
  tally,
  top,
  type WordleMode,
} from './shared';

// -------------------------------------------------------------- per game --

export function overview(rounds: Stored<RoundRecord>[]): GameOverview[] {
  return GAME_IDS.map((game) => {
    const mine = of(rounds, game) as Stored<RoundRecord>[];
    return { game, rounds: mine.length, outcomes: outcomesOf(mine), mix: mix(mine) };
  });
}

/** Fortnitedle, Guess the Player and Contextinho. */
export function secrets(
  rounds: Stored<RoundRecord<'wordle' | 'guess-the-player' | 'contextinho'>>[],
): SecretRow[] {
  const rows = new Map<string, SecretRow & { guessTotal: number }>();
  each(rounds as Stored<RoundRecord>[], ({ body }) => {
    const r = body.r as GamePayloads['wordle'] | GamePayloads['guess-the-player'];
    const guesses = typeof r.guesses === 'number' ? r.guesses : r.guesses.length;
    const row = rows.get(r.secret.id) ?? {
      id: r.secret.id,
      name: r.secret.name,
      plays: 0,
      solved: 0,
      avgGuesses: null,
      guessTotal: 0,
    };
    row.plays++;
    if (body.outcome === 'won') {
      row.solved++;
      row.guessTotal += guesses;
    }
    rows.set(row.id, row);
  });
  return [...rows.values()]
    .map(({ guessTotal, ...row }) => ({ ...row, avgGuesses: mean(guessTotal, row.solved) }))
    .sort((a, b) => b.plays - a.plays);
}

/**
 * Fortnitedle by what a guess could be: anything, or player names only (the
 * switch under Choose). "Anything" is only recorded since 27 Dec 2026; a
 * Chosen round from before it with no mode was that.
 */
export function wordleModes(rounds: Stored<RoundRecord<'wordle'>>[]): WordleMode[] {
  const rows = new Map<string, WordleMode & { guessTotal: number }>();
  each(rounds, ({ body }) => {
    const { daily, event, pick, mode, challenge } = body.setup ?? {};
    const key = mode === 'names-only' ? mode : daily ? 'daily' : challenge ? 'challenge' : event ? 'event' : pick === 'custom' ? 'anything' : 'random';
    const row = rows.get(key) ?? { mode: key, plays: 0, solved: 0, gaveUp: 0, avgGuesses: null, guessTotal: 0 };
    row.plays++;
    if (body.outcome === 'gave-up') row.gaveUp++;
    if (body.outcome === 'won') {
      row.solved++;
      row.guessTotal += body.r.guesses;
    }
    rows.set(key, row);
  });
  return [...rows.values()]
    .map(({ guessTotal, ...row }) => ({ ...row, avgGuesses: mean(guessTotal, row.solved) }))
    .sort((a, b) => b.plays - a.plays);
}

/** The games that reveal clues one at a time: Career Path, Who Are Ya and the ones built like them. */
type ClueGame = 'career-path' | 'who-are-ya' | 'curveball' | 'org-chart' | 'irl' | 'transfer-window' | 'which-lobby';

export function clueGames(rounds: Stored<RoundRecord<ClueGame>>[]): ClueRow[] {
  type Acc = ClueRow & { guessTotal: number; clueTotal: number; clueMap: Map<string, ClueRow['clues'][number]>; wrongMap: Map<string, number> };
  const rows = new Map<string, Acc>();
  each(rounds as Stored<RoundRecord>[], ({ body }) => {
    const r = body.r as GamePayloads['career-path'];
    const row: Acc = rows.get(r.secret.id) ?? {
      id: r.secret.id,
      name: r.secret.name,
      plays: 0,
      solved: 0,
      avgGuesses: null,
      avgClues: null,
      clues: [],
      mistakenFor: [],
      guessTotal: 0,
      clueTotal: 0,
      clueMap: new Map(),
      wrongMap: new Map(),
    };
    row.plays++;
    const clueAt = (index: number) => {
      const clue = r.clues[index];
      const key = clue.id;
      const entry = row.clueMap.get(key) ?? { name: clue.name, solved: 0, skipped: 0, wrong: 0, reached: 0 };
      row.clueMap.set(key, entry);
      return entry;
    };
    // Every clue that was ever the newest one showing was reached.
    const newest = Math.max(0, ...r.steps.map((step) => step.clue));
    const lastShown = body.outcome === 'won' ? newest : Math.min(r.clues.length - 1, newest + (r.steps.length ? 1 : 0));
    for (let i = 0; i <= Math.min(lastShown, r.clues.length - 1); i++) clueAt(i).reached++;
    for (const step of r.steps) {
      const entry = clueAt(step.clue);
      if (!step.guess) entry.skipped++;
      else if (step.correct) entry.solved++;
      else {
        entry.wrong++;
        tally(row.wrongMap, step.guess.name);
      }
    }
    if (body.outcome === 'won') {
      row.solved++;
      row.guessTotal += r.steps.filter((step) => step.guess).length;
      row.clueTotal += newest + 1;
    }
    rows.set(row.id, row);
  });
  return [...rows.values()]
    .map(({ guessTotal, clueTotal, clueMap, wrongMap, ...row }) => ({
      ...row,
      avgGuesses: mean(guessTotal, row.solved),
      avgClues: mean(clueTotal, row.solved),
      clues: [...clueMap.values()].sort((a, b) => b.reached - a.reached),
      mistakenFor: top(wrongMap, 5),
    }))
    .sort((a, b) => b.plays - a.plays);
}

export function tenaball(rounds: Stored<RoundRecord<'tenaball'>>[]): BoardRow[] {
  type Acc = BoardRow & { shareTotal: number; answerMap: Map<string, { found: number; seen: number }>; wrongMap: Map<string, number> };
  const rows = new Map<string, Acc>();
  each(rounds, ({ body }) => {
    const { board, answers, wrong } = body.r;
    const row: Acc = rows.get(board.id) ?? {
      id: board.id,
      name: board.name,
      plays: 0,
      avgShare: 0,
      perfect: 0,
      gaveUp: 0,
      answers: [],
      wrong: [],
      shareTotal: 0,
      answerMap: new Map(),
      wrongMap: new Map(),
    };
    const found = answers.filter((answer) => answer.found).length;
    row.plays++;
    row.shareTotal += answers.length ? found / answers.length : 0;
    if (found === answers.length) row.perfect++;
    if (body.outcome === 'gave-up') row.gaveUp++;
    for (const answer of answers) {
      const entry = row.answerMap.get(answer.name) ?? { found: 0, seen: 0 };
      entry.seen++;
      if (answer.found) entry.found++;
      row.answerMap.set(answer.name, entry);
    }
    for (const name of wrong) tally(row.wrongMap, name);
    rows.set(board.id, row);
  });
  return [...rows.values()]
    .map(({ shareTotal, answerMap, wrongMap, ...row }) => ({
      ...row,
      avgShare: mean(shareTotal, row.plays) ?? 0,
      answers: [...answerMap].map(([name, n]) => ({ name, ...n })).sort((a, b) => b.found / b.seen - a.found / a.seen),
      wrong: top(wrongMap, 10),
    }))
    .sort((a, b) => b.plays - a.plays);
}

/**
 * Pyramid, read as boards: a category is a board and its items the answers,
 * "found" when they ended in their place — so the Tenaball table shows it.
 */
export function pyramid(rounds: Stored<RoundRecord<'pyramid' | 'rewind'>>[]): BoardRow[] {
  return tenaball(
    rounds.map((round) => ({
      ...round,
      body: {
        ...round.body,
        game: 'tenaball' as const,
        r: {
          board: round.body.r.puzzle,
          answers: round.body.r.items.map((item) => ({ name: item.name, found: item.placed })),
          wrong: [],
        },
      },
    })),
  );
}

/** Bingo, read as one board whose answers are the squares: "found" means marked. */
export function bingo(rounds: Stored<RoundRecord<'bingo'>>[]): BoardRow[] {
  return tenaball(
    rounds.map((round) => {
      const marked = new Set(round.body.r.placed.map((entry) => entry.square));
      return {
        ...round,
        body: {
          ...round.body,
          game: 'tenaball' as const,
          r: {
            board: { id: 'bingo', name: 'Bingo squares' },
            answers: round.body.r.squares.map((square, index) => ({ name: square.name, found: marked.has(index) })),
            wrong: [],
          },
        },
      };
    }),
  );
}

export function list(rounds: Stored<RoundRecord<'list'>>[]): BoardRow[] {
  type Acc = BoardRow & { shareTotal: number; answerMap: Map<string, { found: number; seen: number }> };
  const rows = new Map<string, Acc>();
  each(rounds, ({ body }) => {
    const { list: which, total, found, missed } = body.r;
    const row: Acc = rows.get(which.id) ?? {
      id: which.id,
      name: which.name,
      plays: 0,
      avgShare: 0,
      perfect: 0,
      gaveUp: 0,
      answers: [],
      wrong: [],
      shareTotal: 0,
      answerMap: new Map(),
    };
    row.plays++;
    row.shareTotal += total ? found.length / total : 0;
    if (found.length >= total) row.perfect++;
    if (body.outcome === 'gave-up') row.gaveUp++;
    const bump = (name: string, hit: boolean) => {
      const entry = row.answerMap.get(name) ?? { found: 0, seen: 0 };
      entry.seen++;
      if (hit) entry.found++;
      row.answerMap.set(name, entry);
    };
    for (const entry of found) bump(entry.name, true);
    for (const name of missed ?? []) bump(name, false);
    rows.set(which.id, row);
  });
  return [...rows.values()]
    .map(({ shareTotal, answerMap, ...row }) => ({
      ...row,
      avgShare: mean(shareTotal, row.plays) ?? 0,
      answers: [...answerMap].map(([name, n]) => ({ name, ...n })).sort((a, b) => b.found / b.seen - a.found / a.seen),
    }))
    .sort((a, b) => b.plays - a.plays);
}

/**
 * Griefer: which rules are hard, and which players people misread under a
 * rule — picked though they do not fit, or passed over though they do.
 */
export function griefer(rounds: Stored<RoundRecord<'impostor'>>[]): Dashboard['griefer'] {
  const rules = new Map<string, RuleRow>();
  const reads = new Map<string, Misread>();
  each(rounds, ({ body }) => {
    const { rule, cards } = body.r;
    const row = rules.get(rule.id) ?? { id: rule.id, name: rule.name, plays: 0, won: 0 };
    row.plays++;
    if (body.outcome === 'won') row.won++;
    rules.set(rule.id, row);
    // A round given up says nothing about what the player believed.
    if (body.outcome === 'gave-up') return;
    for (const card of cards) {
      const key = `${rule.id}|${card.player.id}`;
      const entry = reads.get(key) ?? { rule: rule.name, player: card.player.name, fits: card.fits, shown: 0, wrong: 0 };
      entry.shown++;
      if (card.fits !== card.picked) entry.wrong++;
      reads.set(key, entry);
    }
  });
  return {
    rules: [...rules.values()].sort((a, b) => b.plays - a.plays),
    misreads: [...reads.values()]
      .filter((read) => read.wrong > 0)
      .sort((a, b) => b.wrong / b.shown - a.wrong / a.shown || b.shown - a.shown)
      .slice(0, 100),
  };
}

/**
 * Tic Tac Toe, per pair of rules. The pair is keyed in a fixed order so
 * "FaZe × Won EU FNCS" and "Won EU FNCS × FaZe" are one cell.
 */
export function ticTacToe(rounds: Stored<RoundRecord<'tic-tac-toe'>>[]): CellRow[] {
  const cells = new Map<string, CellRow & { answerMap: Map<string, number> }>();
  each(rounds, ({ body }) => {
    const { rows, cols, placed } = body.r;
    rows.forEach((row, r) =>
      cols.forEach((col, c) => {
        const [a, b] = row.id < col.id ? [row, col] : [col, row];
        const key = `${a.id}|${b.id}`;
        const cell = cells.get(key) ?? { name: `${a.name} × ${b.name}`, plays: 0, filled: 0, answers: [], answerMap: new Map() };
        cell.plays++;
        const hit = placed.find((entry) => entry.row === r && entry.col === c);
        if (hit) {
          cell.filled++;
          tally(cell.answerMap, hit.player.name);
        }
        cells.set(key, cell);
      }),
    );
  });
  return [...cells.values()]
    .map(({ answerMap, ...cell }) => ({ ...cell, answers: top(answerMap, 50) }))
    .sort((a, b) => b.plays - a.plays);
}

/** Connections: which groups get solved, and who ends up in a wrong four. */
export function connections(rounds: Stored<RoundRecord<'connections'>>[]): Dashboard['connections'] {
  const groups = new Map<string, GroupRow>();
  const misgrouped = new Map<string, number>();
  each(rounds, ({ body }) => {
    const { groups: inPlay, attempts } = body.r;
    const names = new Map(inPlay.flatMap((group) => group.players.map((p) => [p.id, p.name] as const)));
    for (const group of inPlay) {
      const row = groups.get(group.rule.id) ?? { name: group.rule.name, plays: 0, solved: 0 };
      row.plays++;
      const ids = new Set(group.players.map((p) => p.id));
      if (attempts.some((a) => a.correct && a.players.every((id) => ids.has(id)))) row.solved++;
      groups.set(group.rule.id, row);
    }
    for (const attempt of attempts) {
      if (attempt.correct) continue;
      for (const id of attempt.players) tally(misgrouped, names.get(id) ?? id);
    }
  });
  return {
    groups: [...groups.values()].sort((a, b) => b.plays - a.plays),
    misgrouped: top(misgrouped, 30),
  };
}

/**
 * Higher or Lower: runs by category and level, and pair- and player-level hit
 * rates — the numbers that could one day pick pairs by how often people get
 * them right rather than by the gap between the values.
 */
export function higherLower(rounds: Stored<RoundRecord<'higher-lower'>>[]): Dashboard['higherLower'] {
  const runs = new Map<string, RunRow & { total: number }>();
  const pairs = new Map<string, PairRow>();
  const players = new Map<string, SecretRow>();
  each(rounds, ({ body }) => {
    const category = body.setup?.category ?? '?';
    const level = body.setup?.level ?? '?';
    const key = `${category}|${level}`;
    const run = runs.get(key) ?? { category, level, runs: 0, avgScore: 0, best: 0, total: 0 };
    run.runs++;
    run.total += body.r.score;
    run.best = Math.max(run.best, body.r.score);
    runs.set(key, run);
    for (const pair of body.r.pairs) {
      // Mixed asks a different one each pair, and says which since 19 Dec 2026.
      const asked = pair.category ?? category;
      const pairKey = `${asked}|${pair.shown.id}|${pair.hidden.id}`;
      const row = pairs.get(pairKey) ?? { category: asked, shown: pair.shown.name, hidden: pair.hidden.name, seen: 0, correct: 0 };
      row.seen++;
      if (pair.correct) row.correct++;
      pairs.set(pairKey, row);
      const playerKey = `${asked}|${pair.hidden.id}`;
      const player = players.get(playerKey) ?? { id: pair.hidden.id, name: `${pair.hidden.name} (${asked})`, plays: 0, solved: 0, avgGuesses: null };
      player.plays++;
      if (pair.correct) player.solved++;
      players.set(playerKey, player);
    }
  });
  return {
    runs: [...runs.values()].map(({ total, ...run }) => ({ ...run, avgScore: mean(total, run.runs) ?? 0 })),
    pairs: [...pairs.values()].sort((a, b) => b.seen - a.seen).slice(0, 200),
    players: [...players.values()].sort((a, b) => b.plays - a.plays).slice(0, 200),
  };
}

// The five below (Standings, Cash Out, Link Up, Duo Match, Trivia) are newer
// than most stored rounds and their records may still gain fields, so every
// field is read as if it might be missing: a list that is not a list is
// empty, a number that is not a number is 0.

const arr = <T>(value: T[] | null | undefined): T[] => (Array.isArray(value) ? value : []);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const round2 = (value: number) => Math.round(value * 100) / 100;
/** Easy, Medium, Hard in that order; anything else after them. */
const levelRank = (level: string) => (['easy', 'medium', 'hard'].indexOf(level) + 4) % 4;

function median(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function bump(rows: Map<string, HitRow>, id: string, name: string, hit: boolean): void {
  const row = rows.get(id) ?? { id, name, seen: 0, hit: 0 };
  row.seen++;
  if (hit) row.hit++;
  rows.set(id, row);
}

const rate = (row: { seen: number; hit: number }) => (row.seen ? row.hit / row.seen : 0);
/** Hardest first, and of two as hard the one seen more. */
const worstFirst = (a: HitRow, b: HitRow) => rate(a) - rate(b) || b.seen - a.seen;
/** Most seen first, and of two seen as often the one got right less. */
const mostSeen = (a: HitRow, b: HitRow) => b.seen - a.seen || rate(a) - rate(b);

/** "Peterbot & Pollo", "Japko, panzer & Setty". */
function teamName(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}` : (names[0] ?? '?');
}

/**
 * Standings. A tournament round's items are its teams and whether each ended
 * in its place; Head to Head's are its pairs and whether each was called
 * right. A pair's id is "event|placement|placement" in screen order, so the
 * two placements are sorted to make the same pair one row whichever side it
 * was dealt on.
 */
export function standings(rounds: Stored<RoundRecord<'standings'>>[]): Dashboard['standings'] {
  type Acc = StandingsRow & { score: number; checks: number; hintTotal: number; teamMap: Map<string, HitRow> };
  const events = new Map<string, Acc>();
  const teams = new Map<string, HitRow>();
  const h2h = new Map<string, { level: string; plays: number; avgScore: number; best: number; total: number }>();
  const pairs = new Map<string, HitRow>();
  each(rounds, ({ body }) => {
    const r = body.r;
    const id = String(r?.puzzle?.id ?? '');
    if (!id) return;
    const items = arr(r.items).filter((item) => item && item.id);
    const placed = items.filter((item) => item.placed).length;
    if (id.startsWith('h2h:')) {
      const level = body.setup?.level ?? '?';
      const score = typeof r.score === 'number' ? r.score : placed;
      const run = h2h.get(level) ?? { level, plays: 0, avgScore: 0, best: 0, total: 0 };
      run.plays++;
      run.total += score;
      run.best = Math.max(run.best, score);
      h2h.set(level, run);
      for (const item of items) {
        const parts = String(item.id).split('|');
        const key = parts.length >= 3 ? [...parts.slice(0, -2), ...parts.slice(-2).sort()].join('|') : String(item.id);
        bump(pairs, key, String(item.name ?? key), Boolean(item.placed));
      }
      return;
    }
    const row: Acc = events.get(id) ?? {
      id,
      name: String(r.puzzle.name ?? id),
      plays: 0,
      solved: 0,
      gaveUp: 0,
      avgScore: 0,
      avgChecks: 0,
      avgHints: 0,
      teams: [],
      score: 0,
      checks: 0,
      hintTotal: 0,
      teamMap: new Map(),
    };
    row.plays++;
    if (body.outcome === 'won') row.solved++;
    if (body.outcome === 'gave-up') row.gaveUp++;
    row.score += typeof r.score === 'number' ? r.score : placed * 10;
    row.checks += num(r.checks);
    row.hintTotal += num(r.hints);
    for (const item of items) {
      const name = String(item.name ?? item.id);
      bump(row.teamMap, item.id, name, Boolean(item.placed));
      bump(teams, item.id, name, Boolean(item.placed));
    }
    events.set(id, row);
  });
  return {
    events: [...events.values()]
      .map(({ score, checks, hintTotal, teamMap, ...row }) => ({
        ...row,
        avgScore: mean(score, row.plays) ?? 0,
        avgChecks: mean(checks, row.plays) ?? 0,
        avgHints: mean(hintTotal, row.plays) ?? 0,
        teams: [...teamMap.values()].sort(worstFirst),
      }))
      .sort((a, b) => b.plays - a.plays),
    teams: [...teams.values()].sort(mostSeen).slice(0, 300),
    h2h: [...h2h.values()].map(({ total, ...run }) => ({ ...run, avgScore: mean(total, run.plays) ?? 0 })),
    pairs: [...pairs.values()].sort(worstFirst).slice(0, 100),
  };
}

/**
 * Cash Out: runs by category and level, and every thing priced. The guess
 * against the real number is read as a ratio, and the median of those, so
 * one wild slider throw does not make a player look like a trap.
 */
export function cashOut(rounds: Stored<RoundRecord<'cash-out'>>[]): Dashboard['cashOut'] {
  const runs = new Map<string, CashOutRun & { total: number }>();
  const items = new Map<string, { id: string; name: string; seen: number; points: number; guesses: number[]; ratios: number[]; actual: number }>();
  each(rounds, ({ body }) => {
    const r = body.r;
    const answers = arr(r?.answers).filter((answer) => answer?.item?.id);
    if (!answers.length) return;
    const category = String(r?.category?.id ?? body.setup?.category ?? '?');
    const level = body.setup?.level ?? '?';
    const key = `${category}|${level}`;
    const score = typeof r?.score === 'number' ? r.score : answers.reduce((sum, a) => sum + num(a.points), 0);
    const run = runs.get(key) ?? { category, level, plays: 0, avgScore: 0, best: 0, hinted: 0, total: 0 };
    run.plays++;
    run.total += score;
    run.best = Math.max(run.best, score);
    if (num(r?.hints) > 0) run.hinted++;
    runs.set(key, run);
    for (const answer of answers) {
      const id = String(answer.item.id);
      const row = items.get(id) ?? { id, name: String(answer.item.name ?? id), seen: 0, points: 0, guesses: [], ratios: [], actual: 0 };
      const guess = num(answer.guess);
      const actual = num(answer.actual);
      row.seen++;
      row.points += num(answer.points);
      row.guesses.push(guess);
      if (guess > 0 && actual > 0) row.ratios.push(guess / actual);
      // Rounds come oldest first, so this ends as the latest export's number.
      if (actual > 0) row.actual = actual;
      items.set(id, row);
    }
  });
  return {
    runs: [...runs.values()]
      .map(({ total, ...run }) => ({ ...run, avgScore: mean(total, run.plays) ?? 0 }))
      .sort((a, b) => b.plays - a.plays),
    items: [...items.values()]
      .map(({ points, guesses, ratios, ...row }) => ({
        ...row,
        avgPoints: mean(points, row.seen) ?? 0,
        medianGuess: Math.round(median(guesses)),
        ratio: ratios.length ? round2(median(ratios)) : 0,
      }))
      .sort((a, b) => b.seen - a.seen || a.avgPoints - b.avgPoints)
      .slice(0, 300),
  };
}

/**
 * Link Up. A chain runs from `from` and, once solved, ends with `to`; the
 * players between are the middles, counted in lost and given-up chains too —
 * they are who people reach for. Links over par only mean something in a won
 * round.
 */
export function linkUp(rounds: Stored<RoundRecord<'link-up'>>[]): Dashboard['linkUp'] {
  const levels = new Map<string, LinkUpLevel & { over: number; hintTotal: number; wrongTotal: number }>();
  const puzzles = new Map<string, Dashboard['linkUp']['puzzles'][number]>();
  const middles = new Map<string, number>();
  const wrong = new Map<string, number>();
  each(rounds, ({ body }) => {
    const r = body.r;
    if (!r?.from?.id || !r?.to?.id) return;
    // Chain runs (20 Dec 2026) have no target or par: not a Connect puzzle.
    if (r.mode === 'chain' || body.setup?.mode === 'chain') return;
    const level = body.setup?.level ?? '?';
    const par = num(r.par);
    const chain = arr(r.chain).filter((link) => link?.id);
    const misses = arr(r.wrong).filter((miss) => miss?.id);
    const won = body.outcome === 'won';
    const key = `${level}|${par}`;
    const row = levels.get(key) ?? {
      level,
      par,
      plays: 0,
      won: 0,
      gaveUp: 0,
      avgOver: null,
      avgHints: 0,
      avgWrong: 0,
      over: 0,
      hintTotal: 0,
      wrongTotal: 0,
    };
    row.plays++;
    if (won) {
      row.won++;
      row.over += Math.max(0, chain.length - 1 - par);
    }
    if (body.outcome === 'gave-up') row.gaveUp++;
    row.hintTotal += num(r.hints);
    row.wrongTotal += misses.length;
    levels.set(key, row);

    const puzzleKey = `${r.from.id}|${r.to.id}`;
    const puzzle = puzzles.get(puzzleKey) ?? { id: puzzleKey, name: `${r.from.name} → ${r.to.name}`, par, plays: 0, won: 0 };
    puzzle.plays++;
    if (won) puzzle.won++;
    puzzles.set(puzzleKey, puzzle);

    for (const link of chain.slice(1)) {
      if (link.id !== r.to.id && link.id !== r.from.id) tally(middles, String(link.name ?? link.id));
    }
    for (const miss of misses) tally(wrong, String(miss.name ?? miss.id));
  });
  return {
    levels: [...levels.values()]
      .map(({ over, hintTotal, wrongTotal, ...row }) => ({
        ...row,
        avgOver: mean(over, row.won),
        avgHints: mean(hintTotal, row.plays) ?? 0,
        avgWrong: mean(wrongTotal, row.plays) ?? 0,
      }))
      .sort((a, b) => levelRank(a.level) - levelRank(b.level) || a.level.localeCompare(b.level) || a.par - b.par),
    puzzles: [...puzzles.values()].sort((a, b) => b.plays - a.plays || a.won / a.plays - b.won / b.plays).slice(0, 200),
    middles: top(middles, 30),
    wrong: top(wrong, 30),
  };
}

const TEAM_SIZE: Record<number, string> = { 1: 'solos', 2: 'duos', 3: 'trios', 4: 'squads' };

/**
 * Duo Match, which deals teams of any size: `duos` holds every team on the
 * board. The mode is the record's own if it has one, else the size of its
 * teams — every round before trios and squads is a board of duos. Not
 * `setup.mode`: that is what the player picked, which may be "any".
 */
export function duoMatch(rounds: Stored<RoundRecord<'duo-match'>>[]): Dashboard['duoMatch'] {
  type Acc = DuoEventRow & { mistakeTotal: number; hintTotal: number; teamMap: Map<string, HitRow> };
  const events = new Map<string, Acc>();
  const modes = new Map<string, { mode: string; plays: number; won: number; avgMistakes: number; total: number }>();
  const teams = new Map<string, HitRow>();
  each(rounds, ({ body }) => {
    const r = body.r as GamePayloads['duo-match'] & { mode?: unknown };
    if (!r?.event?.id) return;
    const duos = arr(r.duos).filter((duo) => duo && arr(duo.players).length);
    if (!duos.length) return;
    const size = Math.max(0, ...duos.map((duo) => duo.players.length));
    const mode = typeof r.mode === 'string' && r.mode ? r.mode : (TEAM_SIZE[size] ?? `teams of ${size}`);
    const won = body.outcome === 'won';
    const mistakes = num(r.mistakes);

    const byMode = modes.get(mode) ?? { mode, plays: 0, won: 0, avgMistakes: 0, total: 0 };
    byMode.plays++;
    if (won) byMode.won++;
    byMode.total += mistakes;
    modes.set(mode, byMode);

    const key = `${r.event.id}|${mode}`;
    const row: Acc = events.get(key) ?? {
      id: key,
      name: String(r.event.name ?? r.event.id),
      mode,
      plays: 0,
      won: 0,
      avgMistakes: 0,
      avgHints: 0,
      teams: [],
      mistakeTotal: 0,
      hintTotal: 0,
      teamMap: new Map(),
    };
    row.plays++;
    if (won) row.won++;
    row.mistakeTotal += mistakes;
    row.hintTotal += num(r.hints);
    for (const duo of duos) {
      const players = duo.players.filter((p) => p && p.id);
      const id = players.map((p) => String(p.id)).sort().join('|');
      const name = teamName(players.map((p) => String(p.name ?? p.id)));
      bump(row.teamMap, id, name, Boolean(duo.found));
      bump(teams, id, name, Boolean(duo.found));
    }
    events.set(key, row);
  });
  return {
    modes: [...modes.values()]
      .map(({ total, ...row }) => ({ ...row, avgMistakes: mean(total, row.plays) ?? 0 }))
      .sort((a, b) => b.plays - a.plays),
    events: [...events.values()]
      .map(({ mistakeTotal, hintTotal, teamMap, ...row }) => ({
        ...row,
        avgMistakes: mean(mistakeTotal, row.plays) ?? 0,
        avgHints: mean(hintTotal, row.plays) ?? 0,
        teams: [...teamMap.values()].sort(worstFirst),
      }))
      .sort((a, b) => b.plays - a.plays),
    teams: [...teams.values()].sort(mostSeen).slice(0, 300),
  };
}

/**
 * Trivia: which question templates people get wrong, how each theme goes,
 * and the single questions that catch people out. A question needs three
 * askings before it is called hard — one miss is not a pattern.
 */
export function trivia(rounds: Stored<RoundRecord<'trivia'>>[]): Dashboard['trivia'] {
  const kinds = new Map<string, AskedRow>();
  const questions = new Map<string, AskedRow>();
  const themes = new Map<string, Dashboard['trivia']['themes'][number] & { total: number }>();
  each(rounds, ({ body }) => {
    const r = body.r;
    const asked = arr(r?.questions).filter((q) => q && (q.kind || q.text));
    if (!asked.length) return;
    const right = asked.filter((q) => q.correct).length;
    const themeId = String(r?.theme?.id ?? '?');
    const theme = themes.get(themeId) ?? { id: themeId, name: String(r?.theme?.name ?? themeId), plays: 0, avgScore: 0, asked: 0, right: 0, total: 0 };
    theme.plays++;
    theme.total += typeof r?.score === 'number' ? r.score : right;
    theme.asked += asked.length;
    theme.right += right;
    themes.set(themeId, theme);
    for (const q of asked) {
      const kind = String(q.kind || '?');
      const byKind = kinds.get(kind) ?? { kind, text: '', asked: 0, right: 0 };
      byKind.asked++;
      if (q.correct) byKind.right++;
      kinds.set(kind, byKind);
      if (!q.text) continue;
      const text = String(q.text);
      const one = questions.get(text) ?? { kind, text, asked: 0, right: 0 };
      one.asked++;
      if (q.correct) one.right++;
      questions.set(text, one);
    }
  });
  const hardFirst = (a: AskedRow, b: AskedRow) => a.right / a.asked - b.right / b.asked || b.asked - a.asked;
  return {
    kinds: [...kinds.values()].sort(hardFirst),
    themes: [...themes.values()]
      .map(({ total, ...row }) => ({ ...row, avgScore: mean(total, row.plays) ?? 0 }))
      .sort((a, b) => b.plays - a.plays),
    hardest: [...questions.values()]
      .filter((q) => q.asked >= 3)
      .sort(hardFirst)
      .slice(0, 50),
  };
}
