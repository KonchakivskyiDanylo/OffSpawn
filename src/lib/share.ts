/**
 * Copies, or hands to the phone's share sheet where there is one — a phone is
 * where most results get posted from, and its sheet goes straight to the apps.
 *
 * Shared by the daily puzzle's end (`DailyEnd`) and every unlimited round's
 * Share button (`ShareRound`).
 */
export async function shareText(text: string): Promise<'shared' | 'copied' | 'failed'> {
  const phone = typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches;
  if (phone) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (error) {
      if ((error as Error)?.name === 'AbortError') return 'shared';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'failed';
  }
}
