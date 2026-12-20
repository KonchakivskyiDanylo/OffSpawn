/**
 * Trivia: every generated question is fair.
 *
 * Run with: npx tsx scripts/check-trivia.ts
 *
 * Loads the real data off disk, builds the question bank, deals 5,000
 * questions over every theme and level (and One player for a spread of
 * players), and checks each one: four distinct options, no "undefined", "NaN"
 * or empty text, an explanation, and exactly one right option — recomputed
 * here from the raw JSON files rather than through the engine's own indexes
 * wherever the data allows. Then plays rounds through the engine, checks that
 * a challenge seed deals the same ten again, and prints what the bank holds:
 * subjects and questions per template, the most common texts, three samples
 * per template, and how many players would get a quiz page.
 */
import { loadBios } from '@/data/liquipedia/bios';
import { loadFacts } from '@/data/liquipedia/facts';
import { loadJson } from '@/data/liquipedia/files';
import { loadMajors } from '@/data/liquipedia/majors';
import { loadOrgs } from '@/data/liquipedia/orgs';
import { loadRoster, type LiquipediaRow } from '@/data/liquipedia/roster';
import { decodeChallenge, encodeChallenge } from '@/lib/challenge';
import {
  answer,
  buildBank,
  createGame,
  dealRound,
  isRight,
  KIND_LABEL,
  LEVEL_IDS,
  next,
  QUESTIONS,
  record,
  score,
  scoreText,
  shareLines,
  TEMPLATES,
  THEME_IDS,
  today,
  type Kind,
  type Level,
  type Question,
  type Round,
  type Theme,
} from '@/games/trivia/engine';
import { playerForSlug, quizMeta, quizPlayers, quizSlug } from '@/games/trivia/slug';

const TARGET = 5_000;

let failures = 0;
function fail(message: string): void {
  failures++;
  if (failures <= 30) console.error(`  ✗ ${message}`);
}
function assert(condition: unknown, message: string): void {
  if (!condition) fail(message);
}

const on = today();
const [roster, majors, facts, orgs, bios] = await Promise.all([loadRoster(), loadMajors(), loadFacts(), loadOrgs(), loadBios()]);

// ------------------------------------------------------------ raw data --
// The independent side of the check: the files as written, not the loaders' indexes.

const rawRoster = new Map(((await loadJson('roster')) as LiquipediaRow[]).map((row) => [row.pagename, row]));
let allNationalities = new Map<string, string[]>();
try {
  const rows = (await loadJson('players')) as LiquipediaRow[];
  allNationalities = new Map(rows.map((row) => [row.pagename, row.nationalities ?? []]));
} catch {
  console.log('  (players.json missing: second nationalities not checked)');
}
const rawCareer = (await loadJson('career_path')) as {
  tournaments: { name: string }[];
  players: { id: string; results: [number, number][] }[];
};
/** event -> placement -> ids. */
const rawField = new Map<string, Map<number, string[]>>();
for (const player of rawCareer.players) {
  for (const [index, placement] of player.results) {
    const name = rawCareer.tournaments[index].name;
    let places = rawField.get(name);
    if (!places) rawField.set(name, (places = new Map()));
    places.set(placement, [...(places.get(placement) ?? []), player.id]);
  }
}
const rawPlacements = (player: string, event: string) =>
  [...(rawField.get(event) ?? [])].filter(([, ids]) => ids.includes(player)).map(([placement]) => placement);
const rawFacts = (await loadJson('facts')) as {
  events: { name: string; kind: string; lan: boolean; date: string }[];
  players: { id: string; played: number[]; won: number[] }[];
  million?: { id: string; date: string }[];
};
const rawFactsOf = new Map(rawFacts.players.map((player) => [player.id, player]));
const isFinal = (index: number) => {
  const event = rawFacts.events[index];
  return event.kind === 'fncs' && !event.lan && event.date <= on;
};
const rawWinners = new Map<number, string[]>();
for (const player of rawFacts.players) for (const index of player.won) rawWinners.set(index, [...(rawWinners.get(index) ?? []), player.id]);

const teamKey = (ids: readonly string[]) => [...ids].sort().join('+');
const earnings = (id: string) => rawRoster.get(id)?.earnings ?? 0;
const argmax = <T>(items: readonly T[], value: (item: T) => number): T[] => {
  const best = Math.max(...items.map(value));
  return items.filter((item) => value(item) === best);
};

/**
 * The ids of the options that are right, worked out here. Exactly one, and it
 * must be the one the question marks.
 */
function rightOptions(q: Question): string[] {
  const ids = q.options.map((option) => option.id);
  const player = q.ask.player!;
  switch (q.kind) {
    case 'country':
      return ids.filter((id) => rawRoster.get(player)?.nationalities?.[0] === id);
    case 'region':
      return ids.filter((id) => rawRoster.get(player)?.region === id);
    case 'not-from':
      return ids.filter((id) => rawRoster.get(id)?.nationalities?.[0] !== q.ask.country);
    case 'real-name':
      return ids.filter((id) => bios.realName(player) === id);
    case 'org-ever':
      return ids.filter((id) => bios.orgsOf(player).includes(id) || (orgs.get(id)?.ever.includes(player) ?? false));
    case 'org-year': {
      const year = q.ask.year!;
      return ids.filter((id) =>
        bios.stintsOf(player).some((stint) => {
          if (stint.org !== id) return false;
          const to = stint.to ?? (orgs.get(id)?.current.includes(player) ? on : '9999-12-31');
          return (stint.from ?? '0000') <= `${year}-12-31` && to >= `${year}-01-01`;
        }),
      );
    }
    case 'org-now':
      return ids.filter((id) => orgs.get(id)?.current.includes(player));
    case 'org-member':
      return ids.filter(
        (id) => (orgs.get(q.ask.org!)?.ever.includes(id) ?? false) || bios.stintsOf(id).some((stint) => stint.org === q.ask.org),
      );
    case 'org-earnings':
      return argmax(ids, (id) => orgs.get(id)?.earnings ?? 0);
    case 'event-winner':
    case 'lan-champion': {
      const winners = rawField.get(q.ask.event!)?.get(1) ?? [];
      return ids.filter((id) => id === teamKey(winners));
    }
    case 'event-finish':
      return ids.filter((id) => rawPlacements(player, q.ask.event!).includes(Number(id)));
    case 'event-teammate': {
      const [placement] = rawPlacements(player, q.ask.event!);
      const team = rawField.get(q.ask.event!)?.get(placement) ?? [];
      return ids.filter((id) => id !== player && team.includes(id));
    }
    case 'fncs-titles':
      return ids.filter((id) => Number(id) === (rawRoster.get(player)?.fncs_wins ?? 0));
    case 'fncs-first': {
      const years = (rawFactsOf.get(player)?.won ?? []).filter(isFinal).map((index) => Number(rawFacts.events[index].date.slice(0, 4)));
      return ids.filter((id) => Number(id) === Math.min(...years));
    }
    case 'title-partner': {
      const counts = new Map<string, number>();
      for (const index of (rawFactsOf.get(player)?.won ?? []).filter(isFinal)) {
        for (const other of rawWinners.get(index) ?? []) if (other !== player) counts.set(other, (counts.get(other) ?? 0) + 1);
      }
      return argmax(ids, (id) => counts.get(id) ?? 0);
    }
    case 'richest':
      return argmax(ids, earnings);
    case 'age': {
      const born = (id: string) => Date.parse(rawRoster.get(id)?.birthdate ?? '');
      return q.ask.variant === 'youngest' ? argmax(ids, born) : argmax(ids, (id) => -born(id));
    }
    case 'earnings-band': {
      const e = earnings(player);
      const band = e < 10_000 ? 'under-10k' : e < 100_000 ? '10k-100k' : e < 1_000_000 ? '100k-1m' : 'over-1m';
      return ids.filter((id) => id === band);
    }
    case 'best-year': {
      const row = rawRoster.get(player)!;
      return argmax(ids, (id) => Number(row[`earnings_${Number(id)}`] ?? 0));
    }
    case 'most-finals':
      return argmax(ids, (id) => (rawFactsOf.get(id)?.played ?? []).filter(isFinal).length);
    case 'first-million': {
      const dates = new Map((rawFacts.million ?? []).map((entry) => [entry.id, Date.parse(entry.date)]));
      return argmax(ids, (id) => -(dates.get(id) ?? Infinity));
    }
    case 'lan-winner-among': {
      const won = (id: string) =>
        (rawFactsOf.get(id)?.won ?? []).some((index) => {
          const event = rawFacts.events[index];
          return q.ask.variant === 'globals' ? event.kind === 'global' : /^Fortnite World Cup/.test(event.name);
        });
      return ids.filter(won);
    }
  }
}

/**
 * An option that names a second nationality: right by the flag the site
 * shows, but someone could argue it. The browser has only the first
 * nationality (roster.json keeps one), so these are counted, not failed.
 */
function secondNationality(q: Question): boolean {
  if (q.kind === 'country') {
    const all = allNationalities.get(q.ask.player!) ?? [];
    return q.options.some((option, index) => index !== q.answer && all.includes(option.id));
  }
  if (q.kind === 'not-from') return (allNationalities.get(q.options[q.answer].id) ?? []).includes(q.ask.country!);
  return false;
}

function checkQuestion(q: Question, where: string): void {
  const texts = [q.text, q.explanation, ...q.options.map((option) => option.label)];
  assert(q.options.length === 4, `${where}: ${q.options.length} options — ${q.text}`);
  assert(new Set(q.options.map((o) => o.id)).size === 4, `${where}: duplicate option ids — ${q.text}`);
  assert(new Set(q.options.map((o) => o.label.toLowerCase())).size === 4, `${where}: duplicate option labels — ${q.text}`);
  assert(q.answer >= 0 && q.answer < 4, `${where}: no answer — ${q.text}`);
  assert(q.explanation.trim().length > 10, `${where}: no explanation — ${q.text}`);
  for (const text of texts) {
    assert(text.trim().length > 0, `${where}: empty text in ${q.kind}`);
    assert(!/undefined|NaN|null|\[object|Infinity/.test(text), `${where}: bad text "${text}" in ${q.kind}`);
  }
  if (q.kind === 'country' || q.kind === 'region' || q.kind === 'not-from') {
    // A namesake's country tag would answer these on sight.
    assert(![q.text, ...q.options.map((o) => o.label)].some((text) => /\(/.test(text)), `${where}: a country tag in a country question — ${q.text}`);
  }
  const right = rightOptions(q);
  assert(
    right.length === 1 && right[0] === q.options[q.answer].id,
    `${where}: ${q.kind} — ${right.length} right (${right.join(', ')}), marked ${q.options[q.answer].id} — ${q.text} [${q.options.map((o) => o.label).join(' | ')}]`,
  );
}

// ----------------------------------------------------------------- bank --

let started = performance.now();
// As the browser builds it: every nationality roster.json carries (all of them since 20 Dec 2026).
const browserNationalities = new Map<string, string[]>();
for (const row of rawRoster.values()) if ((row.nationalities?.length ?? 0) > 1) browserNationalities.set(row.pagename, row.nationalities!);
const bank = buildBank({ roster, majors, facts, orgs, bios, on, nationalities: browserNationalities });
const bankMs = performance.now() - started;
console.log(`Trivia — data ${on}, bank built in ${Math.round(bankMs)} ms${bank.dropped.length ? `, dropped: ${bank.dropped.join(', ')}` : ''}`);
assert(bank.dropped.length === 0, `templates dropped: ${bank.dropped.join(', ')}`);
assert(TEMPLATES.length >= 18, `only ${TEMPLATES.length} templates`);

// A second bank with every nationality, as a browser with players.json would build it.
const fullBank = buildBank({ roster, majors, facts, orgs, bios, on, nationalities: allNationalities });

// ----------------------------------------------------------------- deal --

const all: Question[] = [];
const perKind = new Map<Kind, number>();
const texts = new Map<string, number>();
const samples = new Map<Kind, Question[]>();
const dealt: { theme: Theme; level: Level; ok: number; failed: number; ms: number }[] = [];
let debatable = 0;

function take(round: Round, where: string): void {
  assert(round.questions.length === QUESTIONS, `${where}: ${round.questions.length} questions`);
  assert(new Set(round.questions.map((q) => q.key)).size === round.questions.length, `${where}: a question twice`);
  const groups = round.questions.flatMap((q) => [q.group, ...(q.also ?? [])]);
  assert(new Set(groups).size === groups.length, `${where}: two questions on one thing`);
  for (const q of round.questions) {
    checkQuestion(q, where);
    if (secondNationality(q)) debatable++;
    all.push(q);
    perKind.set(q.kind, (perKind.get(q.kind) ?? 0) + 1);
    texts.set(q.text, (texts.get(q.text) ?? 0) + 1);
    // One per fame band where there is one, so the samples show every level.
    const list = samples.get(q.kind) ?? [];
    if (list.length < 3 && !list.some((other) => other.fame === q.fame)) samples.set(q.kind, [...list, q]);
  }
}

const topics = THEME_IDS.filter((theme) => theme !== 'player');
const perCombo = Math.ceil((TARGET * 0.9) / QUESTIONS / (topics.length * LEVEL_IDS.length));
for (const theme of topics) {
  for (const level of LEVEL_IDS) {
    const entry = { theme, level, ok: 0, failed: 0, ms: 0 };
    for (let i = 0; i < perCombo; i++) {
      started = performance.now();
      const round = dealRound(bank, { theme, level, player: null }, `check-${theme}-${level}-${i}`);
      entry.ms += performance.now() - started;
      if (!round) {
        entry.failed++;
        continue;
      }
      entry.ok++;
      const where = `${theme}/${level}#${i}`;
      take(round, where);
      // Levels promise fame bands.
      const allowed: Record<Level, string[]> = { easy: ['easy'], medium: ['easy', 'medium'], hard: ['medium', 'hard'] };
      for (const q of round.questions) assert(allowed[level].includes(q.fame), `${where}: ${q.fame} question on ${level} — ${q.text}`);
      if (theme !== 'everything') for (const q of round.questions) assert(q.topics.includes(theme as never), `${where}: off-theme ${q.kind}`);
    }
    dealt.push(entry);
    assert(entry.failed === 0, `${theme}/${level}: ${entry.failed} of ${perCombo} rounds could not be dealt`);
  }
}

// One player: a spread of players from every band, until 5,000.
const players = [
  ...roster.players.filter((p) => p.tier === 'easy'),
  ...roster.players.filter((p) => p.tier === 'medium').filter((_, i) => i % 7 === 0),
  ...roster.players.filter((p) => p.tier === 'hard' && bank.byPlayer.has(p.id)).filter((_, i) => i % 40 === 0),
];
let playerRounds = 0;
let filledRounds = 0;
for (const [i, player] of players.entries()) {
  if (all.length >= TARGET) break;
  const level = LEVEL_IDS[i % 3];
  const round = dealRound(bank, { theme: 'player', level, player: player.id }, `check-player-${i}`);
  if (!round) {
    fail(`One player: no round for ${player.id}`);
    continue;
  }
  playerRounds++;
  if (round.filled > 0) filledRounds++;
  const about = round.questions.filter((q) => q.about.includes(player.id)).length;
  assert(about === QUESTIONS - round.filled, `One player ${player.id}: ${about} about them, ${round.filled} filled`);
  take(round, `player:${player.id}`);
}
assert(all.length >= TARGET, `only ${all.length} questions dealt`);

// --------------------------------------------------- the same seed again --

for (const theme of THEME_IDS) {
  const setup = { theme, level: 'medium' as Level, player: theme === 'player' ? 'Peterbot' : null };
  const challenge = decodeChallenge(encodeChallenge({ s: 'replay-seed', o: { level: setup.level, theme, ...(setup.player ? { player: setup.player } : {}) }, b: '7/10' }));
  const a = dealRound(bank, setup, 'replay-seed');
  const b = dealRound(buildBank({ roster, majors, facts, orgs, bios, on }), { theme: challenge!.o!.theme as Theme, level: challenge!.o!.level as Level, player: (challenge!.o!.player as string) ?? null }, challenge!.s);
  assert(a && b && JSON.stringify(a.questions) === JSON.stringify(b.questions), `${theme}: the same seed dealt different questions`);
  const c = dealRound(bank, setup, 'another-seed');
  assert(a && c && a.questions.map((q) => q.key).join() !== c.questions.map((q) => q.key).join(), `${theme}: two seeds dealt the same round`);
}

// With every nationality known, no country option is debatable.
let fullDebatable = 0;
for (let i = 0; i < 300; i++) {
  const round = dealRound(fullBank, { theme: 'countries', level: LEVEL_IDS[i % 3], player: null }, `full-${i}`);
  for (const q of round?.questions ?? []) if (secondNationality(q)) fullDebatable++;
}
assert(fullDebatable === 0, `${fullDebatable} country questions with a second nationality, with every nationality known`);

// ----------------------------------------------------------------- play --

{
  const round = dealRound(bank, { theme: 'everything', level: 'easy', player: null }, 'play')!;
  let state = createGame(round);
  for (let i = 0; i < QUESTIONS; i++) {
    const q = round.questions[i];
    state = next(state); // nothing happens before an answer
    assert(state.index === i, 'next before an answer moved on');
    state = answer(state, i % 2 === 0 ? q.answer : (q.answer + 1) % 4);
    state = answer(state, q.answer); // a second tap changes nothing
    assert(isRight(state, i) === (i % 2 === 0), 'a second tap changed the answer');
    state = next(state);
  }
  assert(state.status === 'done', 'ten answers did not end the round');
  assert(score(state) === 5 && scoreText(state) === '5/10', `score ${scoreText(state)}`);
  const [headline, squares] = shareLines(bank, state);
  assert(headline === 'Everything · 🟢 Easy — 5/10', `share headline "${headline}"`);
  assert(squares === '🟩🟥🟩🟥🟩🟥🟩🟥🟩🟥', `share squares ${squares}`);
  const rec = record(bank, state);
  assert(rec.outcome === 'cleared' && rec.r.score === 5 && rec.r.questions.length === 10 && rec.r.theme.id === 'everything', 'record');
}

// ---------------------------------------------------------------- slugs --

assert(quizSlug('Peterbot') === 'peterbot', `quizSlug(Peterbot) = ${quizSlug('Peterbot')}`);
assert(quizSlug('Aqua_(Japanese_player)') === 'aqua-japanese-player', `quizSlug(Aqua…) = ${quizSlug('Aqua_(Japanese_player)')}`);
assert(playerForSlug(roster.players, 'peterbot')?.id === 'Peterbot', 'playerForSlug(peterbot)');
assert(playerForSlug(roster.players, 'no-such-player') === null, 'playerForSlug(nobody)');
started = performance.now();
const quiz = quizPlayers(bank);
const quizMs = performance.now() - started;
const quizSet = new Set(quiz);
for (const id of quiz) {
  const player = roster.players.find((p) => p.id === id)!;
  assert(player.tier !== 'hard', `${id} gets a quiz page from the hard band`);
  const round = dealRound(bank, { theme: 'player', level: 'medium', player: id }, 'quiz-page');
  assert(round && round.filled === 0, `${id} has a quiz page but a filled round`);
  const meta = quizMeta(player);
  assert(meta.title.includes(player.name) && !/undefined|NaN|null/.test(meta.title + meta.description), `quizMeta(${id})`);
}
assert(quizSet.has('Peterbot') && quizSet.has('Bugha'), 'Peterbot and Bugha have no quiz page');

// --------------------------------------------------------------- report --

console.log(`\n${all.length} questions dealt (${dealt.reduce((n, d) => n + d.ok, 0)} theme rounds, ${playerRounds} One player rounds, ${filledRounds} of them filled up).`);
console.log('\nRounds per theme and level (ok, avg ms to deal):');
for (const entry of dealt) {
  console.log(`  ${entry.theme.padEnd(11)} ${entry.level.padEnd(7)} ${entry.ok}/${entry.ok + entry.failed}  ${(entry.ms / Math.max(1, entry.ok + entry.failed)).toFixed(1)} ms`);
}
console.log('\nPer template: subjects in the bank (easy/medium/hard) · questions dealt');
for (const template of TEMPLATES) {
  const subjects = bank.byKind.get(template.kind) ?? [];
  const band = (tier: string) => subjects.filter((s) => s.fame === tier).length;
  console.log(
    `  ${template.kind.padEnd(17)} ${String(subjects.length).padStart(6)} (${band('easy')}/${band('medium')}/${band('hard')})  ·  ${perKind.get(template.kind) ?? 0}`,
  );
  assert((perKind.get(template.kind) ?? 0) > 0, `${template.kind} never dealt`);
}
console.log(`  total subjects: ${[...bank.byKind.values()].reduce((n, list) => n + list.length, 0)}`);
console.log('\nThe 10 most common question texts:');
for (const [text, n] of [...texts].sort((a, b) => b[1] - a[1]).slice(0, 10)) console.log(`  ${String(n).padStart(4)}× ${text}`);
console.log('\nThree samples per template:');
for (const template of TEMPLATES) {
  console.log(`  [${template.kind}] ${KIND_LABEL[template.kind]}`);
  for (const q of samples.get(template.kind) ?? []) {
    console.log(`    ${q.fame.padEnd(6)} ${q.text}`);
    console.log(`           ${q.options.map((o, i) => (i === q.answer ? `✓ ${o.label}` : o.label)).join(' | ')}`);
    console.log(`           ${q.explanation}`);
  }
}
for (const [player, level] of [['Peterbot', 'medium'], [players.find((p) => p.tier === 'hard' && bank.byPlayer.has(p.id) && (bank.byPlayer.get(p.id)?.length ?? 0) < 6)?.id ?? 'Bugha', 'easy']] as const) {
  const round = dealRound(bank, { theme: 'player', level: level as Level, player }, 'example');
  console.log(`\nOne player example: ${player} (${round?.filled ?? '?'} filled up)`);
  for (const q of round?.questions ?? []) console.log(`  ${q.about.includes(player) ? ' ' : '+'} [${q.kind}] ${q.text} — ${q.options[q.answer].label}`);
}
console.log(`\nCountry questions with an option that is a second nationality: ${debatable} of ${all.filter((q) => q.kind === 'country' || q.kind === 'not-from').length}`);
assert(allNationalities.size === 0 || debatable === 0, `${debatable} country questions offer a second nationality as a wrong answer`);
console.log(`Quiz pages: ${quiz.length} players (easy/medium, 10+ questions) — ${quiz.filter((id) => roster.players.find((p) => p.id === id)!.tier === 'easy').length} easy, counted in ${Math.round(quizMs)} ms`);

if (failures > 0) {
  console.error(`\n✗ ${failures} failure${failures === 1 ? '' : 's'}`);
  process.exit(1);
}
console.log('\n✓ Trivia checks passed');
