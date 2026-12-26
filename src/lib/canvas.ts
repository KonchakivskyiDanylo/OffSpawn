import { useEffect, useRef, type RefObject } from 'react';

/** Draws one frame. `t` is seconds since the canvas appeared, `dt` since its last frame. */
export type Draw = (c: CanvasRenderingContext2D, w: number, h: number, t: number, dt: number) => void;

export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Runs `draw` on a canvas sized to its box.
 *
 * Moving only while `playing`, on screen and in a visible tab; otherwise one
 * still frame, redrawn when the size, the theme or `still` changes. With
 * reduced motion asked for it never moves.
 */
export function useCanvas(draw: Draw, { playing = true, still = '', fps = 60 }: { playing?: boolean; still?: string | number; fps?: number } = {}): RefObject<HTMLCanvasElement> {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  latest.current = draw;
  // Kept across a pause, so a scene goes on from where it stopped.
  const clock = useRef(0);

  useEffect(() => {
    const canvas = ref.current;
    const c = canvas?.getContext('2d');
    if (!canvas || !c) return;
    const moving = playing && !reducedMotion();
    let frame = 0;
    let last = 0;
    let seen = true;
    let w = 0;
    let h = 0;

    const paint = (dt: number) => {
      if (!w || !h) return;
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.clearRect(0, 0, w, h);
      latest.current(c, w, h, clock.current, dt);
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      // A few ms of slack, or a 60 Hz screen would land on 20 rather than 30.
      if (last && now - last < 1000 / fps - 4) return;
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      clock.current += dt;
      paint(dt);
    };
    const run = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (moving && seen) frame = requestAnimationFrame(tick);
    };
    const size = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      paint(0);
    };

    const sizes = new ResizeObserver(size);
    sizes.observe(canvas);
    const sight = new IntersectionObserver(([entry]) => {
      seen = entry.isIntersecting;
      run();
    });
    sight.observe(canvas);
    const theme = new MutationObserver(() => paint(0));
    theme.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    size();
    run();
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      theme.disconnect();
    };
  }, [playing, still, fps]);

  return ref;
}

/** The same number between 0 and 1 for the same `i` and `k`, so a scene keeps its layout from frame to frame. */
export function noise(i: number, k = 0): number {
  const x = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return x - Math.floor(x);
}
