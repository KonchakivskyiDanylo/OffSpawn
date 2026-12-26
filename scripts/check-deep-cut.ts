/**
 * Checks for Deep Cut.
 *
 * Run with: npx tsx scripts/check-deep-cut.ts
 *
 * Builds the schedule and every day's answers from the real export for the
 * next 365 days and asserts what makes the daily fair: each day has seven
 * different questions with 15–120 right answers, none comes back within three
 * weeks, the same day always gets the same ones, the priors are a distribution, the
 * explanation of a wrong name matches the rule, and the scoring does what it
 * promises — the famous answer scores low and the deep cut high, on a day with
 * no picks yet and on a day with a thousand.
 */
import { addDays, daysBetween, dayKey } from '@/daily/day';
import { LIVE_DAILY } from '@/daily/types';
import { loadFacts } from '@/data/liquipedia/facts';
import { loadOrgs } from '@/data/liquipedia/orgs';
import { loadRoster } from '@/data/liquipedia/roster';
import {
  answersFor,
  board,
  fits,
  NO_COUNTS,
  pointsFor,
  PRIOR_WEIGHT,
  shareOf,
  standing,
  withPick,
  type Answer,
  type Counts,
} from '@/games/deep-cut/engine';
import { checkName } from '@/games/deep-cut/names';
import { begin, FRESH, isOver, miss, rescore, SECONDS, settle, shareLines, timeLeft, totalOf } from '@/games/deep-cut/play';
import {
  buildSchedule,
  deepCutLabel,
  deepCutNumber,
  LAUNCH_DAY,
  QUESTIONS,
  questionsFor,
  questionText,
  REPEAT_GAP,
  ROUNDS,
  SCHEDULE_FROM,
} from '@/games/deep-cut/questions';
import { makeRng } from '@/lib/rng';

const MIN_ANSWERS = 15;
const MAX_ANSWERS = 120;
const DAYS = 365;

let failures = 0;
const check = (ok: boolean, message: string) => {
  if (!ok) {
    failures++;
    if (failures <= 40) console.log(`  ✗ ${message}`);
  }
};

const [roster, facts, orgs] = await Promise.all([loadRoster(), loadFacts(), loadOrgs()]);
const data = { roster, facts, orgs };
const today = dayKey();
const people = new Map(roster.players.map((p) => [p.id, p]));

// ------------------------------------------------------------ the catalogue --
console.log('=== questions ===');
check(new Set(QUESTIONS.map((q) => q.id)).size === QUESTIONS.length, 'two questions share an id');
check(QUESTIONS.length > REPEAT_GAP * ROUNDS, `${QUESTIONS.length} questions cannot fill a ${REPEAT_GAP}-day gap at ${ROUNDS} a day`);
check(LIVE_DAILY.length === 0, 'the other dailies are meant to stay off (LIVE_DAILY is not empty)');
check(deepCutNumber(LAUNCH_DAY) === 1 && deepCutLabel(LAUNCH_DAY) === '#1', 'the launch day is not Deep Cut #1');
check(deepCutLabel(addDays(LAUNCH_DAY, -1)) === 'Preview', 'the day before the launch is not a preview');
check(deepCutLabel(addDays(LAUNCH_DAY, 2)) === '#3', 'two days after the launch is not #3');

const famCount: Record<string, number> = {};
for (const q of QUESTIONS) {
  famCount[q.family] = (famCount[q.family] ?? 0) + 1;
  const text = questionText(q);
  check(/^Name an? /.test(text) && text.length <= 90, `${q.id}: odd question text "${text}"`);
  check(!/krillion/i.test(text), `${q.id}: names another game`);
  const answers = answersFor(q, data, today);
  const bands = { easy: 0, medium: 0, hard: 0 };
  for (const a of answers) bands[a.player.tier]++;
  const own = (a: Answer | undefined) => (a ? pointsFor(shareOf(a.player.id, answers, withPick(NO_COUNTS, a.player.id))) : 0);
  console.log(
    `  ${String(answers.length).padStart(3)}  ${q.id.padEnd(26)} ${`${bands.easy}/${bands.medium}/${bands.hard}`.padEnd(9)} ` +
      `top ${answers[0]?.player.name} ${own(answers[0])} pts · rarest ${answers.at(-1)?.player.name} ${own(answers.at(-1))} pts — ${text}`,
  );
}
console.log(`  ${QUESTIONS.length} questions: ${Object.entries(famCount).map(([f, n]) => `${n} ${f}`).join(', ')} (answers easy/medium/hard)`);

// ------------------------------------------------------------- the schedule --
console.log('\n=== schedule ===');
const from = daysBetween(SCHEDULE_FROM, today);
const plan = buildSchedule(from + DAYS);
check(JSON.stringify(plan) === JSON.stringify(buildSchedule(from + DAYS)), 'two builds of the schedule differ');
// Asking a far day first and a near one after gives the same answers as asking in order.
const far = questionsFor(addDays(today, DAYS - 1));
const near = questionsFor(today);
const planned = (i: number) => plan[i].map((at) => QUESTIONS[at]);
const same = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
check(same(far, planned(from + DAYS - 1)) && same(near, planned(from)), 'questionsFor disagrees with the schedule');
const asked = new Map<string, string>();
const famDays: Record<string, number> = {};
const sizes: number[] = [];
const timesAsked = new Map<string, number>();
const sized = new Map(QUESTIONS.map((q) => [q.id, answersFor(q, data, today).length]));
let twins = 0;
for (let i = 0; i < plan.length; i++) {
  const day = addDays(SCHEDULE_FROM, i);
  const questions = planned(i);
  check(same(questionsFor(day), questions), `${day}: questionsFor does not match the schedule`);
  check(questions.length === ROUNDS && new Set(questions).size === ROUNDS, `${day}: not ${ROUNDS} different questions`);
  if (new Set(questions.map((q) => q.kind)).size < ROUNDS) twins++;
  for (const q of questions) {
    const before = asked.get(q.id);
    if (before) check(daysBetween(before, day) >= REPEAT_GAP, `${q.id} is asked on ${before} and again on ${day}`);
    asked.set(q.id, day);
    if (day < today) continue;
    famDays[q.family] = (famDays[q.family] ?? 0) + 1;
    timesAsked.set(q.id, (timesAsked.get(q.id) ?? 0) + 1);
    // Every event is in the past by today, so a later day has today's answers.
    const n = sized.get(q.id)!;
    sizes.push(n);
    check(n >= MIN_ANSWERS && n <= MAX_ANSWERS, `${day} (${q.id}): ${n} right answers, outside ${MIN_ANSWERS}–${MAX_ANSWERS}`);
  }
  if (i >= from && i < from + 3) {
    console.log(`  ${day} ${deepCutLabel(day)}`);
    for (const q of questions) console.log(`    ${questionText(q)} (${sized.get(q.id)})`);
  }
}
check(twins < plan.length / 10, `${twins} of ${plan.length} days ask two questions of one kind`);
sizes.sort((a, b) => a - b);
console.log(
  `  next ${DAYS} days: ${Object.entries(famDays).map(([f, n]) => `${n} ${f}`).join(', ')}; ` +
    `answer sets ${sizes[0]}–${sizes.at(-1)}, median ${sizes[Math.floor(sizes.length / 2)]}; ` +
    `${timesAsked.size} of ${QUESTIONS.length} questions asked, ${Math.min(...timesAsked.values())}–${Math.max(...timesAsked.values())} times each`,
);
check(timesAsked.size === QUESTIONS.length, 'some question is never asked in a year');
check((famDays.money ?? 0) + (famDays.country ?? 0) >= 2 * DAYS, 'fewer than two earnings questions a day');

// ------------------------------------------------------- answers and why --
console.log('\n=== answers ===');
let explained = 0;
for (const q of QUESTIONS) {
  const answers = answersFor(q, data, today);
  const sum = answers.reduce((n, a) => n + a.prior, 0);
  check(Math.abs(sum - 1) < 1e-9, `${q.id}: priors add up to ${sum}`);
  check(answers.every((a) => a.prior > 0), `${q.id}: an answer has no prior`);
  check(answers.every((a, i) => i === 0 || answers[i - 1].prior >= a.prior), `${q.id}: answers not most likely first`);
  check(answers.every((a) => people.get(a.player.id) === a.player), `${q.id}: an answer is not a roster player`);
  // A few right and wrong names: the line says the right thing and names nobody else.
  const rng = makeRng(q.id);
  const right = new Set(answers.map((a) => a.player.id));
  const wrong = roster.players.filter((p) => !right.has(p.id));
  const sample = [...answers.slice(0, 3).map((a) => a.player), ...Array.from({ length: 12 }, () => wrong[Math.floor(rng() * wrong.length)])];
  // Near misses too: the players just short of the bar on an earnings question.
  if ('min' in q && (q.kind === 'career' || q.kind === 'country' || q.kind === 'region-money')) {
    sample.push(...wrong.filter((p) => p.earnings < q.min).sort((a, b) => b.earnings - a.earnings).slice(0, 3));
  }
  for (const player of sample) {
    const line = standing(q, player, data, today);
    explained++;
    check(line.startsWith(player.name), `${q.id}: "${line}" does not start with ${player.name}`);
    check(line.length < 120 && !/undefined|NaN|null/.test(line), `${q.id}: odd line "${line}"`);
    const isRight = right.has(player.id);
    check(fits(q, player, data, today) === isRight, `${q.id}: fits() and the answer set disagree on ${player.name}`);
    if (q.kind === 'career' || (q.kind === 'country' && player.country === q.code)) {
      check(/\$|no prize money/.test(line), `${q.id}: "${line}" gives no money`);
    }
    if (q.kind === 'country' && player.country !== q.code) {
      check(/ is from | no nationality/.test(line), `${q.id}: "${line}" does not say where ${player.name} is from`);
    }
    if (q.kind === 'fncs-year' || q.kind === 'world-cup' || q.kind === 'globals' || q.kind === 'event') {
      const negative = /\bnot\b|never|came in/.test(line);
      check(negative !== isRight, `${q.id}: "${line}" reads wrong for a ${isRight ? 'right' : 'wrong'} answer`);
    }
  }
}
// The UK question takes England, Scotland and Wales too (all GB).
{
  const uk = QUESTIONS.find((q) => q.kind === 'country' && q.code === 'GB')!;
  const names = new Set(answersFor(uk, data, today).map((a) => a.player.countryName));
  check(names.has('United Kingdom') && (names.has('England') || names.has('Scotland') || names.has('Wales')), `the UK question holds ${[...names].join(', ')}`);
}
// No event after the day counts: the 2026 Globals (26 Sep 2026) is not an answer the day before.
{
  const globals = QUESTIONS.find((q) => q.kind === 'globals' && q.year === 2026)!;
  check(answersFor(globals, data, '2026-09-25').length === 0, 'the 2026 Globals counts before it was played');
}
console.log(`  ${explained} explanations read`);

// ---------------------------------------------------------------- scoring --
console.log('\n=== scoring ===');
check(pointsFor(0.3) <= 6 && pointsFor(0.2) <= 10, `a 30% share scores ${pointsFor(0.3)}, 20% ${pointsFor(0.2)}`);
check(pointsFor(0.04) === 50, `a 4% share scores ${pointsFor(0.04)}`);
check(pointsFor(0.005) >= 90 && pointsFor(0.001) <= 100, `0.5% scores ${pointsFor(0.005)}`);
check(pointsFor(1) >= 1 && pointsFor(0) === 100, 'points leave 1–100');
for (let s = 0.0005; s < 1; s *= 1.3) check(pointsFor(s) >= pointsFor(s * 1.3), `points rise with a share at ${s}`);

/** A thousand picks, spread like the prior but heavier at the top, as real picks are. */
function thousand(answers: readonly Answer[]): Counts {
  const picks: Record<string, number> = {};
  let total = 0;
  const weights = answers.map((a) => a.prior ** 1.3);
  const sum = weights.reduce((a, b) => a + b, 0);
  answers.forEach((a, i) => {
    const n = Math.floor((1000 * weights[i]) / sum);
    if (n > 0) picks[a.player.id] = n;
    total += n;
  });
  return { total, picks };
}

const lines: string[] = [];
for (const q of QUESTIONS) {
  const answers = answersFor(q, data, today);
  const top = answers[0];
  const deep = answers.at(-1)!;
  const mid = answers[Math.floor(answers.length / 2)];
  // Day one, only you: the megastar scores low, the deep cut far higher.
  const alone = (a: Answer) => pointsFor(shareOf(a.player.id, answers, withPick(NO_COUNTS, a.player.id)));
  check(alone(top) <= 20, `${q.id}: ${top.player.name} scores ${alone(top)} on an empty day`);
  check(alone(deep) >= alone(mid) && alone(mid) > alone(top), `${q.id}: rarer answers do not score more on an empty day`);
  if (answers.length >= 40) check(alone(deep) >= 75, `${q.id}: the rarest of ${answers.length} scores only ${alone(deep)} on an empty day`);
  // A busy day: a thousand picks, then yours.
  const busy = thousand(answers);
  const after = (a: Answer) => pointsFor(shareOf(a.player.id, answers, withPick(busy, a.player.id)));
  check(after(top) <= 20, `${q.id}: ${top.player.name} scores ${after(top)} after 1,000 picks`);
  const unpicked = answers.find((a) => !busy.picks[a.player.id]);
  if (unpicked) check(after(unpicked) >= 90, `${q.id}: ${unpicked.player.name}, picked by nobody in 1,000, scores ${after(unpicked)}`);
  // The prior fades: on the busy day the real counts decide.
  const weight = PRIOR_WEIGHT / (busy.total + 1 + PRIOR_WEIGHT);
  check(weight < 0.15, `${q.id}: the prior still carries ${Math.round(weight * 100)}% after 1,000 picks`);
  // The board is every answer once, its shares the same as shareOf.
  const rows = board(answers, busy);
  check(rows.length === answers.length && new Set(rows.map((r) => r.player.id)).size === answers.length, `${q.id}: the board lost an answer`);
  if (q.id === 'career-1000k' || q.id === 'world-cup-solo' || q.id === 'country-de-50k' || q.id === 'fncs-2025') {
    lines.push(
      `  ${q.id}: empty day ${top.player.name} ${alone(top)}, ${mid.player.name} ${alone(mid)}, ${deep.player.name} ${alone(deep)}; ` +
        `after 1,000 picks ${top.player.name} ${after(top)}${unpicked ? `, ${unpicked.player.name} (0 picks) ${after(unpicked)}` : ''}`,
    );
  }
}
console.log(lines.join('\n'));
// Junk picks (an id that is not a right answer) do not dilute the shares.
{
  const q = QUESTIONS[0];
  const answers = answersFor(q, data, today);
  const id = answers[0].player.id;
  const clean = withPick(NO_COUNTS, id);
  const junk: Counts = { total: 500, picks: { ...clean.picks, nobody: 499 } };
  check(shareOf(id, answers, clean) === shareOf(id, answers, junk), 'junk picks changed a share');
  check(shareOf('nobody', answers, junk) === 0, 'a non-answer has a share');
}

// ------------------------------------------------------------------- a dive --
{
  const t0 = 1_000_000;
  const answer = (points: number) => ({ pick: `player${points}`, points, share: 0.01, live: false });
  let dive = begin(FRESH, t0, 'run-1');
  check(timeLeft(dive, t0) === SECONDS * 1000 && timeLeft(dive, t0 + SECONDS * 1000) === 0, 'the clock is not 25 seconds');
  check(timeLeft(dive, t0 - 60_000) === SECONDS * 1000, 'turning the clock back buys time');
  check(begin(dive, t0 + 5_000) === dive, 'starting again restarts the clock');
  dive = miss(miss(dive, 'x'), 'x');
  check(dive.misses.length === 1 && dive.deadline === t0 + SECONDS * 1000, 'a wrong name moved the clock or counted twice');
  dive = settle(dive, answer(87));
  check(dive.rounds[0].misses[0] === 'x' && dive.deadline === null && dive.misses.length === 0, 'an answer did not close its question');
  check(settle(dive, answer(99)) === dive, 'a question was answered twice');
  for (const points of [null, 5, 30, 55, 70, 96]) {
    dive = begin(dive, t0, 'run-2');
    dive = settle(dive, points === null ? null : answer(points));
  }
  check(isOver(dive) && dive.run === 'run-1', 'seven questions did not end the dive under its first id');
  check(begin(dive, t0) === dive, 'a finished dive took an eighth question');
  check(totalOf(dive) === 343, `the dive adds up to ${totalOf(dive)}, not 343`);
  check(totalOf(rescore(dive, 0, 90, 0.005)) === 346 && rescore(dive, 0, 90, 0.005).rounds[0].live, 'the live score did not replace the first one');
  const [line, row] = shareLines('#3', dive);
  check(line === '#3 · 343/700 · 3,430 m deep' && row === '🟦⬛🟥🟧🟨🟩💎', `share lines read "${line}" "${row}"`);
}

// ---------------------------------------------------------------- nicknames --
for (const ok of ['Kim', 'pro player_1', 'Łukasz', 'さくら', 'x-9.', 'Scunthorpe fan'.slice(3)]) {
  check('name' in checkName(ok), `the nickname "${ok}" was refused`);
}
for (const bad of ['', 'a', ' a ', 'x'.repeat(21), '<b>hi</b>', '...', 'h1tler', 'F.u.c.k', 'admin', 'a\nb@c']) {
  check('error' in checkName(bad), `the nickname ${JSON.stringify(bad)} was accepted`);
}

console.log(failures ? `\n${failures} check(s) failed.` : '\nAll Deep Cut checks passed.');
process.exit(failures ? 1 : 0);
