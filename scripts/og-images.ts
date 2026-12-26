/**
 * The picture a shared link shows: one 1200×630 card per game, and one for
 * the home page, written to `public/og/` and committed.
 *
 *   npx tsx scripts/og-images.ts
 *
 * Until 19 Dec 2026 every page shared the logo as a small square, so a link
 * pasted into Discord, X or Reddit looked the same whatever game it was. A
 * large card with the game's name and pitch is the difference between a link
 * people click and one they scroll past.
 *
 * Drawn as HTML and photographed by a headless Edge or Chrome, because the
 * project has no image library and a browser already draws text, emoji and
 * gradients properly. Run it again after adding or renaming a game; the cards
 * are plain files, so nothing at build time depends on a browser.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { VISIBLE_GAMES } from '@/games/registry';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public', 'og');

const BROWSERS = [
  process.env.OG_BROWSER,
  // Chrome first: a managed Edge can refuse to run headless.
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter((candidate): candidate is string => Boolean(candidate));

const browser = BROWSERS.find((candidate) => existsSync(candidate));
if (!browser) throw new Error('og-images: no Edge or Chrome found — set OG_BROWSER to one');

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The site's mark (public/mark.svg since 20 Dec 2026; before that, the logo.jpg photo).
const markSvg = await readFile(path.join(ROOT, 'public', 'mark.svg'), 'utf8');
const logo = `data:image/svg+xml;base64,${Buffer.from(markSvg).toString('base64')}`;

/** One card: the icon, the name and the pitch, with the site's name and colours. */
function card(icon: string, title: string, line: string, kicker: string): string {
  const foot = kicker === 'Daily trivia game' ? 'general knowledge' : 'real FNCS, World Cup and LAN results';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; }
  html, body { width: 1200px; height: 630px; overflow: hidden; }
  body {
    font-family: 'Segoe UI', Inter, system-ui, -apple-system, sans-serif;
    color: #f3f5fb;
    background:
      radial-gradient(700px 420px at 0% 0%, rgba(91, 140, 255, 0.35), transparent 70%),
      radial-gradient(640px 400px at 100% 100%, rgba(168, 85, 247, 0.3), transparent 70%),
      #0a0c13;
    padding: 64px 72px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .brand { display: flex; align-items: center; gap: 16px; font-size: 34px; font-weight: 800; letter-spacing: -0.5px; }
  .brand img { width: 64px; height: 64px; border-radius: 14px; }
  .brand b { color: #5b8cff; }
  .main { display: flex; align-items: center; gap: 44px; }
  .icon {
    width: 190px; height: 190px; flex: none; border-radius: 40px;
    display: grid; place-items: center; font-size: 112px;
    background: rgba(255, 255, 255, 0.06); border: 2px solid rgba(255, 255, 255, 0.12);
    font-family: 'Segoe UI Emoji', 'Apple Color Emoji', 'Noto Color Emoji', sans-serif;
  }
  .kicker { font-size: 26px; font-weight: 700; color: #9db8ff; text-transform: uppercase; letter-spacing: 3px; margin-bottom: 10px; }
  h1 { font-size: 86px; line-height: 1.02; font-weight: 800; letter-spacing: -2px; }
  p { font-size: 34px; line-height: 1.3; color: #c4cbe0; margin-top: 18px; max-width: 820px; }
  .foot { display: flex; justify-content: space-between; font-size: 26px; color: #8a93ad; }
  .foot strong { color: #f3f5fb; }
</style></head><body>
  <div class="brand"><img src="${logo}" alt="" /><span>Off<b>Spawn</b></span></div>
  <div class="main">
    <div class="icon">${icon}</div>
    <div><div class="kicker">${esc(kicker)}</div><h1>${esc(title)}</h1><p>${esc(line)}</p></div>
  </div>
  <div class="foot"><span>Free · no sign-up · ${foot}</span><strong>offspawn.app</strong></div>
</body></html>`;
}

async function shoot(name: string, html: string, work: string, size = '1200,630', out = path.join(OUT, `${name}.png`)): Promise<void> {
  const page = path.join(work, `${name}.html`);
  await writeFile(page, html);
  execFileSync(
    browser!,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      // A profile of its own, so it never hands the job to a browser already open.
      `--user-data-dir=${path.join(work, 'profile')}`,
      `--window-size=${size}`,
      `--screenshot=${out}`,
      pathToFileURL(page).href,
    ],
    { stdio: 'ignore', timeout: 60_000 },
  );
  if (!existsSync(out)) throw new Error(`og-images: ${name}.png was not written`);
}

/** `npx tsx scripts/og-images.ts far-out` draws only that game's card. */
const only = process.argv.slice(2);
const games = VISIBLE_GAMES.filter((game) => !only.length || only.includes(game.slug));

await mkdir(OUT, { recursive: true });
const work = path.join(os.tmpdir(), `offspawn-og-${process.pid}`);
await mkdir(work, { recursive: true });
try {
  if (!only.length) await shoot(
    'home',
    card('🎮', 'Competitive Fortnite puzzles', `Guess the pros from their FNCS results, teammates and earnings. ${VISIBLE_GAMES.length} games.`, 'OffSpawn'),
    work,
  );
  for (const game of games) {
    await shoot(game.slug, card(game.icon, game.title, game.tagline, game.id === 'far-out' ? 'Daily trivia game' : 'Competitive Fortnite game'), work);
    console.log(`og-images: ${game.slug}.png`);
  }
  // The icons a phone puts on its home screen ("Add to Home Screen"): the mark,
  // square — 180 px for iPhones, 192 and 512 for Android (public/manifest.webmanifest).
  const square = (px: number) =>
    `<!doctype html><html><head><style>*{margin:0}html,body{width:${px}px;height:${px}px;overflow:hidden;background:#5b8cff}img{display:block;width:${px}px;height:${px}px}</style></head><body><img src="${logo}" alt=""></body></html>`;
  await mkdir(path.join(ROOT, 'public', 'icons'), { recursive: true });
  if (!only.length) for (const [name, px, out] of [
    ['apple-touch-icon', 180, path.join(ROOT, 'public', 'apple-touch-icon.png')],
    ['icon-192', 192, path.join(ROOT, 'public', 'icons', 'icon-192.png')],
    ['icon-512', 512, path.join(ROOT, 'public', 'icons', 'icon-512.png')],
  ] as const) {
    await shoot(name, square(px), work, `${px},${px}`, out);
    console.log(`og-images: ${name}.png`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
console.log(`og-images: ${games.length + (only.length ? 0 : 1)} cards in public/og/`);
