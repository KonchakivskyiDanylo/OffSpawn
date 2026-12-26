import { addDays, daysBetween, puzzleLabel } from '@/daily/day';
import { makeRng, shuffle } from '@/lib/rng';
import { matchPlayer, normalizeName } from '@/lib/text';
import type { Fact } from './facts';
import { QUESTIONS, type Question } from './questions';

/**
 * Far Out: general knowledge where the less obvious right answer is worth more,
 * and every answer comes with a choice. Keep it, or push on for a rarer one:
 * find it and it scores a quarter extra, fail and half of what you had is gone.
 *
 * Pure: the game and `scripts/check-far-out.ts` share all of it.
 */

export const ROUNDS = 5;
/** Seconds to find a first answer, and then a rarer one. */
export const FIRST_SECONDS = 30;
export const PUSH_SECONDS = 20;
export const MAX_POINTS = 100;
export const PUSH_BONUS = 1.25;
export const MAX_TOTAL = ROUNDS * MAX_POINTS * PUSH_BONUS;

const FIRST_DAY = '2026-12-26';

export const farOutNumber = (day: string): number => daysBetween(FIRST_DAY, day) + 1;
export const farOutLabel = (day: string): string => puzzleLabel(farOutNumber(day));
export const stateKey = (day: string): string => `far-out:${day}`;

/** Whole days in one pass through the bank before any question comes back. */
const CYCLE = Math.floor(QUESTIONS.length / ROUNDS);

function cycleOf(cycle: number): Question[] {
  return shuffle(makeRng(`far-out:${cycle}`), QUESTIONS);
}

/** The day's five, the same for everyone. */
export function questionsFor(day: string): Question[] {
  const index = daysBetween(FIRST_DAY, day);
  const cycle = Math.floor(index / CYCLE);
  const at = (index - cycle * CYCLE) * ROUNDS;
  const today = cycleOf(cycle).slice(at, at + ROUNDS);
  if (at > 0) return today;
  // The first day of a pass never repeats the last day of the one before.
  const before = new Set(cycleOf(cycle - 1).slice((CYCLE - 1) * ROUNDS, CYCLE * ROUNDS));
  if (!today.some((q) => before.has(q))) return today;
  const spare = cycleOf(cycle).slice(CYCLE * ROUNDS).concat(QUESTIONS).filter((q) => !before.has(q) && !cycleOf(cycle).slice(ROUNDS, 2 * ROUNDS).includes(q));
  const kept = today.filter((q) => !before.has(q));
  for (const q of spare) if (kept.length < ROUNDS && !kept.includes(q)) kept.push(q);
  return kept;
}

export const practiceQuestions = (seed: string): Question[] => shuffle(makeRng(`far-out-practice:${seed}`), QUESTIONS).slice(0, ROUNDS);

export const yesterday = (day: string): string => addDays(day, -1);

/** 10 for the most obvious answers to this question, 100 for the least, by how many are more obvious. */
export function pointsFor(question: Question, answer: Fact): number {
  const before = (fact: Fact) => question.answers.filter((other) => other.obscurity < fact.obscurity).length;
  const top = Math.max(...question.answers.map(before));
  return top === 0 ? MAX_POINTS : Math.round(10 + (90 * before(answer)) / top);
}

export type Verdict =
  | { kind: 'right'; answer: Fact }
  /** A real country, say, but not one that fits. */
  | { kind: 'wrong'; answer: Fact }
  | { kind: 'unknown' };

/** Exact spellings first, over everything of the kind; then a bounded typo. */
export function judge(question: Question, typed: string): Verdict {
  const key = normalizeName(typed);
  if (!key) return { kind: 'unknown' };
  const exact = (fact: Fact) => [fact.name, ...fact.aliases].some((name) => normalizeName(name) === key);
  const found = question.answers.find(exact) ?? question.universe.find(exact) ?? matchPlayer(typed, question.universe);
  if (!found) return { kind: 'unknown' };
  return { kind: question.answers.includes(found) ? 'right' : 'wrong', answer: found };
}

// -------------------------------------------------------------------- play --

export interface RoundResult {
  /** Names of the answers given, the second only after a push. */
  first: string | null;
  second: string | null;
  pushed: boolean;
  /** The push found a rarer answer. */
  won?: boolean;
  points: number;
}

export interface Run {
  rounds: RoundResult[];
  /**
   * ready: waiting to show the next question. first: finding an answer.
   * choice: keep or push. push: finding a rarer one.
   */
  phase: 'ready' | 'first' | 'choice' | 'push';
  /** When the clock runs out (epoch ms), in the saved run so a reload buys no time. */
  deadline: number | null;
  held: { answer: string; points: number } | null;
}

export const FRESH: Run = { rounds: [], phase: 'ready', deadline: null, held: null };

export const isOver = (run: Run): boolean => run.rounds.length >= ROUNDS;
export const hasStarted = (run: Run): boolean => run.rounds.length > 0 || run.phase !== 'ready';
export const totalOf = (run: Run): number => run.rounds.reduce((sum, round) => sum + round.points, 0);

export const secondsIn = (phase: Run['phase']): number => (phase === 'push' ? PUSH_SECONDS : FIRST_SECONDS);

export function timeLeft(run: Run, now: number): number {
  if (run.deadline === null) return 0;
  return Math.max(0, Math.min(secondsIn(run.phase) * 1000, run.deadline - now));
}

export function begin(run: Run, now: number): Run {
  if (isOver(run) || run.phase !== 'ready') return run;
  return { ...run, phase: 'first', deadline: now + FIRST_SECONDS * 1000, held: null };
}

function settle(run: Run, result: RoundResult): Run {
  return { rounds: [...run.rounds, result], phase: 'ready', deadline: null, held: null };
}

const lost = (run: Run, second: string | null): Run =>
  settle(run, { first: run.held!.answer, second, pushed: true, points: Math.floor(run.held!.points / 2) });

/** A right answer. In a push, one no rarer than the first loses it. */
export function answer(run: Run, name: string, points: number): Run {
  if (run.phase === 'first') {
    // Nothing is rarer than the rarest, so there is nothing to choose.
    if (points >= MAX_POINTS) return settle(run, { first: name, second: null, pushed: false, points });
    return { ...run, phase: 'choice', deadline: null, held: { answer: name, points } };
  }
  if (run.phase !== 'push' || !run.held) return run;
  if (points <= run.held.points) return lost(run, name);
  return settle(run, { first: run.held.answer, second: name, pushed: true, won: true, points: Math.round(points * PUSH_BONUS) });
}

export function keep(run: Run): Run {
  if (run.phase !== 'choice' || !run.held) return run;
  return settle(run, { first: run.held.answer, second: null, pushed: false, points: run.held.points });
}

export function push(run: Run, now: number): Run {
  if (run.phase !== 'choice') return run;
  return { ...run, phase: 'push', deadline: now + PUSH_SECONDS * 1000 };
}

export function timeout(run: Run): Run {
  if (run.phase === 'first') return settle(run, { first: null, second: null, pushed: false, points: 0 });
  if (run.phase === 'push' && run.held) return lost(run, null);
  return run;
}

/** How far out a total gets you. */
export const STOPS = [
  { from: 0, name: 'the launch pad', short: 'Launch', icon: '🚀' },
  { from: 75, name: 'the Moon', short: 'Moon', icon: '🌙' },
  { from: 175, name: 'Mars', short: 'Mars', icon: '🔴' },
  { from: 300, name: 'Saturn', short: 'Saturn', icon: '🪐' },
  { from: 425, name: 'the edge of the galaxy', short: 'Galaxy', icon: '🌌' },
] as const;

export const stopFor = (total: number) => [...STOPS].reverse().find((stop) => total >= stop.from)!;

const star = (round: RoundResult) => (round.points === 0 ? '⚫' : round.points < 40 ? '🟠' : round.points < 75 ? '🟡' : round.points <= 100 ? '🟢' : '🌟');

export function shareLines(label: string, run: Run): string[] {
  const total = totalOf(run);
  const stop = stopFor(total);
  return [`${label} · ${total}/${MAX_TOTAL} · reached ${stop.name} ${stop.icon}`, run.rounds.map(star).join('')];
}
