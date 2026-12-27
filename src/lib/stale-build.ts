/**
 * A tab left open across a deploy asks for files the new build no longer has:
 * "Failed to fetch dynamically imported module", "Unable to preload CSS". The
 * page is fine once reloaded, so it reloads itself — once, so a file that is
 * really missing shows the error page instead of reloading for ever.
 */

const KEY = 'chillfn:stale-reload';
/** A second failure this soon after a reload is not a stale tab. */
const AGAIN_MS = 5 * 60_000;
const STALE = /dynamically imported module|unable to preload css|importing a module script failed/i;

let reloading = false;
export const isReloading = (): boolean => reloading;

/** Reloads the page for a missing build file. False when it already tried, or the browser is just offline. */
function reload(): boolean {
  if (reloading) return true;
  try {
    if (!navigator.onLine || Date.now() - Number(sessionStorage.getItem(KEY)) < AGAIN_MS) return false;
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    // No storage to remember the try in, so no way to stop a loop.
    return false;
  }
  reloading = true;
  window.location.reload();
  return true;
}

export const reloadIfStale = (error: unknown): boolean =>
  STALE.test(error instanceof Error ? error.message : String(error)) && reload();

/** Vite says so itself when a file of a lazy page does not load. */
export function installStaleReload(): void {
  window.addEventListener('vite:preloadError', () => void reload());
}
