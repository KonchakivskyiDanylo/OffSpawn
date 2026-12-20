import { useEffect, useState } from 'react';
import type { Counts } from './engine';

/**
 * The day's pick counts, from the server (`/api/deep-cut/<day>` in
 * `server/index.ts`).
 *
 * Never in the way of a game: a request that fails or takes longer than a few
 * seconds — offline, a dev server without the API — comes back null, and the
 * game scores from the prior alone and says so.
 */

const TIMEOUT_MS = 4000;

function readCounts(body: unknown): Counts | null {
  if (typeof body !== 'object' || body === null) return null;
  const { total, picks } = body as { total?: unknown; picks?: unknown };
  if (typeof total !== 'number' || typeof picks !== 'object' || picks === null) return null;
  const clean: Record<string, number> = {};
  for (const [id, n] of Object.entries(picks)) if (typeof n === 'number' && n > 0) clean[id] = n;
  return { total, picks: clean };
}

async function call(day: string, init?: RequestInit): Promise<Counts | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`/api/deep-cut/${day}`, {
      ...init,
      headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}) },
      signal: controller.signal,
    });
    return res.ok ? readCounts(await res.json()) : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

/** A day's counts, or null when they cannot be had. */
export const fetchCounts = (day: string): Promise<Counts | null> => call(day);

/** Adds your pick and returns the day's counts with it, or null when it did not go through. */
export const sendPick = (day: string, id: string): Promise<Counts | null> =>
  call(day, { method: 'POST', body: JSON.stringify({ pick: id }) });

/**
 * A day's counts, read once when `enabled` turns on (and again when `day`
 * changes). `counts` is undefined while loading, null when unavailable.
 */
export function useCounts(day: string, enabled: boolean): [Counts | null | undefined, (counts: Counts | null) => void] {
  const [state, setState] = useState<{ day: string; counts: Counts | null | undefined }>({ day, counts: undefined });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchCounts(day).then((counts) => {
      if (live) setState((prev) => (prev.day === day && prev.counts ? prev : { day, counts }));
    });
    return () => {
      live = false;
    };
  }, [day, enabled]);
  const counts = state.day === day ? state.counts : undefined;
  return [counts, (next) => setState({ day, counts: next })];
}
