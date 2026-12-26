import { noise as n } from '@/lib/canvas';

/**
 * One moving picture per game, drawn in its two colours (`games/theme.ts`):
 * behind the title on its page and as its card's poster. Each shows what the
 * game is, and fills whatever box it is given, busiest on the right so a
 * title can sit on the left.
 */
type C = CanvasRenderingContext2D;
export type Scene = (c: C, w: number, h: number, t: number, a: string, b: string) => void;

const TAU = Math.PI * 2;
const mod = (x: number, m: number) => ((x % m) + m) % m;

function line(c: C, points: readonly (readonly [number, number])[], colour: string, width = 2, alpha = 1) {
  c.globalAlpha = alpha;
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.beginPath();
  points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.stroke();
}
function dot(c: C, x: number, y: number, r: number, colour: string, alpha = 1) {
  c.globalAlpha = alpha;
  c.fillStyle = colour;
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
  c.fill();
}
function ring(c: C, x: number, y: number, r: number, colour: string, width = 2, alpha = 1) {
  c.globalAlpha = alpha;
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.beginPath();
  c.arc(x, y, Math.max(0, r), 0, TAU);
  c.stroke();
}
function box(c: C, x: number, y: number, w: number, h: number, colour: string, alpha = 1, stroke = 0) {
  c.globalAlpha = alpha;
  if (stroke) {
    c.strokeStyle = colour;
    c.lineWidth = stroke;
    c.strokeRect(x, y, w, h);
  } else {
    c.fillStyle = colour;
    c.fillRect(x, y, w, h);
  }
}
function word(c: C, text: string, x: number, y: number, size: number, colour: string, alpha = 1) {
  c.globalAlpha = alpha;
  c.fillStyle = colour;
  c.font = `800 ${size}px 'Barlow Condensed', sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, x, y);
}
function glow(c: C, x: number, y: number, r: number, colour: string, alpha: number) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, colour);
  g.addColorStop(1, `${colour}00`);
  c.globalAlpha = alpha;
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

const SCENES: Record<string, Scene> = {
  // Bars that rise and fall, each against the one before it.
  'higher-lower': (c, w, h, t, a, b) => {
    const count = Math.ceil(w / 44);
    let before = 0;
    for (let i = 0; i < count; i++) {
      const v = 0.2 + 0.6 * (0.5 + 0.5 * Math.sin(t * 0.5 + n(i) * TAU)) * (0.4 + (0.6 * i) / count);
      const up = v >= before;
      box(c, i * 44 + 6, h * (1 - v), 32, h * v, up ? b : a, 0.3);
      box(c, i * 44 + 6, h * (1 - v), 32, 4, up ? b : a, 0.95);
      before = v;
    }
  },
  // A wall of tiles turning over.
  wordle: (c, w, h, t, a, b) => {
    const s = Math.max(30, h / 4.5);
    const letters = 'BUGHAAQAVYROXMEROSTIZHKLW';
    for (let x = 0; x * s < w; x++)
      for (let y = 0; y * s < h; y++) {
        const i = x * 7 + y;
        const phase = mod(t * 0.35 + n(i) * 5, 5);
        const flip = phase < 0.5 ? Math.abs(Math.cos((phase / 0.5) * Math.PI)) : 1;
        const kind = n(i, Math.floor((t * 0.35 + n(i) * 5) / 5));
        const colour = kind > 0.72 ? a : kind > 0.5 ? b : '';
        const fade = 0.25 + (0.75 * x * s) / w;
        const size = s - 6;
        const top = y * s + 3 + (size * (1 - flip)) / 2;
        if (colour) box(c, x * s + 3, top, size, size * flip, colour, 0.75 * fade);
        else box(c, x * s + 3, top, size, size * flip, a, 0.28 * fade, 1.5);
        if (flip > 0.6) word(c, letters[i % letters.length], x * s + s / 2, y * s + s / 2 + 1, s * 0.55, colour ? '#10140a' : a, (colour ? 0.9 : 0.4) * fade);
      }
  },
  // Contour lines, and a dashed route walked across them.
  'career-path': (c, w, h, t, a, b) => {
    for (let k = 1; k < 9; k++)
      for (const [cx, cy] of [[w * 0.78, h * 0.4], [w * 0.28, h * 1.05]]) {
        const points = Array.from({ length: 49 }, (_, i) => {
          const at = (i / 48) * TAU;
          const r = k * h * 0.11 * (1 + 0.18 * Math.sin(at * 3 + k * 0.3) + 0.1 * Math.cos(at * 2 + t * 0.15));
          return [cx + Math.cos(at) * r * 1.5, cy + Math.sin(at) * r] as const;
        });
        line(c, points, b, 1.2, 0.34);
      }
    const at = (p: number) => [w * (0.35 + 0.62 * p), h * (0.72 - 0.45 * p + 0.12 * Math.sin(p * 9))] as const;
    const walked = mod(t * 0.09, 1.25);
    c.setLineDash([9, 7]);
    line(c, Array.from({ length: 60 }, (_, i) => at((i / 59) * Math.min(1, walked))), a, 3, 0.95);
    c.setLineDash([]);
    for (let i = 0; i < 6; i++) {
      const [x, y] = at(i / 5);
      if (walked >= i / 5) dot(c, x, y, 6, a);
      else ring(c, x, y, 5, a, 2, 0.6);
    }
  },
  // Four players round a lobby, readying up one after another.
  'who-are-ya': (c, w, h, t, a, b) => {
    const step = Math.floor(mod(t * 0.8, 6));
    for (let i = 0; i < 4; i++) {
      const x = w * (0.47 + i * 0.145);
      const y = h * 0.95 - Math.sin(t * 1.2 + i) * 3;
      const s = h * 0.62;
      const ready = i < step;
      glow(c, x, h * 0.8, s * 0.7, ready ? b : a, 0.28);
      c.fillStyle = ready ? b : a;
      c.globalAlpha = ready ? 0.9 : 0.45;
      c.beginPath();
      c.ellipse(x, y, s * 0.24, s * 0.4, 0, Math.PI, 0);
      c.fill();
      dot(c, x, y - s * 0.52, s * 0.14, ready ? b : a, ready ? 0.9 : 0.45);
      if (ready) word(c, '✓', x, y - s * 0.16, s * 0.24, '#10141f', 0.9);
    }
  },
  // Ten big numerals, lit in turn from ten to one.
  tenaball: (c, w, h, t, a, b) => {
    const lit = 10 - Math.floor(mod(t * 1.4, 11));
    for (let i = 1; i <= 10; i++) {
      const x = w * (0.08 + ((i - 1) % 5) * 0.21);
      const y = h * (i <= 5 ? 0.3 : 0.78);
      word(c, String(i), x, y, h * 0.52, i >= lit ? (i === lit ? b : a) : a, i >= lit ? 0.75 : 0.13);
    }
  },
  // A stopwatch sweep, and its seconds.
  list: (c, w, h, t, a, b) => {
    const x = w * 0.78;
    const y = h * 0.55;
    const r = h * 0.62;
    const at = mod(t * 0.35, TAU);
    c.globalAlpha = 0.2;
    c.fillStyle = a;
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, r, -Math.PI / 2, -Math.PI / 2 + at);
    c.fill();
    for (let i = 0; i < 60; i++) {
      const k = (i / 60) * TAU - Math.PI / 2;
      const inner = i % 5 ? 0.92 : 0.82;
      line(c, [[x + Math.cos(k) * r * inner, y + Math.sin(k) * r * inner], [x + Math.cos(k) * r, y + Math.sin(k) * r]], (i / 60) * TAU < at ? a : b, i % 5 ? 1.5 : 3, 0.8);
    }
    line(c, [[x, y], [x + Math.cos(at - Math.PI / 2) * r * 0.86, y + Math.sin(at - Math.PI / 2) * r * 0.86]], b, 3.5);
    dot(c, x, y, 6, b);
  },
  // A line-up in the dark, and the torch that finds the odd one out.
  impostor: (c, w, h, t, a, b) => {
    const x = w * (0.62 + 0.32 * Math.sin(t * 0.55));
    const odd = Math.floor(t / 11.4) % 6;
    glow(c, x, h * 0.6, h * 0.75, '#fff3c4', 0.42);
    for (let i = 0; i < 6; i++) {
      const px = w * (0.32 + i * 0.125);
      const near = Math.max(0, 1 - Math.abs(px - x) / (h * 0.6));
      const colour = i === odd ? b : a;
      dot(c, px, h * 0.5, h * 0.1, colour, 0.16 + near * 0.8);
      c.globalAlpha = 0.16 + near * 0.8;
      c.beginPath();
      c.ellipse(px, h, h * 0.15, h * 0.36, 0, Math.PI, 0);
      c.fill();
    }
  },
  // Walls, floors and ramps going up on a blueprint.
  'tic-tac-toe': (c, w, h, t, a, b) => {
    const s = Math.max(34, h / 3.4);
    for (let x = 0; x < w; x += s) line(c, [[x, 0], [x, h]], a, 1, 0.16);
    for (let y = h; y > 0; y -= s) line(c, [[0, y], [w, y]], a, 1, 0.16);
    const cols = Math.floor(w / s);
    for (let i = 0; i < cols * 3; i++) {
      const col = Math.floor(i / 3);
      const row = i % 3;
      if (n(i) > 0.25 + (0.6 * col) / cols - row * 0.12) continue;
      const age = mod(t * 0.5 - n(i, 2) * 2 - row * 0.6, 9);
      const grow = Math.min(1, age * 2.4);
      const x = (cols - col) * s - s;
      const y = h - (row + 1) * s;
      const colour = n(i, 3) > 0.6 ? b : a;
      const fade = age > 8 ? 9 - age : 1;
      box(c, x + 2, y + s * (1 - grow) + 2, s - 4, s * grow - 4, colour, 0.22 * fade);
      box(c, x + 2, y + s * (1 - grow) + 2, s - 4, s * grow - 4, colour, 0.85 * fade, 2);
      if (grow === 1) line(c, n(i, 4) > 0.5 ? [[x + 2, y + s - 2], [x + s - 2, y + 2]] : [[x + 2, y + 2], [x + s - 2, y + s - 2]], colour, 2, 0.6 * fade);
    }
  },
  // Sixteen tiles that shuffle and settle into four rows.
  connections: (c, w, h, t, a, b) => {
    const colours = [a, b, '#ffe08a', '#a8e6a1'];
    const phase = 0.5 - 0.5 * Math.cos(Math.min(1, Math.max(0, mod(t * 0.3, 3) - 1)) * Math.PI);
    const cycle = Math.floor((t * 0.3) / 3);
    const s = h / 4.6;
    for (let i = 0; i < 16; i++) {
      const from = [w * (0.05 + 0.9 * n(i, cycle)), h * n(i, cycle + 9)];
      const to = [w - (4 - (i % 4)) * s * 1.7 - 10, h * 0.07 + Math.floor(i / 4) * s * 1.08];
      box(c, from[0] + (to[0] - from[0]) * phase, from[1] + (to[1] - from[1]) * phase, s * 1.58, s * 0.94, colours[Math.floor(i / 4)], 0.35 + 0.45 * phase);
    }
  },
  // A target, closing in.
  'guess-the-player': (c, w, h, t, a, b) => {
    const x = w * 0.76;
    const y = h * 0.52;
    for (let i = 0; i < 6; i++) {
      const r = h * 0.95 * (1 - mod(t * 0.12 + i / 6, 1));
      ring(c, x, y, r, i % 2 ? b : a, 5, 0.75 * (1 - r / (h * 0.95)) + 0.1);
    }
    dot(c, x, y, 7 + Math.sin(t * 3) * 1.5, b);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) line(c, [[x + dx * 18, y + dy * 18], [x + dx * h * 0.42, y + dy * h * 0.42]], a, 2, 0.8);
  },
  // A stepped pyramid, stacked from the bottom, first place last.
  pyramid: (c, w, h, t, a, b) => {
    const s = h / 4.7;
    const built = mod(t * 1.5, 15);
    const order = [6, 7, 8, 9, 3, 4, 5, 1, 2, 0];
    for (let row = 0, i = 0; row < 4; row++)
      for (let k = 0; k <= row; k++, i++) {
        const age = built - order.indexOf(i);
        if (age < 0) continue;
        const drop = Math.max(0, 1 - age * 1.6);
        const x = w * 0.74 + (k - (row + 1) / 2) * s * 1.55;
        box(c, x, h * 0.1 + row * s * 1.06 - drop * h * 0.4, s * 1.46, s * 0.96, row === 0 ? b : a, (0.85 - row * 0.15) * (1 - drop));
      }
  },
  // Numbered balls, tumbling.
  bingo: (c, w, h, t, a, b) => {
    for (let i = 0; i < 16; i++) {
      const r = h * (0.11 + 0.05 * n(i));
      const x = mod(n(i, 1) * w + t * (12 + 16 * n(i, 2)), w + 2 * r) - r;
      const y = h - r - Math.abs(Math.sin(t * (0.7 + 0.5 * n(i, 3)) + i)) * h * (0.3 + 0.5 * n(i, 4));
      dot(c, x, y, r, i % 2 ? a : b, 0.8);
      dot(c, x, y, r * 0.6, '#fffaf2', 0.92);
      word(c, String(1 + Math.floor(n(i, 5) * 75)), x, y + 1, r * 0.8, '#1a1420');
    }
  },
  // Career curves, drawn a year at a time.
  curveball: (c, w, h, t, a, b) => {
    for (let k = 0; k < 4; k++) {
      const shown = Math.min(1, mod(t * 0.16 + k * 0.25, 1.3));
      const f = (p: number) => h * (0.94 - 0.8 * Math.exp(-(((p - 0.35 - k * 0.15) / (0.12 + 0.05 * k)) ** 2)) * (0.55 + 0.12 * k) - 0.06 * Math.sin(p * 14 + k));
      const points = Array.from({ length: 70 }, (_, i) => [(i / 69) * shown * w, f((i / 69) * shown)] as const);
      line(c, points, k % 2 ? b : a, k === 2 ? 4 : 2.2, k === 2 ? 1 : 0.5);
      const [x, y] = points[69];
      dot(c, x, y, k === 2 ? 7 : 4, k % 2 ? b : a);
    }
  },
  // Pennants on their lines.
  'org-chart': (c, w, h, t, a, b) => {
    for (let row = 0; row < 3; row++) {
      const y0 = h * (0.1 + row * 0.32);
      const sag = (p: number) => y0 + Math.sin(p * Math.PI) * h * 0.13;
      line(c, Array.from({ length: 30 }, (_, i) => [(i / 29) * w, sag(i / 29)] as const), a, 1.5, 0.6);
      const count = Math.ceil(w / 46);
      for (let i = 0; i < count; i++) {
        const p = (i + 0.5 * (row % 2)) / count;
        const sway = Math.sin(t * 1.6 + i * 0.7 + row) * 6;
        c.globalAlpha = 0.25 + 0.6 * p;
        c.fillStyle = n(i, row) > 0.5 ? a : b;
        c.beginPath();
        c.moveTo(p * w, sag(p));
        c.lineTo(p * w + 28, sag(p));
        c.lineTo(p * w + 14 + sway, sag(p) + h * 0.22);
        c.fill();
      }
    }
  },
  // Heat, getting warmer towards the secret.
  contextinho: (c, w, h, t, a, b) => {
    for (let i = 0; i < 9; i++) {
      const p = i / 8;
      glow(c, w * (0.02 + p * 0.95) + Math.sin(t * 0.5 + i) * 18, h * (0.5 + 0.35 * Math.cos(t * 0.4 + i * 2.1)), h * (0.5 + 0.25 * p), p > 0.5 ? a : b, 0.5);
    }
    for (let i = 1; i < 7; i++) ring(c, w * 0.88, h * 0.5, i * h * 0.16 + Math.sin(t + i) * 2, '#fff3e0', 1.5, 0.55 - i * 0.07);
    dot(c, w * 0.88, h * 0.5, 6, '#fff3e0');
  },
  // Two reels turning backwards, the tape between them.
  rewind: (c, w, h, t, a, b) => {
    const r = h * 0.36;
    const reels = [w * 0.58, w * 0.58 + r * 2.7];
    line(c, [[reels[0], h * 0.5 + r], [reels[1], h * 0.5 + r]], b, 3, 0.8);
    reels.forEach((x, k) => {
      ring(c, x, h * 0.5, r, a, 5, 0.9);
      dot(c, x, h * 0.5, r * (0.55 + 0.12 * Math.sin(t * 0.3 + k * Math.PI)), a, 0.3);
      for (let i = 0; i < 6; i++) {
        const at = -t * 1.6 + (i / 6) * TAU;
        dot(c, x + Math.cos(at) * r * 0.68, h * 0.5 + Math.sin(at) * r * 0.68, r * 0.13, b, 0.9);
      }
      dot(c, x, h * 0.5, r * 0.14, b);
    });
    for (let i = 0; i < 14; i++) box(c, w - mod(-t * 70 + n(i) * w, w), n(i, 1) * h, 26 + 60 * n(i, 2), 1.5, b, 0.35);
  },
  // The wavy engraving on an identity card, and a fingerprint.
  irl: (c, w, h, t, a, b) => {
    for (let k = 0; k < 13; k++)
      line(c, Array.from({ length: 80 }, (_, i) => [(i / 79) * w, h * (0.5 + 0.42 * Math.sin((i / 79) * 7 + k * 0.24 + t * 0.15) * Math.cos((i / 79) * 3 - k * 0.1))] as const), k % 2 ? a : b, 1, 0.32);
    for (let k = 1; k < 9; k++) {
      c.globalAlpha = 0.9;
      c.strokeStyle = a;
      c.lineWidth = 2.4;
      c.beginPath();
      c.ellipse(w * 0.84, h * 0.55, k * h * 0.036, k * h * 0.05, 0.2, n(k) * 2, n(k) * 2 + 4.6);
      c.stroke();
    }
    const scan = h * (0.55 + 0.4 * Math.sin(t * 1.3));
    line(c, [[w * 0.84 - h * 0.36, scan], [w * 0.84 + h * 0.36, scan]], b, 2.5, 0.9);
  },
  // Moves arcing from one club to the next.
  'transfer-window': (c, w, h, t, a, b) => {
    const city = (i: number) => [w * (0.12 + 0.82 * n(i, 1)), h * (0.2 + 0.68 * n(i, 2))] as const;
    for (let i = 0; i < 9; i++) {
      const [x1, y1] = city(i);
      const [x2, y2] = city(i + 1);
      const at = (p: number) => [x1 + (x2 - x1) * p, y1 + (y2 - y1) * p - Math.sin(p * Math.PI) * h * 0.3] as const;
      line(c, Array.from({ length: 24 }, (_, k) => at(k / 23)), a, 1.4, 0.4);
      const p = mod(t * 0.22 + n(i, 3), 1);
      const [x, y] = at(p);
      const [nx, ny] = at(p + 0.02);
      c.save();
      c.translate(x, y);
      c.rotate(Math.atan2(ny - y, nx - x));
      c.globalAlpha = 1;
      c.fillStyle = b;
      c.beginPath();
      c.moveTo(10, 0);
      c.lineTo(-7, -6);
      c.lineTo(-3, 0);
      c.lineTo(-7, 6);
      c.fill();
      c.restore();
      dot(c, x1, y1, 5, a, 0.9);
    }
  },
  // Stadium floodlights sweeping over a full house.
  'which-lobby': (c, w, h, t, a, b) => {
    for (let i = 0; i < 5; i++) {
      const x = w * (0.3 + i * 0.16);
      const lean = Math.sin(t * 0.6 + i * 1.3) * w * 0.16;
      const g = c.createLinearGradient(x, 0, x + lean, h);
      g.addColorStop(0, i % 2 ? b : a);
      g.addColorStop(1, `${i % 2 ? b : a}00`);
      c.globalAlpha = 0.42;
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(x - 4, 0);
      c.lineTo(x + 4, 0);
      c.lineTo(x + lean + h * 0.26, h);
      c.lineTo(x + lean - h * 0.26, h);
      c.fill();
    }
    for (let i = 0; i < w / 9; i++) dot(c, i * 9, h - 4 - 8 * n(i) - Math.max(0, Math.sin(t * 2 - i * 0.12)) * 6, 6, '#0a0f1c', 0.95);
  },
  // Rows overtaking each other on a leaderboard.
  standings: (c, w, h, t, a, b) => {
    const rows = 6;
    const s = h / rows;
    const step = Math.floor(t * 0.7);
    const move = Math.min(1, mod(t * 0.7, 1) * 2.4);
    const ease = move * move * (3 - 2 * move);
    for (let i = 0; i < rows; i++) {
      const swap = step % (rows - 1);
      const row = i === swap ? i + ease : i === swap + 1 ? i - ease : i;
      const width = w * (0.72 - row * 0.085);
      const active = i === swap || i === swap + 1;
      box(c, w - width, row * s + 3, width, s - 6, active ? a : b, active ? 0.75 : 0.22);
      word(c, String(Math.round(row) + 1), w - width + 16, row * s + s / 2 + 1, s * 0.7, active ? '#17130a' : b, 0.9);
    }
  },
  // Coins, falling and turning.
  'cash-out': (c, w, h, t, a, b) => {
    for (let i = 0; i < 26; i++) {
      const r = h * (0.05 + 0.06 * n(i));
      const x = w * (0.1 + 0.9 * Math.sqrt(n(i, 1)));
      const y = mod(n(i, 2) * h * 1.4 + t * (24 + 40 * n(i)), h * 1.3) - r * 2;
      const turn = Math.abs(Math.cos(t * (1 + n(i, 3)) + i));
      c.globalAlpha = 0.9;
      c.fillStyle = i % 3 ? b : a;
      c.beginPath();
      c.ellipse(x, y, Math.max(1.5, r * turn), r, 0, 0, TAU);
      c.fill();
      if (turn > 0.55) word(c, '$', x, y + 1, r * 1.4, '#17220f', turn * 0.8);
    }
  },
  // A constellation, and the chain found through it.
  'link-up': (c, w, h, t, a, b) => {
    const star = (i: number) => [w * n(i, 1) + Math.sin(t * 0.3 + i) * 7, h * n(i, 2) + Math.cos(t * 0.25 + i * 2) * 6] as const;
    const stars = Array.from({ length: 34 }, (_, i) => star(i));
    stars.forEach((p, i) =>
      stars.slice(i + 1).forEach((q) => {
        const gap = Math.hypot(p[0] - q[0], p[1] - q[1]);
        if (gap < h * 0.55) line(c, [p, q], a, 1, 0.34 * (1 - gap / (h * 0.55)));
      }),
    );
    stars.forEach(([x, y], i) => dot(c, x, y, 2 + 2 * n(i, 3), a, 0.8));
    const chain = Array.from({ length: 6 }, (_, i) => [w * (0.34 + i * 0.125), h * (0.5 + 0.3 * Math.sin(i * 2.2 + 0.6))] as const);
    const got = mod(t * 0.9, 8);
    chain.forEach((p, i) => {
      if (i && got > i) line(c, [chain[i - 1], p], b, 3.5, 0.95);
      dot(c, p[0], p[1], got > i ? 8 : 5, got > i ? b : a);
    });
  },
  // Pairs that circle and find each other.
  'duo-match': (c, w, h, t, a, b) => {
    for (let i = 0; i < 9; i++) {
      const x = w * (0.1 + 0.88 * n(i, 1));
      const y = h * (0.16 + 0.7 * n(i, 2));
      const r = h * (0.07 + 0.03 * n(i, 4));
      const gap = r * (1 + 1.6 * Math.max(0, Math.sin(t * 0.7 + i)));
      const at = t * 0.6 + i;
      const p = [x + Math.cos(at) * gap, y + Math.sin(at) * gap] as const;
      const q = [x - Math.cos(at) * gap, y - Math.sin(at) * gap] as const;
      line(c, [p, q], '#ffffff', 2, 0.3);
      dot(c, p[0], p[1], r, a, 0.85);
      dot(c, q[0], q[1], r, b, 0.85);
    }
  },
  // Studio rays, and the question.
  trivia: (c, w, h, t, a, b) => {
    const x = w * 0.8;
    for (let i = 0; i < 16; i++) {
      const at = (i / 16) * TAU + t * 0.09;
      c.globalAlpha = 0.16;
      c.fillStyle = i % 2 ? a : b;
      c.beginPath();
      c.moveTo(x, h * 0.52);
      c.lineTo(x + Math.cos(at) * w, h * 0.52 + Math.sin(at) * w);
      c.lineTo(x + Math.cos(at + 0.2) * w, h * 0.52 + Math.sin(at + 0.2) * w);
      c.fill();
    }
    c.save();
    c.translate(x, h * 0.55);
    c.rotate(Math.sin(t * 0.9) * 0.1);
    word(c, '?', 4, 4, h * 0.95, '#1c1030', 0.6);
    word(c, '?', 0, 0, h * 0.95, b);
    c.restore();
  },
  // Deep Cut draws its own sea (`games/deep-cut/sea.ts`); this is its still for the lists.
  'deep-cut': (c, w, h, t, a, b) => {
    for (let i = 0; i < 24; i++) ring(c, w * n(i) + Math.sin(t + i) * 5, mod(h * n(i, 1) - t * (8 + 14 * n(i, 2)), h), 2 + 7 * n(i, 3), i % 5 ? a : b, 1.5, 0.7);
  },
};

export function drawScene(id: string, ...args: Parameters<Scene>): void {
  const [c] = args;
  c.save();
  c.lineCap = 'round';
  c.lineJoin = 'round';
  SCENES[id]?.(...args);
  c.restore();
}
