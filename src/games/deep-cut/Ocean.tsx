import { useEffect, useMemo, useRef, useState } from 'react';
import { reducedMotion, useCanvas } from '@/lib/canvas';
import { drawOcean, type Dive } from './sea';
import { METRES } from './play';

/**
 * The sea behind a dive (`sea.ts`), sinking to `points`. `flash` is the
 * number of the last rare answer: a new one sends out rings of light.
 */
export function Ocean({ points, flash = 0, small = false }: { points: number; flash?: number; small?: boolean }) {
  // Opens where the dive already is; only what is scored from here on sinks.
  const dive = useRef<Dive>({ target: points * METRES, at: points * METRES, flash: -1 }).current;
  dive.target = points * METRES;
  if (typeof window !== 'undefined' && reducedMotion()) dive.at = dive.target;
  const seen = useRef(flash);
  useEffect(() => {
    if (flash > seen.current) dive.flash = 0;
    seen.current = flash;
  }, [flash, dive]);
  const draw = useMemo(() => drawOcean(dive, { small }), [dive, small]);
  const ref = useCanvas(draw, { still: points });
  return <canvas ref={ref} className="dc-ocean" aria-hidden="true" />;
}

/** A number that counts up to `value` when it changes, starting from `from` when it first shows. */
export function useCountUp(value: number, from = value): number {
  const [shown, setShown] = useState(from);
  const now = useRef(from);
  useEffect(() => {
    if (now.current === value) return;
    if (reducedMotion()) {
      now.current = value;
      setShown(value);
      return;
    }
    const start = performance.now();
    const begin = now.current;
    let frame = 0;
    const tick = (at: number) => {
      const p = Math.min(1, (at - start) / 1300);
      now.current = Math.round(begin + (value - begin) * (1 - (1 - p) ** 3));
      setShown(now.current);
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return shown;
}
