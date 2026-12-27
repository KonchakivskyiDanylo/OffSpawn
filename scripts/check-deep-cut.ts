/**
 * Checks for Deep Cut.
 *
 * Run with: npx tsx scripts/check-deep-cut.ts
 *
 * Builds the schedule and every day's answers from the real export for the
 * next 365 days and asserts what makes the daily fair: each day has seven
 * different questions with 12–120 right answers, at least half of them players
 * a fan could name from `NEW_BANK` on, none comes back within three
 * weeks, the same day always gets the same ones, the priors are a distribution, the
 * explanation of a wrong name matches the rule, and the scoring does what it
 * promises — an FNCS winner is better known than a richer player without a
 * title, the famous answer scores low and the deep cut high, and picks move
 * them once there are ten.
 */
import { createHash } from 'node:crypto';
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
  CROWD,
  pointsOf,
  POINTS,
  readName,
  scoresFor,
  shareOf,
  standing,
  withPick,
  type Counts,
} from '@/games/deep-cut/engine';
import { checkName } from '@/games/deep-cut/names';
import { KNOWN, MAIN_REGIONS, NAMES, recognition } from '@/games/deep-cut/recognition';
import { begin, FRESH, isOver, miss, rescore, restate, SECONDS, settle, shareLines, tierOf, timeLeft, totalOf } from '@/games/deep-cut/play';
import {
  buildSchedule,
  countryOf,
  deepCutLabel,
  deepCutNumber,
  isOpen,
  LAUNCH_DAY,
  NEW_BANK,
  QUESTIONS,
  questionsFor,
  questionText,
  REPEAT_GAP,
  RETIRED,
  ROUNDS,
  SCHEDULE_FROM,
  topicOf,
} from '@/games/deep-cut/questions';
import { makeRng } from '@/lib/rng';

const MIN_ANSWERS = 12;
const MAX_ANSWERS = 120;
const DAYS = 365;
/** The part of a question's answers that must be players a fan could name (`KNOWN`). */
const MIN_KNOWN = 0.5;
/** The most that may be from outside Europe and North America with no FNCS win and no major LAN. */
const MAX_OBSCURE = 0.1;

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

// Days already played keep their questions: this is what they were before the bank was reworked.
const PLAYED = 'fca54dc02c90f228';
{
  const before = buildSchedule(daysBetween(SCHEDULE_FROM, NEW_BANK)).map((day) => day.map((at) => QUESTIONS[at].id).join()).join('|');
  const hash = createHash('sha256').update(before).digest('hex').slice(0, 16);
  check(hash === PLAYED, `the questions of a day before ${NEW_BANK} changed (${hash})`);
}
for (const id of RETIRED) check(QUESTIONS.some((q) => q.id === id), `${id} is retired but not a question`);
for (const id of Object.keys(NAMES)) check(people.has(id), `${id} in NAMES is not on the roster`);

const known = new Map(roster.players.map((p) => [p.id, recognition(p, facts, today)]));
const famCount: Record<string, number> = {};
const ASKED = QUESTIONS.filter((q) => isOpen(q, addDays(NEW_BANK, 1)));
let knownShares = 0;
for (const q of ASKED) {
  famCount[q.family] = (famCount[q.family] ?? 0) + 1;
  const text = questionText(q);
  check(/^Name an? /.test(text) && text.length <= 90, `${q.id}: odd question text "${text}"`);
  check(!/krillion/i.test(text), `${q.id}: names another game`);
  const answers = answersFor(q, data, today);
  const bands = { easy: 0, medium: 0, hard: 0 };
  for (const a of answers) bands[a.player.tier]++;
  const fan = answers.filter((a) => known.get(a.player.id)! >= KNOWN).length / answers.length;
  const obscure =
    answers.filter(({ player: p }) => {
      const { won, played } = facts.of(p.id);
      return !MAIN_REGIONS.includes(p.region ?? '') && !won.length && !played.some((at) => facts.events[at]?.lan);
    }).length / answers.length;
  knownShares += fan;
  check(answers.length >= MIN_ANSWERS && answers.length <= MAX_ANSWERS, `${q.id}: ${answers.length} right answers`);
  check(fan >= MIN_KNOWN, `${q.id}: a fan could name only ${Math.round(fan * 100)}% of the answers`);
  check(obscure <= MAX_OBSCURE, `${q.id}: ${Math.round(obscure * 100)}% of the answers are regional players with no title and no LAN`);
  console.log(
    `  ${String(answers.length).padStart(3)}  ${q.id.padEnd(26)} ${`${bands.easy}/${bands.medium}/${bands.hard}`.padEnd(9)} ` +
      `${String(Math.round(fan * 100)).padStart(3)}% known · top ${answers[0]?.player.name} · rarest ${answers.at(-1)?.player.name} — ${text}`,
  );
}
console.log(`  ${ASKED.length} questions asked from ${NEW_BANK}, ${RETIRED.size} retired; on average a fan could name ${Math.round((100 * knownShares) / ASKED.length)}% of the answers: ${Object.entries(famCount).map(([f, n]) => `${n} ${f}`).join(', ')} (answers easy/medium/hard)`);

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
  if (new Set(questions.map(topicOf)).size < ROUNDS) twins++;
  const countries = questions.map(countryOf).filter((code) => code !== null);
  if (day >= NEW_BANK) check(new Set(countries).size === countries.length, `${day}: asks about one country twice (${countries.join()})`);
  for (const q of questions) {
    const before = asked.get(q.id);
    if (before) check(daysBetween(before, day) >= REPEAT_GAP, `${q.id} is asked on ${before} and again on ${day}`);
    asked.set(q.id, day);
    if (day < today || day < NEW_BANK) continue;
    famDays[q.family] = (famDays[q.family] ?? 0) + 1;
    timesAsked.set(q.id, (timesAsked.get(q.id) ?? 0) + 1);
    // Every event is in the past by today, so a later day has today's answers.
    const n = sized.get(q.id)!;
    sizes.push(n);
    check(day < NEW_BANK || (n >= MIN_ANSWERS && n <= MAX_ANSWERS), `${day} (${q.id}): ${n} right answers, outside ${MIN_ANSWERS}–${MAX_ANSWERS}`);
  }
  if (i >= from && i < from + 5) {
    console.log(`  ${day} ${deepCutLabel(day)}`);
    for (const q of questions) console.log(`    ${questionText(q)} (${sized.get(q.id)})`);
  }
}
check(twins < plan.length / 10, `${twins} of ${plan.length} days ask two questions of one kind`);
sizes.sort((a, b) => a - b);
console.log(
  `  next ${DAYS} days: ${Object.entries(famDays).map(([f, n]) => `${n} ${f}`).join(', ')}; ` +
    `answer sets ${sizes[0]}–${sizes.at(-1)}, median ${sizes[Math.floor(sizes.length / 2)]}; ` +
    `${timesAsked.size} of ${ASKED.length} questions asked, ${Math.min(...timesAsked.values())}–${Math.max(...timesAsked.values())} times each`,
);
check(timesAsked.size === ASKED.length, 'some question is never asked in a year');
check((famDays.money ?? 0) + (famDays.country ?? 0) >= 2 * (DAYS - 2), 'fewer than two money or country questions a day');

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
    if (q.kind === 'pro' && !isRight) check(!line.includes('✓') && line.length > player.name.length + 5, `${q.id}: "${line}" says nothing`);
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
// A title beats money: the user's own example.
{
  const titled = roster.players.filter((p) => facts.of(p.id).fncsWinDates.length && MAIN_REGIONS.includes(p.region ?? ''));
  const rich = roster.players.filter((p) => p.earnings > 250_000 && !NAMES[p.id] && !facts.of(p.id).won.length && !facts.of(p.id).podium.length && facts.of(p.id).lanApps <= 1);
  const typical = titled.map((p) => known.get(p.id)!).sort((x, y) => x - y)[Math.floor(titled.length / 4)];
  const over = rich.filter((p) => known.get(p.id)! >= typical);
  check(rich.length > 0 && over.length === 0, `better known than a typical EU or NA winner on money alone: ${over.map((p) => p.name).join(', ')}`);
  console.log(`  ${titled.length} EU and NA winners, three in four of them better known than any of ${rich.length} players with $250K+ and no title, top 3 or second LAN`);
}
const LEVELS = new Set<number>(Object.values(POINTS));
const picksOf = (picks: Record<string, number>): Counts => ({ picks, total: Object.values(picks).reduce((x, y) => x + y, 0) });
for (const q of ASKED) {
  const answers = answersFor(q, data, today);
  const top = answers[0].player.id;
  const deep = answers.at(-1)!.player.id;
  const crowdOn = (id: string, times: number) => picksOf({ [id]: times });
  // An empty day: best known to least, never a point more for a better-known name, and every step is there.
  const empty = answers.map((a) => pointsOf(a.player.id, answers, withPick(NO_COUNTS, a.player.id)));
  check(empty.every((points, i) => i === 0 || points >= empty[i - 1]), `${q.id}: a better-known answer scores more`);
  check(empty[0] === POINTS.obvious && empty.at(-1) === POINTS.bottom && empty.filter((points) => points === POINTS.bottom).length === 1, `${q.id}: ${empty[0]} to ${empty.at(-1)} on an empty day`);
  check(empty.includes(POINTS.common) && empty.includes(POINTS.rare) && empty.includes(POINTS.deep), `${q.id}: a tier is empty`);
  // Nine answers are not a crowd, ten are; and everyone naming the rarest makes it Too clever.
  check(pointsOf(deep, answers, crowdOn(deep, CROWD - 1)) === POINTS.bottom, `${q.id}: picks counted before there were ${CROWD}`);
  check(pointsOf(deep, answers, crowdOn(deep, 40)) === POINTS.clever, `${q.id}: forty picks of the rarest left it on ${pointsOf(deep, answers, crowdOn(deep, 40))}`);
  // Your own pick changes nothing, and one other person takes it down a step at most.
  const crowd = crowdOn(top, 30);
  check(pointsOf(deep, answers, withPick(crowd, deep)) === scoresFor(answers, crowd).get(deep), `${q.id}: your own pick counted against you`);
  check(pointsOf(deep, answers, withPick(withPick(crowd, deep), deep)) >= POINTS.deep, `${q.id}: one other pick took the rarest down more than a step`);
  // More people naming it never makes it worth more.
  let last = Infinity;
  for (const times of [1, 2, 3, 5, 10, 30, 100]) {
    const points = pointsOf(deep, answers, picksOf({ [top]: 30, [deep]: times }));
    check(points <= last, `${q.id}: more picks, more points`);
    last = points;
  }
  // A famous name nobody says is worth more on a busy day; a mixed crowd only gives the fixed points, one row an answer.
  const elsewhere = picksOf(Object.fromEntries(answers.slice(1).map((a) => [a.player.id, 40])));
  check(scoresFor(answers, elsewhere).get(top)! > POINTS.obvious, `${q.id}: ${answers[0].player.name} stays obvious when nobody names them`);
  const rows = board(answers, elsewhere);
  check(rows.length === answers.length && new Set(rows.map((r) => r.player.id)).size === answers.length, `${q.id}: the board lost an answer`);
  check(rows.every((r) => LEVELS.has(r.points)), `${q.id}: points that are no tier's`);
}
for (const id of ['won-main-2026', 'top3-main-2026', 'career-1000k', 'proven-org-tsm']) {
  const answers = answersFor(QUESTIONS.find((q) => q.id === id)!, data, today);
  const tiers = new Map<number, string[]>();
  for (const a of answers) {
    const points = pointsOf(a.player.id, answers, withPick(NO_COUNTS, a.player.id));
    tiers.set(points, [...(tiers.get(points) ?? []), a.player.name]);
  }
  console.log(`  ${id}: ${[...tiers].map(([points, names]) => `${points} ${names.slice(0, 7).join(', ')}${names.length > 7 ? '…' : ''}`).join(' | ')}`);
}
// Junk picks (an id that is not a right answer) change nothing.
{
  const answers = answersFor(QUESTIONS[0], data, today);
  const id = answers[0].player.id;
  const clean = withPick(NO_COUNTS, id);
  const junk: Counts = { total: 500, picks: { ...clean.picks, nobody: 499 } };
  check(shareOf(id, answers, clean) === 1 && shareOf(id, answers, junk) === 1 && pointsOf(id, answers, junk) === pointsOf(id, answers, clean), 'junk picks changed a score');
  check(shareOf('nobody', answers, junk) === 0 && pointsOf('nobody', answers, junk) === 0, 'a non-answer scores');
}
check(Object.values(POINTS).map((points) => tierOf(points).id).join() === 'surface,clever,common,rare,deep,bottom', 'points and tier names disagree');

// --------------------------------------------------------- the typed name --
{
  const question = QUESTIONS.find((q) => answersFor(q, data, today).some((a) => a.player.name === 'Bugha'))!;
  const answers = answersFor(question, data, today);
  const read = (typed: string) => readName(typed, answers, roster);
  check(read('bugha').right?.id === 'Bugha' && read(' BUGHA ').right?.id === 'Bugha', 'typing Bugha is not Bugha');
  check(['Buhga', 'Bughaa', 'Bugh'].every((typed) => !read(typed).right && !read(typed).wrong), 'a misspelling was locked in unasked');
  check(read('Bughaa').similar?.id === 'Bugha' && read('Bugh').similar?.id === 'Bugha' && read('Buhga').similar?.id === 'Bugha', 'nearly Bugha is not offered');
  for (const stub of ['', ' ', 'b', 'bu', 'bug', '?']) check(read(stub).similar === null, `"${stub}" fishes out an answer`);
  const none = read('zzqqxxyyzz');
  check(!none.right && !none.wrong && !none.similar, 'a made-up name is somebody');
  // Every answer to a few questions can be typed as it is written, and a wrong name never reads as right.
  for (const q of QUESTIONS.slice(0, 12)) {
    const each = answersFor(q, data, today);
    const ids = new Set(each.map((a) => a.player.id));
    for (const { player } of each) check(ids.has(readName(player.name, each, roster).right?.id ?? ''), `${player.name} cannot be typed`);
    for (const player of roster.players.slice(0, 60)) {
      const { right, wrong } = readName(player.name, each, roster);
      check(!wrong || !ids.has(wrong.id), `${player.name}: a right answer is called wrong`);
      const typo = readName(`${player.name}x`, each, roster);
      check(!typo.wrong || !ids.has(typo.wrong.id), `"${player.name}x" locks in an answer unasked`);
      check(ids.has(player.id) ? right !== null : (right !== null && ids.has(right.id)) || wrong !== null, `${player.name} is read as nobody`);
    }
  }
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
  check(restate(dive, dive.rounds.map((r) => (r.pick ? r.points : null))) === dive, 'points that did not move made a new state');
  check(totalOf(restate(dive, [60, 100, null, null, null, null, null])) === 343 - 87 + 60, 'moved points were not taken, or a missed question got some');
  const [line, row] = shareLines('#3', dive);
  check(line === '#3 · 343/700 · 3,430 m deep' && row === '🟦⬛🟥🟧🟧🟩💎', `share lines read "${line}" "${row}"`);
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
