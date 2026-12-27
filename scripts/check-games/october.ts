import { makeRng } from '@/lib/rng';
import * as curveball from '@/games/curveball/engine';
import * as orgChart from '@/games/org-chart/engine';
import * as contextinho from '@/games/contextinho/engine';
import * as irl from '@/games/irl/engine';
import * as hearts from '@/games/shared/heart-round';
import { LIVES } from '@/games/shared/lives';
import * as transferWindow from '@/games/transfer-window/engine';
import * as whichLobby from '@/games/which-lobby/engine';
import * as rewind from '@/games/rewind/engine';
import { Bios, loadBios } from '@/data/liquipedia/bios';
import { guess as clueGuess, skip as clueSkip, type ClueRound, type Named } from '@/games/shared/clue-round';
import { LEVEL_IDS, levelPlayers, type Level } from '@/games/shared/levels';
import { lobbiesOf, parseLobby, roundLabel } from '@/games/shared/lobbies';
import { check, facts, majors, notes, orgs, roster, skipped, teammates } from './setup';

// ------------------------------------------------------- the October games
// Seven games from the user's 2 Oct 2026 roadmaps, all hidden. Each is dealt
// many times at every level and played through its own engine.
export const bios = await loadBios();
notes.push(
  bios.dated
    ? `bios: bios.json — ${roster.players.filter((p) => bios.realName(p.id)).length} real names, stints for ${roster.players.filter((p) => bios.stintsOf(p.id).length).length} players`
    : 'bios: no bios.json yet — names from players.json, undated stints from orgs.json',
);
if (bios.dated) {
  for (const player of roster.players.slice(0, 2000)) {
    const days = bios.stintsOf(player.id).map((stint) => stint.from ?? stint.to ?? '9999');
    check(days.every((day, i) => i === 0 || days[i - 1] <= day), `bios: ${player.name}'s stints are not oldest first`);
  }
} else {
  skipped.push('bios.json (IRL, Org Chart and Transfer Window play on the fallback; run scripts/build_data.py)');
}

/** A wrong guess for a clue round: anyone but the answer, never the same one twice. */
const wrongs = (secretId: string) => roster.players.filter((p) => p.id !== secretId);

/** Plays a clue round out wrong, and checks it lasts exactly its clues plus spares. */
function checkClueRound<R extends ClueRound<Named, unknown>>(round: R, tag: string, others: Named[]) {
  const expected = Math.max(round.clues.length, round.minGuesses);
  let state = round;
  let made = 0;
  while (state.status === 'playing' && made < expected + 3) state = clueGuess(state, others[made++]);
  check(state.status === 'lost' && made === expected, `${tag}: lost after ${made} wrong guesses, expected ${expected}`);
  const won = clueGuess(clueSkip(round), round.secret);
  check(won.status === 'won' && won.earned === Math.min(2, round.clues.length), `${tag}: the right guess on clue 2 did not win there`);
}

// Curveball: every curve is a run of years, first and last with prize money.
{
  for (const level of LEVEL_IDS) {
    const pool = levelPlayers(roster, level, curveball.eligible);
    check(pool.length >= 50, `curveball ${level}: only ${pool.length} players to deal`);
    const rng = makeRng(`curve-${level}`);
    let years = 0;
    for (let i = 0; i < 40; i++) {
      const secret = pool[Math.floor(rng() * pool.length)];
      const game = curveball.createGame(secret);
      const points = game.clues;
      years += points.length;
      const tag = `curveball ${level} ${secret.name}`;
      check(points.length >= curveball.MIN_YEARS, `${tag}: a curve of ${points.length} years`);
      check(points[0].earnings > 0 && points[points.length - 1].earnings > 0, `${tag}: the curve starts or ends on an empty year`);
      check(points.every((p, j) => j === 0 || p.year === points[j - 1].year + 1), `${tag}: the years are not consecutive`);
      check(
        points.every((p) => p.earnings === (secret.earningsByYear[p.year] ?? 0)),
        `${tag}: a year's prize money is not the roster's`,
      );
      if (i < 3) checkClueRound(game, tag, wrongs(secret.id));
    }
    notes.push(`curveball ${level}: ${pool.length} players, curves of ${(years / 40).toFixed(1)} years on average`);
  }

  // The axis: fixed, rising, room for the richest year, $500K and $600K apart,
  // and the small earners still off the floor.
  const { heightOf, AXIS } = curveball;
  const grid = [0, 50, 100, 500, 1_000, 5_000, 20_000, 100_000, 500_000, 999_999, 1_000_000, 1_000_001, 2_000_000, 5_000_000];
  check(heightOf(0) === 0 && Math.abs(heightOf(AXIS.max) - 1) < 1e-9, 'curveball: the axis does not run from $0 to its top');
  check(grid.every((v, i) => i === 0 || heightOf(v) > heightOf(grid[i - 1])), 'curveball: the axis does not rise with the money');
  const richest = Math.max(...roster.players.flatMap((p) => Object.values(p.earningsByYear)));
  check(richest <= AXIS.max, `curveball: a year of ${richest} is off the top of the axis`);
  const apart = heightOf(600_000) - heightOf(500_000);
  check(apart >= 0.04, `curveball: $500K and $600K only ${(apart * 100).toFixed(1)}% of the height apart`);
  check(heightOf(1_000) >= 0.08, `curveball: a $1K year sits ${(heightOf(1_000) * 100).toFixed(1)}% up`);
  const hard = levelPlayers(roster, 'hard', curveball.eligible);
  const paid = hard.flatMap((p) => curveball.curveOf(p).map((pt) => pt.earnings)).filter((v) => v > 0);
  const floored = paid.filter((v) => heightOf(v) < 0.05).length / paid.length;
  const peaks = hard.map((p) => heightOf(Math.max(...curveball.curveOf(p).map((pt) => pt.earnings)))).sort((a, b) => a - b);
  const medianPeak = peaks[Math.floor(peaks.length / 2)];
  check(floored < 0.1, `curveball hard: ${(floored * 100).toFixed(1)}% of paid years sit on the floor`);
  check(medianPeak >= 0.12, `curveball hard: the typical curve peaks only ${(medianPeak * 100).toFixed(0)}% up`);
  notes.push(
    `curveball axis: $500K–$600K ${(apart * 100).toFixed(1)}% of the height apart, $1K ${(heightOf(1_000) * 100).toFixed(0)}% up; ` +
      `Hard: ${(floored * 100).toFixed(1)}% of paid years within 5% of the floor, the typical curve peaks ${(medianPeak * 100).toFixed(0)}% up`,
  );
}

// Org Chart: famous players never open a round, and the facts are hints for a heart each.
if (orgs) {
  const sizes: string[] = [];
  for (const level of LEVEL_IDS) {
    const pool = orgChart.orgPool(orgs, roster, level);
    check(pool.length >= Math.min(orgChart.LEVELS[level].top, 100), `org-chart ${level}: only ${pool.length} orgs`);
    sizes.push(`${level} ${pool.length}`);
    for (let i = 0; i < 30; i++) {
      const org = pool[i % pool.length];
      for (const style of ['dates', 'joined', 'names'] as const) {
        const game = orgChart.createGame(org, roster, bios, style, `oc-${level}-${i}`);
        const tag = `org-chart ${level} ${org.name}`;
        const players = game.clues.map((c) => c.player);
        check(players.length >= orgChart.MIN_MEMBERS, `${tag}: only ${players.length} player clues`);
        check(new Set(players.map((p) => p.id)).size === players.length, `${tag}: a player twice`);
        const famous = [...players].sort((a, b) => b.earnings - a.earnings).slice(0, orgChart.HELD_BACK);
        const firstThree = game.clues.slice(0, orgChart.OPENING);
        // The org's two best-known players overall are the ones held back.
        check(
          !firstThree.some((c) => famous.includes(c.player) && players.length > orgChart.OPENING + orgChart.HELD_BACK),
          `${tag}: a famous player in the first three clues`,
        );
        check(bios.dated || game.style === 'names', `${tag}: dates without dated stints`);
        if (i > 0 || style !== 'dates') continue;
        const others = orgs.orgs.filter((o) => o.id !== org.id);
        const after = (n: number) => others.slice(0, n).reduce((state, o) => hearts.submitGuess(state, o), game);
        check(after(LIVES - 1).status === 'playing' && hearts.heartsLeft(after(LIVES - 1)) === 1, `${tag}: a round ended before its hearts`);
        check(after(LIVES).status === 'lost' && orgChart.record(after(LIVES)).outcome === 'lost', `${tag}: a round outlived its hearts`);
        check(hearts.submitGuess(after(LIVES - 1), org).status === 'won', `${tag}: the last heart cannot win`);
        const told = orgChart.FACT_IDS.reduce((state, id) => orgChart.takeHint(state, id), game);
        check(told.hints.length >= 2 && hearts.heartsLeft(told) === LIVES - told.hints.length && told.revealed === 1, `${tag}: the hints are not a heart each`);
        check(orgChart.takeHint(told, told.hints[0]) === told, `${tag}: a hint sold twice`);
        check(orgChart.takeHint(after(LIVES - 1), 'region').hints.length === 0, `${tag}: a hint was sold for the last heart`);
      }
    }
    // A full hand wherever the org has the players for it.
    const onRoster = new Set(roster.players.map((p) => p.id));
    let eight = 0;
    for (const org of pool) {
      const members = new Set([...org.ever, ...bios.membersOf(org.id).keys()].filter((id) => onRoster.has(id))).size;
      const game = orgChart.createGame(org, roster, bios, 'names', `oc-full-${org.id}`);
      const tag = `org-chart ${level} ${org.name}`;
      const players = game.clues.length;
      check(players === Math.min(orgChart.PLAYER_CLUES, members), `${tag}: ${players} player clues from ${members} players`);
      if (players === orgChart.PLAYER_CLUES) eight++;
    }
    notes.push(`org-chart ${level}: ${eight} of ${pool.length} orgs get ${orgChart.PLAYER_CLUES} players`);
  }
  notes.push(`org-chart: orgs per level — ${sizes.join(', ')}`);
}

// Contextinho: the secret is #1, the ranks are a permutation, and a hint halves your best.
// Every Easy secret, because the partners the user called the biggest clues
// (14 Oct 2026) are promised a place near the top on the default weights.
if (teammates) {
  const context = { teammates, orgs, facts, majors };
  const pool = levelPlayers(roster, 'easy', contextinho.eligible(teammates));
  check(pool.length >= 50, `contextinho easy: only ${pool.length} players`);
  let mateRank = 0;
  let tried = 0;
  const partnerRanks: number[] = [];
  for (const secret of pool) {
    const ranking = contextinho.rankAll(secret, roster.players, contextinho.DEFAULT_WEIGHTS, context);
    const ranks = [...ranking.values()].map((s) => s.rank).sort((a, b) => a - b);
    check(ranking.get(secret.id)?.rank === 1, `contextinho: ${secret.name} is not #1 against themselves`);
    check(ranks.every((r, i) => r === i + 1), `contextinho: ${secret.name}'s ranks are not 1..${ranks.length}`);
    const [mate] = teammates.matesOf(secret.id).filter(([id]) => ranking.has(id));
    if (mate) {
      mateRank += ranking.get(mate[0])!.rank;
      tried++;
    }
    // An FNCS won together lands in the hot band (top 25), two or more in the top 10.
    for (const [id, titles] of facts?.fncsTitlesWith(secret.id) ?? []) {
      const entry = ranking.get(id);
      if (!entry) continue;
      partnerRanks.push(entry.rank);
      const bound = titles >= 2 ? 10 : 25;
      check(entry.rank <= bound, `contextinho: ${secret.name}'s FNCS partner ${entry.player.name} (${titles} together) ranks #${entry.rank}, not top ${bound}`);
    }
    for (const entry of ranking.values()) {
      // Teammates at two big events, or on a podium at one (a full `stage`), are in the top 10.
      if (entry.rank > 1 && entry.parts.stage === 1) {
        check(entry.rank <= 10, `contextinho: ${entry.player.name}, ${secret.name}'s partner at two big events or on a podium, ranks #${entry.rank}`);
      }
      // A big event won together — a World Cup, a Globals — is one of the three closest (#2–#4).
      if (entry.rank > 1 && entry.parts.champions >= 1) {
        check(entry.rank <= 4, `contextinho: ${entry.player.name}, who won a big event with ${secret.name}, ranks #${entry.rank}`);
      }
      // And the top 3 is never someone the secret has not played with.
      if (entry.rank > 1 && entry.rank <= 3 && entry.parts.teammates === 0 && entry.parts.titles === 0 && entry.parts.stage === 0) {
        check(false, `contextinho: ${entry.player.name} is #${entry.rank} for ${secret.name} without ever teaming up`);
      }
    }
    let game = contextinho.createGame(secret);
    game = contextinho.submitGuess(game, pool.find((p) => p.id !== secret.id && p.region !== secret.region) ?? roster.players[0]);
    const before = Math.min(...game.guesses.map((g) => ranking.get(g.player.id)!.rank));
    const hint = contextinho.hintFor(game, ranking, ranking.size);
    if (hint && before > 2) {
      const after = ranking.get(hint.id)!.rank;
      check(after < before && after >= Math.floor(before / 2), `contextinho: a hint from #${before} gave #${after}`);
    }
    game = contextinho.submitGuess(game, secret);
    check(game.status === 'won', `contextinho: guessing ${secret.name} did not win`);
  }
  // The weights matter: with only country on, everyone from the secret's country outranks everyone else,
  // and their neighbours in the same scene (Canada for an American) come straight after.
  const secret = pool[0];
  const countryOnly = Object.fromEntries(
    contextinho.ATTRIBUTES.map((a) => [a.id, a.id === 'country' ? 1 : 0]),
  ) as contextinho.Weights;
  const byCountry = contextinho.rankAll(secret, roster.players, countryOnly, context);
  const others = roster.players.filter((p) => p.id !== secret.id);
  const compatriots = others.filter((p) => p.country === secret.country);
  const neighbours = others.filter((p) => p.country !== secret.country && contextinho.countryCloseness(secret.country, p.country) > 0);
  const worstCompatriot = Math.max(...compatriots.map((p) => byCountry.get(p.id)!.rank));
  check(worstCompatriot === compatriots.length + 1, `contextinho: with country alone, a compatriot of ${secret.name} ranks ${worstCompatriot}`);
  check(neighbours.length > 0, `contextinho: ${secret.name} (${secret.country}) has no neighbouring scene`);
  const worstNeighbour = Math.max(...neighbours.map((p) => byCountry.get(p.id)!.rank));
  check(worstNeighbour === compatriots.length + neighbours.length + 1, `contextinho: with country alone, a neighbour of ${secret.name} ranks ${worstNeighbour}`);
  check(contextinho.countryCloseness('LV', 'EE') === contextinho.countryCloseness('DE', 'AT') && contextinho.countryCloseness('FR', 'BR') === 0, 'contextinho: the scenes are not as documented');
  // Outside a scene, distance: Germany and Poland are close, Portugal and Russia are not.
  const dePl = contextinho.countryCloseness('DE', 'PL');
  check(dePl > 0.25 && dePl < 0.5 && contextinho.countryCloseness('PT', 'RU') === 0, `contextinho: distance reads DE–PL ${dePl.toFixed(2)}`);
  notes.push(
    `contextinho: ${pool.length} Easy secrets; their top teammate ranks #${(mateRank / Math.max(1, tried)).toFixed(1)} on average` +
      (partnerRanks.length ? `, an FNCS-winning partner #${(partnerRanks.reduce((a, b) => a + b, 0) / partnerRanks.length).toFixed(1)} (worst #${Math.max(...partnerRanks)})` : ''),
  );
}

// IRL: a file opens on the real name and ends on the handle's shape.
{
  for (const level of LEVEL_IDS) {
    const pool = levelPlayers(roster, level, irl.eligible(bios));
    check(pool.length >= (level === 'easy' ? 80 : 300), `irl ${level}: only ${pool.length} players with a real name`);
    const byId = new Map(roster.players.map((p) => [p.id, p]));
    for (const secret of pool.slice(0, 30)) {
      const game = irl.createGame(secret, bios, { orgs, teammates, majors }, byId);
      const tag = `irl ${level} ${secret.name}`;
      check(game.clues[0].id === 'name' && game.clues[0].value === bios.realName(secret.id), `${tag}: does not open on the real name`);
      const last = game.clues[game.clues.length - 1];
      check(last.id === 'handle', `${tag}: does not end on the handle`);
      check(
        last.value.split(' ').filter((c) => c === '_').length === [...secret.name].slice(1).filter((c) => /[\p{L}\p{N}]/u.test(c)).length,
        `${tag}: the handle shape "${last.value}" has the wrong number of blanks`,
      );
      const key = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
      check(key(game.clues[0].value) !== key(secret.name), `${tag}: the real name is the handle`);
    }
    notes.push(`irl ${level}: ${pool.length} players with a real name`);
  }
  check(irl.handleShape('Bugha') === 'B _ _ _ _', `irl: Bugha's shape reads "${irl.handleShape('Bugha')}"`);
}

// Transfer Window: three orgs or more, oldest first, no crest twice in a row,
// five hearts and three facts to ask for.
{
  for (const level of LEVEL_IDS) {
    const pool = levelPlayers(roster, level, transferWindow.eligible(bios));
    check(pool.length >= 40, `transfer-window ${level}: only ${pool.length} players`);
    for (const secret of pool) {
      const game = transferWindow.createGame(secret, bios, orgs, facts);
      const cards = game.clues;
      const tag = `transfer-window ${level} ${secret.name}`;
      check(cards.length >= transferWindow.MIN_ORGS && cards.length <= transferWindow.MAX_CARDS, `${tag}: ${cards.length} cards`);
      check(cards.every((card, i) => card.org !== cards[i - 1]?.org), `${tag}: the same organisation twice in a row`);
      check(cards.every((card) => card.days === null || card.days >= 0), `${tag}: less than no time at an org`);
      if (game.mode === 'timeline') {
        const days = cards.flatMap((card) => card.from ?? []);
        check(days.every((day, i) => i === 0 || days[i - 1] <= day), `${tag}: the timeline is not oldest first`);
      } else {
        check(new Set(cards.map((card) => card.org)).size === cards.length, `${tag}: an org twice without dates`);
      }
    }
    notes.push(`transfer-window ${level}: ${pool.length} players with ${transferWindow.MIN_ORGS}+ orgs`);
  }
  check(transferWindow.lengthOf(1374) === '3y 9m', `transfer-window: Bugha's Sentinels stint reads ${transferWindow.lengthOf(1374)}`);

  // One signing Liquipedia lists twice is one card; coming straight back is one card of two spells.
  const [who] = levelPlayers(roster, 'easy', transferWindow.eligible(bios));
  const made = (stints: [string, string | null, string | null][]) =>
    transferWindow.createGame(who, new Bios(new Map(), new Map([[who.id, stints.map(([org, from, to]) => ({ org, from, to }))]]), true, null), null, null).clues;
  const psq = made([['A', '2021-01-01', '2021-06-01'], ['PSQ', '2022-01-10', '2022-05-01'], ['PSQ', null, '2022-05-01'], ['B', '2022-06-01', '2022-09-01']]);
  check(psq.length === 3 && psq[1].from === '2022-01-10' && psq[1].to === '2022-05-01' && psq[1].spells === 1, `transfer-window: a signing listed twice reads ${JSON.stringify(psq)}`);
  const back = made([['A', '2021-01-01', '2021-02-01'], ['A', '2021-06-01', '2021-07-01'], ['B', '2022-01-01', '2022-02-01'], ['A', '2022-03-01', '2022-04-01']]);
  check(back.length === 3 && back[0].spells === 2 && Math.round(back[0].days ?? 0) === 61, `transfer-window: a player who came straight back reads ${JSON.stringify(back)}`);

  const hand = transferWindow.createGame(who, bios, orgs, facts);
  const wrong = roster.players.filter((p) => p.id !== who.id);
  const after = (n: number) => wrong.slice(0, n).reduce((state, p) => hearts.submitGuess(state, p), hand);
  check(after(LIVES - 1).status === 'playing' && hearts.heartsLeft(after(LIVES - 1)) === 1, 'transfer-window: a round ended before its hearts');
  check(after(LIVES).status === 'lost' && transferWindow.record(after(LIVES)).outcome === 'lost', 'transfer-window: a round outlived its hearts');
  check(hearts.submitGuess(after(LIVES - 1), who).status === 'won', 'transfer-window: the last heart cannot win');
  const told = transferWindow.FACT_IDS.reduce((state, id) => transferWindow.takeHint(state, id), hand);
  check(hearts.heartsLeft(told) === LIVES - told.hints.length && told.hints.length >= 2 && told.revealed === 1, 'transfer-window: the hints are not a heart each');
  check(transferWindow.takeHint(told, 'titles') === told, 'transfer-window: a hint sold twice');
  check(transferWindow.takeHint(after(LIVES - 1), 'titles').hints.length === 0, 'transfer-window: a hint was sold for the last heart');
}

// Which Lobby?: the leaderboard climbs to the winner, every finisher typable.
if (majors) {
  const lobbies = lobbiesOf(majors);
  check(lobbies.every((l) => l.round && l.label), 'which-lobby: a lobby with no round');
  const keys = new Set(lobbies.map((l) => `${l.year}|${l.round}|${l.variant}`));
  check(keys.size === lobbies.length, `which-lobby: ${lobbies.length - keys.size} lobbies share a round and region`);
  check(parseLobby('FNCS 2023 - Major 2:  Europe - Grand Finals').round === 'FNCS 2023 - Major 2', 'which-lobby: Major 2 parses wrong');
  check(roundLabel('C2S1: FNCS') === 'C2S1' && roundLabel('FNCS: Chapter 2 Season 2') === 'C2S2', 'which-lobby: round labels wrong');
  const byId = new Map(roster.players.map((p) => [p.id, p]));
  // A finisher is a whole team: as many players as the format says, read here
  // from Liquipedia's label rather than from the engine.
  const TEAM: Record<string, number> = { Solo: 1, Duo: 2, Trio: 3, Squad: 4 };
  check(lobbies.every((l) => l.mode && TEAM[l.mode]), 'which-lobby: a lobby with no known format');
  for (const level of LEVEL_IDS) {
    const pool = whichLobby.lobbiesFor(majors, level);
    check(pool.length >= (level === 'easy' ? 60 : 100), `which-lobby ${level}: only ${pool.length} lobbies`);
    let clues = 0;
    for (const [i, lobby] of pool.entries()) {
      const team = TEAM[lobby.mode ?? ''];
      const whole = (f: { players: readonly unknown[] }) => f.players.length === team;
      for (let seed = 0; seed < 3; seed++) {
        const game = whichLobby.createGame(lobby, majors, byId, level, `wl-${i}-${seed}`);
        const places = game.clues.map((f) => f.placement);
        const tag = `which-lobby ${level} ${lobby.name}`;
        if (seed === 0) clues += places.length;
        check(places.length >= 4, `${tag}: only ${places.length} finishers`);
        check(places.every((p, j) => j === 0 || p < places[j - 1]), `${tag}: the finishers do not climb (${places.join(', ')})`);
        const broken = game.clues.find((f) => !whole(f));
        check(!broken, `${tag}: ${broken && whichLobby.finisherName(broken)} at ${broken?.placement} is not a whole ${lobby.mode}`);
        check(
          places[places.length - 1] === 1 || !majors.fieldOf(lobby.name).some((f) => f.placement === 1 && whole(f) && f.players.every((id) => byId.has(id))),
          `${tag}: the winner is not the last clue`,
        );
        if (i === 0 && seed === 0) checkClueRound(game, tag, pool.filter((l) => l.name !== lobby.name).map(whichLobby.asNamed));
      }
    }
    notes.push(`which-lobby ${level}: ${pool.length} lobbies, ${(clues / pool.length).toFixed(2)} finishers each`);
  }
  const [a, b] = [lobbies[2], lobbies[lobbies.length - 1]];
  check(whichLobby.compare(b, a).when === 'earlier' && whichLobby.compare(a, b).when === 'later', 'which-lobby: earlier and later are the wrong way round');
}

// Rewind: deals of the right size, far enough apart, with no year in the words,
// every kind turning up, and no kind, player or org filling a deal.
if (facts) {
  const moments = rewind.allMoments({ roster, facts, bios, orgs, majors });
  const kinds = new Map<string, number>();
  for (const m of moments) kinds.set(m.kind, (kinds.get(m.kind) ?? 0) + 1);
  // Every kind the files on disk can date: duos need career_path.json, the stints bios.json.
  const expected: rewind.MomentKind[] = ['lan-win', 'first-title', 'title', 'round', 'chapter', 'first-final', 'first-money', 'best-year'];
  if (majors) expected.push('duo');
  if (orgs?.orgs.some((org) => org.founded)) expected.push('founded');
  if (orgs && bios.dated) expected.push('signing', 'departure', 'org-title');
  const missing = expected.filter((kind) => !kinds.has(kind));
  check(missing.length === 0, `rewind: no ${missing.join(', ')} moments`);
  check(
    moments.every((m) => !m.wholeYear || (/^\d{4}-01-01$/.test(m.date) && /^\d{4}$/.test(rewind.when(m)))),
    'rewind: a prize-money moment is dated finer than its year',
  );
  // A season's FNCS says the season: where Liquipedia's own name has one, the dates agree with it.
  for (const [{ name, date }] of facts.fncsRounds) {
    const named = /^C(\d+)S(\d+):|Chapter (\d+) Season (\d+)/.exec(name);
    const text = moments.find((m) => m.id === `round:${date}`)?.text;
    if (named) check(text === `The Chapter ${named[1] ?? named[3]} Season ${named[2] ?? named[4]} FNCS finals are played`, `rewind: ${name} reads "${text}"`);
    else if (/Major \d/.test(name)) check(/Chapter [4-9] Season \d FNCS/.test(text ?? ''), `rewind: ${name} reads "${text}"`);
  }
  const tierOf = new Map(roster.players.map((p) => [p.id, p.tier]));
  const most = (ids: string[]) => Math.max(0, ...[...new Set(ids)].map((id) => ids.filter((other) => other === id).length));
  for (const level of LEVEL_IDS) {
    const config = rewind.LEVELS[level];
    const pileKinds = new Set(moments.filter((m) => config.tiers.includes(m.tier) && config.kinds.includes(m.kind)).map((m) => m.kind));
    const perKind = Math.max(2, Math.ceil(config.size / pileKinds.size));
    const seen = new Set<string>();
    let built = 0;
    for (let seed = 0; seed < 40; seed++) {
      const hand = rewind.deal(moments, level, makeRng(`rw-${level}-${seed}`));
      if (!hand) continue;
      built++;
      const tag = `rewind ${level} deal ${seed}`;
      for (const m of hand) seen.add(m.kind);
      check(hand.length === config.size, `${tag}: ${hand.length} moments`);
      // Every pair, not just neighbours: a prize-money year spans 365 days.
      check(
        hand.every((m, i) => i === 0 || hand[i - 1].date < m.date) &&
          hand.every((m, i) => hand.every((o, j) => j <= i || rewind.daysApart(m, o) >= config.gapDays)),
        `${tag}: two moments closer than ${config.gapDays} days`,
      );
      check(hand.every((m) => !/\b(19|20)\d\d\b/.test(m.text)), `${tag}: a moment gives its year away — "${hand.find((m) => /\b(19|20)\d\d\b/.test(m.text))?.text}"`);
      check(hand.every((m) => config.tiers.includes(m.tier) && config.kinds.includes(m.kind)), `${tag}: a moment from outside the level`);
      check(most(hand.map((m) => m.kind)) <= perKind, `${tag}: more than ${perKind} of one kind`);
      check(most(hand.flatMap((m) => [...m.players, ...m.orgs])) <= 2, `${tag}: more than two about one player or org`);
      check(hand.filter((m) => m.kind === 'round' || m.kind === 'chapter').length <= 3, `${tag}: more than three chapter numbers`);
      check(hand.filter((m) => m.wholeYear).length <= 2, `${tag}: more than two prize-money years`);
      // Easy is famous names: every player it names is Easy tier. A LAN win is
      // Easy for the event, whoever won it, as it always was.
      if (level === 'easy') {
        const unknown = hand.find((m) => m.kind !== 'lan-win' && m.players.some((id) => tierOf.get(id) !== 'easy'));
        check(!unknown, `${tag}: "${unknown?.text}" is about a player outside the Easy tier`);
      }
      let game = rewind.createGame(hand, level, `rw-${seed}`);
      check(rewind.inPlace(game) <= 1, `${tag}: starts with ${rewind.inPlace(game)} in place`);
      // Solve by swapping each place's right moment in.
      for (let i = 0; i < hand.length; i++) {
        const j = game.order.findIndex((m) => m.id === hand[i].id);
        game = rewind.swap(game, i, j);
      }
      check(rewind.check(game).status === 'won', `${tag}: the right order did not win`);
    }
    check(built === 40, `rewind ${level}: only ${built} of 40 deals`);
    const unseen = [...pileKinds].filter((kind) => !seen.has(kind));
    check(unseen.length === 0, `rewind ${level}: no ${unseen.join(', ')} in 40 deals`);
    notes.push(`rewind ${level}: ${built}/40 deals of ${config.size}, ${config.gapDays}+ days apart, ${seen.size} kinds seen`);
  }
  notes.push(`rewind: ${moments.length} moments — ${[...kinds].map(([k, n]) => `${k} ${n}`).join(', ')}`);
  // Lives: Medium and Hard end on the second imperfect check, a locked moment stays put.
  const hand = rewind.deal(moments, 'medium', makeRng('rw-lives'))!;
  const unsorted = (level: Level) => {
    let game = rewind.createGame(hand, level, 'lives');
    if (rewind.inPlace(game) === hand.length) game = rewind.swap(game, 0, 1);
    return game;
  };
  const hard = rewind.check(unsorted('hard'));
  check(hard.status === 'playing' && hard.lives === 1, 'rewind: hard lost on the first imperfect check');
  const medium = rewind.check(unsorted('medium'));
  check(medium.status === 'playing' && medium.lives === 1, 'rewind: medium lost on the first imperfect check');
  const lockedAt = medium.order.findIndex((m) => medium.locked.has(m.id));
  if (lockedAt >= 0) check(rewind.swap(medium, lockedAt, (lockedAt + 1) % hand.length) === medium, 'rewind: a locked moment moved');
}
