import type { CSSProperties } from 'react';

/**
 * Each game's two colours, by id. The first is its buttons, highlights and
 * most of its scene (`components/scenes.ts`); the second is the scene's
 * counterpoint. All are light enough to carry dark text on a button; the
 * light theme darkens the first for use as text (`.game-root` in global.css).
 */
const COLOURS: Readonly<Record<string, readonly [string, string]>> = {
  'higher-lower': ['#ff8a5c', '#5ce1c6'],
  wordle: ['#b5e04a', '#f2c94c'],
  'career-path': ['#f0b35a', '#6fc2a4'],
  'who-are-ya': ['#62b6ff', '#ffd36e'],
  tenaball: ['#ffcf3a', '#ff7b54'],
  list: ['#ff7f8a', '#ffd0a8'],
  impostor: ['#c79bff', '#ff6b8b'],
  'tic-tac-toe': ['#4fd0ff', '#ff9f43'],
  connections: ['#ffa9cb', '#7fd6ff'],
  'guess-the-player': ['#ff8159', '#ffe08a'],
  pyramid: ['#f3c25f', '#d97757'],
  bingo: ['#ff86b6', '#7ce0d6'],
  curveball: ['#7ef0c0', '#5aa9ff'],
  'org-chart': ['#9bb6ff', '#ffc27a'],
  contextinho: ['#ff9142', '#48b5ff'],
  rewind: ['#b9a2ff', '#ff8fc7'],
  irl: ['#a9d7c2', '#e6d9a8'],
  'transfer-window': ['#5fdcc0', '#ffb26b'],
  'which-lobby': ['#8ec5ff', '#ffe37a'],
  standings: ['#ffd76b', '#b7c6de'],
  'cash-out': ['#6fe08c', '#ffdd66'],
  'link-up': ['#7cc8ff', '#c7a6ff'],
  'duo-match': ['#ffa3a3', '#9fe3ff'],
  trivia: ['#d6a4ff', '#ffe066'],
  'deep-cut': ['#45d6e8', '#ffd08a'],
};

export function gameColours(id: string): readonly [string, string] {
  return COLOURS[id] ?? ['#8ec5ff', '#ffd36e'];
}

/** The colours as custom properties, for `.game-root` and anything else drawn in a game's colours. */
export function gameStyle(id: string): CSSProperties {
  const [a, b] = gameColours(id);
  return { '--game': a, '--game-2': b } as CSSProperties;
}
