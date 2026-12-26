import { useEffect, useState } from 'react';
import type { Counts } from './engine';
import { ROUNDS } from './questions';

/**
 * The day's pick counts, one set per question, and its leaderboard, from the
 * server (`server/deep-cut.ts`).
 *
 * Never in the way of a game: a request that fails or takes longer than a few
 * seconds — offline, a dev server without the API — comes back null, and the
 * game scores by how well known each name is and says so.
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

async function call(path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`/api/deep-cut/${path}`, {
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
      signal: controller.signal,
    });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  } catch {
    return { status: 0, body: null };
  } finally {
    window.clearTimeout(timer);
  }
}

/** A day's counts, one per question in order, or null when they cannot be had. */
export async function fetchCounts(day: string): Promise<Counts[] | null> {
  const { status, body } = await call(day);
  if (status !== 200) return null;
  const rounds = (body as { rounds?: unknown } | null)?.rounds;
  if (!Array.isArray(rounds) || rounds.length !== ROUNDS) return null;
  const clean = rounds.map(readCounts);
  return clean.every((counts): counts is Counts => counts !== null) ? clean : null;
}

/** Tells the server question `round` (from 0) is on screen. An answer waits for it, so they cannot arrive swapped. */
let started: Promise<unknown> = Promise.resolve();
export function sendStart(day: string, run: string, round: number): void {
  started = call(`${day}/start`, { run, round });
}

/** Your answer to question `round`: the points and share the server gave it, or null when it did not go through. */
export async function sendPick(
  day: string,
  run: string,
  round: number,
  pick: string,
): Promise<{ points: number; share: number } | null> {
  await started;
  const { status, body } = await call(day, { run, round, pick });
  const { points, share } = (body ?? {}) as { points?: unknown; share?: unknown };
  return status === 200 && typeof points === 'number' && typeof share === 'number' ? { points, share } : null;
}

export interface BoardRow {
  rank: number;
  name: string;
  points: number;
  you?: true;
}

export interface Board {
  players: number;
  rows: BoardRow[];
  /**
   * `off`: it was on the board and taken off, so it does not go back on by itself.
   * `rounds`: each question's points as they stand, null where no answer of yours arrived.
   */
  you: { rank: number; name: string | null; points: number; rounds: (number | null)[]; off?: true } | null;
}

const readBoard = (body: unknown): Board | null =>
  typeof body === 'object' && body !== null && Array.isArray((body as Board).rows) ? (body as Board) : null;

/** The day's leaderboard, with `run`'s place on it when given. Null when it cannot be had. */
export async function fetchBoard(day: string, run: string | null): Promise<Board | null> {
  const mine = run ? await call(`${day}/board`, { run }) : null;
  // A day that has closed, or a dive the server never saw, still has a board to read.
  const { status, body } = mine?.status === 200 ? mine : await call(`${day}/board`);
  return status === 200 ? readBoard(body) : null;
}

/** Puts the dive on the board under the account logged in, or takes it off. */
export async function sendJoin(day: string, run: string, join: boolean): Promise<{ board: Board } | { error: string }> {
  const { status, body } = await call(`${day}/board`, { run, join });
  const board = status === 200 ? readBoard(body) : null;
  if (board) return { board };
  const error = (body as { error?: unknown } | null)?.error;
  return { error: typeof error === 'string' ? error : 'Could not reach the leaderboard' };
}

/** A dive's id: random, and known to this browser only. `randomUUID` is missing on a plain-http address. */
export function newRun(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

/** A day's counts, read when `enabled` turns on. Undefined while loading, null when unavailable. */
export function useCounts(day: string, enabled: boolean): Counts[] | null | undefined {
  const [state, setState] = useState<{ day: string; counts: Counts[] | null } | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    void fetchCounts(day).then((counts) => {
      if (live) setState({ day, counts });
    });
    return () => {
      live = false;
    };
  }, [day, enabled]);
  return state?.day === day ? state.counts : undefined;
}
