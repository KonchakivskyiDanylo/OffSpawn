import type { GamePayloads, Outcome, Ref } from '@/analytics/types';
import type { FameTier } from '@/data/liquipedia/roster';
import { makeRng, pick, shuffle, type Rng } from '@/lib/rng';
import {
  ACCEPT,
  buildCtx,
  type Ctx,
  type Level,
  LEVEL_ICON,
  LEVEL_NAME,
  OPTIONS,
  QUESTIONS,
  type Theme,
  THEME_NAME,
  TIERS,
  type Topic,
  type TriviaData,
} from './context';
import type { Kind, Question, Subject } from './kit';
import { TEMPLATES } from './templates';

export * from './context';
export * from './kit';
export * from './templates';

/**
 * Pure logic for Trivia: ten questions, four answers each.
 *
 * The user, 20 Dec 2026: "Do a trivia, but I need a lot of questions." A
 * hand-written bank would be a few hundred questions that go stale with the
 * next FNCS. These are generated: each template in `templates.ts` is one question shape
 * ("Who won EVENT?", "Which organisation was X on in YEAR?") filled from the
 * Liquipedia export, so there are tens of thousands, every one is answered by
 * the data, and a data update refreshes them all without a line changing here.
 *
 * Every wrong option is checked against the same data so it can never also be
 * right; `scripts/check-trivia.ts` recomputes each answer independently.
 */

// ------------------------------------------------------------------- bank --

export interface Bank {
  ctx: Ctx;
  /** Every subject, by template. */
  byKind: ReadonlyMap<Kind, readonly Subject[]>;
  /** Player id -> every subject about them. */
  byPlayer: ReadonlyMap<string, readonly Subject[]>;
  /** Templates left out, and why: bios.json failing drops its two. */
  dropped: readonly Kind[];
}

/** Indexes the data and lists every subject of every template. Build once per data load. */
export function buildBank(data: TriviaData): Bank {
  const ctx = buildCtx(data);
  const byKind = new Map<Kind, Subject[]>();
  const byPlayer = new Map<string, Subject[]>();
  const dropped: Kind[] = [];
  for (const template of TEMPLATES) {
    if (template.bios && !data.bios) {
      dropped.push(template.kind);
      continue;
    }
    const subjects = template.subjects(ctx);
    byKind.set(template.kind, subjects);
    for (const subject of subjects) {
      for (const id of new Set(subject.about)) {
        let list = byPlayer.get(id);
        if (!list) byPlayer.set(id, (list = []));
        list.push(subject);
      }
    }
  }
  return { ctx, byKind, byPlayer, dropped };
}

const TEMPLATE_BY_KIND = new Map(TEMPLATES.map((template) => [template.kind, template]));

/**
 * One subject made into a question: its options drawn from `seed`, checked
 * for four distinct options with exactly one right, and shuffled. Null when
 * the data cannot give it three fair wrong answers this time.
 */
export function buildQuestion(bank: Bank, subject: Subject, seed: string): Question | null {
  const template = TEMPLATE_BY_KIND.get(subject.kind);
  if (!template) return null;
  const rng = makeRng(`${seed}:${subject.key}`);
  const draft = template.build(bank.ctx, subject, rng);
  if (!draft) return null;
  const options = [draft.right, ...draft.wrong];
  if (options.length !== OPTIONS) return null;
  if (new Set(options.map((option) => option.id)).size !== OPTIONS) return null;
  if (new Set(options.map((option) => option.label.toLowerCase())).size !== OPTIONS) return null;
  if (options.some((option) => !option.label.trim())) return null;
  const ordered = draft.ordered ? [...options].sort(draft.ordered) : shuffle(rng, options);
  return {
    kind: subject.kind,
    key: subject.key,
    group: subject.group,
    ...(subject.also ? { also: subject.also } : {}),
    fame: subject.fame,
    topics: subject.topics,
    about: subject.about,
    ask: { ...subject.ask, ...draft.ask },
    text: draft.text,
    options: ordered,
    answer: ordered.indexOf(draft.right),
    explanation: draft.explanation,
  };
}

// ------------------------------------------------------------------ round --

export interface RoundSetup {
  level: Level;
  theme: Theme;
  /** The player One player asks about. */
  player: string | null;
}

export interface Round extends RoundSetup {
  seed: string;
  questions: Question[];
  /**
   * On One player, how many questions are about their teammates and events
   * rather than them: a player with fewer than ten of their own is filled up,
   * and the setup says so.
   */
  filled: number;
}

/** A short random seed for a new round; everything after it is seeded. */
export function newSeed(): string {
  return Math.floor(Math.random() * 2 ** 32).toString(36);
}

/** Subjects by template and fame band, so drawing one is two lookups and a random index. */
type Pools = Map<Kind, Map<FameTier, Subject[]>>;

function poolsOf(subjects: Iterable<Subject>): Pools {
  const out: Pools = new Map();
  for (const subject of subjects) {
    let bands = out.get(subject.kind);
    if (!bands) out.set(subject.kind, (bands = new Map()));
    let list = bands.get(subject.fame);
    if (!list) bands.set(subject.fame, (list = []));
    list.push(subject);
  }
  return out;
}

/** The subjects a level and theme draw from. */
function subjectsFor(bank: Bank, level: Level, theme: Theme): Pools {
  const accept = ACCEPT[level];
  const kept: Subject[] = [];
  for (const subjects of bank.byKind.values()) {
    for (const subject of subjects) {
      if (accept[subject.fame] === undefined) continue;
      if (theme !== 'everything' && !subject.topics.includes(theme as Topic)) continue;
      kept.push(subject);
    }
  }
  return poolsOf(kept);
}

/**
 * Fills `round` up to ten from `pools`, a template at a time.
 *
 * Templates take turns at random, at most `cap` questions each, so a round is
 * a mix rather than six placement questions; within a template the fame band
 * is drawn by `weights` (null: every band alike). No question twice (`key`),
 * no two on one thing (`group`), and — with `spread` — no player as the
 * subject of two, so one round does not become a Peterbot quiz by accident.
 */
function fill(
  bank: Bank,
  round: Question[],
  pools: Pools,
  rng: Rng,
  seed: string,
  weights: Partial<Record<FameTier, number>> | null,
  cap: number,
  spread: boolean,
): void {
  const keys = new Set(round.map((q) => q.key));
  const groups = new Set(round.flatMap((q) => [q.group, ...(q.also ?? [])]));
  const people = new Set(round.flatMap((q) => q.about));
  const perKind = new Map<Kind, number>();
  for (const q of round) perKind.set(q.kind, (perKind.get(q.kind) ?? 0) + 1);
  const tried = new Set<string>();
  /** "kind|band" -> subjects tried there, so a spent band stops being drawn. */
  const spent = new Map<string, number>();
  const live = (kind: Kind, band: FameTier) => (spent.get(`${kind}|${band}`) ?? 0) < (pools.get(kind)?.get(band)?.length ?? 0);
  for (let attempt = 0; attempt < 2000 && round.length < QUESTIONS; attempt++) {
    const kinds = [...pools.keys()].filter((kind) => (perKind.get(kind) ?? 0) < cap && TIERS.some((band) => live(kind, band)));
    if (kinds.length === 0) return;
    const kind = pick(rng, kinds);
    const bands = TIERS.filter((band) => live(kind, band));
    let band = bands[0];
    if (weights && bands.length > 1) {
      const total = bands.reduce((sum, b) => sum + (weights[b] ?? 0), 0);
      let roll = rng() * total;
      for (const b of bands) {
        roll -= weights[b] ?? 0;
        band = b;
        if (roll <= 0) break;
      }
    } else if (bands.length > 1) {
      band = pick(rng, bands);
    }
    const subject = pick(rng, pools.get(kind)!.get(band)!);
    if (tried.has(subject.key)) continue;
    tried.add(subject.key);
    spent.set(`${kind}|${band}`, (spent.get(`${kind}|${band}`) ?? 0) + 1);
    if (keys.has(subject.key) || [subject.group, ...(subject.also ?? [])].some((group) => groups.has(group))) continue;
    if (spread && subject.about.some((id) => people.has(id))) continue;
    const question = buildQuestion(bank, subject, seed);
    if (!question) continue;
    round.push(question);
    keys.add(question.key);
    groups.add(question.group);
    for (const group of question.also ?? []) groups.add(group);
    for (const id of question.about) people.add(id);
    perKind.set(kind, (perKind.get(kind) ?? 0) + 1);
  }
}

/**
 * Ten questions for a setup, all from `seed`: the same seed, setup and data
 * always deal the same ten, which is what a challenge link relies on.
 */
export function dealRound(bank: Bank, setup: RoundSetup, seed: string): Round | null {
  const rng = makeRng(`${seed}|${setup.level}|${setup.theme}|${setup.player ?? ''}`);
  const questions: Question[] = [];
  let filled = 0;

  if (setup.theme === 'player') {
    if (!setup.player || !bank.ctx.byId.has(setup.player)) return null;
    // Every question about the player, whatever the level: their fame is the fame.
    const own = poolsOf(bank.byPlayer.get(setup.player) ?? []);
    fill(bank, questions, own, rng, seed, null, 2, false);
    fill(bank, questions, own, rng, seed, null, QUESTIONS, false);
    const ownCount = questions.length;
    if (questions.length < QUESTIONS) {
      // Their usual teammates and the events they played, at the chosen level.
      const mates = [...bank.ctx.teammates(setup.player)]
        .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
        .slice(0, 6)
        .map(([id]) => id);
      const played = new Set(bank.ctx.data.majors.resultsFor(setup.player).map((result) => result.tournament.name));
      const around = poolsOf([
        ...mates.flatMap((id) => bank.byPlayer.get(id) ?? []),
        ...(bank.byKind.get('event-winner') ?? []).filter((s) => played.has(s.ask.event!)),
      ]);
      fill(bank, questions, around, rng, seed, ACCEPT[setup.level], 2, true);
      fill(bank, questions, around, rng, seed, null, 4, false);
      if (questions.length < QUESTIONS) {
        fill(bank, questions, subjectsFor(bank, setup.level, 'everything'), rng, seed, ACCEPT[setup.level], 2, true);
      }
    }
    filled = questions.length - ownCount;
    // Their own questions first and the filler after would be a quiz that runs out of steam.
    questions.splice(0, questions.length, ...shuffle(rng, questions));
  } else {
    const pools = subjectsFor(bank, setup.level, setup.theme);
    // A theme with few templates (World Cup & Globals has four) needs a higher cap to reach ten.
    // One of each kind where there are ten kinds or more (Everything has 23), so a round never asks two real names.
    const cap = Math.max(1, Math.ceil(QUESTIONS / Math.max(1, pools.size)));
    fill(bank, questions, pools, rng, seed, ACCEPT[setup.level], cap, true);
    if (questions.length < QUESTIONS) fill(bank, questions, pools, rng, seed, ACCEPT[setup.level], cap + 2, false);
  }

  if (questions.length < QUESTIONS) return null;
  return { ...setup, seed, questions: questions.slice(0, QUESTIONS), filled };
}

/** How many different questions there are about one player: one per group that builds. */
export function questionCount(bank: Bank, player: string, seed = 'count'): number {
  const groups = new Set<string>();
  let count = 0;
  for (const subject of bank.byPlayer.get(player) ?? []) {
    const mine = [subject.group, ...(subject.also ?? [])];
    if (mine.some((group) => groups.has(group))) continue;
    if (!buildQuestion(bank, subject, seed)) continue;
    count++;
    for (const group of mine) groups.add(group);
  }
  return count;
}

// ------------------------------------------------------------------- play --

export interface GameState {
  round: Round;
  /** The question showing. */
  index: number;
  /** The option picked for each question, null until answered. */
  picks: (number | null)[];
  status: 'playing' | 'done';
}

export function createGame(round: Round): GameState {
  return { round, index: 0, picks: round.questions.map(() => null), status: 'playing' };
}

/** Answers the showing question. A second tap changes nothing: the first one counts. */
export function answer(state: GameState, option: number): GameState {
  if (state.status !== 'playing' || state.picks[state.index] !== null) return state;
  const picks = [...state.picks];
  picks[state.index] = option;
  return { ...state, picks };
}

/** On to the next question, or to the end after the tenth. */
export function next(state: GameState): GameState {
  if (state.status !== 'playing' || state.picks[state.index] === null) return state;
  if (state.index + 1 >= state.round.questions.length) return { ...state, status: 'done' };
  return { ...state, index: state.index + 1 };
}

export const isRight = (state: GameState, index: number) => state.picks[index] === state.round.questions[index].answer;

export function score(state: GameState): number {
  return state.round.questions.filter((_, index) => isRight(state, index)).length;
}

// ------------------------------------------------------------------ share --

/** "Everything", "Peterbot". */
export function themeLabel(bank: Bank, setup: RoundSetup): string {
  return setup.theme === 'player' && setup.player ? bank.ctx.name(setup.player) : THEME_NAME[setup.theme];
}

/** "8/10" — the share line's score and the challenge's `b`. */
export function scoreText(state: GameState): string {
  return `${score(state)}/${state.round.questions.length}`;
}

/** "Everything · 🟡 Medium — 8/10", then a square per question. */
export function shareLines(bank: Bank, state: GameState): [string, string] {
  const { round } = state;
  return [
    `${themeLabel(bank, round)} · ${LEVEL_ICON[round.level]} ${LEVEL_NAME[round.level]} — ${scoreText(state)}`,
    round.questions.map((_, index) => (isRight(state, index) ? '🟩' : '🟥')).join(''),
  ];
}

/** The theme as a record names it: the topic, or the player. */
export function themeRef(bank: Bank, setup: RoundSetup): Ref {
  return setup.theme === 'player' && setup.player
    ? { id: `player:${setup.player}`, name: bank.ctx.name(setup.player) }
    : { id: setup.theme, name: THEME_NAME[setup.theme] };
}

/** The round for the analytics: the theme and every question with whether it was right. */
export function record(bank: Bank, state: GameState): { outcome: Outcome; r: GamePayloads['trivia'] } {
  return {
    outcome: 'cleared',
    r: {
      theme: themeRef(bank, state.round),
      questions: state.round.questions.map((question, index) => ({
        kind: question.kind,
        text: question.text,
        correct: isRight(state, index),
      })),
      score: score(state),
    },
  };
}
