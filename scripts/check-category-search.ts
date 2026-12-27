/**
 * Checks the category pickers' order and search (`lib/category-search.ts`,
 * `games/tenaball/board-quality.ts`, `games/list/quality.ts`).
 *
 * Run with: npx tsx scripts/check-category-search.ts
 *
 * First the matcher on its own, on made-up items; then both games' real
 * categories, built from the data the way the pickers build them: the order
 * an unsearched picker shows, what the searches people type find first, and
 * how long a search takes.
 */
import { readFile } from 'node:fs/promises';
import { loadRoster } from '@/data/liquipedia/roster';
import { loadFacts } from '@/data/liquipedia/facts';
import { loadOrgs } from '@/data/liquipedia/orgs';
import { loadPools } from '@/data/liquipedia/pools';
import { loadRankings, type Board } from '@/data/liquipedia/rankings';
import { loadMajors } from '@/data/liquipedia/majors';
import { loadTeammates } from '@/data/liquipedia/teammates';
import { loadSocials } from '@/data/socials';
import { fieldBoards } from '@/games/tenaball/pool-boards';
import { derivedBoards } from '@/games/tenaball/derived-boards';
import { globalsBoards } from '@/games/tenaball/globals-boards';
import { socialBoards } from '@/games/tenaball/social-boards';
import { recordBoards } from '@/games/tenaball/record-boards';
import { winnerBoards } from '@/games/tenaball/winner-boards';
import { boardQualities, pickerLabel } from '@/games/tenaball/board-quality';
import { browseFields, facetsOf, TOPICS } from '@/games/tenaball/board-facets';
import { homeRegions, passes, NO_FILTERS, REGIONS, SERIES, type Filters } from '@/games/shared/category-facets';
import { isPlaced, LIST_TOPICS, listBrowseFields, listFacets, listLabel, POPULAR_LISTS } from '@/games/list/list-facets';
import { buildCriteria, type Criterion } from '@/games/list/criteria';
import { groupOf, listQualities } from '@/games/list/quality';
import { agePenalty, categorySearch, groupByQuality, normalise, regionPenalty, yearOf } from '@/lib/category-search';

const problems: string[] = [];
const notes: string[] = [];
function check(condition: boolean, message: string): void {
  if (!condition) problems.push(message);
}

// ------------------------------------------------------------ the matcher
{
  check(normalise('Pokémon’s  $100K+ (EU)') === 'pokemons 100k eu', `normalise: got "${normalise('Pokémon’s  $100K+ (EU)')}"`);
  check(normalise('Ødegaard & Łukasz') === 'odegaard and lukasz', 'normalise: ø and ł are not folded');

  const items = [
    { title: 'Top 10 at Fortnite World Cup Finals - Solo', group: 'Tournaments', q: 90 },
    { title: 'Top 10 career earnings — Europe', group: 'By region', q: 80 },
    { title: 'Top 10 by EU FNCS wins', group: 'FNCS winners', q: 85 },
    { title: 'Top 10 earners in 2024 — North America', group: 'By region', q: 60 },
    { title: 'Top 10 most frequent teammates of benjyfishy', group: 'Teammates', q: 70 },
    { title: 'Top 10 at FNCS 2025 Global Championship', group: 'Tournaments', q: 88 },
    { title: 'Top 10 career earnings — South America', group: 'By region', q: 50 },
    { title: 'Top 10 career earnings — Pokémon', group: 'By region', q: 10 },
    { title: 'Top 10 at FNCS 2026 - Solos BR: Europe', group: 'FNCS finals', q: 40 },
  ];
  const index = categorySearch(items, (item) => item, (item) => item.q);
  const first = (query: string) => index.search(query)[0]?.title ?? '(nothing)';
  const titles = (query: string) => index.search(query).map((item) => item.title);

  check(index.search('').length === items.length, 'search: a blank query is not every item');
  check(index.search('')[0].q === 90 && index.search('').at(-1)!.q === 10, 'search: a blank query is not best first');
  check(first('wc') === items[0].title, `search: "wc" opens on ${first('wc')}`);
  check(first('world cup') === items[0].title, `search: "world cup" opens on ${first('world cup')}`);
  check(first('WORLD   CUP!') === items[0].title, 'search: case and punctuation count');
  check(first('globals') === items[5].title, `search: "globals" opens on ${first('globals')}`);
  check(titles('europe').includes(items[2].title), 'search: "europe" misses "EU FNCS wins"');
  check(titles('eu').includes(items[1].title), 'search: "eu" misses "— Europe"');
  check(!titles('europe').includes(items[8].title) || titles('europe').indexOf(items[8].title) > 0, 'search: the BR board leads "europe"');
  check(!titles('brazil').includes(items[8].title), 'search: "BR" (battle royale) is read as Brazil');
  check(first('north america 2024') === items[3].title, 'search: "north america 2024" misses NA');
  check(first('na money') === items[3].title, 'search: "na money" misses NA earnings');
  check(!titles('na').includes(items[6].title), 'search: "na" finds South America');
  check(first('fishy') === items[4].title, 'search: "fishy" misses benjyfishy');
  check(first('earnigns europe') === items[1].title, `search: the typo "earnigns" opens on ${first('earnigns europe')}`);
  check(first('pokemon') === items[7].title, 'search: accents count');
  check(titles('teammates europe').length === 0, 'search: two words are not both required');
  check(titles('top').length === items.length, 'search: a query of filler alone finds nothing');
  check(titles('the career earnings of').length === 3, 'search: filler is not ignored');
  // Same match, better item first: three boards say "career earnings" whole.
  const career = titles('career earnings');
  check(career[0] === items[1].title && career.at(-1) === items[7].title, `search: equal matches not by quality: ${career.join(' | ')}`);
  // A whole word beats the start of one, whatever the quality.
  check(first('2024') === items[3].title, 'search: a whole year is not first');

  check(regionPenalty('Top 10 career earnings') === 0, 'region: the world is penalised');
  check(regionPenalty('Top 10 by EU FNCS wins') < regionPenalty('— Brazil'), 'region: EU is below Brazil');
  check(regionPenalty('— Brazil') < regionPenalty('— Oceania'), 'region: Brazil is below Oceania');
  check(regionPenalty('— NA Central') > regionPenalty('— Europe') && regionPenalty('— NA Central') < regionPenalty('— Brazil'), 'region: NA Central out of place');
  check(regionPenalty('FNCS 2026 - Solos BR: Europe') === regionPenalty('Europe'), 'region: Solos BR is read as Brazil');
  check(yearOf('Average Div Cup finish in C7S2')?.year === 2026 && yearOf('in C7S2')?.season === true, 'year: C7S2 is not a 2026 season');
  check(yearOf('Div Cup wins in Chapter 6')?.year === 2025, 'year: Chapter 6 is not 2025');
  check(yearOf('Top 10 career earnings') === null, 'year: all time has a year');
  check(agePenalty(yearOf('in 2026'), 2026) < agePenalty(yearOf('in 2023'), 2026), 'age: 2026 is not newer than 2023');
  check(agePenalty(yearOf('in 2026'), 2026) < agePenalty(yearOf('in C7S2'), 2026), 'age: a season is not below its year');
  check(agePenalty(null, 2026) < agePenalty(yearOf('in 2026'), 2026), 'age: all time is not above one year');
}

// ------------------------------------------------------------- the data
const roster = await loadRoster();
const [facts, orgs, rankings, pools, majors, socials, teammates] = await Promise.all([
  loadFacts(),
  loadOrgs(),
  loadRankings(),
  loadPools(),
  loadMajors(),
  loadSocials(),
  loadTeammates(),
]);
const tiers = new Map(roster.players.map((player) => [player.id, player.tier]));
const tierOf = (key: string) => tiers.get(key);

/** Median of `runs` searches of each query, in ms. */
function timing<T>(index: { search(query: string): T[] }, queries: string[]): number {
  const times: number[] = [];
  for (let run = 0; run < 5; run++) {
    for (const query of queries) {
      // Every keystroke of it, as the box sees them.
      for (let end = 1; end <= query.length; end++) {
        const start = performance.now();
        index.search(query.slice(0, end));
        times.push(performance.now() - start);
      }
    }
  }
  times.sort((a, b) => a - b);
  return times[Math.floor(times.length / 2)];
}

// ---------------------------------------------------------------- Tenite
{
  // The all-time set exactly as `TenaballGame` builds it.
  const boards: Board[] = [
    ...fieldBoards(pools, roster, facts, orgs),
    ...rankings.boards,
    ...globalsBoards(majors, roster),
    ...derivedBoards(roster.players),
    ...winnerBoards(facts, roster),
    ...recordBoards(facts, roster),
    ...socialBoards(roster, socials),
  ];
  const quality = boardQualities(boards, tierOf);
  const scoreOf = (board: Board) => quality.get(board.id) ?? 0;
  check([...quality.values()].every((score) => Number.isFinite(score) && score >= 0), 'tenite: a board without a finite score');

  const groups = groupByQuality(boards, (board) => board.group, scoreOf);
  const names = groups.map(([name]) => name);
  const at = (name: string) => names.indexOf(name);
  check(groups.flatMap(([, list]) => list).length === boards.length, 'tenite: the grouped picker lost boards');
  check(names[0] === 'Players', `tenite: the picker opens on ${names[0]}`);
  check(groups[0][1][0].id === 'career-earnings', `tenite: Players opens on ${groups[0][1][0].title}`);
  for (const late of ['Performance Evaluations', 'Div Cups — C7S1', 'Div Cups — C6S1', 'Div Cup winners']) {
    for (const early of ['Players', 'Tournaments', 'Global Championships', 'Teammates', 'Organisations', 'Countries', 'By region']) {
      check(at(late) > at(early), `tenite: ${late} is above ${early}`);
    }
  }
  const tournaments = groups.find(([name]) => name === 'Tournaments')![1];
  check(/World Cup Finals - Solo/.test(tournaments[0].id), `tenite: Tournaments opens on ${tournaments[0].title}`);
  const byRegion = groups.find(([name]) => name === 'By region')![1];
  check(byRegion.indexOf(byRegion.find((b) => b.id === 'region-earnings:Europe')!) < byRegion.indexOf(byRegion.find((b) => b.id === 'region-year-earnings:Asia:2018')!), 'tenite: Asia 2018 above Europe all time');
  const seasons = names.filter((name) => /^\d{4} season$/.test(name));
  check(seasons.indexOf('2026 season') < seasons.indexOf('2021 season'), 'tenite: 2021 season above 2026');
  const score = (id: string) => quality.get(id) ?? -1;
  // Mero's ten teammates are nine household names, Andilex's mostly mid-tier.
  check(score('teammates:Mero') > score('teammates:Andilex'), "tenite: Andilex's teammates above Mero's");
  check(score('country-earnings:United States') > score('country-earnings:Bahrain'), 'tenite: Bahrain above the US');
  check(score('fncs-avg:all:world') > score('fncs-avg:2020:world'), 'tenite: one season above all time');
  check(score('divcup:wins:all:world') > score('divcup:average:C6S1:Oceania'), 'tenite: a single Div Cup season above all time');
  const worst = [...boards].sort((a, b) => scoreOf(a) - scoreOf(b)).slice(0, 25);
  check(worst.every((board) => /^(divcup|fpe)/.test(board.id)), `tenite: the bottom 25 is not all Div Cups and Evaluations: ${worst.filter((board) => !/^(divcup|fpe)/.test(board.id)).map((board) => board.title).join(', ')}`);

  // The browser's filters: what each board is about, read off its name.
  const homes = homeRegions(roster);
  const facets = new Map(boards.map((board) => [board.id, facetsOf(board, homes)]));
  const about = (id: string) => {
    const it = facets.get(id);
    return it ? [it.region, it.year ?? 'all time', it.series.join('+') || '—', it.topic].join(' | ') : `no board ${id}`;
  };
  const placed: Record<string, string> = {
    'career-earnings': 'Worldwide | all time | — | Earnings',
    'earnings-no-wc': 'Worldwide | all time | World Cup+LANs | Earnings',
    'country-earnings:Poland': 'Europe | all time | — | Earnings',
    'country-year-earnings-player:South Korea:2019': 'Asia | 2019 | — | Earnings',
    'tournament:C2S4: FNCS - Grand Finals: NA West': 'North America | 2020 | FNCS | Tournament results',
    'tournament:FNCS 2026 Reload: NAC - Grand Finals': 'North America | 2026 | FNCS | Tournament results',
    'tournament:FNCS 2025 - Major 1: Middle East - Grand Finals': 'Middle East | 2025 | FNCS | Tournament results',
    'tournament:FNCS 2026 - Solos BR: North America Central - Grand Finals': 'North America | 2026 | FNCS | Tournament results',
    'tournament:Fortnite World Cup Finals - Solo': 'Worldwide | 2019 | World Cup+LANs | Tournament results',
    'tournament:DreamHack Open - October 2021: NA East': 'North America | 2021 | DreamHack | Tournament results',
    'tournament:DreamHack Winter 2019': 'Worldwide | 2019 | DreamHack+LANs | Tournament results',
    'tournament:Gamers8 2022': 'Worldwide | 2022 | LANs | Tournament results',
    'divcup:average-trios:C6S3:Brazil': 'South America | 2025 | Div Cups | Season rankings',
    'divcup-first:Asia': 'Asia | all time | Div Cups | Records',
    'fncs-youngest:Europe': 'Europe | all time | FNCS | Age',
    'fncs-most:NA Central': 'North America | all time | FNCS | Wins and titles',
    'season:2026:world': 'Worldwide | 2026 | — | Season rankings',
    'teammates:Bugha': 'Worldwide | all time | — | Teammates',
    'paydays:Bugha': 'Worldwide | all time | — | Paydays',
    'born:2006': 'Worldwide | all time | — | Age',
    'org-year-earnings:2024': 'Worldwide | 2024 | — | Organisations',
    'region-country-earnings:Asia': 'Asia | all time | — | Countries',
  };
  for (const [id, want] of Object.entries(placed)) check(about(id) === want, `tenite: ${id} is filed under ${about(id)}, not ${want}`);
  const all = [...facets.values()];
  const having = (change: Partial<Filters>) => all.filter((it) => passes(it, { ...NO_FILTERS, ...change })).length;
  for (const region of REGIONS) check(having({ region }) >= 40, `tenite: only ${having({ region })} boards for ${region}`);
  for (const series of SERIES) check(having({ series }) >= 3, `tenite: only ${having({ series })} boards for ${series}`);
  for (const topic of TOPICS) check(having({ topic }) >= 5 || (topic === 'Followers' && !boards.some((board) => board.id.startsWith('social:'))), `tenite: only ${having({ topic })} boards for ${topic}`);
  check(all.every(({ year }) => year === null || (year >= 2017 && year <= 2030)), 'tenite: a board about an impossible year');
  const undated = boards.filter((board) => board.id.startsWith('tournament:') && facets.get(board.id)!.year === null);
  check(undated.length === 0, `tenite: tournaments with no year: ${undated.map((board) => board.id).join(', ')}`);
  // Against the days the events were really played, where the full export is here (it is not in git).
  const dates = await readFile(new URL('../liquipedia_data/clean_data/fortnite/tournaments.json', import.meta.url), 'utf8').then(
    (text) => JSON.parse(text) as { name?: string; startdate?: string; enddate?: string }[],
    () => null,
  );
  if (dates) {
    const played = new Map(dates.map((row) => [row.name, Number((row.enddate ?? row.startdate ?? '').slice(0, 4))]));
    const events = boards.filter((board) => board.id.startsWith('tournament:') && played.get(board.id.slice(11)));
    const wrong = events.filter((board) => played.get(board.id.slice(11)) !== facets.get(board.id)!.year);
    check(wrong.length === 0, `tenite: filed under the wrong year: ${wrong.map((board) => `${board.id.slice(11)} (${played.get(board.id.slice(11))}, not ${facets.get(board.id)!.year})`).join('; ')}`);
    notes.push(`tenite: ${events.length} event boards checked against the date they were played`);
  }
  const tally = (values: readonly string[], of: (value: string) => number) => values.map((value) => `${value} ${of(value)}`).join(', ');
  notes.push(`tenite regions: ${tally(REGIONS, (region) => having({ region: region as Filters['region'] }))}`);
  notes.push(`tenite tournaments: ${tally(SERIES, (series) => having({ series: series as Filters['series'] }))}`);
  notes.push(`tenite types: ${tally(TOPICS, (topic) => having({ topic: topic as Filters['topic'] }))}`);

  const index = categorySearch(boards, (board) => browseFields(board, facets.get(board.id)!), scoreOf);
  const top = (query: string, n = 3) => index.search(query).slice(0, n).map((board) => board.id);
  const expect = (query: string, id: string, n = 3) =>
    check(top(query, n).includes(id), `tenite: "${query}" does not show ${id} in its top ${n}: ${top(query, n).join(', ')}`);
  expect('wc', 'tournament:Fortnite World Cup Finals - Solo', 1);
  expect('world cup', 'tournament:Fortnite World Cup Finals - Solo', 1);
  expect('worldcup duos', 'tournament:Fortnite World Cup Finals - Duos', 1);
  expect('globals', 'globals:best', 3);
  expect('global championship 2025', 'tournament:FNCS 2025  Global Championship', 1);
  expect('money', 'career-earnings', 1);
  expect('prize', 'career-earnings', 1);
  expect('career earn', 'career-earnings', 1);
  expect('earnigns', 'career-earnings', 1);
  expect('money 2019', 'year-earnings:2019', 1);
  expect('earners in 2019', 'year-earnings:2019', 1);
  expect('eu fncs wins', 'fncs-most:Europe', 1);
  expect('europe fncs wins', 'fncs-most:Europe', 1);
  expect('na earnings 2024', 'region-year-earnings:North America:2024', 1);
  expect('north america', 'region-earnings:North America', 1);
  expect('bugha', 'teammates:Bugha', 2);
  expect('bugah', 'teammates:Bugha', 2);
  expect('bugha paydays', 'paydays:Bugha', 1);
  expect('vic0try0na', 'teammates:Vic0try0na', 1);
  expect('fishy', 'teammates:Benjyfishy', 1);
  expect('lan', 'tournament:Fortnite World Cup Finals - Solo', 3);
  expect('lan earnings', 'lan-earnings', 1);
  expect('orgs', 'org-earnings', 1);
  expect('teams', 'org-earnings', 1);
  expect('uk', 'country-earnings:United Kingdom', 1);
  expect('great britain', 'country-earnings:United Kingdom', 1);
  expect('chapter 7 div cup wins', 'divcup:wins:C7:world', 3);
  // The whole-chapter boards first; the C7S1 and C7S2 winners lists match "c7" only by the start of "c7s1", so after.
  const chapter = index.search('chapter 7 div cup wins').map((board) => board.id.startsWith('divcup:wins:C7:'));
  check(chapter[0] && chapter.indexOf(false) > chapter.lastIndexOf(true), 'tenite: "chapter 7 div cup wins" puts a season list above a chapter board');
  expect('evals', 'fpe:earnings:all:world', 3);
  check(index.search('bugha paydays').every((board) => board.id.includes('Bugha')), 'tenite: "bugha paydays" finds more than Bugha’s paydays');
  check(!index.search('brazil').some((board) => /Solos BR: (Europe|Asia)/.test(board.id)), 'tenite: "brazil" finds a Solos BR board of another region');
  check(index.search('qwxz').length === 0, 'tenite: nonsense finds something');

  check(pickerLabel('Top 10 by career earnings') === 'Career earnings', `tenite: label "${pickerLabel('Top 10 by career earnings')}"`);
  check(pickerLabel('Top 10 at FNCS 2024  Global Championship') === 'FNCS 2024 Global Championship', 'tenite: label keeps "at" or the double space');
  check(pickerLabel('First 10 players to $1M in career earnings') === 'First 10 players to $1M in career earnings', 'tenite: a label without "Top 10" changed');
  check(boards.every((board) => pickerLabel(board.title).length > 3), 'tenite: a board label is empty');

  const ms = timing(index, ['world cup', 'eu fncs wins 2025', 'earnigns na', 'bugha paydays', 'div cup c7s2 oceania']);
  check(ms < 25, `tenite: a keystroke's search takes ${ms.toFixed(1)} ms`);
  notes.push(
    `tenite: ${boards.length} boards in ${groups.length} groups; opens ${names.slice(0, 5).join(', ')}…; ends ${names.slice(-3).join(', ')}`,
    `tenite: scores ${Math.min(...quality.values()).toFixed(0)}–${Math.max(...quality.values()).toFixed(0)}; median search ${ms.toFixed(2)} ms a keystroke`,
  );
}

// ------------------------------------------------------------------ List
{
  const criteria: Criterion[] = buildCriteria(roster, facts, pools, orgs, teammates, socials);
  const quality = listQualities(criteria, tierOf);
  const scoreOf = (entry: Criterion) => quality.get(entry.id) ?? 0;
  check([...quality.values()].every((score) => Number.isFinite(score) && score >= 0), 'list: a list without a finite score');
  const groups = groupByQuality(criteria, groupOf, scoreOf);
  const names = groups.map(([name]) => name);
  check(groups.flatMap(([, list]) => list).length === criteria.length, 'list: the grouped picker lost lists');
  check(['FNCS', 'Earnings'].includes(names[0]), `list: the picker opens on ${names[0]}`);
  for (const late of ['Div Cups', 'Performance Evaluations']) {
    for (const early of ['FNCS', 'Earnings', 'Teammates', 'Organisations', 'By country']) {
      check(names.indexOf(late) > names.indexOf(early), `list: ${late} is above ${early}`);
    }
  }
  const score = (id: string) => quality.get(id) ?? -1;
  check(score('fncs:Europe') > score('divcup-won:Europe'), 'list: EU Div Cup winners above EU FNCS winners');
  check(score('won-in-year:2026') > score('won-in-year:2021'), 'list: 2021 above 2026');

  // The browser's filters, as Tenite's.
  const homes = homeRegions(roster);
  const facets = new Map(criteria.map((list) => [list.id, listFacets(list, homes)]));
  const strays = criteria.filter((list) => !isPlaced(list));
  check(strays.length === 0, `list: kinds the filters do not know: ${strays.map((list) => list.id).join(', ')}`);
  const about = (id: string) => {
    const it = facets.get(id);
    return it ? [it.region, [it.year ?? 'all time', it.otherYear].filter(Boolean).join('+'), it.series.join('+') || '—', it.topic].join(' | ') : `no list ${id}`;
  };
  const placed: Record<string, string> = {
    'fncs:Europe': 'Europe | all time | FNCS | Wins and titles',
    'earnings:1000000': 'Worldwide | all time | — | Earnings',
    'year-earnings:2019:200000': 'Worldwide | 2019 | — | Earnings',
    'country-lan:Japan': 'Asia | all time | LANs | Who played',
    'divcup-every:C7S4:NA West': 'North America | 2026 | Div Cups | Who played',
    'divcup-won:Brazil': 'South America | all time | Div Cups | Wins and titles',
    'fncs-every:2019': 'Worldwide | 2019 | World Cup+LANs+FNCS | Who played',
    'side-field:WSOE 3 Featuring Fortnite': 'Worldwide | 2018 | LANs | Who played',
    'side-field:DreamHack Winter 2019': 'Worldwide | 2019 | LANs+DreamHack | Who played',
    'org:FaZe_Clan': 'Worldwide | all time | — | Organisations',
    'solo-fncs-both:2026:Asia': 'Asia | 2026 | FNCS | Who played',
  };
  for (const [id, want] of Object.entries(placed)) check(about(id) === want, `list: ${id} is filed under ${about(id)}, not ${want}`);
  const all = [...facets.values()];
  const having = (change: Partial<Filters>) => all.filter((it) => passes(it, { ...NO_FILTERS, ...change })).length;
  check(all.some((it) => it.year === 2022 && it.otherYear === 2019) && all.every((it) => it.otherYear === undefined || it.otherYear < it.year!), 'list: a list about two years is not filed under both');
  for (const region of REGIONS) check(having({ region }) >= 8, `list: only ${having({ region })} lists for ${region}`);
  for (const series of SERIES) check(having({ series }) >= 3, `list: only ${having({ series })} lists for ${series}`);
  for (const topic of LIST_TOPICS) check(having({ topic }) >= 3 || topic === 'Followers', `list: only ${having({ topic })} lists for ${topic}`);
  const gone = POPULAR_LISTS.filter((id) => !criteria.some((list) => list.id === id));
  check(gone.length === 0, `list: popular lists that do not exist: ${gone.join(', ')}`);
  check(listLabel('Players who have played for NRG') === 'Played for NRG' && listLabel('Players with 3+ FNCS wins') === '3+ FNCS wins', 'list: a label keeps "Players who have"');
  check(new Set(criteria.map((list) => listLabel(list.title))).size === criteria.length, 'list: two lists share a label');
  notes.push(`list regions: ${REGIONS.map((region) => `${region} ${having({ region })}`).join(', ')}`);
  notes.push(`list types: ${LIST_TOPICS.map((topic) => `${topic} ${having({ topic })}`).join(', ')}`);

  const index = categorySearch(criteria, (list) => listBrowseFields(list, facets.get(list.id)!), scoreOf);
  const top = (query: string, n = 3) => index.search(query).slice(0, n).map((entry) => entry.id);
  const expect = (query: string, id: string, n = 3) =>
    check(top(query, n).includes(id), `list: "${query}" does not show ${id} in its top ${n}: ${top(query, n).join(', ')}`);
  expect('fncs eu', 'fncs:Europe', 1);
  expect('fncs winners europe', 'fncs:Europe', 1);
  expect('faze', 'org:FaZe_Clan', 1);
  expect('bugha', 'with:Bugha', 1);
  expect('1m', 'earnings:1000000', 1);
  expect('$1M earnings', 'earnings:1000000', 1);
  expect('1 million', 'earnings:1000000', 1);
  expect('wc', 'both:0:1', 1);
  expect('money 2019', 'year-earnings:2019:100000', 2);
  expect('evals', 'fpe-sessions:60', 3);
  expect('div cup eu', 'divcup-won:Europe', 4);
  const ms = timing(index, ['fncs eu', 'faze clan', 'div cup winners nac']);
  check(ms < 15, `list: a keystroke's search takes ${ms.toFixed(1)} ms`);
  notes.push(`list: ${criteria.length} lists in ${groups.length} groups; opens ${names.slice(0, 4).join(', ')}…; median search ${ms.toFixed(2)} ms a keystroke`);
}

for (const note of notes) console.log(`  ${note}`);
if (problems.length) {
  console.error(`\n${problems.length} problem(s):`);
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  process.exit(1);
}
console.log('\ncategory search: all checks passed');
