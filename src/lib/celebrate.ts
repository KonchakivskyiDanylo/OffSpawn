import { gameColours } from '@/games/theme';
import { reducedMotion } from './canvas';

/** A burst in the game's colours over the whole page, for a round won. Two seconds, and it takes no clicks. */
export function celebrate(game: string): void {
  if (typeof document === 'undefined' || reducedMotion()) return;
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  if (!c) return;
  const w = (canvas.width = window.innerWidth);
  const h = (canvas.height = window.innerHeight);
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:90;pointer-events:none';
  document.body.append(canvas);

  const colours = [...gameColours(game), '#ffffff'];
  // From both bottom corners, crossing in the middle.
  const bits = Array.from({ length: 130 }, (_, i) => {
    const left = i % 2 === 0;
    const angle = (left ? -1.05 : -2.09) + (Math.random() - 0.5) * 0.7;
    const speed = h * (0.9 + Math.random() * 0.75);
    return {
      x: left ? 0 : w,
      y: h * 0.92,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 5 + Math.random() * 8,
      spin: Math.random() * 12 - 6,
      colour: colours[i % 3],
    };
  });
  const start = performance.now();
  let last = start;
  const tick = (now: number) => {
    const age = (now - start) / 1000;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (age > 2.2) {
      canvas.remove();
      return;
    }
    c.clearRect(0, 0, w, h);
    c.globalAlpha = Math.min(1, (2.2 - age) * 1.6);
    for (const bit of bits) {
      bit.vy += h * 1.5 * dt;
      bit.vx *= 1 - 0.9 * dt;
      bit.x += bit.vx * dt;
      bit.y += bit.vy * dt;
      c.save();
      c.translate(bit.x, bit.y);
      c.rotate(age * bit.spin);
      c.scale(1, Math.cos(age * bit.spin * 1.7));
      c.fillStyle = bit.colour;
      c.fillRect(-bit.size / 2, -bit.size / 3, bit.size, bit.size * 0.66);
      c.restore();
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
