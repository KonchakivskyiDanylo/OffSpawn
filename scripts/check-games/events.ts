import { membersOf } from '@/data/liquipedia/rankings';
import { dealInTurn } from '@/games/shared/rotation';
import { TERMS, termsIn, type TermId } from '@/games/shared/glossary';
import { buildCriteria, type CriteriaSource } from '@/games/shared/criteria';
import { makeRng } from '@/lib/rng';
import * as hl from '@/games/higher-lower/engine';
import * as wordle from '@/games/wordle/engine';
import * as whoAreYa from '@/games/who-are-ya/engine';
import * as tenaball from '@/games/tenaball/engine';
import { buildCriteria as buildListCriteria, buildPoolCriteria } from '@/games/list/criteria';
import { fieldBoards, FIELD_POOLS, finalFields, poolBoards } from '@/games/tenaball/pool-boards';
import { socialBoards } from '@/games/tenaball/social-boards';
import * as griefer from '@/games/impostor/engine';
import * as ttt from '@/games/tic-tac-toe/engine';
import * as connections from '@/games/connections/engine';
import * as gtp from '@/games/guess-the-player/engine';
import * as pyramid from '@/games/pyramid/engine';
import { check, facts as factsFile, majors as majorsFile, notes, orgs, pools, roster, skipped, socials, teammates as teammatesFile } from './setup';
import { checkHigherLower } from './higher-lower';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;
const majors = majorsFile;
const teammates = teammatesFile;

// ------------------------------------------------------------ 12. event pools
if (pools.pools.length > 0) {
  const byId = new Map(roster.players.map((p) => [p.id, p]));
  for (const pool of pools.pools) {
    const playable = pool.players.filter((id) => byId.has(id));
    notes.push(`pool ${pool.label}: ${playable.length} of ${pool.players.length} playable`);
    check(playable.length >= 20, `pools: ${pool.label} only has ${playable.length} playable players`);
  }

  for (const pool of pools.pools) {
    const field = pool.players.flatMap((id) => byId.get(id) ?? []);
    const year = pool.date.slice(0, 4);

    // Tenaball: one heading, and the planned boards first and in order. A board
    // the field cannot fill is dropped, so this checks order, not presence.
    const boards = poolBoards(pool, field, facts, orgs);
    check(new Set(boards.map((b) => b.group)).size === 1, `event ${pool.label}: field boards under several headings`);
    const planned = ['earnings', 'youngest', 'earnings-least', 'fncs', 'earnings:Europe', 'countries',
      'earnings-year', 'oldest', 'orgs', 'earnings:North America', 'lans', 'fncs-apps'];
    const at = planned.map((id) => boards.findIndex((b) => b.id === `pool:${pool.id}:${id}`)).filter((i) => i >= 0);
    check(at.every((index, i) => i === 0 || index > at[i - 1]), `event ${pool.label}: field boards out of order`);
    check(at.length >= 10, `event ${pool.label}: only ${at.length} of the ${planned.length} planned boards built`);
    notes.push(`event ${pool.label}: ${boards.length} Tenaball boards, ${at.length} of ${planned.length} planned`);

    // A field of several finals (31 Oct 2026): every player in one final, and
    // each final's boards under a heading of their own after the whole field's.
    const finals = finalFields(pool, field);
    if (pool.events && pool.events.length > 1) {
      check(finals.length === pool.events.length, `event ${pool.label}: ${finals.length} of ${pool.events.length} finals split out (no "finals" in pools.json?)`);
      const split = finals.reduce((sum, final) => sum + final.players.length, 0);
      check(split === field.length, `event ${pool.label}: ${split} of ${field.length} players placed in a final`);
      check(finals.every((final) => !/^North America /.test(final.region)), `event ${pool.label}: a final reads ${finals.map((f) => f.region).join(', ')}`);
    }
    if (FIELD_POOLS.includes(pool.id) && finals.length > 0) {
      const shown = fieldBoards(pools, roster, facts, orgs);
      const groups = [...new Set(shown.map((b) => b.group))];
      check(groups.length === finals.length + 1 && groups[0] === pool.label, `event ${pool.label}: field headings read ${groups.join(' | ')}`);
      check(new Set(shown.map((b) => b.id)).size === shown.length, `event ${pool.label}: two field boards share an id`);
      check(!shown.some((b) => /:earnings:(Europe|North America)$/.test(b.id)), `event ${pool.label}: the European and North American boards are still beside the finals'`);
      const thin = finals.filter((final) => !shown.some((b) => b.group === final.pool.label && b.id.endsWith(':youngest')));
      check(thin.length === 0, `event ${pool.label}: no youngest board for ${thin.map((f) => f.region).join(', ')}`);
      notes.push(`event ${pool.label}: ${shown.length} field boards — ` + groups.map((g) => `${g.replace(`${pool.label} `, '')} ${shown.filter((b) => b.group === g).length}`).join(', '));
    }

    // The results boards, once the event has been played: standings in place
    // order, every team slot closable by naming its players, and the two
    // seeded boards only from a file that carries earnings from before.
    if (Object.keys(pool.placements ?? {}).length > 0) {
      const playable = (board: (typeof boards)[number]) => {
        let game = tenaball.createGame(board, 'hard');
        for (const row of board.rows) {
          for (const member of membersOf(row)) game = tenaball.applyGuess(game, member.key, member.label).state;
        }
        return game.status === 'won';
      };
      const results = boards.find((b) => b.id === `pool:${pool.id}:results`);
      check(Boolean(results), `event ${pool.label}: the results are in but there is no top 10 board`);
      if (results) {
        check(
          results.rows.every((row, i) => row.value === i + 1),
          `event ${pool.label}: the top 10 reads ${results.rows.map((row) => row.value).join(', ')}`,
        );
        check(playable(results), `event ${pool.label}: the top 10 cannot be completed`);
      }
      const seeded = ['upsets', 'disappointments'].map((id) => boards.find((b) => b.id === `pool:${pool.id}:${id}`));
      if (pool.earningsBefore) {
        check(seeded.every(Boolean), `event ${pool.label}: earnings from before are in but a seeded board is missing`);
        for (const board of seeded) {
          if (!board) continue;
          check(board.rows.every((row) => row.value > 0), `event ${pool.label}: ${board.title} has a row that moved no places`);
          check(playable(board), `event ${pool.label}: ${board.title} cannot be completed`);
        }
        const [upset, flop] = seeded.map((board) => board?.rows[0]);
        notes.push(
          `event ${pool.label}: biggest upset ${upset?.label} ${upset?.display}, biggest disappointment ${flop?.label} ${flop?.display}`,
        );
      } else {
        check(seeded.every((board) => !board), `event ${pool.label}: seeded boards without earnings from before`);
        notes.push(`event ${pool.label}: no earnings from before the event yet — upsets and disappointments wait for cell 5`);
      }
    }

    // List: the planned lists, and the two answered with names that are not
    // players search a population wider than their answers.
    if (facts) {
      const lists = buildPoolCriteria(pool, field, facts, orgs, roster.players);
      const ids = lists.map((c) => c.id.replace(`pool:${pool.id}:`, ''));
      for (const id of ['region:Europe', `fncs-${year}`, 'region:North America', 'orgs', 'region:South America',
        'countries', 'region:Middle East', 'fncs', 'region:Asia-Oceania']) {
        check(ids.includes(id), `event ${pool.label}: no "${id}" list`);
      }
      check(ids.some((id) => id.startsWith('also:')), `event ${pool.label}: no "also played the last LAN" list`);
      const firstLan = lists.find((c) => c.id === `pool:${pool.id}:first-lan`);
      const lansBefore = facts.events.filter((event) => event.lan && event.date < pool.date);
      if (firstLan) {
        check(
          firstLan.answers.every((a) => lansBefore.every((event) => !facts.playedAt(event.index).has(a.id))),
          `event ${pool.label}: a "first LAN" answer played an earlier LAN`,
        );
        notes.push(`event ${pool.label}: ${firstLan.answers.length} qualifiers at their first LAN (${lansBefore.length} LANs before it)`);
      } else {
        check(lansBefore.length === 0, `event ${pool.label}: no "first LAN" list`);
      }
      for (const list of lists.filter((c) => c.pool)) {
        const searchable = new Set(list.pool!.map((entry) => entry.id));
        check(list.answers.every((a) => searchable.has(a.id)), `event ${pool.label}: "${list.title}" has an answer you cannot type`);
        check(list.pool!.length > list.answers.length * 2, `event ${pool.label}: "${list.title}" searches little more than its answers`);
      }
      notes.push(`event ${pool.label}: ${lists.length} List lists — ${lists.slice(0, 4).map((c) => c.title).join('; ')}…`);
    }

    // The secret-player games: regions in turn, so any run of as many deals as
    // there are regions shows every one of them.
    const regions = new Set(field.map((p) => p.region ?? ''));
    let seen: string[] = [];
    const dealt: string[] = [];
    const rng = makeRng(`turns-${pool.id}`);
    for (let i = 0; i < regions.size * 4; i++) {
      const drawn = dealInTurn(field, seen, (p) => p.region ?? '', rng)!;
      seen = drawn.seen;
      dealt.push(drawn.pick.region ?? '');
    }
    for (let i = 0; i + regions.size <= dealt.length; i += regions.size) {
      const window = new Set(dealt.slice(i, i + regions.size));
      check(window.size === regions.size, `event ${pool.label}: deals ${i + 1}-${i + regions.size} miss a region`);
    }

    // Higher or Lower leans to the region it has shown least; measured against
    // the same runs without the lean.
    const spread = (on: boolean) => {
      let total = 0;
      for (let run = 0; run < 5; run++) {
        let state = hl.createGame(field, 'earnings', 'easy', `spread-${run}`, on);
        const shown = new Set<string>();
        while (state && state.status === 'playing' && hl.roundOf(state) <= 12) {
          shown.add(state.challenger.region ?? '');
          state = hl.nextRound(hl.submitAnswer(state, hl.correctAnswer(state)));
        }
        total += shown.size;
      }
      return total / 5;
    };
    const [flat, leaned] = [spread(false), spread(true)];
    check(leaned >= flat, `event ${pool.label}: Higher or Lower's region lean shows fewer regions (${leaned} vs ${flat})`);
    notes.push(`event ${pool.label}: Higher or Lower shows ${leaned.toFixed(1)} regions in 12 rounds with the lean, ${flat.toFixed(1)} without`);

    // Higher or Lower's Placement, once the event's results are in.
    if (Object.keys(pool.placements ?? {}).length > 0) {
      checkHigherLower(hl.withPlacements(field, pool.placements), 'placement', `placement at ${pool.label}`);
    } else {
      notes.push(`event ${pool.label}: no results yet — Higher or Lower's Placement is greyed out`);
    }

    // Every game deals the whole field where the data allows: a qualifier is
    // never left out for falling short of a minimum the roster uses. Career
    // Path can only once cell 7 has written its short careers.
    const reach: [string, number][] = [
      ['Fortnitedle', wordle.eligible(field).length],
      ['Guess the Player', gtp.answerableInField(field).length],
    ];
    if (teammates) {
      reach.push(['Who Are Ya', field.filter((p) => whoAreYa.usableClues(teammates.cluesFor(p.id, byId)).length > 0).length]);
    }
    const shortCareers = majors && roster.players.some((p) => {
      const n = majors.resultsFor(p.id).length;
      return n > 0 && n < majors.minAppearances;
    });
    if (majors && shortCareers) reach.push(['Career Path', majors.inField(field).length]);
    // A field shown as a Tenite group only (`FIELD_POOLS`: the 2026 Solo FNCS, 355
    // qualifiers, some with no major yet) is not held to it: its reach is a note.
    const strict = !FIELD_POOLS.includes(pool.id);
    for (const [game, n] of reach) check(!strict || n === field.length, `event ${pool.label}: ${game} deals ${n} of ${field.length}`);
    notes.push(
      `event ${pool.label}: ${reach.map(([game, n]) => `${game} ${n}`).join(', ')} of ${field.length}` +
        (majors && !shortCareers ? ` (Career Path ${majors.inField(field).length} until cell 7 runs)` : ''),
    );

    // The board games take the whole field too, and still build.
    if (facts && orgs) {
      const source: CriteriaSource = { players: field, facts, orgs };
      let rounds = 0;
      let puzzles = 0;
      let grids = 0;
      for (let seed = 0; seed < 8; seed++) {
        if (griefer.createRound(source, `field-g-${seed}`)) rounds++;
        if (connections.generatePuzzle(source, `field-c-${seed}`)) puzzles++;
        const level = (['easy', 'medium', 'hard'] as const)[seed % 3];
        if (ttt.generateBoard({ facts, orgs }, { answers: field, accepted: field }, level, `field-t-${seed}`)) grids++;
      }
      check(rounds === 8 && puzzles >= 6 && grids >= 6, `event ${pool.label}: whole-field boards — Griefer ${rounds}/8, Connections ${puzzles}/8, Tic Tac Toe ${grids}/8`);
      notes.push(`event ${pool.label}: whole-field boards — Griefer ${rounds}/8, Connections ${puzzles}/8, Tic Tac Toe ${grids}/8`);
    }
  }
} else {
  skipped.push('pools.json (no event pools)');
}

// ------------------------------------------------------------ 12b. the glossary
// The definitions are matched to titles by their words; the traps are the ones
// that read alike — a region after "from", the one board whose LAN is wide.
{
  const expect = (title: string, id: string, has: TermId[], lacks: TermId[] = []) => {
    const found = termsIn(title, id);
    for (const term of has) check(found.includes(term), `glossary: "${title}" is missing ${term}`);
    for (const term of lacks) check(!found.includes(term), `glossary: "${title}" wrongly explains ${term}`);
  };
  expect('Top 10 by LAN wins', 'lan-wins', ['lan-wide'], ['lan']);
  expect('Players who have won a major LAN', 'lan-winners', ['lan'], ['lan-wide', 'major']);
  expect('Top 10 by major LAN earnings', 'lan-earnings', ['lan', 'earnings'], ['major']);
  expect('Players from Poland who have won an FNCS', 'country-fncs:Poland', ['nationality', 'fncs-title']);
  expect('FNCS 2026 Globals qualifiers from Europe', 'pool:x:region:Europe', ['region', 'field'], ['nationality']);
  expect('Top 10 by major tournament wins', 'major-wins', ['major']);
  expect('Players with 20+ FNCS grand finals', 'fncs-apps:20', ['fncs-final'], ['fncs-title']);
  // The 2019 World Cup is not a Globals; the Globals boards explain the Globals.
  expect('Top 10 by earnings excluding the World Cup', 'earnings-no-wc', ['earnings'], ['global']);
  expect('Global Championships Top 10 players at the Global Championships', 'globals:best', ['global']);
  // One event's board says what it is; nothing to explain (13 Oct 2026).
  for (const [title, id] of [
    ['Tournaments Top 10 at FNCS 2023 Global Championship', 'tournament:FNCS 2023 Global Championship'],
    ['FNCS finals — Europe Top 10 at FNCS 2026 - Major 2: Europe', 'tournament:FNCS 2026 - Major 2: Europe - Grand Finals'],
  ]) {
    check(termsIn(title, id).length === 0, `glossary: the one-event board "${title}" explains ${termsIn(title, id).join(', ')}`);
  }
  if (facts) {
    const lans = TERMS.lan.events!(facts).names;
    check(lans.length === facts.events.filter((e) => e.lan).length, 'glossary: the LAN list is not every LAN');
    notes.push(`glossary: ${lans.length} LANs listed — ${lans.join(', ')}`);
    const globals = TERMS.global.events!(facts).names;
    check(globals.length >= 4 && globals.every((name) => /Global Championship/.test(name)), `glossary: the Globals list is ${globals.join(', ')}`);
    // A World Cup win is a major LAN win, never a Globals one.
    check(facts.of('Bugha').wins.global === 0 && facts.of('Bugha').wins.lan > 0, 'glossary: Bugha’s World Cup still counts as a Globals win');
    notes.push(`glossary: ${globals.length} Globals listed — ${globals.join(', ')}`);
  }
}

// ------------------------------------------------------------ 12d. followers
// Only when this machine has counts (scripts/socials_api.py writes them; git and
// CI never see them). Every game that reads them builds with them.
if (socials.platforms.length > 0) {
  const byId = new Map(roster.players.map((player) => [player.id, player]));
  for (const platform of socials.platforms) {
    // Higher or Lower: the run checks, on contenders carrying the counts.
    const withCounts: hl.Contender[] = roster.players.map((p) => ({ ...p, [platform]: socials.of(platform, p) ?? undefined }));
    checkHigherLower(withCounts, platform);
  }
  // Tenaball: every follower board is ten nameable players and a spare.
  const boards = socialBoards(roster, socials);
  for (const board of boards) {
    check(board.rows.length === 10 && board.rows.every((row) => byId.has(row.key)) && byId.has(board.next.key), `followers: ${board.title} has an answer nobody can type`);
    check(board.rows.every((row, i) => i === 0 || board.rows[i - 1].value >= row.value), `followers: ${board.title} is out of order`);
  }
  check(boards.length >= socials.platforms.length * 4, `followers: only ${boards.length} Tenaball boards`);
  // List, and the shared rules.
  if (facts && orgs) {
    const followerLists = buildListCriteria(roster, facts, null, orgs, null, socials).filter((list) => list.id.startsWith('followers:'));
    check(followerLists.length > 0 && followerLists.every((list) => list.answers.length >= 10 && list.answers.length <= 120), 'followers: a List follower list is missing or out of bounds');
    const rules = buildCriteria({ players: roster.players, facts, orgs, socials }, { minMatches: 4, maxShare: 0.5 }).filter((rule) => rule.kind === 'socials');
    check(rules.length > 0, 'followers: no follower rules were built');
    // Pyramid: some seed deals a follower pyramid, in order.
    let followerPyramids = 0;
    for (let seed = 0; seed < 60 && followerPyramids < 3; seed++) {
      const puzzle = pyramid.generatePuzzle(roster, facts, null, 'easy', `f-${seed}`, null, null, socials);
      if (!puzzle?.id.startsWith('followers:')) continue;
      followerPyramids++;
      check(puzzle.items.length === pyramid.SIZE, `followers: a pyramid of ${puzzle.items.length}`);
    }
    check(followerPyramids > 0, 'followers: no follower pyramid in 60 deals');
    notes.push(`followers: ${socials.platforms.join(' and ')} — ${boards.length} Tenaball boards, ${followerLists.length} lists, ${rules.length} rules (${rules.map((rule) => `${rule.short} ${rule.matches.length}`).join(', ')})`);
  }
  // Guess the Player's Twitch column points the right way.
  if (socials.has('twitch')) {
    const [big, small] = ['Ninja', 'Bugha'].map((id) => byId.get(id));
    if (big && small) {
      const cell = gtp.compare(small, big, 'direction', { twitch: (id) => socials.of('twitch', id) }).find((r) => r.key === 'twitch');
      check(cell?.direction === 'up', `followers: Guess the Player's Twitch arrow points ${cell?.direction}`);
    }
  }
} else {
  skipped.push('followers (no socials.json here — scripts/socials_api.py)');
}
