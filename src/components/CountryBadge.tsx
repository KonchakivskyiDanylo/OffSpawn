/**
 * Country marker.
 *
 * Deliberately a text badge rather than a flag emoji: Windows browsers do not
 * render regional-indicator flags at all, so emoji would show as bare letters
 * for a large share of players.
 */
export function CountryBadge({ code, name }: { code: string | null; name?: string | null }) {
  // Most of the Liquipedia roster publishes a nationality and some does not.
  // Rendering nothing beats every caller writing the same guard.
  if (!code) return null;
  return (
    <span className="flag" title={name ?? code}>
      {countryLabel(code)}
    </span>
  );
}

/**
 * The letters shown for a country code. The codes are ISO 3166 (Liquipedia's
 * flags use them), where the United Kingdom is GB; players and fans say UK, so
 * the badge does too (the user, 20 Dec 2026: "I would probably prefer UK").
 * Only the label changes: data, answers and stored rounds keep `gb`.
 */
export function countryLabel(code: string): string {
  const upper = code.toUpperCase();
  return upper === 'GB' ? 'UK' : upper;
}
