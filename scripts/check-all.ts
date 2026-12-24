/**
 * Every check, each in a process of its own: `npm run check`.
 *
 * GitHub Actions runs this on every push. Until 24 Dec 2026 it ran two of them
 * by name and the other seven only ever ran by hand; this reads the folder, so
 * a new `check-*.ts` is run without being added anywhere. A few at a time —
 * each loads the whole export — and everything a failing one printed is shown.
 *
 *   npm run check                  all of them
 *   npm run check -- server trivia only these
 */
import { spawn } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';

const wanted = process.argv.slice(2);
const all = readdirSync('scripts')
  .map((file) => /^check-(.+)\.ts$/.exec(file)?.[1])
  .filter((name): name is string => Boolean(name) && name !== 'all');
const unknown = wanted.filter((name) => !all.includes(name));
if (unknown.length) throw new Error(`No such check: ${unknown.join(', ')}. There are: ${all.join(', ')}`);

// The longest first, so it does not start last and run alone.
const queue = (wanted.length ? wanted : all).sort((a, b) => Number(b === 'games') - Number(a === 'games'));
const failed: string[] = [];

function run(name: string): Promise<void> {
  const began = Date.now();
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', 'tsx', `scripts/check-${name}.ts`], { stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => (output += chunk));
    child.stderr.on('data', (chunk) => (output += chunk));
    child.on('close', (code) => {
      console.log(`${code === 0 ? '✓' : '✗'} ${name} (${Math.round((Date.now() - began) / 1000)} s)`);
      if (code !== 0) {
        failed.push(name);
        console.log(output);
      }
      resolve();
    });
  });
}

const lanes = Math.min(4, Math.max(1, availableParallelism() - 1));
await Promise.all(
  Array.from({ length: lanes }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await run(next);
  }),
);
if (failed.length) {
  console.log(`\n${failed.length} failed: ${failed.join(', ')}`);
  process.exit(1);
}
console.log('\n✓ every check passed');
