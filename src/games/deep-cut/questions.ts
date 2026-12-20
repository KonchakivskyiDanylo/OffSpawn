import { addDays, daysBetween } from '@/daily/day';
import { moneyShort } from '@/lib/format';
import { makeRng } from '@/lib/rng';

/**
 * Deep Cut's questions, and which one each day asks.
 *
 * One question a day, the same for everyone (the user, 20 Dec 2026: "Let's add
 * [a rarest-right-answer game], it's for daily… Just create a few simple
 * questions with not a lot of options and yeah let's start with earnings and
 * maybe something else"). Every question has a closed set of right answers —
 * between 15 and 120 players, so a fan can name one and the rare ones are
 * still worth finding (`scripts/check-deep-cut.ts` holds every question to it).
 *
 * The schedule depends on the day and this list only, never on the data: a
 * data update at noon changes who is a right answer at the margin, but never
 * which question today is, so the server's pick counts for a day always belong
 * to one question. Nothing here imports the data, so the home page can name
 * today's question without downloading a player.
 */

/** Deep Cut #1. Days before it still play, as a preview (a dev server, or a deploy before the launch). */
export const LAUNCH_DAY = '2026-12-21';

/**
 * Where the schedule starts counting, a little before the launch, so the days
 * before it have a question too. Changing it reshuffles every day: never do.
 */
export const SCHEDULE_FROM = '2026-12-01';

/** No question comes back sooner than this many days after it was asked. */
export const REPEAT_GAP = 60;

/** Earnings by career and by year, earnings by country, and results. Mostly the first two, as asked. */
export type Family = 'money' | 'country' | 'events';

/**
 * `since`, on a question added after the launch: the first day it may be
 * asked. The schedule is built day by day from the start, so a question that
 * every day could see would reshuffle the days already played — and today's,
 * mid-day, whose pick counts belong to the question it started with. Give a new
 * question a `since` after the deploy and the days before it stay as they were.
 */
type Base = { id: string; since?: string };

export type Question = Base &
  (
  | { family: 'money'; kind: 'career'; min: number }
  | { family: 'money'; kind: 'year'; year: number; min: number }
  | { family: 'money'; kind: 'region-money'; region: string; label: string; min: number }
  | { family: 'country'; kind: 'country'; code: string; country: string; min: number }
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
  /** Played at least `min` major LANs. */
  | { family: 'events'; kind: 'lans'; min: number }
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

/**
 * Every question, each with a threshold picked so its answer set sits in 15–120
 * on the 19 Dec 2026 export. Ids are stable: the analytics and the schedule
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
];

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
  }
}

/**
 * Which family each day of the week leans to: four days in seven are about
 * earnings, by career, year or country (the user: "let's start with
 * earnings"), the other three about results.
 */
const PATTERN: readonly Family[] = ['money', 'country', 'events', 'money', 'country', 'events', 'money'];

/** How many of the longest-unasked questions a day draws from, so the order is not a fixed cycle. */
const DRAW_FROM = 4;

/**
 * The schedule from `SCHEDULE_FROM`: for each day, the index of its question.
 *
 * Day by day, each day takes one of the questions not asked in the last
 * `REPEAT_GAP` days, from the family the week's pattern wants (or, when that
 * family is used up for now, the family with the most left), drawing among the
 * few asked longest ago with a seeded draw so it is not a fixed cycle. Built in
 * order from the first day, so day 300 is the same however it is reached.
 */
export function buildSchedule(days: number): number[] {
  const out: number[] = [];
  const lastAsked = new Map<string, number>();
  for (let i = 0; i < days; i++) {
    const day = addDays(SCHEDULE_FROM, i);
    const open = QUESTIONS.map((q, at) => ({ q, at })).filter(({ q }) => {
      if (q.since && q.since > day) return false;
      const last = lastAsked.get(q.id);
      return last === undefined || i - last >= REPEAT_GAP;
    });
    const wanted = PATTERN[i % PATTERN.length];
    let pool = open.filter(({ q }) => q.family === wanted);
    if (pool.length === 0) {
      // That family is used up for now: the family with the most left steps in.
      const left = (family: Family) => open.filter(({ q }) => q.family === family).length;
      const next = (['money', 'country', 'events'] as const).reduce((a, b) => (left(b) > left(a) ? b : a));
      pool = open.filter(({ q }) => q.family === next);
    }
    // Longest unasked first (never asked counts as longest), then a seeded draw among the first few.
    pool.sort((a, b) => (lastAsked.get(a.q.id) ?? -1e9) - (lastAsked.get(b.q.id) ?? -1e9) || a.at - b.at);
    const rng = makeRng(`deep-cut:${i}`);
    const chosen = pool[Math.floor(rng() * Math.min(DRAW_FROM, pool.length))];
    out.push(chosen.at);
    lastAsked.set(chosen.q.id, i);
  }
  return out;
}

/** The schedule so far, grown a year at a time as later days are asked for. */
let made: number[] = [];

/** The day's question. */
export function questionFor(day: string): Question {
  const index = daysBetween(SCHEDULE_FROM, day);
  if (index < 0) {
    // Before the schedule began: only a dev server's `?day=` gets here.
    return QUESTIONS[((index % QUESTIONS.length) + QUESTIONS.length) % QUESTIONS.length];
  }
  if (index >= made.length) made = buildSchedule(index + 366);
  return QUESTIONS[made[index]];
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

/** Where a day's play is kept in the browser (`useLocalState`); the game and the home page card share it. */
export const stateKey = (day: string): string => `deep-cut:${day}`;
