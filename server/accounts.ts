import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import { checkPassword } from '@/account/rules';
import { checkName, nameKey } from '@/games/deep-cut/names';
import { HttpError } from './http-error';
import type { Account, Store } from './store';

/**
 * Player accounts (the user, 24 Dec 2026: "if you want to appear in the
 * leaderboard create an account"). Every game plays without one; it exists to
 * put one lasting name on the leaderboards: one dive a day on Deep Cut's, the
 * best streaks on Higher or Lower's.
 *
 * A nickname and a password, and no email: there is nothing here that says who
 * someone is, and nothing to send mail with. A recovery code, shown once, is
 * the way back in when the password is lost.
 *
 * What is kept: the password through scrypt, and only hashes of the recovery
 * code and of each session's token, so a copy of the database logs nobody in.
 */

const COOKIE = 'os_player';
const SESSION_DAYS = 180;

/** 16 MB a hash, OWASP's setting for it: a small dyno must take several at once. */
const COST = { N: 2 ** 14, r: 8, p: 5 };
const KEY_BYTES = 32;

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, KEY_BYTES, COST, (error, key) => (error ? reject(error) : resolve(key))),
  );

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}.${(await derive(password, salt)).toString('hex')}`;
}

async function passwordFits(password: string, kept: string): Promise<boolean> {
  const [salt, key] = kept.split('.');
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'hex')), Buffer.from(key, 'hex'));
}

/** No 0/O or 1/I/L: people copy these by hand. 100 bits, so a plain hash keeps it safe. */
const CODE_LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
function newCode(): string {
  let letters = '';
  while (letters.length < 20) {
    // Bytes past the last whole multiple are dropped, so every letter is as likely.
    for (const byte of randomBytes(32)) {
      if (letters.length < 20 && byte < 248) letters += CODE_LETTERS[byte % CODE_LETTERS.length];
    }
  }
  return letters.match(/.{5}/g)!.join('-');
}
const codeHash = (code: string) => sha(code.toUpperCase().replace(/[^0-9A-Z]/g, ''));

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

function newPassword(value: unknown): string {
  const password = text(value);
  const error = checkPassword(password);
  if (error) throw new HttpError(400, error);
  return password;
}

// ---------------------------------------------------------------- sessions --

function tokenOf(req: IncomingMessage): string | null {
  const part = String(req.headers.cookie ?? '')
    .split(';')
    .map((each) => each.trim())
    .find((each) => each.startsWith(`${COOKIE}=`));
  return part?.slice(COOKIE.length + 1) || null;
}

const cookie = (value: string, days: number, secure: boolean) =>
  `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${days * 86_400}${secure ? '; Secure' : ''}`;

async function openSession(store: Store, account: Account, secure: boolean): Promise<string> {
  const token = randomBytes(32).toString('hex');
  await store.addSession(sha(token), account.id, new Date(Date.now() + SESSION_DAYS * 86_400_000));
  return cookie(token, SESSION_DAYS, secure);
}

/** Who is asking, or null when nobody is logged in. */
export async function accountOf(store: Store, req: IncomingMessage): Promise<Account | null> {
  const token = tokenOf(req);
  if (!token) return null;
  const id = await store.sessionAccount(sha(token));
  return id ? store.account(id) : null;
}

// ----------------------------------------------------------------- actions --

export interface Entered {
  /** The set-cookie header that logs the browser in. */
  cookie: string;
  /** `code` only when a new recovery code was made: the one time it is shown. */
  body: { name: string; code?: string };
}

export async function signUp(store: Store, body: Record<string, unknown>, secure: boolean): Promise<Entered> {
  const checked = checkName(text(body.name));
  if ('error' in checked) throw new HttpError(400, checked.error);
  const password = newPassword(body.password);
  const code = newCode();
  const account: Account = {
    id: randomUUID(),
    name: checked.name,
    password: await hashPassword(password),
    code: codeHash(code),
    created: new Date().toISOString(),
  };
  if (!(await store.addAccount(account))) throw new HttpError(409, 'That nickname is taken');
  return { cookie: await openSession(store, account, secure), body: { name: account.name, code } };
}

const named = (store: Store, name: unknown) => store.accountNamed(nameKey(text(name).normalize('NFKC').replace(/\s+/g, ' ').trim()));

export async function logIn(store: Store, body: Record<string, unknown>, secure: boolean): Promise<Entered> {
  const account = await named(store, body.name);
  if (!account || !(await passwordFits(text(body.password), account.password))) {
    throw new HttpError(401, 'Wrong nickname or password');
  }
  return { cookie: await openSession(store, account, secure), body: { name: account.name } };
}

/** A new password for whoever holds the recovery code. Logs every other browser out, and the code is used up. */
export async function recover(store: Store, body: Record<string, unknown>, secure: boolean): Promise<Entered> {
  const account = await named(store, body.name);
  if (!account || !timingSafeEqual(Buffer.from(codeHash(text(body.code))), Buffer.from(account.code))) {
    throw new HttpError(401, 'Wrong nickname or recovery code');
  }
  const password = await hashPassword(newPassword(body.password));
  const code = newCode();
  await store.saveAccount({ ...account, password, code: codeHash(code) });
  await store.endSessions(account.id);
  return { cookie: await openSession(store, account, secure), body: { name: account.name, code } };
}

export async function logOut(store: Store, req: IncomingMessage, secure: boolean): Promise<string> {
  const token = tokenOf(req);
  if (token) await store.endSession(sha(token));
  return cookie('', 0, secure);
}

/** The account, its sessions and its name on every board, gone. The password again: a borrowed phone must not do this. */
export async function deleteAccount(store: Store, req: IncomingMessage, body: Record<string, unknown>, secure: boolean): Promise<string> {
  const account = await accountOf(store, req);
  if (!account) throw new HttpError(401, 'Log in first');
  if (!(await passwordFits(text(body.password), account.password))) throw new HttpError(403, 'Wrong password');
  await store.deleteAccount(account.id);
  return cookie('', 0, secure);
}
