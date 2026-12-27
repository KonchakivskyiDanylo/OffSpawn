import { useEffect, useState } from 'react';
import { readRates, type Deal, type RatesFile } from './deal';
import type { Rates } from './engine';

/**
 * The page's half of `server/higher-lower.ts`: how past rounds went, and the
 * leaderboard. Never in the way of a game: a request that fails or takes too
 * long comes back empty, and the run is dealt by its gaps alone and stays off
 * the board.
 */

const TIMEOUT_MS = 4_000;

async function call(path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`/api/higher-lower/${path}`, {
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    return { status: res.status, body: await res.json() };
  } catch {
    return { status: 0, body: null };
  } finally {
    window.clearTimeout(timer);
  }
}

/** A day and how the rounds before it went, null when the site could not say. */
export interface Deck {
  day: string;
  rates: Rates | null;
}

const loaded = new Map<string, Promise<Rates | null>>();
function loadRates(day: string): Promise<Rates | null> {
  let made = loaded.get(day);
  if (!made) {
    made = call(`rates/${day}`).then(({ status, body }) => {
      const file = body as RatesFile | null;
      if (status === 200 && Array.isArray(file?.players) && Array.isArray(file.pairs)) return readRates(file);
      loaded.delete(day);
      return null;
    });
    loaded.set(day, made);
  }
  return made;
}

/** `day`'s deck: undefined until the first one is in. At midnight the old one stays until the new one is. */
export function useDeck(day: string): Deck | undefined {
  const [deck, setDeck] = useState<Deck>();
  useEffect(() => {
    let live = true;
    void loadRates(day).then((rates) => live && setDeck({ day, rates }));
    return () => {
      live = false;
    };
  }, [day]);
  return deck;
}

/** Tells the server a run began. The token it signs is what lets the run onto the board; null when it did not answer. */
export async function sendRunStart(deal: Deal): Promise<string | null> {
  const { status, body } = await call('start', deal);
  const token = (body as { token?: unknown } | null)?.token;
  return status === 200 && typeof token === 'string' ? token : null;
}

export interface Board {
  players: number;
  rows: { rank: number; name: string; score: number; you?: true }[];
  /** The run just sent, and the place its score has or would take. */
  run: { score: number; rank: number } | null;
}

const readBoard = ({ status, body }: { status: number; body: unknown }): { board: Board } | { error: string } => {
  if (status === 200 && Array.isArray((body as Board | null)?.rows)) return { board: body as Board };
  const error = (body as { error?: unknown } | null)?.error;
  return { error: typeof error === 'string' ? error : 'The leaderboard cannot be reached right now' };
};

export const fetchBoard = async (category: string, level: string) =>
  readBoard(await call(`board?${new URLSearchParams({ category, level })}`));

export const sendRun = async (deal: Deal, token: string, answers: string) => readBoard(await call('finish', { ...deal, token, answers }));

export const leaveBoard = async (category: string, level: string) => readBoard(await call('leave', { category, level }));
