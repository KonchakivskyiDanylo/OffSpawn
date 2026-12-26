import { useEffect, useSyncExternalStore } from 'react';

/**
 * The player's account in the browser (`server/accounts.ts`): who is logged
 * in, and the few calls that change it. The session itself is a cookie no
 * script can read, so the server is asked, once per page load and only by a
 * page that shows it.
 */

/** Undefined while asking, null when logged out or the server cannot be reached. */
let name: string | null | undefined;
let asked: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  name = next;
  for (const listener of listeners) listener();
}

async function call(path: string, method: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  try {
    const res = await fetch(`/api/account${path}`, {
      method,
      headers: { accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: res.status === 204 ? null : await res.json() };
  } catch {
    return { status: 0, body: null };
  }
}

const errorIn = (body: unknown): string => {
  const error = (body as { error?: unknown } | null)?.error;
  return typeof error === 'string' ? error : 'Could not reach the site. Try again in a minute';
};

/** The nickname logged in as. */
export function useAccount(): string | null | undefined {
  useEffect(() => {
    asked ??= call('', 'GET').then(({ status, body }) => {
      const got = (body as { name?: unknown } | null)?.name;
      // Logged in through the form while this was on its way: the form is right.
      if (name === undefined) set(status === 200 && typeof got === 'string' ? got : null);
    });
  }, []);
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => name,
    () => undefined,
  );
}

export type Entry = 'signup' | 'login' | 'recover';

/** Logs in one way or another. `code` is a new recovery code, to be shown once. */
export async function enter(
  way: Entry,
  fields: { name: string; password: string; code?: string },
): Promise<{ code: string | null; done: () => void } | { error: string }> {
  const { status, body } = await call(`/${way}`, 'POST', fields);
  const got = body as { name?: unknown; code?: unknown } | null;
  if (status !== 200 || typeof got?.name !== 'string') return { error: errorIn(body) };
  const entered = got.name;
  // Not told to the page yet: it would take the form, and the code on it, off the screen.
  return { code: typeof got.code === 'string' ? got.code : null, done: () => set(entered) };
}

export async function logOut(): Promise<string | null> {
  const { status, body } = await call('/logout', 'POST');
  if (status !== 204) return errorIn(body);
  set(null);
  return null;
}

export async function deleteAccount(password: string): Promise<string | null> {
  const { status, body } = await call('', 'DELETE', { password });
  if (status !== 204) return errorIn(body);
  set(null);
  return null;
}
