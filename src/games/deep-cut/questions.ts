import { addDays, daysBetween } from '@/daily/day';
import { moneyShort } from '@/lib/format';
import { makeRng } from '@/lib/rng';

/**
 * Deep Cut's questions, and which seven each day asks.
 *
 * Seven questions a day, the same for everyone (the user, 24 Dec 2026: "I want
 * to make it as similar to krillion as possible. So daily with 5 rounds or even
 * more"; it was one a day until then). Krillion's daily is seven prompts of 25
 * seconds, so this is too. Every question has a closed set of right answers —
 * between 12 and 120 players — and since `NEW_BANK` at least half of them are
 * players a fan could name (`scripts/check-deep-cut.ts` holds every question to it).
 *
 * The schedule depends on the day and this list only, never on the data: a
 * data update at noon changes who is a right answer at the margin, but never
 * which questions today has, so the server's pick counts for a day's question
 * always belong to one question. Nothing here imports the data, so the home
 * page can use the schedule without downloading a player.
 */

/** Questions in a day's dive. */
export const ROUNDS = 7;

/** Deep Cut #1. Days before it still play, as a preview (a dev server, or a deploy before the launch). */
export const LAUNCH_DAY = '2026-12-21';

/**
 * Where the schedule starts counting, a little before the launch, so the days
 * before it have a question too. Changing it reshuffles every day: never do.
 */
export const SCHEDULE_FROM = '2026-12-01';

/**
 * The first day of the reworked questions (the user, 26 Dec 2026: "there is so
 * much obscure answers from like oce which is impossible to get… Better have
 * more like na/eu. For other regions mostly winners or qualed a lan"). Days
 * before it keep the questions they had. It has to be a day after the deploy:
 * if the deploy is later than this, move it, but never once the day has come.
 */
export const NEW_BANK = '2026-12-28';

/** No question comes back sooner than this many days after it was asked. */
export const REPEAT_GAP = 21;

/** Prize money, prize money by country, results, organisations, and the player themselves (name, birth year). */
export type Family = 'money' | 'country' | 'events' | 'org' | 'person';

/**
 * `since`, on a question added after the launch: the first day it may be
 * asked. The schedule is built day by day from the start, so a question that
 * every day could see would reshuffle the days already played — and today's,
 * mid-day, whose pick counts belong to the question it started with. Give a new
 * question a `since` after the deploy and the days before it stay as they were.
 */
type Base = { id: string; since?: string };

/** Regional FNCS grand finals: in these regions (any without), between these years, at least `min` of them (one without). */
export interface Results {
  in?: readonly string[];
  from?: number;
  to?: number;
  min?: number;
}

/** What a `pro` question asks of a player: everything given has to hold. */
export interface Asks {
  /** The region they play in. */
  regions?: readonly string[];
  country?: { code: string; name: string };
  /** Has played for one of these organisations. */
  org?: { ids: readonly string[]; name: string };
  letter?: string;
  born?: number;
  length?: number;
  /** Prize money, in one year or in a career. */
  money?: { min: number; year?: number };
  won?: Results;
  podium?: Results;
  finals?: Results;
  /** Has played this many major LANs. */
  lans?: number;
  /** Has won a regional FNCS grand final or played a major LAN: keeps a list to names people have heard. */
  proven?: boolean;
}

export type Question = Base &
  (
  | { family: 'money'; kind: 'career'; min: number }
  | { family: 'money'; kind: 'year'; year: number; min: number }
  | { family: 'money'; kind: 'region-money'; region: string; label: string; min: number }
  /** One year's prize money, players of one region. */
  | { family: 'money'; kind: 'region-year'; region: string; label: string; year: number; min: number }
  | { family: 'country'; kind: 'country'; code: string; country: string; min: number }
  /** One year's prize money, players of one country. */
  | { family: 'country'; kind: 'country-year'; code: string; country: string; year: number; min: number }
  /** Ever played for an organisation. Several ids when Liquipedia files one org under two names. */
  | { family: 'org'; kind: 'org'; orgs: readonly string[]; label: string }
  /** The handle's first letter, among players past a career bar. */
  | { family: 'person'; kind: 'letter'; letter: string; min: number }
  /** The handle is exactly this many characters long. */
  | { family: 'person'; kind: 'length'; length: number; min: number }
  /** A digit anywhere in the handle. */
  | { family: 'person'; kind: 'digit'; min: number }
  | { family: 'person'; kind: 'born'; year: number; min: number }
  /** Played one of the two 2019 World Cup finals. */
  | { family: 'events'; kind: 'world-cup'; mode: 'Solo' | 'Duos' }
  /** Played the FNCS Global Championship of one year. */
  | { family: 'events'; kind: 'globals'; year: number }
  /** Played at least `min` Global Championships. */
  | { family: 'events'; kind: 'globals-count'; min: number }
  /** Won a regional FNCS grand final in `year`. */
  | { family: 'events'; kind: 'fncs-year'; year: number }
  /** Won a regional FNCS grand final in `region` (the final's region, not the player's). */
  | { family: 'events'; kind: 'fncs-region'; region: string; label: string }
  /** At least `min` regional FNCS grand finals won. */
  | { family: 'events'; kind: 'fncs-titles'; min: number }
  /** At least `min` top-3 finishes at regional FNCS grand finals. */
  | { family: 'events'; kind: 'fncs-podiums'; min: number }
  /** A top-3 finish at a regional FNCS grand final in `year`. */
  | { family: 'events'; kind: 'podium-year'; year: number }
  /** A top-3 finish at a regional FNCS grand final in `region`. */
  | { family: 'events'; kind: 'podium-region'; region: string; label: string }
  /** Played at least `min` major LANs. */
  | { family: 'events'; kind: 'lans'; min: number }
  /** A mix of the above, worded by hand. `topic` is what stands in for its kind when a day avoids asking the same twice. */
  | { family: Family; kind: 'pro'; topic: string; text: string; asks: Asks }
  /** Played one named headline event (its name in `facts.json`). */
  | { family: 'events'; kind: 'event'; event: string; label: string }
  );

const k = (n: number) => `${n / 1000}k`;
const career = (min: number): Question => ({ id: `career-${k(min)}`, family: 'money', kind: 'career', min });
const year = (y: number, min: number): Question => ({ id: `year-${y}-${k(min)}`, family: 'money', kind: 'year', year: y, min });
const country = (code: string, name: string, min: number): Question => ({
  id: `country-${code.toLowerCase()}-${k(min)}`,
  family: 'country',
  kind: 'country',
  code,
  country: name,
  min,
});
const regionMoney = (region: string, label: string, min: number): Question => ({
  id: `region-${region.toLowerCase().replace(/\s+/g, '-')}-${k(min)}`,
  family: 'money',
  kind: 'region-money',
  region,
  label,
  min,
});

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const regionYear = (region: string, label: string, y: number, min: number): Question => ({
  id: `region-${slug(region)}-${y}-${k(min)}`,
  family: 'money',
  kind: 'region-year',
  region,
  label,
  year: y,
  min,
});
const countryYear = (code: string, name: string, y: number, min: number): Question => ({
  id: `country-${code.toLowerCase()}-${y}-${k(min)}`,
  family: 'country',
  kind: 'country-year',
  code,
  country: name,
  year: y,
  min,
});
const org = (label: string, ...ids: string[]): Question => ({
  id: `org-${slug(label)}`,
  family: 'org',
  kind: 'org',
  orgs: ids.length ? ids : [label.replace(/ /g, '_')],
  label,
});
/** One regional grand final: its name in `facts.json`, and how it is said. */
const final = (event: string, label: string): Question => ({
  id: `final-${slug(label)}`,
  family: 'events',
  kind: 'event',
  event,
  label: `the ${label} grand final`,
});

const EU = ['Europe'];
const NA = ['North America'];
const MAIN = [...EU, ...NA];
const PLACES = [
  ['eu', 'EU', EU],
  ['na', 'NA', NA],
  ['main', 'EU or NA', MAIN],
] as const;
const pro = (id: string, family: Family, topic: string, text: string, asks: Asks): Question => ({
  id,
  since: NEW_BANK,
  family,
  kind: 'pro',
  topic,
  text,
  asks,
});
/** "An EU", "an NA": both are said letter by letter. */
const winners = (place: 'eu' | 'na' | 'main', ...years: number[]) => {
  const [id, label, regions] = PLACES.find(([each]) => each === place)!;
  return years.map((y) =>
    pro(`won-${id}-${y}`, 'events', 'won-year', `Name a player who won an ${label} FNCS grand final in ${y}`, { won: { in: regions, from: y, to: y } }),
  );
};
const topThree = (place: 'eu' | 'na' | 'main', ...years: number[]) => {
  const [id, label, regions] = PLACES.find(([each]) => each === place)!;
  return years.map((y) =>
    pro(`top3-${id}-${y}`, 'events', 'top3-year', `Name a player who finished top 3 in an ${label} FNCS grand final in ${y}`, {
      podium: { in: regions, from: y, to: y },
    }),
  );
};
/** Players of one country who have won an FNCS or been to a major LAN. */
const proven = (code: string, name: string) =>
  pro(`proven-${code.toLowerCase()}`, 'country', 'proven', `Name an FNCS winner or major LAN player from ${name}`, {
    country: { code, name },
    proven: true,
  });
const lanFrom = (code: string, name: string) =>
  pro(`lan-${code.toLowerCase()}`, 'country', 'country-lan', `Name a player from ${name} who has played a major LAN`, {
    country: { code, name },
    lans: 1,
  });
const countryMoney = (code: string, name: string, min: number) =>
  pro(`country-${code.toLowerCase()}-${k(min)}`, 'country', 'country', `Name a player from ${name} with ${moneyShort(min)}+ in career earnings`, {
    country: { code, name },
    money: { min },
  });
/** An organisation's names people know: its FNCS winners and LAN players, not everyone who passed through. */
const orgProven = (name: string, ...ids: string[]) =>
  pro(`proven-org-${slug(name)}`, 'org', 'org', `Name an FNCS winner or major LAN player who has played for ${name}`, {
    org: { ids: ids.length ? ids : [name.replace(/ /g, '_')], name },
    proven: true,
  });

/**
 * Every question, each with a threshold picked so its answer set sits in 15–120
 * on the 19 Dec 2026 export. The bank went from 74 to over 200 with the
 * seven-question day (24 Dec 2026): 74 would have come round every ten days. Ids are stable: the analytics and the schedule
 * hang off them, so add questions at the end, with a `since` (see `Base`),
 * and never rename or remove one.
 */
export const QUESTIONS: readonly Question[] = [
  // ---- career earnings
  career(1_000_000),
  career(750_000),
  career(500_000),
  // ---- one year's earnings
  year(2019, 500_000),
  year(2019, 250_000),
  year(2019, 100_000),
  year(2020, 100_000),
  year(2020, 50_000),
  year(2021, 100_000),
  year(2021, 50_000),
  year(2022, 100_000),
  year(2022, 50_000),
  year(2023, 100_000),
  year(2023, 50_000),
  year(2024, 100_000),
  year(2024, 50_000),
  year(2025, 100_000),
  year(2025, 50_000),
  year(2026, 100_000),
  year(2026, 50_000),
  // ---- earnings in a competitive region (the player's own region)
  regionMoney('Europe', 'Europe', 500_000),
  regionMoney('North America', 'North America', 500_000),
  regionMoney('Asia', 'Asia', 50_000),
  regionMoney('Oceania', 'Oceania', 50_000),
  regionMoney('Middle East', 'the Middle East', 50_000),
  regionMoney('South America', 'South America (Brazil)', 50_000),
  // ---- earnings by country (first nationality; GB is the whole UK)
  country('US', 'the US', 500_000),
  country('US', 'the US', 250_000),
  country('CA', 'Canada', 50_000),
  country('MX', 'Mexico', 25_000),
  country('BR', 'Brazil', 100_000),
  country('AR', 'Argentina', 25_000),
  country('GB', 'the UK', 50_000),
  country('FR', 'France', 100_000),
  country('DE', 'Germany', 50_000),
  country('PL', 'Poland', 50_000),
  country('DK', 'Denmark', 50_000),
  country('SE', 'Sweden', 50_000),
  country('NO', 'Norway', 10_000),
  country('NL', 'the Netherlands', 25_000),
  country('ES', 'Spain', 10_000),
  country('IT', 'Italy', 25_000),
  country('RU', 'Russia', 50_000),
  country('AU', 'Australia', 50_000),
  country('JP', 'Japan', 50_000),
  country('KR', 'South Korea', 10_000),
  country('SA', 'Saudi Arabia', 25_000),
  // ---- results
  { id: 'world-cup-solo', family: 'events', kind: 'world-cup', mode: 'Solo' },
  { id: 'world-cup-duos', family: 'events', kind: 'world-cup', mode: 'Duos' },
  { id: 'globals-2024', family: 'events', kind: 'globals', year: 2024 },
  { id: 'globals-2025', family: 'events', kind: 'globals', year: 2025 },
  { id: 'globals-2026', family: 'events', kind: 'globals', year: 2026 },
  { id: 'globals-3', family: 'events', kind: 'globals-count', min: 3 },
  { id: 'globals-2', family: 'events', kind: 'globals-count', min: 2 },
  { id: 'fncs-2019', family: 'events', kind: 'fncs-year', year: 2019 },
  { id: 'fncs-2020', family: 'events', kind: 'fncs-year', year: 2020 },
  { id: 'fncs-2021', family: 'events', kind: 'fncs-year', year: 2021 },
  { id: 'fncs-2022', family: 'events', kind: 'fncs-year', year: 2022 },
  { id: 'fncs-2023', family: 'events', kind: 'fncs-year', year: 2023 },
  { id: 'fncs-2024', family: 'events', kind: 'fncs-year', year: 2024 },
  { id: 'fncs-2025', family: 'events', kind: 'fncs-year', year: 2025 },
  { id: 'fncs-2026', family: 'events', kind: 'fncs-year', year: 2026 },
  { id: 'fncs-europe', family: 'events', kind: 'fncs-region', region: 'Europe', label: 'Europe' },
  { id: 'fncs-na', family: 'events', kind: 'fncs-region', region: 'North America', label: 'North America' },
  { id: 'fncs-brazil', family: 'events', kind: 'fncs-region', region: 'South America', label: 'Brazil' },
  { id: 'fncs-asia', family: 'events', kind: 'fncs-region', region: 'Asia', label: 'Asia' },
  { id: 'fncs-oceania', family: 'events', kind: 'fncs-region', region: 'Oceania', label: 'Oceania' },
  { id: 'fncs-middle-east', family: 'events', kind: 'fncs-region', region: 'Middle East', label: 'the Middle East' },
  { id: 'fncs-titles-2', family: 'events', kind: 'fncs-titles', min: 2 },
  { id: 'fncs-titles-3', family: 'events', kind: 'fncs-titles', min: 3 },
  { id: 'fncs-titles-4', family: 'events', kind: 'fncs-titles', min: 4 },
  { id: 'fncs-podiums-5', family: 'events', kind: 'fncs-podiums', min: 5 },
  { id: 'lans-4', family: 'events', kind: 'lans', min: 4 },
  {
    id: 'reload-elite-2026',
    family: 'events',
    kind: 'event',
    event: 'Reload Elite Series 2026 - Championship',
    label: 'the 2026 Reload Elite Series Championship',
  },
  // ---- added with the seven-question day, 24 Dec 2026
  // one region's earnings in one year
  ...[2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026].flatMap((y) => [
    regionYear('Europe', 'Europe', y, 50_000),
    regionYear('North America', 'North America', y, 50_000),
  ]),
  regionYear('South America', 'South America (Brazil)', 2019, 25_000),
  regionYear('South America', 'South America (Brazil)', 2021, 50_000),
  regionYear('South America', 'South America (Brazil)', 2022, 25_000),
  regionYear('Oceania', 'Oceania', 2019, 50_000),
  regionYear('Asia', 'Asia', 2019, 50_000),
  // more countries, and one country's earnings in one year
  country('FI', 'Finland', 10_000),
  country('NZ', 'New Zealand', 10_000),
  country('UA', 'Ukraine', 10_000),
  country('AE', 'the UAE', 10_000),
  country('BE', 'Belgium', 10_000),
  countryYear('US', 'the US', 2018, 50_000),
  countryYear('US', 'the US', 2019, 50_000),
  countryYear('US', 'the US', 2020, 50_000),
  countryYear('US', 'the US', 2021, 50_000),
  countryYear('US', 'the US', 2022, 25_000),
  countryYear('US', 'the US', 2023, 25_000),
  countryYear('US', 'the US', 2024, 25_000),
  countryYear('US', 'the US', 2025, 25_000),
  countryYear('US', 'the US', 2026, 25_000),
  countryYear('FR', 'France', 2018, 25_000),
  countryYear('FR', 'France', 2019, 10_000),
  countryYear('FR', 'France', 2020, 25_000),
  countryYear('GB', 'the UK', 2019, 25_000),
  countryYear('GB', 'the UK', 2020, 10_000),
  countryYear('BR', 'Brazil', 2021, 25_000),
  countryYear('BR', 'Brazil', 2023, 10_000),
  countryYear('BR', 'Brazil', 2025, 10_000),
  countryYear('AU', 'Australia', 2019, 25_000),
  countryYear('AU', 'Australia', 2025, 10_000),
  countryYear('JP', 'Japan', 2021, 10_000),
  countryYear('JP', 'Japan', 2025, 10_000),
  countryYear('CA', 'Canada', 2019, 10_000),
  // the handle, and the birth year
  ...[...'ABCDEFHJKLMNPRSTVZ'].map(
    (letter): Question => ({ id: `letter-${letter.toLowerCase()}`, family: 'person', kind: 'letter', letter, min: 50_000 }),
  ),
  ...[3, 4, 5, 6, 7, 8].map(
    (length): Question => ({ id: `length-${length}`, family: 'person', kind: 'length', length, min: 100_000 }),
  ),
  { id: 'digit', family: 'person', kind: 'digit', min: 100_000 },
  ...[1998, 1999, 2000, 2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008].map(
    (y): Question => ({ id: `born-${y}`, family: 'person', kind: 'born', year: y, min: 50_000 }),
  ),
  // organisations
  org('Team Falcons'),
  org('FaZe Clan'),
  org('TSM', 'TSM', 'Team SoloMid'),
  org('XSET'),
  org('Twisted Minds'),
  org('Gentle Mates'),
  org('Become Legends'),
  org('Elite Esports'),
  org('NRG'),
  org('Team Liquid'),
  org('Dignitas'),
  org('LootBoy Esports', 'LootBoy Esports'),
  org('Wave Esports'),
  org('Team Vitality'),
  org('Agent Gaming'),
  org('FUSION'),
  org('100 Thieves'),
  org('TheCartel Esports'),
  org('Tru North Gaming'),
  org('Eleven Gaming'),
  org('Team New Age'),
  org('Team 33'),
  org('Kungarna'),
  org('Chronic'),
  org('XTRA Gaming'),
  org('Ghost Gaming'),
  org('Team Heretics'),
  org('Team Singularity'),
  org('Team Atlantis'),
  org('Valhalla Vikings'),
  // FNCS podiums (2019, 2020, 2021 and 2025 have more than 120 players on one)
  ...[2022, 2023, 2024, 2026].map(
    (y): Question => ({ id: `podium-${y}`, family: 'events', kind: 'podium-year', year: y }),
  ),
  { id: 'podium-europe', family: 'events', kind: 'podium-region', region: 'Europe', label: 'Europe' },
  { id: 'podium-brazil', family: 'events', kind: 'podium-region', region: 'South America', label: 'Brazil' },
  { id: 'podium-asia', family: 'events', kind: 'podium-region', region: 'Asia', label: 'Asia' },
  { id: 'podium-oceania', family: 'events', kind: 'podium-region', region: 'Oceania', label: 'Oceania' },
  { id: 'podium-middle-east', family: 'events', kind: 'podium-region', region: 'Middle East', label: 'the Middle East' },
  // one grand final (the names carry Liquipedia's own spacing)
  final('FNCS: Season X - Grand Finals: Europe', 'FNCS Season X Europe'),
  final('FNCS: Season X - Grand Finals: NA East', 'FNCS Season X NA East'),
  final('FNCS: 2021 Grand Royale - Europe', 'FNCS 2021 Grand Royale Europe'),
  final('FNCS: 2021 Grand Royale - North America East', 'FNCS 2021 Grand Royale NA East'),
  final('FNCS 2023 - Major 1: Europe - Grand Finals', 'FNCS 2023 Major 1 Europe'),
  final('FNCS 2023 - Major 1: NA East - Grand Finals', 'FNCS 2023 Major 1 NA East'),
  final('FNCS 2023 - Major 2:  Europe - Grand Finals', 'FNCS 2023 Major 2 Europe'),
  final('FNCS 2023 - Major 2:  North America - Grand Finals', 'FNCS 2023 Major 2 North America'),
  final('FNCS 2023 - Major 3:  Europe - Grand Finals', 'FNCS 2023 Major 3 Europe'),
  final('FNCS 2023 - Major 3:  North America - Grand Finals', 'FNCS 2023 Major 3 North America'),
  final('FNCS 2024 - Major 1: Europe - Grand Finals', 'FNCS 2024 Major 1 Europe'),
  final('FNCS 2024 - Major 1: North America - Grand Finals', 'FNCS 2024 Major 1 North America'),
  final('FNCS 2024 - Major 2: Europe - Grand Finals', 'FNCS 2024 Major 2 Europe'),
  final('FNCS 2024 - Major 2: North America - Grand Finals', 'FNCS 2024 Major 2 North America'),
  final('FNCS 2024 - Major 3: Europe - Grand Finals', 'FNCS 2024 Major 3 Europe'),
  final('FNCS 2024 - Major 3: North America - Grand Finals', 'FNCS 2024 Major 3 North America'),
  final('FNCS 2025 - Major 1: Europe - Grand Finals', 'FNCS 2025 Major 1 Europe'),
  final('FNCS 2025 - Major 1: NA Central - Grand Finals', 'FNCS 2025 Major 1 NA Central'),
  final('FNCS 2025 - Major 2: Europe - Grand Finals', 'FNCS 2025 Major 2 Europe'),
  final('FNCS 2025 - Major 2: NA Central - Grand Finals', 'FNCS 2025 Major 2 NA Central'),
  final('FNCS 2025 - Major 3: Europe - Grand Finals', 'FNCS 2025 Major 3 Europe'),
  final('FNCS 2025 - Major 3: NA Central - Grand Finals', 'FNCS 2025 Major 3 NA Central'),
  final('FNCS 2026 - Major 1: Europe - Grand Finals', 'FNCS 2026 Major 1 Europe'),
  final('FNCS 2026 - Major 1: NA Central - Grand Finals', 'FNCS 2026 Major 1 NA Central'),
  final('FNCS 2026 - Major 2: Europe - Grand Finals', 'FNCS 2026 Major 2 Europe'),
  final('FNCS 2026 - Major 2: NA Central - Grand Finals', 'FNCS 2026 Major 2 NA Central'),
  // ---- the reworked bank, 26 Dec 2026: Europe and North America first, and elsewhere winners and LAN players
  ...winners('main', 2019, 2020, 2021, 2022, 2023, 2025, 2026),
  ...winners('eu', 2021),
  ...winners('na', 2019, 2021, 2025, 2026),
  ...topThree('main', 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026),
  ...topThree('eu', 2020, 2021, 2022, 2023, 2024, 2025, 2026),
  ...topThree('na', 2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026),
  pro('won-eu-2', 'events', 'titles', 'Name a player who has won 2+ EU FNCS grand finals', { won: { in: EU, min: 2 } }),
  pro('won-na-2', 'events', 'titles', 'Name a player who has won 2+ NA FNCS grand finals', { won: { in: NA, min: 2 } }),
  pro('top3-eu-3', 'events', 'top3s', 'Name a player with 3+ top 3s in EU FNCS grand finals', { podium: { in: EU, min: 3 } }),
  pro('top3-na-3', 'events', 'top3s', 'Name a player with 3+ top 3s in NA FNCS grand finals', { podium: { in: NA, min: 3 } }),
  pro('finals-eu-10', 'events', 'finals', 'Name a player who has played 10+ EU FNCS grand finals', { finals: { in: EU, min: 10 } }),
  pro('finals-na-15', 'events', 'finals', 'Name a player who has played 15+ NA FNCS grand finals', { finals: { in: NA, min: 15 } }),
  pro('lan-eu-3', 'events', 'region-lans', 'Name a player from Europe who has played 3+ major LANs', { regions: EU, lans: 3 }),
  pro('lan-na-3', 'events', 'region-lans', 'Name a player from North America who has played 3+ major LANs', { regions: NA, lans: 3 }),
  pro('lan-brazil-2', 'events', 'region-lans', 'Name a player from South America who has played 2+ major LANs', { regions: ['South America'], lans: 2 }),
  pro('lan-asia-2', 'events', 'region-lans', 'Name a player from Asia who has played 2+ major LANs', { regions: ['Asia'], lans: 2 }),
  pro('won-brazil-2023', 'events', 'region-won', 'Name a player who has won a Brazil FNCS grand final since 2023', { won: { in: ['South America'], from: 2023 } }),
  pro('won-asia-2023', 'events', 'region-won', 'Name a player who has won an Asia FNCS grand final since 2023', { won: { in: ['Asia'], from: 2023 } }),
  pro('won-me-2', 'events', 'region-won', 'Name a player who has won 2+ Middle East FNCS grand finals', { won: { in: ['Middle East'], min: 2 } }),
  pro('won-oce-2', 'events', 'region-won', 'Name a player who has won 2+ Oceania FNCS grand finals', { won: { in: ['Oceania'], min: 2 } }),
  // money
  pro('money-eu-250k', 'money', 'region-money', 'Name a player from Europe with $250K+ in career earnings', { regions: EU, money: { min: 250_000 } }),
  pro('money-na-250k', 'money', 'region-money', 'Name a player from North America with $250K+ in career earnings', { regions: NA, money: { min: 250_000 } }),
  pro('money-na-2019-100k', 'money', 'region-year', 'Name a player from North America who won $100K+ in 2019', { regions: NA, money: { min: 100_000, year: 2019 } }),
  pro('money-eu-2019-100k', 'money', 'region-year', 'Name a player from Europe who won $100K+ in 2019', { regions: EU, money: { min: 100_000, year: 2019 } }),
  pro('money-eu-2021-100k', 'money', 'region-year', 'Name a player from Europe who won $100K+ in 2021', { regions: EU, money: { min: 100_000, year: 2021 } }),
  pro('money-eu-2025-100k', 'money', 'region-year', 'Name a player from Europe who won $100K+ in 2025', { regions: EU, money: { min: 100_000, year: 2025 } }),
  // countries
  pro('won-us', 'country', 'country-won', 'Name a player from the US who has won an FNCS grand final', { country: { code: 'US', name: 'the US' }, won: {} }),
  pro('won-br', 'country', 'country-won', 'Name a player from Brazil who has won an FNCS grand final', { country: { code: 'BR', name: 'Brazil' }, won: {} }),
  pro('won-sa', 'country', 'country-won', 'Name a player from Saudi Arabia who has won an FNCS grand final', { country: { code: 'SA', name: 'Saudi Arabia' }, won: {} }),
  proven('CA', 'Canada'),
  proven('RU', 'Russia'),
  proven('DK', 'Denmark'),
  proven('PL', 'Poland'),
  proven('DE', 'Germany'),
  proven('FR', 'France'),
  proven('SE', 'Sweden'),
  proven('GB', 'the UK'),
  lanFrom('BR', 'Brazil'),
  lanFrom('AU', 'Australia'),
  lanFrom('JP', 'Japan'),
  countryMoney('CA', 'Canada', 100_000),
  countryMoney('DK', 'Denmark', 100_000),
  countryMoney('JP', 'Japan', 100_000),
  countryMoney('PL', 'Poland', 100_000),
  countryMoney('GB', 'the UK', 100_000),
  countryMoney('DE', 'Germany', 100_000),
  countryMoney('SE', 'Sweden', 100_000),
  // names and birth years, among Europe's and North America's own
  ...[...'ABCDFJKMNPRSTV'].map((letter) =>
    pro(`proven-${letter.toLowerCase()}`, 'person', 'letter', `Name an EU or NA pro starting with ${letter} who has won an FNCS or played a major LAN`, {
      regions: MAIN,
      letter,
      proven: true,
    }),
  ),
  ...[2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009].map((y) =>
    pro(`lan-born-${y}`, 'person', 'born', `Name an EU or NA pro born in ${y} who has played a major LAN`, { regions: MAIN, born: y, lans: 1 }),
  ),
  ...[4, 5, 6, 7].map((length) =>
    pro(`won-length-${length}`, 'person', 'length', `Name an EU or NA FNCS winner whose name is ${length} characters long`, { regions: MAIN, length, won: {} }),
  ),
  // organisations
  pro('org-guild-esports', 'org', 'org', 'Name a player who has played for Guild Esports', { org: { ids: ['Guild_Esports'], name: 'Guild Esports' } }),
  orgProven('Team Falcons'),
  orgProven('XSET'),
  orgProven('TSM', 'TSM', 'Team SoloMid'),
  orgProven('Dignitas'),
  orgProven('Twisted Minds'),
  orgProven('Become Legends'),
  orgProven('Solary'),
  orgProven('Elite Esports'),
  orgProven('Team 33'),
  orgProven('PWR'),
  orgProven('Witness The Journey'),
  orgProven('Team Vitality'),
  orgProven('Agent Gaming'),
  orgProven('TheCartel Esports'),
  orgProven('Team Honor'),
  orgProven('Chronic'),
  orgProven('LootBoy Esports', 'LootBoy Esports'),
  orgProven('2AM Esports', '2AM Esports'),
  orgProven('Fear Esports'),
  orgProven('Frantik Esports'),
  orgProven('Crazy Raccoon'),
];

/**
 * Not asked from `NEW_BANK` on: too few answers a fan could name, or too many
 * regional players with no title and no LAN, or replaced by a sharper question
 * above. They stay in the list because the days before are built from it.
 */
export const RETIRED: ReadonlySet<string> = new Set([
  'region-asia-50k',
  'region-oceania-50k',
  'region-middle-east-50k',
  'region-south-america-50k',
  'country-ca-50k',
  'country-mx-25k',
  'country-ar-25k',
  'country-gb-50k',
  'country-de-50k',
  'country-pl-50k',
  'country-no-10k',
  'country-nl-25k',
  'country-es-10k',
  'country-it-25k',
  'country-ru-50k',
  'country-au-50k',
  'country-jp-50k',
  'country-kr-10k',
  'country-sa-25k',
  'region-europe-2018-50k',
  'region-north-america-2018-50k',
  'region-europe-2019-50k',
  'region-south-america-2019-25k',
  'region-oceania-2019-50k',
  'region-asia-2019-50k',
  'country-fi-10k',
  'country-nz-10k',
  'country-ua-10k',
  'country-ae-10k',
  'country-be-10k',
  'country-us-2018-50k',
  'country-fr-2018-25k',
  'country-fr-2019-10k',
  'country-gb-2019-25k',
  'country-gb-2020-10k',
  'country-br-2021-25k',
  'country-br-2023-10k',
  'country-br-2025-10k',
  'country-au-2019-25k',
  'country-au-2025-10k',
  'country-jp-2021-10k',
  'country-jp-2025-10k',
  'country-ca-2019-10k',
  'country-dk-50k',
  'country-se-50k',
  'country-fr-2020-25k',
  'region-north-america-2019-50k',
  'fncs-asia',
  'fncs-oceania',
  'fncs-middle-east',
  'letter-a',
  'letter-b',
  'letter-c',
  'letter-d',
  'letter-e',
  'letter-f',
  'letter-h',
  'letter-j',
  'letter-k',
  'letter-l',
  'letter-m',
  'letter-n',
  'letter-p',
  'letter-r',
  'letter-s',
  'letter-t',
  'letter-v',
  'letter-z',
  'born-1998',
  'born-1999',
  'born-2000',
  'born-2001',
  'born-2002',
  'born-2003',
  'born-2004',
  'born-2005',
  'born-2006',
  'born-2007',
  'born-2008',
  'org-xset',
  'org-dignitas',
  'org-become-legends',
  'org-team-falcons',
  'org-tsm',
  'org-twisted-minds',
  'org-elite-esports',
  'org-lootboy-esports',
  'org-wave-esports',
  'org-team-vitality',
  'org-agent-gaming',
  'org-fusion',
  'org-100-thieves',
  'org-thecartel-esports',
  'org-tru-north-gaming',
  'org-eleven-gaming',
  'org-team-new-age',
  'org-team-33',
  'org-kungarna',
  'org-chronic',
  'org-xtra-gaming',
  'org-ghost-gaming',
  'org-team-heretics',
  'org-team-singularity',
  'org-team-atlantis',
  'org-valhalla-vikings',
  'podium-2022',
  'podium-2023',
  'podium-2024',
  'podium-2026',
  'podium-brazil',
  'podium-asia',
  'podium-oceania',
  'podium-middle-east',
  'final-fncs-season-x-europe',
  'final-fncs-season-x-na-east',
  'final-fncs-2021-grand-royale-europe',
  'final-fncs-2021-grand-royale-na-east',
  'final-fncs-2025-major-2-na-central',
  'final-fncs-2025-major-3-na-central',
  'final-fncs-2026-major-1-na-central',
  'final-fncs-2026-major-2-na-central',
]);

/** Whether `q` may be asked on `day`. */
export const isOpen = (q: Question, day: string): boolean => !(q.since && q.since > day) && !(day >= NEW_BANK && RETIRED.has(q.id));

/** What a day should not ask twice. */
export const topicOf = (q: Question): string => (q.kind === 'pro' ? q.topic : q.kind);

/** The country a question is about, or null. */
export const countryOf = (q: Question): string | null =>
  q.kind === 'pro' ? (q.asks.country?.code ?? null) : q.kind === 'country' || q.kind === 'country-year' ? q.code : null;

/** The question as it is asked. */
export function questionText(q: Question): string {
  switch (q.kind) {
    case 'career':
      return `Name a pro with ${moneyShort(q.min)}+ in career earnings`;
    case 'year':
      return `Name a player who won ${moneyShort(q.min)}+ in prize money in ${q.year}`;
    case 'region-money':
      return `Name a player from ${q.label} with ${moneyShort(q.min)}+ in career earnings`;
    case 'country':
      return `Name a player from ${q.country} with ${moneyShort(q.min)}+ in career earnings`;
    case 'region-year':
      return `Name a player from ${q.label} who won ${moneyShort(q.min)}+ in ${q.year}`;
    case 'country-year':
      return `Name a player from ${q.country} who won ${moneyShort(q.min)}+ in ${q.year}`;
    case 'org':
      return `Name a player who has played for ${q.label}`;
    case 'letter':
      return `Name a pro with ${moneyShort(q.min)}+ earned whose name starts with ${q.letter}`;
    case 'length':
      return `Name a pro with ${moneyShort(q.min)}+ earned whose name is ${q.length} characters long`;
    case 'digit':
      return `Name a pro with ${moneyShort(q.min)}+ earned who has a number in their name`;
    case 'born':
      return `Name a pro with ${moneyShort(q.min)}+ earned who was born in ${q.year}`;
    case 'podium-year':
      return `Name a player who finished top 3 in an FNCS grand final in ${q.year}`;
    case 'podium-region':
      return `Name a player who finished top 3 in an FNCS grand final in ${q.label}`;
    case 'world-cup':
      return `Name a player in the 2019 World Cup ${q.mode} final`;
    case 'globals':
      return `Name a player in the ${q.year} FNCS Global Championship`;
    case 'globals-count':
      return `Name a player who has played ${q.min}+ FNCS Global Championships`;
    case 'fncs-year':
      return `Name a player who won an FNCS grand final in ${q.year}`;
    case 'fncs-region':
      return `Name a player who won an FNCS grand final in ${q.label}`;
    case 'fncs-titles':
      return `Name a player with ${q.min}+ FNCS wins`;
    case 'fncs-podiums':
      return `Name a player with ${q.min}+ FNCS grand final podiums`;
    case 'lans':
      return `Name a player who has played ${q.min}+ major LANs`;
    case 'event':
      return `Name a player in ${q.label}`;
    case 'pro':
      return q.text;
  }
}

/**
 * The family each of a day's seven questions comes from. Opens on earnings, the
 * easiest to have an answer to; the sixth takes turns between the three
 * families with the most questions to spare, so none runs dry.
 */
const PLAN: readonly (Family | 'turn')[] = ['money', 'person', 'events', 'org', 'country', 'turn', 'events'];
const TURNS: readonly Family[] = ['money', 'country', 'person'];
const FAMILIES: readonly Family[] = ['money', 'country', 'events', 'org', 'person'];

/** How many of the longest-unasked questions a slot draws from, so the order is not a fixed cycle. */
const DRAW_FROM = 4;

/**
 * The schedule from `SCHEDULE_FROM`: for each day, the indexes of its questions.
 *
 * Day by day and slot by slot, each takes a question not asked in the last
 * `REPEAT_GAP` days, from the family `PLAN` wants (or, when that family is used
 * up for now, the family with the most left), drawing among the few asked
 * longest ago with a seeded draw. A day does not ask the same kind of question
 * twice, or about the same year or country twice, while there is anything else. Built in
 * order from the first day, so day 300 is the same however it is reached.
 */
export function buildSchedule(days: number): number[][] {
  const out: number[][] = [];
  const lastAsked = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const day = addDays(SCHEDULE_FROM, i);
    const rng = makeRng(`deep-cut:${i}`);
    const today: number[] = [];
    for (const slot of PLAN) {
      const open = QUESTIONS.map((q, at) => ({ q, at })).filter(({ q }) => {
        if (!isOpen(q, day)) return false;
        const last = lastAsked.get(q.id);
        return last === undefined || i - last >= REPEAT_GAP;
      });
      const wanted = slot === 'turn' ? TURNS[i % TURNS.length] : slot;
      const left = (family: Family) => open.filter(({ q }) => q.family === family);
      let pool = left(wanted);
      if (pool.length === 0) pool = left(FAMILIES.reduce((a, b) => (left(b).length > left(a).length ? b : a)));
      const kinds = new Set(today.map((at) => topicOf(QUESTIONS[at])));
      const years = new Set<number | null>(today.map((at) => yearOf(QUESTIONS[at])).filter((y) => y !== null));
      const newKind = pool.filter(({ q }) => !kinds.has(topicOf(q)));
      if (newKind.length) pool = newKind;
      const newYear = pool.filter(({ q }) => !years.has(yearOf(q)));
      if (newYear.length) pool = newYear;
      // Nor one country twice; only from the new bank on, so the days before stay as they were.
      if (day >= NEW_BANK) {
        const countries = new Set(today.map((at) => countryOf(QUESTIONS[at])).filter((code) => code !== null));
        const elsewhere = pool.filter(({ q }) => !countries.has(countryOf(q) ?? ''));
        if (elsewhere.length) pool = elsewhere;
      }
      // Longest unasked first (never asked counts as longest), then a seeded draw. While some were
      // never asked, the draw is over all of those: list order would ask them a block at a time.
      pool.sort((a, b) => (lastAsked.get(a.q.id) ?? -1e9) - (lastAsked.get(b.q.id) ?? -1e9) || a.at - b.at);
      const never = pool.filter(({ q }) => !lastAsked.has(q.id)).length;
      const chosen = pool[Math.floor(rng() * Math.min(Math.max(DRAW_FROM, never), pool.length))];
      today.push(chosen.at);
      lastAsked.set(chosen.q.id, i);
    }
    out.push(today);
  }
  return out;
}

/** The year a question is about, or null. A birth year is not a season. */
function yearOf(q: Question): number | null {
  if (q.kind === 'pro') return q.asks.money?.year ?? (q.asks.won?.to ?? q.asks.podium?.to) ?? null;
  return 'year' in q && q.kind !== 'born' ? q.year : null;
}

/** The schedule so far, grown a few months at a time as later days are asked for. */
let made: number[][] = [];

/** The day's questions, in the order they are asked. */
export function questionsFor(day: string): Question[] {
  // Before the schedule began, only a dev server's `?day=` gets here: any day's will do.
  const index = Math.max(0, daysBetween(SCHEDULE_FROM, day));
  if (index >= made.length) made = buildSchedule(index + 90);
  return made[index].map((at) => QUESTIONS[at]);
}

/** Deep Cut #N for a day: #1 on `LAUNCH_DAY`, zero or below before it. */
export function deepCutNumber(day: string): number {
  return daysBetween(LAUNCH_DAY, day) + 1;
}

/** "#3", or "Preview" before the launch. */
export function deepCutLabel(day: string): string {
  const n = deepCutNumber(day);
  return n >= 1 ? `#${n}` : 'Preview';
}

/**
 * Where a day's play is kept in the browser (`useLocalState`); the game and the
 * home page card share it. `v2` since the seven-question day: what the
 * one-question days left under `deep-cut:<day>` has another shape.
 */
export const stateKey = (day: string): string => `deep-cut:v2:${day}`;
