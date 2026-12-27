import { type RosterPlayer } from '@/data/liquipedia/roster';
import { deal, dealWeighted } from '@/games/shared/rotation';
import { dealSecret, DEFAULT_POOL, RANDOM_MIX, resolvePool, type PoolChoice } from '@/games/shared/pool';
import { pickFresh, type PuzzleStatus } from '@/games/shared/progress';
import { buildCriteria as buildListCriteria } from '@/games/list/criteria';
import * as gtp from '@/games/guess-the-player/engine';
import { linked, teammateGraph } from '@/games/link-up/engine';
import { check, facts as factsFile, majors, notes, orgs, pools, roster, skipped, teammates as teammatesFile } from './setup';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;
const teammates = teammatesFile;

// ------------------------------------------------------- 11. Guess the Player
{
  const pool = gtp.answerable(roster.players);
  check(pool.length > 0, 'guess-the-player: nobody is answerable');
  notes.push(`guess-the-player: ${pool.length} answerable`);

  const teams = majors ? teammateGraph(majors, roster) : null;
  const extras: gtp.Extras = {
    fncsFinals: facts ? (id) => facts.of(id).fncsApps : undefined,
    together: teams ? (a, b) => linked(teams, a, b) : undefined,
  };
  const columns = 6 + (facts ? 1 : 0) + (teams ? 1 : 0);

  for (const mode of ['exact', 'direction'] as const) {
    const drawn = deal(pool, [], `gtp-${mode}`);
    if (!drawn) continue;
    const game = gtp.gameFor(drawn.pick, mode, extras);
    const won = gtp.submitGuess(game, drawn.pick);
    check(
      won.rows[0].attributes.length === columns,
      `guess-the-player: ${won.rows[0].attributes.length} columns, expected ${columns}`,
    );
    check(won.status === 'won', `guess-the-player: the correct guess did not win in ${mode}`);
    check(
      won.rows[0].attributes.every((attribute) => attribute.state === 'hit'),
      `guess-the-player: the secret player did not match itself on every attribute in ${mode}`,
    );
    check(
      won.rows[0].attributes.some((attribute) => attribute.key === 'status'),
      'guess-the-player: no status column',
    );
  }

  // Major together: a duo that has played majors is green both ways, a pair
  // that never played at all is red — and nothing is ever amber any more.
  if (teammates) {
    const peterbot = pool.find((p) => p.name === 'Peterbot');
    const pollo = pool.find((p) => p.name === 'Pollo');
    if (peterbot && pollo) {
      const cell = (guess: RosterPlayer, secret: RosterPlayer) =>
        gtp.compare(guess, secret, 'direction', extras).find((a) => a.key === 'together');
      notes.push(`guess-the-player: Pollo on Peterbot reads "${cell(pollo, peterbot)?.display}"`);
      check(cell(pollo, peterbot)?.state === 'hit', 'guess-the-player: Pollo is not green on Peterbot');
      check(cell(peterbot, pollo)?.state === 'hit', 'guess-the-player: Peterbot is not green on Pollo');
      const stranger = pool.find((p) => teammates.together(p.id, peterbot.id) === 0 && p.id !== peterbot.id);
      check(cell(pollo, peterbot)?.display === 'Yes', 'guess-the-player: Pollo on Peterbot is not a plain yes');
      if (stranger) {
        check(cell(stranger, peterbot)?.state === 'miss', `guess-the-player: ${stranger.name} is green on Peterbot`);
      }
    }
  }
  for (const secret of pool.slice(0, 50)) {
    for (const guess of pool.slice(50, 70)) {
      const states = gtp.compare(guess, secret, 'direction', extras).map((a) => a.state as string);
      check(!states.includes('close'), 'guess-the-player: a cell came back amber');
    }
  }

  // Running out of guesses must lose.
  const drawn = deal(pool, [], 'gtp-lose');
  if (drawn) {
    let game = gtp.gameFor(drawn.pick, 'direction');
    const wrong = pool.filter((p: RosterPlayer) => p.id !== drawn.pick.id).slice(0, gtp.MAX_GUESSES);
    for (const player of wrong) game = gtp.submitGuess(game, player);
    check(game.status === 'lost', `guess-the-player: ${gtp.MAX_GUESSES} wrong guesses did not lose`);
  }
}

// ------------------------------------------------ 11b. Random's fame weighting
// Deal 3,000 secrets the way Random does and count the tiers. Each tier is its
// own no-repeat bag, so nobody may come round twice before their tier's bag
// empties, and nobody twice in a row ever.
{
  const pool = gtp.answerable(roster.players);
  let seen: string[] = [];
  const counts: Record<string, number> = { easy: 0, medium: 0, hard: 0 };
  const sinceRefill = new Map<string, Set<string>>();
  let last = '';
  let repeats = 0;
  let backToBack = 0;
  const draws = 3000;
  for (let i = 0; i < draws; i++) {
    const drawn = dealWeighted(pool, seen, (p) => p.tier, RANDOM_MIX, `mix-${i}`);
    if (!drawn) break;
    const tier = drawn.pick.tier;
    counts[tier]++;
    const bag = sinceRefill.get(tier) ?? new Set<string>();
    if (drawn.wrapped) bag.clear();
    if (bag.has(drawn.pick.id)) repeats++;
    bag.add(drawn.pick.id);
    sinceRefill.set(tier, bag);
    if (drawn.pick.id === last) backToBack++;
    last = drawn.pick.id;
    seen = drawn.seen;
  }
  check(repeats === 0, `random mix: ${repeats} players came round twice inside one cycle`);
  check(backToBack === 0, `random mix: ${backToBack} back-to-back repeats`);
  for (const tier of ['easy', 'medium', 'hard'] as const) {
    const share = counts[tier] / draws;
    check(
      Math.abs(share - RANDOM_MIX[tier]) < 0.04,
      `random mix: ${tier} is ${Math.round(share * 100)}% of draws, meant to be ${RANDOM_MIX[tier] * 100}%`,
    );
  }
  notes.push(
    `random mix over ${draws} Guess the Player deals: ` +
      `easy ${Math.round((counts.easy / draws) * 100)}%, medium ${Math.round((counts.medium / draws) * 100)}%, ` +
      `hard ${Math.round((counts.hard / draws) * 100)}% (default choice is ${DEFAULT_POOL.mode})`,
  );
}

// Choose → Europe, any difficulty leans like Random, on Europe's own tiers:
// dealt evenly it was mostly names nobody knows.
{
  const choice: PoolChoice = { ...DEFAULT_POOL, mode: 'custom', region: 'Europe', difficulty: 'any' };
  const players = resolvePool(roster, null, null, choice, gtp.answerable);
  let seen: string[] = [];
  const counts: Record<string, number> = { easy: 0, medium: 0, hard: 0 };
  const draws = 1500;
  for (let i = 0; i < draws; i++) {
    const drawn = dealSecret(players, seen, null, null, choice, `any-${i}`);
    if (!drawn) break;
    counts[drawn.pick.regionTier]++;
    seen = drawn.seen;
  }
  const even = Math.round((100 * players.filter((p) => p.regionTier === 'hard').length) / Math.max(1, players.length));
  const hard = Math.round((100 * counts.hard) / draws);
  check(Math.abs(counts.easy / draws - RANDOM_MIX.easy) < 0.05, `choose any: Europe's Easy is ${Math.round((100 * counts.easy) / draws)}% of draws`);
  notes.push(`choose Europe → any: ${hard}% deep cuts (an even draw would be ${even}%)`);
}

// A guess with no published birthday reads as a blank, never as age 0.
{
  const secret = gtp.answerable(roster.players)[0];
  const ageless = roster.players.find((p) => p.age === null);
  if (secret && ageless) {
    const age = gtp.compare(ageless, secret, 'direction').find((a) => a.key === 'age');
    check(age?.display === '—' && !age.direction, `guess-the-player: ${ageless.name} with no birthday reads "${age?.display}"`);
  }
}

// The Random buttons: something unplayed first, then something only tried, then anything.
{
  const puzzles = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const status: Record<string, PuzzleStatus> = { a: 'won', b: 'tried' };
  const statusOf = (id: string) => status[id] ?? null;
  check(pickFresh(puzzles, statusOf)?.id === 'c', 'progress: Random did not prefer the unplayed puzzle');
  status.c = 'won';
  check(pickFresh(puzzles, statusOf)?.id === 'b', 'progress: Random did not fall back to a tried puzzle');
}

// List: FNCS winners by region are the regional finals, not the venue of a LAN.
if (facts) {
  const lists = buildListCriteria(roster, facts, pools, orgs, teammates);
  const na = lists.find((c) => c.id === 'fncs:North America');
  const kami = roster.players.find((p) => p.name === 'Kami' && p.countryName === 'Poland');
  if (na && kami) {
    check(!na.answers.some((a) => a.id === kami.id), 'list: Kami is an NA FNCS winner for the Raleigh Invitational');
  }
  check(
    !lists.some((c) => c.id.startsWith('won-in-year:') && /title/i.test(c.title)),
    'list: a year list still asks for "a title"',
  );

  // The age lists only hold players with a birthday; Peterbot won at 14.
  const young = lists.find((c) => c.id === 'fncs-age:under:15');
  check(Boolean(young?.answers.some((a) => a.name === 'Peterbot')), 'list: Peterbot is not an FNCS winner before 15');
  for (const c of lists.filter((c) => c.id.startsWith('fncs-age:'))) {
    check(
      c.answers.every((a) => roster.players.find((p) => p.id === a.id)?.birthDate),
      `list: "${c.title}" has a player with no birthday`,
    );
  }
  for (const c of lists.filter((c) => c.id.startsWith('country-lan:'))) {
    const country = c.id.slice('country-lan:'.length);
    check(
      c.answers.every((a) => facts.of(a.id).lanApps > 0 && roster.players.find((p) => p.id === a.id)?.countryName === country),
      `list: "${c.title}" has a player from elsewhere or with no LAN`,
    );
  }

  // The season: the user's worked example is Vico, 1 + 3 + 1 + 3 + 20 = 28, an average of 5.6.
  const season = facts.season;
  if (!season) {
    skipped.push('list: the season lists (facts.json has no season block — run build_data.py)');
  } else {
    const vico = season.results.get('Vic0try0na');
    check(
      vico?.map((r) => r?.finish).join(',') === '1,3,1,3,20',
      `list: Vic0try0na's 2026 finishes are ${vico?.map((r) => r?.finish).join(',')}, not 1,3,1,3,20`,
    );
    const all = lists.find((c) => c.id === `season:${season.year}:all`);
    check(Boolean(all?.answers.some((a) => a.id === 'Vic0try0na')), 'list: Vic0try0na did not play all five');
    // The top tens are Tenaball boards now, not lists.
    check(!lists.some((c) => c.id.startsWith(`season:${season.year}:top`)), 'list: a season top 10 is still a list');
    notes.push(`list: ${all?.title} — ${all?.answers.length} players`);
  }
}
