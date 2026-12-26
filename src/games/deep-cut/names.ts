/**
 * Nicknames, one per account (`server/accounts.ts`): the one thing on the site
 * a player writes and everyone else reads, so the server holds each to these
 * rules and the form uses the same ones to say what is wrong before sending.
 */

export const NAME_MIN = 2;
export const NAME_MAX = 20;

/**
 * Never in a name, however it is spelled (`plain` undoes the usual digit
 * swaps, spaces and dots). Kept to stems that do not sit inside ordinary words
 * or handles; anything that slips through is removed on the dashboard.
 */
const BLOCKED = [
  'nigg', 'faggot', 'fuck', 'cunt', 'bitch', 'whore', 'rapist', 'porn', 'penis', 'vagina', 'pussy', 'hitler', 'nazi', 'kkk',
  'retard', 'tranny', 'pedo', 'killyourself', 'offspawn', 'admin',
];

const SWAPS: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b' };

const plain = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[0134578]/g, (digit) => SWAPS[digit])
    .replace(/[^\p{L}]/gu, '');

/** The name as it will show, or why it cannot. */
export function checkName(raw: string): { name: string } | { error: string } {
  const name = raw.normalize('NFKC').replace(/\s+/g, ' ').trim();
  const length = [...name].length;
  if (length < NAME_MIN || length > NAME_MAX) return { error: `Use ${NAME_MIN} to ${NAME_MAX} characters` };
  if (!/^[\p{L}\p{N} ._-]+$/u.test(name) || !/[\p{L}\p{N}]/u.test(name)) {
    return { error: 'Letters, numbers, spaces and . _ - only' };
  }
  const letters = plain(name);
  if (BLOCKED.some((word) => letters.includes(word))) return { error: 'Pick another name' };
  return { name };
}

/** Two names that read the same are the same name. */
export const nameKey = (name: string): string => name.toLowerCase();
