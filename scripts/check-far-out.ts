/**
 * Checks for Far Out: the lists are complete and unambiguous, every question
 * and every day is playable, and keep / push scores what the rules promise.
 *
 * Run with: npx tsx scripts/check-far-out.ts
 */
import { addDays } from '@/daily/day';
import { answer, begin, FRESH, judge, keep, pointsFor, practiceQuestions, push, questionsFor, ROUNDS, timeLeft, timeout, totalOf, type Run } from '@/games/far-out/engine';
import { CONSTELLATIONS, COUNTRIES, ELEMENTS, GREEK_LETTERS, NATO, SHAKESPEARE, STATE_CAPITALS, STATES } from '@/games/far-out/facts';
import { QUESTIONS } from '@/games/far-out/questions';
import { normalizeName } from '@/lib/text';

let failures = 0;
function check(ok: unknown, message: string): void {
  if (ok) return;
  failures++;
  console.error(`  ✗ ${message}`);
}
const question = (id: string) => QUESTIONS.find((q) => q.id === id)!;

// 193 UN members, the two observers (Palestine, Vatican City), Taiwan and Kosovo.
for (const [name, rows, size] of [
  ['countries', COUNTRIES, 197], ['states', STATES, 50], ['capitals', STATE_CAPITALS, 50], ['elements', ELEMENTS, 118],
  ['constellations', CONSTELLATIONS, 88], ['Greek letters', GREEK_LETTERS, 24], ['NATO', NATO, 26], ['Shakespeare', SHAKESPEARE, 39],
] as const) check(rows.length === size, `${name}: ${rows.length}, not ${size}`);
check(question('landlocked').answers.length === 45, `landlocked: ${question('landlocked').answers.length}, not 45`);
check(question('africa').answers.length === 54, `africa: ${question('africa').answers.length}, not 54`);
check(question('eu').answers.length === 27, 'eu: not 27');
check(question('states-ocean').answers.length === 23, 'ocean states: not 23');
check(question('elements-one-letter').answers.length === 14, 'one-letter symbols: not 14');

check(new Set(QUESTIONS.map((q) => q.id)).size === QUESTIONS.length, 'two questions share an id');
for (const q of QUESTIONS) {
  check(q.answers.length >= 8, `${q.id}: only ${q.answers.length} answers`);
  const seen = new Map<string, string>();
  for (const fact of q.universe) {
    check(fact.obscurity >= 1 && fact.obscurity <= 9, `${fact.name}: obscurity ${fact.obscurity}`);
    for (const name of [fact.name, ...fact.aliases]) {
      const key = normalizeName(name);
      check(!seen.has(key) || seen.get(key) === fact.id, `${q.id}: "${name}" is both ${seen.get(key)} and ${fact.name}`);
      seen.set(key, fact.id);
      const verdict = judge(q, name);
      check(verdict.kind === (q.answers.includes(fact) ? 'right' : 'wrong') && verdict.answer === fact, `${q.id}: "${name}" judged ${JSON.stringify(verdict)}`);
    }
  }
  const points = q.answers.map((fact) => pointsFor(q, fact));
  check(Math.min(...points) === 10 && Math.max(...points) === 100, `${q.id}: points run ${Math.min(...points)}–${Math.max(...points)}`);
}
check(judge(question('letter-g'), 'Zambia').kind === 'wrong', 'Zambia passed for Gambia');
check(judge(question('eu'), 'slovakai').kind !== 'unknown', 'a typo was refused');
check(judge(question('africa'), 'asdfgh').kind === 'unknown', 'nonsense was judged');

const start = '2026-12-26';
for (let i = 0; i < 400; i++) {
  const today = questionsFor(addDays(start, i));
  check(today.length === ROUNDS && new Set(today).size === ROUNDS, `day ${i}: not ${ROUNDS} different questions`);
  const before = questionsFor(addDays(start, i - 1));
  check(!today.some((q) => before.includes(q)), `day ${i}: repeats the day before`);
}
check(new Set(practiceQuestions('abc')).size === ROUNDS, 'practice: not five different questions');
check(practiceQuestions('abc').every((q, i) => q === practiceQuestions('abc')[i]), 'practice: a seed deals two sets');

const at = 1_000_000;
const held = answer(begin(FRESH, at), 'A', 40);
const last = (run: Run) => run.rounds[run.rounds.length - 1];
check(held.phase === 'choice' && held.deadline === null, 'a right answer does not stop the clock for the choice');
check(last(keep(held)).points === 40, 'keep does not keep');
check(last(answer(push(held, at), 'B', 80)).points === 100, 'a paid push is not a quarter extra');
check(last(answer(push(held, at), 'B', 40)).points === 20, 'an equal answer did not lose half');
check(last(timeout(push(held, at))).points === 20, 'a timed-out push did not lose half');
check(last(timeout(begin(FRESH, at))).points === 0, 'no answer scored');
check(last(answer(begin(FRESH, at), 'A', 100)).points === 100, 'a perfect answer was offered a push');
check(timeLeft(push(held, at), at + 5_000) === 15_000 && timeLeft(begin(FRESH, at), at + 99_000) === 0, 'the clock is wrong');
check(totalOf(keep(held)) === 40, 'the total is wrong');

if (failures) {
  console.error(`far-out: ${failures} failed`);
  process.exit(1);
}
console.log(`✓ far-out: ${QUESTIONS.length} questions, 400 days, keep and push`);
