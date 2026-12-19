import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { SITE_URL } from './site';

/**
 * Challenge links: the same puzzle, sent to a friend.
 *
 * Dailies were the site's way of putting two people on one puzzle, and they
 * need a crowd to be worth it (dailies off since 12 Nov 2026). A challenge link
 * does it for two: the end of every round offers a link that opens the same
 * puzzle — the same board, the same secret player, the same deal — with the
 * sender's score on top. The user, 19 Dec 2026: "Make it shareable, I like it."
 *
 * What makes a puzzle "the same" is each game's business, so the link carries
 * a small game-defined payload: `s`, the one thing that picks the puzzle (a
 * board id, a secret player's page name, a seed), and `o`, the setup around it
 * (a difficulty, a mode). It is base64url JSON rather than readable query
 * parameters so the answer is not sitting in the address bar for the friend
 * to read — not encryption, just not a spoiler at a glance.
 *
 * A link made before the data changes may open a slightly different puzzle
 * when the puzzle comes from a seed: accepted, since the link is for playing
 * with a friend now, not for keeping.
 */

export const CHALLENGE_PARAM = 'c';

export interface Challenge {
  /** The game's own key for the puzzle: a board id, a page name, a seed. */
  s: string;
  /** The setup around it — difficulty, mode, category. */
  o?: Record<string, string | number | boolean>;
  /** The sender's result as the share text said it: "8/10", "3 clues". */
  b?: string;
}

function toBase64Url(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): string {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

export function encodeChallenge(challenge: Challenge): string {
  return toBase64Url(JSON.stringify(challenge));
}

/** The challenge in a link, or null for anything that is not one — a typo, an old shape. */
export function decodeChallenge(text: string | null): Challenge | null {
  if (!text) return null;
  try {
    const value: unknown = JSON.parse(fromBase64Url(text));
    if (!value || typeof value !== 'object') return null;
    const { s, o, b } = value as Record<string, unknown>;
    if (typeof s !== 'string' || !s) return null;
    if (o !== undefined && (typeof o !== 'object' || o === null || Array.isArray(o))) return null;
    if (b !== undefined && typeof b !== 'string') return null;
    return { s, o: o as Challenge['o'], b: b as string | undefined };
  } catch {
    return null;
  }
}

/** The full address of a game's page with a challenge on it. */
export function challengeUrl(slug: string, challenge: Challenge | null | undefined): string {
  const base = `${SITE_URL}/game/${slug}`;
  return challenge ? `${base}?${CHALLENGE_PARAM}=${encodeChallenge(challenge)}` : base;
}

/** A setup option from a challenge, as a string, or `fallback` when absent or not one of `allowed`. */
export function option<T extends string>(
  challenge: Challenge | null,
  key: string,
  allowed: readonly T[],
  fallback: T,
): T {
  const value = challenge?.o?.[key];
  return typeof value === 'string' && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/**
 * The challenge this page was opened with, and a way to put it down.
 *
 * Read from the address on every render, so it is there on the first one and
 * a game can start the challenged puzzle straight from its initial state.
 * `clear` takes the parameter out of the address — call it when the player
 * moves on to a puzzle of their own, so a reload does not drop them back into
 * the friend's one and a share from the next round does not carry it.
 */
export function useChallenge(): { challenge: Challenge | null; clear: () => void } {
  const [params, setParams] = useSearchParams();
  const raw = params.get(CHALLENGE_PARAM);
  const challenge = useMemo(() => decodeChallenge(raw), [raw]);
  const clear = useCallback(() => {
    if (!raw) return;
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete(CHALLENGE_PARAM);
        return next;
      },
      { replace: true },
    );
  }, [raw, setParams]);
  return { challenge, clear };
}
