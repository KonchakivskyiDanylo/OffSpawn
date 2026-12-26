import { isRegionalFinal } from '@/data/liquipedia/facts';
import { membersOf, type Board } from '@/data/liquipedia/rankings';
import { termsIn } from '@/games/shared/glossary';
import * as tenaball from '@/games/tenaball/engine';
import { poolBoards } from '@/games/tenaball/pool-boards';
import { derivedBoards } from '@/games/tenaball/derived-boards';
import { globalsBoards, globalsEvents } from '@/games/tenaball/globals-boards';
import { recordBoards } from '@/games/tenaball/record-boards';
import { fncsRegion, winnerBoards } from '@/games/tenaball/winner-boards';
import { check, facts as factsFile, majors as majorsFile, notes, orgs, pools, rankings, roster, skipped } from './setup';

// Named again here: a null check on an import does not reach into a callback.
const facts = factsFile;
const majors = majorsFile;

// ---------------------------------------------------------------- 6. Tenaball
if (rankings) {
  // The Globals boards are built in the browser from career_path.json, and play like any shipped board.
  const globals = majors ? globalsBoards(majors, roster) : [];
  notes.push(`tenaball: ${rankings.boards.length} boards, ${globals.length} Globals boards`);

  // The winners and records boards of 14 Oct 2026, built from facts.json: each
  // the user asked for is there, and every one is ten rows, a 10th not level
  // with an 11th, and (but for the exactly-ten boards) an 11th to name.
  if (facts) {
    const winners = winnerBoards(facts, roster);
    const records = recordBoards(facts, roster);
    for (const id of ['first-million', 'fncs-first-to:5', 'fncs-debut', 'fncs-youngest', 'fncs-oldest', 'fncs-long-road', 'fncs-comebacks', 'fncs-in-a-row', 'pairs-major-titles', 'countries-fncs-winners', 'born:2006', 'fncs-last:Europe', 'divcup-last:Europe', 'fncs-win-rate', 'fncs-win-rate:Europe', 'fncs-fewest-finals:Europe', 'fncs-fewest-finals:Europe:2021', 'fncs-fewest-finals:Europe:2022', 'fncs-youngest:Europe', 'fncs-oldest:Europe', 'majors-in-a-row']) {
      check([...winners, ...records].some((board) => board.id === id), `tenaball: no "${id}" board`);
    }
    for (const board of [...winners, ...records]) {
      check(board.rows.length === tenaball.SLOTS, `tenaball: ${board.id} has ${board.rows.length} rows`);
      check(board.id.includes('-all:') || Boolean(board.next.key), `tenaball: ${board.id} has no 11th`);
    }
    notes.push(`tenaball: ${winners.length} FNCS and Div Cup winners boards, ${records.length} records`);
    // On the pairs board one player is on several rows: naming them once names
    // them on every one (15 Oct 2026), and a second time is a repeat.
    const pairsBoard = records.find((board) => board.id === 'pairs-major-titles');
    const shared = pairsBoard?.rows.flatMap((row) => row.members ?? []).find((member, i, all) => all.findIndex((m) => m.key === member.key) !== i);
    if (pairsBoard && shared) {
      const theirs = pairsBoard.rows.flatMap((row, i) => (row.members?.some((member) => member.key === shared.key) ? [i + 1] : []));
      const once = tenaball.applyGuess(tenaball.createGame(pairsBoard, 'easy'), shared.key, shared.label);
      const placed = once.outcome.kind === 'partial' || once.outcome.kind === 'correct' ? once.outcome.placed.map((row) => row.rank) : [];
      check(placed.join() === theirs.join(), `tenaball: naming ${shared.label} once filled rows ${placed.join(', ') || 'none'}, not ${theirs.join(', ')}`);
      let game = once.state;
      for (const rank of theirs) {
        for (const member of pairsBoard.rows[rank - 1].members ?? []) {
          if (member.key !== shared.key) game = tenaball.applyGuess(game, member.key, member.label).state;
        }
      }
      check(theirs.every((rank) => game.found.has(rank)), `tenaball: ${shared.label}'s ${theirs.length} pairs did not all close`);
      check(tenaball.applyGuess(game, shared.key, shared.label).outcome.kind === 'duplicate', `tenaball: naming ${shared.label} again was not a repeat`);
    }
  }
  const byGroup = new Map<string, number>();
  for (const board of [...rankings.boards, ...globals]) {
    byGroup.set(board.group, (byGroup.get(board.group) ?? 0) + 1);
    check(board.rows.length === tenaball.SLOTS, `tenaball: ${board.id} has ${board.rows.length} rows`);
    check(Boolean(board.next?.key), `tenaball: ${board.id} has no 11th place for the tie rule`);

    // Answers, not rows: a tournament board in duos ranks placements, so the
    // ten rows hold twenty names and it is the *names* that have to be unique.
    // One player answering for two slots would make the board unwinnable.
    const answers = board.rows.flatMap((row) => membersOf(row).map((member) => member.key));
    check(new Set(answers).size === answers.length, `tenaball: ${board.id} repeats an entry`);
    const spare = membersOf(board.next).map((member) => member.key);
    check(
      !spare.some((key) => answers.includes(key)),
      `tenaball: ${board.id} lists its 11th place inside the ten`,
    );

    // A paydays board is answered with an event name, and the only place the
    // guess box can find one is the list the notebook ships. An answer missing
    // from it is a slot that cannot be filled — the same bug the org boards had.
    if (board.entity === 'tournament') {
      const pool = new Set(rankings.tournaments);
      check(pool.size > answers.length * 5, `tenaball: ${board.id} has no event list to search`);
      check(
        [...answers, ...spare].every((key) => pool.has(key)),
        `tenaball: ${board.id} names an event the guess box cannot offer`,
      );
    }

    // A perfect run fills every slot and never loses a life. A team row takes
    // one guess per name and only closes on the last of them.
    let game = tenaball.createGame(board, 'hard');
    for (const row of board.rows) {
      const members = membersOf(row);
      members.forEach((member, index) => {
        const result = tenaball.applyGuess(game, member.key, member.label);
        const wanted = index === members.length - 1 ? 'correct' : 'partial';
        check(
          result.outcome.kind === wanted,
          `tenaball: ${board.id} answered "${member.label}" with ${result.outcome.kind}, expected ${wanted}`,
        );
        game = result.state;
      });
    }
    check(game.status === 'won', `tenaball: ${board.id} did not win on a perfect run`);
    check(game.lives === tenaball.HARD_LIVES, `tenaball: ${board.id} lost a life on a perfect run`);

    if (board.shareCut) {
      // Level at the cut: the 11th fills 10th, and the 10th is then told it is level.
      const tenth = board.rows[tenaball.SLOTS - 1];
      check(tenth.value === board.next.value, `tenaball: ${board.id} shares a cut that is not level`);
      let shared = tenaball.createGame(board, 'hard');
      for (const key of spare) shared = tenaball.applyGuess(shared, key).state;
      check(shared.found.has(tenaball.SLOTS), `tenaball: ${board.id}'s level 11th did not fill 10th`);
      const other = tenaball.applyGuess(shared, membersOf(tenth)[0].key);
      check(
        other.outcome.kind === 'level' && other.state.lives === tenaball.HARD_LIVES,
        `tenaball: ${board.id}'s 10th after its level 11th read ${other.outcome.kind}`,
      );
    } else {
      // The 11th is wrong and costs a life (13 Oct 2026); the game only says it was 11th.
      const near = tenaball.applyGuess(tenaball.createGame(board, 'hard'), spare[0], board.next.label);
      check(near.outcome.kind === 'eleventh', `tenaball: ${board.id} did not call out its own 11th place`);
      check(near.state.lives === tenaball.HARD_LIVES - 1, `tenaball: ${board.id} did not charge a life for the 11th`);
      check(near.state.wrong.length === 1, `tenaball: ${board.id} did not count the 11th as a wrong answer`);
    }
  }

  // The average-finish boards. The user's worked example is Vico at 2026's
  // five majors, 1 + 3 + 1 + 3 + 20 = 5.6; Peterbot's 2024 FNCS was 2nd, 1st
  // and 1st in NA Central, 4 / 3.
  const year = facts?.season?.year ?? 2026;
  const europe = rankings.get(`season:${year}:Europe`);
  const naCentral = rankings.get('fncs-avg:2024:NA Central');
  if (!europe || !naCentral) {
    skipped.push('tenaball: the average-finish boards (rankings.json is older — run build_data.py)');
  } else {
    const vico = europe.rows.find((row) => row.key === 'Vic0try0na');
    check(vico?.display === '5.6', `tenaball: Vic0try0na reads ${vico?.display} on Europe's 2026 board, not 5.6`);
    const peterbot = naCentral.rows.find((row) => row.key === 'Peterbot');
    check(
      peterbot?.display === '1.3',
      `tenaball: Peterbot reads ${peterbot?.display} on NA Central's 2024 FNCS board, not 1.3`,
    );
    // Cold played EWC and the Summit with Rapid, Major 2 and the Globals with
    // Ritual: as a duo, either pair missed two of the five, at 100th each.
    const duos = rankings.get(`season:${year}:duos`);
    check(Boolean(duos), 'tenaball: no top 10 duos of the season');
    check(
      !duos?.rows.some((row) => membersOf(row).some((member) => member.key === 'Cold')),
      'tenaball: Cold is in a top 10 duo',
    );
    // A miss is twice a full lobby's last place, 200th at the most, so no
    // average can be worse than that.
    for (const board of rankings.boards.filter((b) => /^(season|fncs-avg):/.test(b.id))) {
      check(board.lowerIsBetter === true, `tenaball: ${board.id} is an average that is not lower-is-better`);
      check(
        [...board.rows, board.next].every((row) => row.value <= 200),
        `tenaball: ${board.id} has an average worse than a missed solo final`,
      );
    }
    for (const key of ['world', 'Europe', 'NA Central', 'NA West', 'duos']) {
      const board = rankings.get(`season:${year}:${key}`);
      if (!board) {
        notes.push(`tenaball: no ${year} "${key}" board — 11th and 12th are level too, or fewer than eleven`);
        continue;
      }
      const cut = board.shareCut ? ` (10th shared with ${board.next.label})` : '';
      notes.push(`tenaball: ${board.title} — ${board.rows.map((row) => row.label).join(', ')}${cut}`);
    }
  }

  // Div Cups and Performance Evaluations. C7S4's Div Cups carry C7S3's names,
  // so both seasons have to come out as boards of their own — merged, C7S4
  // would have no weeks and C7S3 eight.
  const divcups = rankings.boards.filter((b) => b.id.startsWith('divcup:'));
  if (divcups.length === 0) {
    skipped.push('tenaball: the Div Cup boards (rankings.json is older — run build_data.py)');
  } else {
    const finals = rankings.get('divcup:finals:all:world');
    check(
      finals?.rows[0].key === 'Eomzo' && finals.rows[0].value === 62,
      `tenaball: Div Cup finals all time opens on ${finals?.rows[0].label} ${finals?.rows[0].value}, not Eomzo 62`,
    );
    for (const season of ['C7S3', 'C7S4']) {
      const board = rankings.get(`divcup:average:${season}:world`);
      check(Boolean(board), `tenaball: no ${season} Div Cup average board`);
      check(Boolean(board?.tieRule.includes('the 4 Div Cup weeks')), `tenaball: ${season} is not four weeks of Div Cups`);
    }
    for (const board of divcups) {
      if (board.id.startsWith('divcup:average')) {
        check(board.lowerIsBetter === true, `tenaball: ${board.id} is an average that is not lower-is-better`);
        check(
          [...board.rows, board.next].every((row) => row.value <= 100),
          `tenaball: ${board.id} averages worse than a missed week`,
        );
      } else {
        check(board.rows.every((row) => row.value > 0), `tenaball: ${board.id} lists someone on nothing`);
      }
    }
    const fpe = rankings.boards.filter((b) => b.id.startsWith('fpe:'));
    check(fpe.length > 0, 'tenaball: no Performance Evaluation boards');
    notes.push(`tenaball: ${divcups.length} Div Cup boards, ${fpe.length} Performance Evaluation boards`);
  }

  // The Globals boards, each row worked out again from the raw finishes.
  if (!majors) {
    skipped.push('tenaball: the Globals boards (no career_path.json)');
  } else {
    const events = globalsEvents(majors);
    check(events.length >= 4, `tenaball: only ${events.length} Globals with results`);
    check(!events.some((event) => /World Cup/.test(event.name)), 'tenaball: the World Cup is counted as a Globals');
    const missedAt: Record<string, number> = { Duo: 100, Trio: 66 };
    const finishOf = (id: string) =>
      new Map(majors.resultsFor(id).filter((r) => events.includes(r.tournament)).map((r) => [r.tournament.name, r.placement]));
    // Every minimum gets its board unless it is the same ten as one already made
    // (today "played all four" is the best-at-every-Globals board, row for row).
    const ids = ['globals:best', ...events.slice(0, -1).map((_, i) => `globals:average:${i + 1}`), 'globals:worst'];
    check(ids.every((id) => globals.some((b) => b.id === id)), `tenaball: Globals boards built: ${globals.map((b) => b.id).join(', ') || 'none'}`);
    const tens = globals.map((b) => b.rows.map((row) => row.key).join(','));
    check(new Set(tens).size === tens.length, 'tenaball: two Globals boards have the same ten');
    for (const board of globals) {
      check(termsIn(`${board.group} ${board.title}`, board.id).includes('global'), `tenaball: ${board.id} does not explain the Globals`);
      const all = [...board.rows, board.next];
      const worst = board.id === 'globals:worst';
      check(board.lowerIsBetter === !worst, `tenaball: ${board.id} sorts the wrong way`);
      all.forEach((row, index) => {
        const mine = finishOf(row.key);
        const places = [...mine.values()];
        const expected =
          board.id === 'globals:best'
            ? events.reduce((sum, event) => sum + (mine.get(event.name) ?? missedAt[event.mode ?? ''] ?? NaN), 0) / events.length
            : places.reduce((sum, place) => sum + place, 0) / places.length;
        check(Math.abs(row.value - expected) < 1e-9, `tenaball: ${board.id} has ${row.label} on ${row.value}, the finishes say ${expected}`);
        const least = /^globals:average:(\d+)$/.exec(board.id);
        if (least) check(places.length >= Number(least[1]), `tenaball: ${row.label} is on ${board.id} with ${places.length} Globals`);
        if (worst) check(places.length >= events.length - 1, `tenaball: ${row.label} is on ${board.id} with ${places.length} of ${events.length} Globals`);
        if (index > 0) {
          const before = all[index - 1].value;
          check(worst ? before >= row.value : before <= row.value, `tenaball: ${board.id} is out of order at ${row.label}`);
        }
      });
    }
    for (const board of globals) {
      notes.push(`tenaball ${board.id}: ${board.rows.map((row) => `${row.label} ${row.display}`).join(', ')} | 11th ${board.next.label}`);
    }
  }
  for (const [group, count] of [...byGroup].sort((a, b) => b[1] - a[1])) {
    notes.push(`  ${group}: ${count}`);
  }
  check(byGroup.size >= 4, `tenaball: only ${byGroup.size} category groups`);
}

// Boards built in the browser — each event field's, and the derived all-time
// ones — never let the alphabet decide who is 10th. A level cut means the
// board is not built at all, and no rule may promise a split by name.
{
  const byId = new Map(roster.players.map((p) => [p.id, p]));
  const built = [
    ...derivedBoards(roster.players),
    ...(majors ? globalsBoards(majors, roster) : []),
    ...(facts ? [...winnerBoards(facts, roster), ...recordBoards(facts, roster)] : []),
    ...pools.pools.flatMap((pool) =>
      poolBoards(pool, pool.players.flatMap((id) => byId.get(id) ?? []), facts, orgs),
    ),
  ];
  for (const board of built) {
    check(!/alphabet|by name/i.test(board.tieRule), `tenaball: ${board.id} still breaks ties by name`);
    const tenth = board.rows[tenaball.SLOTS - 1];
    // Level on the value is fine when the rule has something under it: the
    // category's own steps end in the money ("the bigger career earner").
    if (tenth.value === board.next.value) {
      check(/earn|born|oldest|newest|won first/i.test(board.tieRule), `tenaball: ${board.id} is level at the cut with no tiebreak`);
    }
  }
  notes.push(`tenaball: ${built.length} boards built in the browser (derived + records + winners + event fields)`);

  // Level counts go to the category's own tiebreak before the money (22 Oct
  // 2026): FNCS titles to FNCS podiums, the most wins in a region to podiums
  // there. Read against facts.json, so the notebook and the browser agree.
  if (facts) {
    const atCut = (board: Board | null | undefined, podiums: (id: string) => number) => {
      if (!board) return true;
      const [tenth, next] = [board.rows[tenaball.SLOTS - 1], board.next];
      return tenth.value !== next.value || podiums(tenth.key) >= podiums(next.key);
    };
    check(atCut(rankings?.get('fncs-wins'), (id) => facts.podiumsAt(id)), 'tenaball: fncs-wins splits a level cut against FNCS podiums');
    check(/podiums/.test(rankings?.get('fncs-wins')?.tieRule ?? 'podiums'), 'tenaball: fncs-wins does not say level titles go to podiums');
    const most = winnerBoards(facts, roster).filter((board) => board.id.startsWith('fncs-most:'));
    const wrong = most.filter((board) => {
      const region = board.id.slice('fncs-most:'.length);
      return !atCut(board, (id) => facts.podiumsAt(id, (event) => isRegionalFinal(event) && fncsRegion(event) === region));
    });
    check(wrong.length === 0, `tenaball: ${wrong.map((board) => board.id).join(', ')} split a level cut against the region's podiums`);
  }
}
