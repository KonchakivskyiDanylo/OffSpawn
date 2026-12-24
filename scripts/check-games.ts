/**
 * Playability check for every game, hidden ones included.
 *
 * Run with: npm run check:games
 *
 * Each game is driven through a full round by a perfect-oracle "player" using
 * only its public engine API. Generated games (Box Fight, Squads, Griefer) are
 * generated many times over to catch a board that is rare-but-impossible
 * rather than one that happens to work. The sections are in `check-games/`;
 * `setup.ts` there loads the data and keeps the list of problems.
 *
 * Everything reads the Liquipedia export. Three of its files are written by
 * `scripts/build_data.py` and may legitimately not exist yet — the sections
 * that need them are skipped with a note rather than failing, so this is still
 * useful on a fresh clone. The newer games have check scripts of their own
 * (`npm run check` runs them all).
 */
import { notes, problems, skipped } from './check-games/setup';

// One after another, as they always ran: the notes stay in order, and a check never sees another half done.
await import('./check-games/higher-lower');
await import('./check-games/guessing');
await import('./check-games/tenite');
await import('./check-games/list');
await import('./check-games/criteria');
await import('./check-games/guess-the-player');
await import('./check-games/pyramid-bingo');
await import('./check-games/october');
await import('./check-games/analytics');
await import('./check-games/events');
await import('./check-games/daily');

// ------------------------------------------------------------------- report --
console.log('\n=== notes ===');
for (const note of notes) console.log('  ' + note);

if (skipped.length > 0) {
  console.log('\n=== skipped (run scripts/build_data.py) ===');
  for (const item of skipped) console.log('  ' + item);
}

if (problems.length > 0) {
  console.log(`\n=== ${problems.length} PROBLEM(S) ===`);
  for (const problem of problems) console.log('  ✗ ' + problem);
  process.exit(1);
}
console.log('\n✓ all checks passed');
