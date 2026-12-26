import type { Facts, HeadlineEvent } from '@/data/liquipedia/facts';
import type { RosterPlayer } from '@/data/liquipedia/roster';

/**
 * How well known a pro is, by what they have done rather than what they were
 * paid (the user, 26 Dec 2026: "create my own scoring? Like if you are an fncs
 * winner then you are better than unknown player with a lot of money earned").
 *
 * Deep Cut ranks a question's answers by it before anyone has played: the
 * better known, the more obvious, the fewer points. Titles count most, then
 * LANs, then top 3s and finals; prize money is only a small part at the end.
 * A regional result is worth what that region is followed, and a recent one
 * more than an old one.
 */

/** What a regional result is worth: Europe and North America are what most players watch. */
const REGION_WEIGHT: Readonly<Record<string, number>> = {
  Europe: 1,
  'North America': 1,
  'South America': 0.4,
  'Middle East': 0.3,
  Oceania: 0.3,
  Asia: 0.25,
};
const regionWeight = (region: string | null) => REGION_WEIGHT[region ?? ''] ?? 0.3;

/** The two regions most of the site follows. */
export const MAIN_REGIONS: readonly string[] = ['Europe', 'North America'];

/** Points for one result. */
const WORTH = { world: 10, lan: 7, title: 6, lanPodium: 4, podium: 1.5, lanPlayed: 1.2, final: 0.2 } as const;

/**
 * Known for more than their results — streams, videos, the early days — which
 * the results cannot say. Page names; `check-deep-cut.ts` fails if one is not
 * on the roster. Edit freely: it only moves these players up.
 */
const HOUSEHOLD = 30;
const FAMILIAR = 12;
export const NAMES: Readonly<Record<string, number>> = {
  Clix: HOUSEHOLD,
  Tfue: HOUSEHOLD,
  Ninja: HOUSEHOLD,
  Mongraal: HOUSEHOLD,
  Benjyfishy: HOUSEHOLD,
  MrSavage: FAMILIAR,
  Mitr0: FAMILIAR,
  Nate_Hill: FAMILIAR,
  SypherPK: FAMILIAR,
  Symfuhny: FAMILIAR,
  Cloakzy: FAMILIAR,
  '72hrs': FAMILIAR,
  Zayt: FAMILIAR,
  Cizzorz: FAMILIAR,
  Dubs: FAMILIAR,
  Megga: FAMILIAR,
  Kinstaar: FAMILIAR,
  Wolfiez: FAMILIAR,
  Vivid: FAMILIAR,
  Bizzle: FAMILIAR,
};

/** An old title is remembered less than this season's. */
function recency(event: HeadlineEvent, year: number): number {
  const age = year - event.year;
  return age <= 1 ? 1 : age <= 3 ? 0.85 : 0.7;
}

const isWorld = (event: HeadlineEvent) => event.kind === 'global' || event.name.startsWith('Fortnite World Cup');

/** How well known `player` is on `day`: Peterbot is near 57, a one-time EU winner near 10, a regular in no finals under 2. */
export function recognition(player: RosterPlayer, facts: Facts, day: string): number {
  const year = Number(day.slice(0, 4));
  const { won, podium, played } = facts.of(player.id);
  const events = (list: readonly number[]) =>
    list.map((index) => facts.events[index]).filter((event) => event !== undefined && event.date <= day);
  const wins = new Set(won);
  let score = NAMES[player.id] ?? 0;
  for (const event of events(won)) {
    score += isWorld(event) ? WORTH.world : event.lan ? WORTH.lan : WORTH.title * regionWeight(event.region) * recency(event, year);
  }
  for (const event of events(podium)) {
    if (wins.has(event.index)) continue;
    score += event.lan ? WORTH.lanPodium : WORTH.podium * regionWeight(event.region) * recency(event, year);
  }
  for (const event of events(played)) {
    score += recency(event, year) * (event.lan ? WORTH.lanPlayed : WORTH.final * regionWeight(event.region));
  }
  return score + 2 * regionWeight(player.region) * Math.log10(1 + player.earnings / 50_000);
}

/** From here up, someone who follows the scene has a fair chance of naming them. About the best-known 420. */
export const KNOWN = 3;
