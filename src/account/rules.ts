/** Password rules, shared by the form and the server. Nickname rules are `games/deep-cut/names.ts`. */

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

/** What is wrong with a new password, or null when it will do. */
export function checkPassword(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters for the password`;
  if (password.length > PASSWORD_MAX) return `Use at most ${PASSWORD_MAX} characters for the password`;
  return null;
}
