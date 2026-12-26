import { noise as n, type Draw } from '@/lib/canvas';

/**
 * Deep Cut's sea: one tall painting from the evening sky down to the floor at
 * 7,000 m, and a window onto it that sinks as you score.
 *
 * Everything lives at a depth of its own, so what drifts past depends on how
 * deep the dive is: gulls and a swell at the top, shoals and rays in the light,
 * jellyfish and squid under it, anglerfish in the dark, and at the bottom the
 * vents and a chest. A diving bell on its cable marks where you are.
 */
const TAU = Math.PI * 2;
const FLOOR = 7000;
/** Pixels to a metre, so a whole dive is about seven screens down. */
const SCALE = 0.9;
/** Where on the picture the bell hangs, as a part of its height. */
const EYE = 0.56;

/** The water's colour by depth. */
const WATER: readonly (readonly [number, number, number, number])[] = [
  [0, 24, 126, 146],
  [700, 12, 88, 122],
  [1800, 9, 52, 92],
  [3200, 8, 28, 62],
  [4800, 7, 14, 36],
  [7000, 4, 6, 16],
];
function water(depth: number): string {
  const d = Math.max(0, Math.min(FLOOR, depth));
  const at = Math.max(1, WATER.findIndex(([m]) => m >= d));
  const [m0, ...from] = WATER[at - 1];
  const [m1, ...to] = WATER[at];
  const p = (d - m0) / (m1 - m0);
  return `rgb(${from.map((v, i) => Math.round(v + (to[i] - v) * p)).join(',')})`;
}

export interface Dive {
  /** Metres to sink to. */
  target: number;
  /** Metres now, eased towards `target`. */
  at: number;
  /** Seconds since a rare answer landed, for its flash; negative when there is none. */
  flash: number;
}

type C = CanvasRenderingContext2D;

function fish(c: C, x: number, y: number, size: number, dir: number, wag: number) {
  c.save();
  c.translate(x, y);
  c.scale(dir * size, size);
  c.beginPath();
  c.moveTo(1, 0);
  c.quadraticCurveTo(0.2, -0.5, -0.7, 0);
  c.quadraticCurveTo(0.2, 0.5, 1, 0);
  c.moveTo(-0.6, 0);
  c.lineTo(-1.15, -0.34 + wag);
  c.lineTo(-1.15, 0.34 + wag);
  c.fill();
  c.restore();
}

function ray(c: C, x: number, y: number, size: number, t: number) {
  const flap = Math.sin(t * 1.5) * 0.35;
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  c.beginPath();
  c.moveTo(1, 0);
  c.quadraticCurveTo(0.4, -0.25, 0, -1 + flap);
  c.quadraticCurveTo(-0.3, -0.2, -0.7, 0);
  c.quadraticCurveTo(-0.3, 0.2, 0, 0.6 - flap * 0.6);
  c.quadraticCurveTo(0.4, 0.2, 1, 0);
  c.fill();
  c.lineWidth = 0.05;
  c.beginPath();
  c.moveTo(-0.6, 0);
  c.quadraticCurveTo(-1.2, 0.1, -2, Math.sin(t) * 0.2);
  c.stroke();
  c.restore();
}

function jelly(c: C, x: number, y: number, size: number, t: number, colour: string) {
  const beat = 1 + Math.sin(t * 2) * 0.12;
  const g = c.createRadialGradient(x, y, 0, x, y, size * 2.6);
  g.addColorStop(0, `${colour}66`);
  g.addColorStop(1, `${colour}00`);
  c.fillStyle = g;
  c.fillRect(x - size * 2.6, y - size * 2.6, size * 5.2, size * 5.2);
  c.fillStyle = `${colour}b0`;
  c.beginPath();
  c.ellipse(x, y, size * beat, size * 0.85, 0, Math.PI, 0);
  for (let i = 4; i >= 0; i--) c.quadraticCurveTo(x - size * beat + ((i + 0.5) * size * beat * 2) / 5, y + size * 0.22, x - size * beat + (i * size * beat * 2) / 5, y);
  c.fill();
  c.strokeStyle = `${colour}80`;
  c.lineWidth = 1.5;
  for (let i = 0; i < 5; i++) {
    const tx = x + (i - 2) * size * 0.36;
    c.beginPath();
    c.moveTo(tx, y);
    c.bezierCurveTo(tx + Math.sin(t * 2 + i) * 9, y + size, tx - Math.sin(t * 2 + i) * 9, y + size * 1.7, tx + Math.sin(t * 1.4 + i) * 12, y + size * (2.1 + 0.5 * n(i)));
    c.stroke();
  }
}

function angler(c: C, x: number, y: number, size: number, dir: number, t: number) {
  const lx = x + dir * size * 1.5;
  const ly = y - size * 0.85 + Math.sin(t * 2) * 4;
  const g = c.createRadialGradient(lx, ly, 0, lx, ly, size * 2.4);
  g.addColorStop(0, 'rgba(180,255,214,.65)');
  g.addColorStop(0.2, 'rgba(110,240,190,.22)');
  g.addColorStop(1, 'rgba(110,240,190,0)');
  c.fillStyle = g;
  c.fillRect(lx - size * 2.4, ly - size * 2.4, size * 4.8, size * 4.8);
  c.save();
  c.translate(x, y);
  c.scale(dir * size, size);
  c.fillStyle = '#152438';
  c.beginPath();
  c.moveTo(1.05, -0.1);
  c.quadraticCurveTo(0.6, -0.85, -0.3, -0.55);
  c.lineTo(-1.1, -0.1);
  c.lineTo(-1.65, -0.5);
  c.lineTo(-1.55, 0.45);
  c.lineTo(-1, 0.15);
  c.quadraticCurveTo(-0.2, 0.95, 0.85, 0.5);
  c.lineTo(0.35, 0.18);
  c.fill();
  c.fillStyle = '#d9fff0';
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.moveTo(0.42 + i * 0.13, 0.12 - i * 0.04);
    c.lineTo(0.47 + i * 0.13, 0.3 - i * 0.02);
    c.lineTo(0.52 + i * 0.13, 0.1 - i * 0.04);
    c.fill();
  }
  c.beginPath();
  c.arc(0.45, -0.28, 0.09, 0, TAU);
  c.fill();
  c.restore();
  c.strokeStyle = '#2b4560';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(x + dir * size * 0.3, y - size * 0.6);
  c.quadraticCurveTo(x + dir * size, y - size * 1.6, lx, ly);
  c.stroke();
  c.fillStyle = '#eafff5';
  c.beginPath();
  c.arc(lx, ly, size * 0.12, 0, TAU);
  c.fill();
}

/** The diving bell on its cable, its lamp brighter the darker it gets. */
function bell(c: C, x: number, y: number, size: number, top: number, depth: number, t: number, side: number) {
  const dark = Math.min(1, depth / 2600);
  const sway = Math.sin(t * 0.8) * 0.05;
  c.strokeStyle = 'rgba(226,238,240,.55)';
  c.lineWidth = 1.6;
  c.beginPath();
  c.moveTo(x, top);
  c.lineTo(x, y - size * 1.1);
  c.stroke();
  c.save();
  c.translate(x, y - size * 1.1);
  c.rotate(sway);
  c.translate(0, size * 1.1);
  if (dark > 0.05) {
    // The beam, angled down and in towards the page.
    c.save();
    c.translate(-side * size * 0.5, size * 0.55);
    c.rotate(side * 0.42);
    const beam = c.createLinearGradient(0, 0, 0, size * 7);
    beam.addColorStop(0, `rgba(255,226,160,${0.4 * dark})`);
    beam.addColorStop(1, 'rgba(255,226,160,0)');
    c.fillStyle = beam;
    c.beginPath();
    c.moveTo(-size * 0.16, 0);
    c.lineTo(size * 0.16, 0);
    c.lineTo(size * 2, size * 7);
    c.lineTo(-size * 2, size * 7);
    c.fill();
    c.restore();
  }
  const metal = c.createLinearGradient(-size, 0, size, 0);
  metal.addColorStop(0, '#f2b457');
  metal.addColorStop(0.55, '#c97b2c');
  metal.addColorStop(1, '#70401a');
  c.fillStyle = metal;
  c.beginPath();
  c.arc(0, 0, size, 0, TAU);
  c.fill();
  c.fillRect(-size * 0.28, -size * 1.18, size * 0.56, size * 0.3);
  c.fillStyle = '#5b3414';
  c.fillRect(-size * 1.02, size * 0.42, size * 2.04, size * 0.13);
  for (let i = 0; i < 7; i++) {
    c.beginPath();
    c.arc((i - 3) * size * 0.28, size * 0.485, size * 0.035, 0, TAU);
    c.fillStyle = '#ffd99a';
    c.fill();
  }
  c.fillStyle = '#5b3414';
  c.beginPath();
  c.arc(-size * 0.12, -size * 0.12, size * 0.5, 0, TAU);
  c.fill();
  const glass = c.createRadialGradient(-size * 0.3, -size * 0.3, 0, -size * 0.12, -size * 0.12, size * 0.42);
  glass.addColorStop(0, '#fffbe6');
  glass.addColorStop(1, dark > 0.3 ? '#ffc861' : '#8fe3e8');
  c.fillStyle = glass;
  c.beginPath();
  c.arc(-size * 0.12, -size * 0.12, size * 0.4, 0, TAU);
  c.fill();
  // Whoever is in there.
  c.fillStyle = '#3a2412';
  c.beginPath();
  c.arc(-size * 0.12, -size * 0.1, size * 0.14, 0, TAU);
  c.ellipse(-size * 0.12, size * 0.26, size * 0.25, size * 0.22, 0, Math.PI, 0);
  c.fill();
  c.restore();
}

export function drawOcean(dive: Dive, { small = false } = {}): Draw {
  return (c, w, h, t, dt) => {
    // A canvas that has never moved (reduced motion, or its first frame) is already there.
    const gap = dive.target - dive.at;
    dive.at = dt === 0 && t > 0 ? dive.at : dive.at + gap * (1 - Math.exp(-dt * 1.5));
    if (Math.abs(gap) < 1) dive.at = dive.target;
    const speed = Math.min(1, Math.abs(gap) / 350);
    const scale = small ? SCALE * 0.5 : SCALE;
    const eye = h * EYE;
    const top = dive.at * scale - eye + (small ? h * 0.2 : h * 0.24);
    /** Metres to a line on the picture, and the depth a line shows. */
    const y = (m: number) => m * scale - top;
    const depthAt = (line: number) => (line + top) / scale;
    const surface = y(0);
    const near = (m: number, room: number) => {
      const at = y(m);
      return at > -room && at < h + room ? at : null;
    };

    // ---- the water, and the sky while the surface is in view
    const sea = c.createLinearGradient(0, 0, 0, h);
    for (let i = 0; i <= 4; i++) sea.addColorStop(i / 4, water(depthAt((h * i) / 4)));
    c.fillStyle = sea;
    c.fillRect(0, 0, w, h);
    const swell = (x: number, k: number) => surface + Math.sin(x * 0.012 + t * 0.9 + k) * 5 + Math.sin(x * 0.027 - t * 0.6 + k * 2) * 3;
    if (surface > -20) {
      const sky = c.createLinearGradient(0, surface - h * 0.75, 0, surface);
      sky.addColorStop(0, '#13294f');
      sky.addColorStop(0.55, '#3f5487');
      sky.addColorStop(0.85, '#c9807c');
      sky.addColorStop(1, '#f7b977');
      const horizon = (k: number) => {
        c.beginPath();
        c.moveTo(0, 0);
        c.lineTo(w, 0);
        for (let x = w; x >= -12; x -= 12) c.lineTo(x, swell(x, k));
        c.lineTo(0, 0);
      };
      c.fillStyle = sky;
      horizon(0);
      c.fill();
      c.save();
      c.clip();
      const sun = c.createRadialGradient(w * 0.64, surface, 0, w * 0.64, surface, h * 0.45);
      sun.addColorStop(0, '#fff0c4');
      sun.addColorStop(0.13, '#ffe0a0');
      sun.addColorStop(0.15, 'rgba(255,205,130,.42)');
      sun.addColorStop(1, 'rgba(255,190,120,0)');
      c.fillStyle = sun;
      c.fillRect(0, 0, w, h);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = `rgba(255,214,190,${0.1 + 0.1 * n(i)})`;
        const cx = ((n(i) * w * 1.4 + t * (3 + 3 * n(i, 1))) % (w * 1.4)) - w * 0.2;
        c.beginPath();
        c.ellipse(cx, surface - h * (0.1 + 0.3 * n(i, 2)), w * (0.09 + 0.12 * n(i, 3)), 5 + 7 * n(i, 4), 0, 0, TAU);
        c.fill();
      }
      c.strokeStyle = '#1b2a48';
      c.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const gx = ((n(i, 5) * w + t * 14) % (w + 40)) - 20;
        const gy = surface - h * (0.16 + 0.16 * n(i, 6));
        const flap = 4 + Math.sin(t * 5 + i * 2) * 3;
        c.beginPath();
        c.moveTo(gx - 9, gy - flap);
        c.quadraticCurveTo(gx - 3, gy - flap, gx, gy);
        c.quadraticCurveTo(gx + 3, gy - flap, gx + 9, gy - flap);
        c.stroke();
      }
      c.restore();
      c.strokeStyle = 'rgba(255,232,196,.75)';
      c.lineWidth = 2;
      c.beginPath();
      for (let x = 0; x <= w + 12; x += 12) c.lineTo(x, swell(x, 0));
      c.stroke();
    }

    // ---- light from above, gone by 1,400 m
    const light = Math.max(0, 1 - dive.at / 1400);
    if (light > 0) {
      const from = Math.max(0, surface);
      for (let i = 0; i < 7; i++) {
        const x = w * (i / 6) + Math.sin(t * 0.25 + i * 1.7) * 40;
        const beam = c.createLinearGradient(0, from, 0, h);
        beam.addColorStop(0, `rgba(190,245,240,${0.17 * light * (0.6 + 0.4 * Math.sin(t * 0.6 + i))})`);
        beam.addColorStop(1, 'rgba(190,245,240,0)');
        c.fillStyle = beam;
        c.beginPath();
        c.moveTo(x, from);
        c.lineTo(x + 36, from);
        c.lineTo(x - 60, h);
        c.lineTo(x - 190, h);
        c.fill();
      }
    }

    // ---- what lives down here
    const size = small ? 0.6 : Math.min(1, 0.6 + w / 2600);
    for (let i = 0; i < 15; i++) {
      const m = 90 + i * 135 + 60 * n(i);
      const at = near(m, 120);
      if (at === null) continue;
      const dir = n(i, 1) > 0.5 ? 1 : -1;
      const travel = (n(i, 2) * w * 1.5 + t * (18 + 22 * n(i, 3))) % (w * 1.5);
      const x = dir > 0 ? travel - w * 0.25 : w * 1.25 - travel;
      c.fillStyle = `rgba(${m > 1100 ? '80,140,170' : '6,50,76'},${0.5 + 0.3 * n(i, 4)})`;
      const count = 5 + Math.floor(n(i, 5) * 8);
      for (let k = 0; k < count; k++)
        fish(c, x + (n(i * 9 + k, 6) - 0.5) * 170 * size, at + (n(i * 9 + k, 7) - 0.5) * 80 * size, (7 + 6 * n(i, 8)) * size, dir, Math.sin(t * 9 + k * 2) * 0.12);
    }
    for (const [m, k] of [[640, 0], [1450, 1], [2300, 2]] as const) {
      const at = near(m, 160);
      if (at === null) continue;
      c.fillStyle = c.strokeStyle = m > 2000 ? 'rgba(52,90,130,.75)' : 'rgba(6,42,70,.72)';
      ray(c, ((t * 26 + k * 500) % (w + 400)) - 200, at + Math.sin(t * 0.5) * 16, 58 * size, t + k);
    }
    for (let i = 0; i < 13; i++) {
      const at = near(1750 + i * 190 + 90 * n(i, 20), 130);
      if (at === null) continue;
      jelly(c, w * (0.05 + 0.9 * n(i, 21)) + Math.sin(t * 0.3 + i) * 22, at + Math.sin(t * 0.7 + i) * 14, (16 + 20 * n(i, 22)) * size, t + i, ['#ff9fd0', '#8fd8ff', '#c9a6ff'][i % 3]);
    }
    for (let i = 0; i < 5; i++) {
      const at = near(4250 + i * 520, 180);
      if (at === null) continue;
      const dir = i % 2 ? 1 : -1;
      angler(c, w * (i % 2 ? 0.12 : 0.86) + Math.sin(t * 0.22 + i) * w * 0.05, at + Math.sin(t * 0.6 + i) * 10, (34 + 16 * n(i, 30)) * size, dir, t + i);
    }

    // ---- glowing specks in the dark, and snow falling through all of it
    const dark = Math.min(1, Math.max(0, (dive.at - 1500) / 2500));
    for (let i = 0; i < (small ? 26 : 80); i++) {
      const fall = n(i, 40) * h * 1.1 + t * (5 + 9 * n(i, 41)) - top * (0.35 + 0.5 * n(i, 42));
      const sy = (((fall % (h + 20)) + h + 20) % (h + 20)) - 10;
      if (sy < surface + 8) continue;
      const sx = n(i, 43) * w + Math.sin(t * 0.4 + i) * 9;
      const lit = i % 4 === 0 && dark > 0;
      c.fillStyle = lit ? `rgba(120,255,214,${dark * (0.4 + 0.5 * Math.sin(t * 1.6 + i))})` : 'rgba(214,236,240,.3)';
      // Sinking stretches them into streaks.
      const long = 1 + speed * 26 * n(i, 44);
      c.fillRect(sx, sy, lit ? 2.6 : 1.7, (lit ? 2.6 : 1.7) * long);
    }

    // ---- the floor
    const floor = y(FLOOR) + h * 0.24;
    if (floor < h + 60) {
      const bed = (x: number) => floor + Math.sin(x * 0.008) * 14 + Math.sin(x * 0.021 + 1) * 7;
      for (const [vx, k] of [[0.1, 0], [0.9, 1], [0.32, 2]] as const) {
        const x = w * vx;
        for (let i = 0; i < 9; i++) {
          const p = (t * 0.16 + i / 9 + k * 0.3) % 1;
          c.fillStyle = `rgba(255,${Math.round(150 - 90 * p)},70,${0.3 * (1 - p)})`;
          c.beginPath();
          c.arc(x + Math.sin(p * 6 + i) * 11 * p, bed(x) - 46 - p * 170, 7 + 26 * p, 0, TAU);
          c.fill();
        }
        c.fillStyle = '#150f18';
        c.beginPath();
        c.moveTo(x - 34, bed(x) + 20);
        c.lineTo(x - 10, bed(x) - 52);
        c.lineTo(x + 11, bed(x) - 48);
        c.lineTo(x + 36, bed(x) + 20);
        c.fill();
      }
      c.fillStyle = '#0c0a13';
      c.beginPath();
      c.moveTo(0, h + 2);
      for (let x = 0; x <= w + 14; x += 14) c.lineTo(x, bed(x));
      c.lineTo(w, h + 2);
      c.fill();
      // The chest at the bottom of it all.
      const x = w > 740 ? w - Math.max(60, (w - 620) / 4) : w * 0.74;
      const cy = bed(x) + 4;
      const shine = c.createRadialGradient(x, cy - 22, 0, x, cy - 22, 130);
      shine.addColorStop(0, `rgba(255,214,110,${0.55 + 0.15 * Math.sin(t * 2)})`);
      shine.addColorStop(1, 'rgba(255,214,110,0)');
      c.fillStyle = shine;
      c.fillRect(x - 130, cy - 152, 260, 260);
      c.fillStyle = '#7a4a1e';
      c.fillRect(x - 27, cy - 24, 54, 26);
      c.fillStyle = '#ffd35c';
      c.fillRect(x - 27, cy - 27, 54, 5);
      c.fillRect(x - 5, cy - 24, 10, 26);
      c.fillStyle = '#8f5825';
      c.beginPath();
      c.moveTo(x - 27, cy - 34);
      c.lineTo(x - 22, cy - 54);
      c.lineTo(x + 32, cy - 54);
      c.lineTo(x + 27, cy - 34);
      c.fill();
    }

    // ---- the ruler down the right-hand edge
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    if (!small) {
      c.font = "600 13px 'Barlow Condensed', sans-serif";
      for (let m = Math.max(0, Math.ceil(depthAt(0) / 50) * 50); m <= Math.min(FLOOR, depthAt(h)); m += 50) {
        const at = y(m);
        const big = m % 250 === 0;
        c.fillStyle = `rgba(222,240,242,${big ? 0.6 : 0.26})`;
        c.fillRect(w - (big ? 20 : 11), at, big ? 20 : 11, 1.5);
        if (big && w > 700) c.fillText(`${m.toLocaleString('en-US')} m`, w - 27, at);
      }
    }

    // ---- the bell, and the bubbles off it
    // In the margin left of the cards where there is one; on a phone, up beside the depth.
    const margin = (w - 620) / 2;
    const wide = margin > 48;
    const bx = small ? w * 0.86 : wide ? Math.max(margin / 2, margin - 110) : w * 0.62;
    const by = y(dive.at) + (small ? 0 : wide ? h * 0.24 : -h * 0.14) + (dive.at < 60 ? Math.sin(t * 0.9) * 5 : 0);
    const bs = small ? Math.min(26, h * 0.12) : wide ? Math.min(46, margin * 0.36) : 21;
    for (let i = 0; i < 12 + speed * 26; i++) {
      const p = (t * (0.22 + 0.2 * n(i, 50)) + n(i, 51)) % 1;
      const uy = by - bs - p * h * 0.55;
      if (uy < surface + 6) continue;
      c.strokeStyle = `rgba(214,246,250,${0.65 * (1 - p)})`;
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(bx + (n(i, 52) - 0.5) * bs * 2 + Math.sin(p * 9 + i) * 7, uy, 1.5 + 5 * n(i, 53) * (0.5 + p), 0, TAU);
      c.stroke();
    }
    // From a buoy while the surface is in view, else from somewhere above.
    const buoy = surface > 0 && by - bs * 2 > surface;
    if (buoy) {
      const top = swell(bx, 0);
      c.fillStyle = '#e8543f';
      c.beginPath();
      c.arc(bx, top + 2, 9, 0, TAU);
      c.fill();
      c.fillStyle = '#fff3df';
      c.fillRect(bx - 9, top, 18, 4);
    }
    bell(c, bx, by, bs, buoy ? surface + 9 : Math.min(0, by), dive.at, t, small || !wide ? 1 : -1);

    // ---- a rare answer: rings of light out from the bell
    if (dive.flash >= 0) {
      dive.flash += dt;
      if (dive.flash > 2.2) dive.flash = -1;
      else
        for (let i = 0; i < 3; i++) {
          const p = dive.flash / 1.8 - i * 0.16;
          if (p <= 0 || p >= 1) continue;
          c.strokeStyle = `rgba(150,255,232,${0.75 * (1 - p)})`;
          c.lineWidth = 5 * (1 - p) + 1;
          c.beginPath();
          c.arc(bx, by, bs + p * w * 0.7, 0, TAU);
          c.stroke();
        }
    }
  };
}
