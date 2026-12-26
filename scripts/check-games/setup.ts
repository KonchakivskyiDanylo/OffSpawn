import { loadRoster, EXPORT_DATE, Roster, type LiquipediaRow } from '@/data/liquipedia/roster';
import { loadJson } from '@/data/liquipedia/files';
import { loadMajors } from '@/data/liquipedia/majors';
import { loadTeammates } from '@/data/liquipedia/teammates';
import { loadFacts } from '@/data/liquipedia/facts';
import { loadOrgs } from '@/data/liquipedia/orgs';
import { loadPools } from '@/data/liquipedia/pools';
import { loadRankings } from '@/data/liquipedia/rankings';
import { GAMES, getGame, VISIBLE_GAMES } from '@/games/registry';
import { MOVED_SLUGS } from '@/games/moved';
import { GAME_IDS } from '@/analytics/types';
import { loadSocials } from '@/data/socials';

export const problems: string[] = [];
export const notes: string[] = [];
export const skipped: string[] = [];

export function check(condition: boolean, message: string): void {
  if (!condition) problems.push(message);
}

/** Resolves to null when the notebook has not written the file yet. */
async function optional<T>(load: () => Promise<T>, what: string): Promise<T | null> {
  try {
    return await load();
  } catch {
    skipped.push(what);
    return null;
  }
}

// ------------------------------------------------------------ 0. the registry
// Games look themselves up with `getGame('<id>')` while the router looks them
// up by slug, and a rename moves the slug away from the id. If either lookup
// misses, `meta` is undefined and the game crashes on its first render.
for (const game of GAMES) {
  check(getGame(game.slug) === game, `registry: getGame('${game.slug}') did not find ${game.title}`);
  check(getGame(game.id) === game, `registry: getGame('${game.id}') did not find ${game.title}`);
  // A renamed game's old address (its id) redirects to the new one, and no current address ever does.
  if (game.id !== game.slug) {
    check(MOVED_SLUGS[game.id] === game.slug, `registry: /game/${game.id} does not redirect to /game/${game.slug}`);
  }
  check(!(game.slug in MOVED_SLUGS), `registry: /game/${game.slug} is current but listed as moved`);
}
check(
  Object.entries(MOVED_SLUGS).every(([from, to]) => getGame(from)?.slug === to),
  'registry: a moved address points somewhere that is not that game',
);
// Every game records its rounds under an id the analytics know, and every id has a game.
check(
  GAMES.length === GAME_IDS.length && GAME_IDS.every((id) => GAMES.some((game) => game.id === id)),
  `registry: ${GAMES.length} games but ${GAME_IDS.length} analytics ids`,
);
// Hidden games leave the lists, not the registry: they are still played below.
check(
  VISIBLE_GAMES.length > 0 && VISIBLE_GAMES.every((game) => !game.hidden),
  'registry: a hidden game is still listed',
);
notes.push(
  `registry: ${VISIBLE_GAMES.length} games listed, hidden: ${GAMES.filter((g) => g.hidden).map((g) => g.title).join(', ') || 'none'}`,
);

export const roster = await loadRoster();
notes.push(`roster: ${roster.players.length} playable players (export ${EXPORT_DATE})`);

// roster.json is players.json with the unused columns and empty values left
// out. It must give the games exactly the same players, field for field.
{
  const slim = await optional(() => loadJson('roster'), 'roster: roster.json (run scripts/build_data.py)');
  if (slim) {
    const today = new Date();
    const full = new Roster((await loadJson('players')) as LiquipediaRow[], today).players;
    const lean = new Roster(slim as LiquipediaRow[], today).players;
    check(full.length === lean.length, `roster: roster.json has ${lean.length} players, players.json ${full.length}`);
    const differ = full.filter((player, i) => JSON.stringify(player) !== JSON.stringify(lean[i]));
    check(differ.length === 0, `roster: roster.json reads differently for ${differ.slice(0, 3).map((p) => p.name).join(', ')}`);
    if (differ.length === 0) notes.push(`roster: roster.json gives the same ${lean.length} players as players.json`);
  }
}
for (const tier of ['easy', 'medium', 'hard'] as const) {
  notes.push(`  ${tier}: ${roster.playersFor(tier).length}`);
}

export const facts = await optional(loadFacts, 'facts.json');
export const orgs = await optional(loadOrgs, 'orgs.json');
export const rankings = await optional(loadRankings, 'rankings.json');
export const pools = await loadPools(); // never rejects
export const majors = await optional(loadMajors, 'career_path.json');
export const teammates = await optional(loadTeammates, 'teammates.json');
// The developer's own socials.json when there is one (never in git, so never in CI).
export const socials = await loadSocials();
