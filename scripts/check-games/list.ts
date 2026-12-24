import { buildCriteria as buildListCriteria } from '@/games/list/criteria';
import { check, facts, notes, orgs, pools, roster, skipped, teammates } from './setup';

// -------------------------------------------------------------------- 7. List
if (facts) {
  // Orgs and teammates are optional to the game — it shows the lists they buy
  // once the files land — so they are passed here to get those lists checked.
  const criteria = buildListCriteria(roster, facts, pools, orgs, teammates);
  check(criteria.length > 0, 'list: no categories available');
  const byGroup = new Map<string, number>();
  const rosterIds = new Set(roster.players.map((player) => player.id));
  for (const criterion of criteria) {
    const kind = criterion.id.split(':')[0];
    byGroup.set(kind, (byGroup.get(kind) ?? 0) + 1);
    check(criterion.answers.length >= 8, `list: "${criterion.title}" has only ${criterion.answers.length}`);
    const ids = new Set(criterion.answers.map((p) => p.id));
    check(ids.size === criterion.answers.length, `list: "${criterion.title}" repeats an answer`);
    // Every answer has to be typable in the box this list opens, or the round
    // cannot be finished — the same rule Tenaball's boards live by.
    const pool = new Set((criterion.pool ?? roster.players).map((entry) => entry.id));
    const unreachable = criterion.answers.filter((answer) => !pool.has(answer.id));
    check(
      unreachable.length === 0,
      `list: "${criterion.title}" cannot be typed: ${unreachable.slice(0, 3).map((a) => a.name).join(', ')}`,
    );
    if (!criterion.pool) {
      check(
        criterion.answers.every((answer) => rosterIds.has(answer.id)),
        `list: "${criterion.title}" answers with somebody off the roster`,
      );
    }
  }
  // Countries, not players: one FNCS winner puts a country on it.
  const winning = criteria.find((criterion) => criterion.id === 'countries-fncs');
  check(Boolean(winning), 'list: no "Countries with an FNCS winner"');
  if (winning) {
    const expected = new Set(roster.players.filter((p) => p.fncsWins > 0).flatMap((p) => p.countryName ?? []));
    check(
      winning.answers.length === expected.size && winning.answers.every((answer) => expected.has(answer.id)),
      'list: "Countries with an FNCS winner" is not the set of the winners’ countries',
    );
    notes.push(`list: ${winning.answers.length} countries with an FNCS winner`);
  }
  // Div Cup and Evaluation lists come finished in facts.json: a winners list
  // for every region, and every season's "played them all".
  if (facts.lists.length === 0) {
    skipped.push('list: the Div Cup lists (facts.json is older — run build_data.py)');
  } else {
    const ids = new Set(criteria.map((criterion) => criterion.id));
    for (const region of ['Europe', 'NA Central', 'NA West', 'Brazil', 'Asia', 'Middle East', 'Oceania']) {
      check(ids.has(`divcup-won:${region}`), `list: no Div Cup winners list for ${region}`);
    }
    check(
      [...ids].some((id) => id.startsWith('divcup-every:C7S4')) && [...ids].some((id) => id.startsWith('divcup-every:C7S3')),
      'list: C7S3 and C7S4 are not two seasons',
    );
    // "Played every one of them", split by region: every FNCS year has its
    // lists, 2019's is the one with the World Cup, and none is a phone book.
    const everyFinal = criteria.filter((criterion) => criterion.id.startsWith('fncs-every:'));
    if (everyFinal.length === 0) {
      skipped.push('list: "played every one" by region (facts.json is older — run build_data.py)');
    } else {
      const years = new Set(everyFinal.map((criterion) => criterion.id.split(':')[1]));
      check(years.size >= 8, `list: "every FNCS grand final" covers only ${years.size} years`);
      check(
        Boolean(everyFinal.find((criterion) => criterion.id === 'fncs-every:2019')?.title.includes('World Cup')),
        'list: 2019’s "every FNCS grand final" does not ask for the World Cup',
      );
      const every = criteria.filter((criterion) => /^(fncs|divcup)-every:/.test(criterion.id));
      const biggest = every.reduce((a, b) => (b.answers.length > a.answers.length ? b : a));
      check(biggest.answers.length <= 100, `list: "${biggest.title}" is ${biggest.answers.length} names`);
      notes.push(`list: ${every.length} "played every one" lists, the biggest ${biggest.title} at ${biggest.answers.length}`);
    }
    const weekly = criteria.filter((criterion) => /^(divcup|fpe)/.test(criterion.id));
    notes.push(
      `list: ${weekly.length} Div Cup and Evaluation lists, ${facts.lists.length - weekly.length} under 8 answers`,
    );
  }
  notes.push(`list: ${criteria.length} categories`);
  for (const [kind, count] of [...byGroup].sort((a, b) => b[1] - a[1])) {
    notes.push(`  ${kind}: ${count}`);
  }
}
