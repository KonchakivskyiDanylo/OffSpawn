import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import type { DailySet } from '@/daily/types';
import { nameKey } from '@/games/deep-cut/names';
import type { Platform } from '@/data/socials';
import type {
  ClientError,
  FunnelCount,
  GameId,
  RoundRecord,
  Stored,
  StoredSupport,
  SupportRequest,
  SupportStatus,
} from '@/analytics/types';

/**
 * One LiquipediaDB webhook ping, as Liquipedia sent it: a page on the wiki was
 * edited (or created), purged, deleted or moved. `from_*` only on a move.
 */
export interface PageChange {
  event: 'edit' | 'purge' | 'delete' | 'move';
  wiki: string;
  page: string;
  namespace: number;
  from_page?: string;
  from_namespace?: number;
}

/**
 * Where the server keeps what the site sends.
 *
 * Postgres when `DATABASE_URL` is set — Heroku sets it when a Postgres add-on
 * is attached — and a folder of JSON-lines files otherwise, so the whole thing
 * runs on a laptop with nothing installed. Both keep the record exactly as it
 * arrived; the dashboard is computed from it on request (`aggregate.ts`).
 */
export interface Store {
  addRound(body: RoundRecord): Promise<void>;
  /** One game's rounds, whole, oldest first. `since` limits it, for the dashboard's day filter. */
  rounds(since: Date | undefined, game: GameId): Promise<Stored<RoundRecord>[]>;
  /**
   * Every game's rounds without what happened in them (`r`, nearly all of a
   * record's size): enough to count them. The dashboard used to hold every
   * whole round in memory at once.
   */
  roundHeads(since?: Date): Promise<Stored<RoundRecord>[]>;
  /** Every game's rounds, whole, oldest first, a page at a time. */
  roundPages(since?: Date): AsyncIterable<Stored<RoundRecord>[]>;
  /** Adds one to an hour's count of page opens or round starts — totals only, never a row per visit. */
  addFunnel(key: Omit<FunnelCount, 'n'>): Promise<void>;
  /** The counts from the hour `since` falls in on. */
  funnel(since?: Date): Promise<FunnelCount[]>;
  addSupport(body: SupportRequest): Promise<void>;
  /** Newest first. */
  support(): Promise<StoredSupport[]>;
  setSupportStatus(id: number, status: SupportStatus): Promise<boolean>;
  addError(body: ClientError): Promise<void>;
  /** Newest first. */
  errors(limit: number): Promise<Stored<ClientError>[]>;
  /** Deletes errors for good, once dealt with. */
  dropErrors(ids: readonly number[]): Promise<void>;
  addPageChange(body: PageChange): Promise<void>;
  /** Oldest first, the ones after id `after` — the updater keeps its own cursor. */
  pageChanges(after: number, limit: number): Promise<Stored<PageChange>[]>;
  /** Newest first, the ones at or after `since` — how far the data is behind (`data-status.ts`). */
  pageChangesSince(since: Date, limit: number): Promise<Stored<PageChange>[]>;
  /** One day's daily puzzles, or null if nobody has asked for that day yet. */
  daily(day: string): Promise<DailySet | null>;
  /**
   * Keeps a day's puzzles unless the day already has some, and returns whichever
   * set is kept — the first one made always wins, so a day never changes.
   */
  addDaily(set: DailySet): Promise<DailySet>;
  /** The days from `since` on, oldest first — what a new day avoids repeating. */
  dailies(since: string): Promise<DailySet[]>;
  /** Replaces a day's puzzles — the schedule editor, for today and the days after it only. */
  setDaily(set: DailySet): Promise<void>;
  /** One platform's latest follower counts, or null. Only ever the latest: a new set replaces the old. */
  socials(platform: Platform): Promise<SocialCounts | null>;
  setSocials(platform: Platform, counts: SocialCounts): Promise<void>;
  /** The socials fetcher's own memory: YouTube's handle lookups, the Twitch login. Null deletes. */
  socialState(key: string): Promise<unknown>;
  setSocialState(key: string, value: unknown): Promise<void>;
  /**
   * The site's own settings, edited on the dashboard and read by the games —
   * so far only Tenite's popular boards (`SETTINGS` in index.ts). Null deletes,
   * and the game falls back to its built-in default.
   */
  setting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown): Promise<void>;
  /**
   * Adds one to a named count under `key` — Deep Cut's picks: "deep-cut:<day>:<question>"
   * and a player id. A total per field and nothing else: no time, no client.
   */
  bump(key: string, field: string): Promise<void>;
  /** Every count under `key`, by field; empty when there are none. */
  counts(key: string): Promise<Record<string, number>>;
  /** One Deep Cut dive by its id, or null. */
  deepCutRun(id: string): Promise<DeepCutRun | null>;
  /** Keeps a dive, replacing what was kept of it. False when its account already has another dive that day. */
  saveDeepCutRun(run: DeepCutRun): Promise<boolean>;
  /** The dives with a name that day, in no order. */
  deepCutBoard(day: string): Promise<DeepCutRun[]>;
  /** Takes an account's name off every board; its dives stay its own. */
  clearDeepCutName(account: string): Promise<void>;
  /** One Higher or Lower leaderboard, in no order. */
  higherLowerBoard(category: string, level: string): Promise<HigherLowerScore[]>;
  /** Keeps a score if it beats the account's best on that board. */
  keepHigherLower(score: HigherLowerScore): Promise<void>;
  /** Takes an account off one board, or off all of them. */
  dropHigherLower(account: string, board?: { category: string; level: string }): Promise<void>;
  /** Player accounts — see accounts.ts. False when the name is taken. */
  addAccount(account: Account): Promise<boolean>;
  account(id: string): Promise<Account | null>;
  /** By `nameKey`. */
  accountNamed(key: string): Promise<Account | null>;
  /** Replaces an account's record. Its name never changes. */
  saveAccount(account: Account): Promise<void>;
  /** The account, its sessions, its leaderboard scores, and its name and link on every dive. */
  deleteAccount(id: string): Promise<void>;
  /** A logged-in browser, by the hash of its cookie's token. */
  addSession(token: string, account: string, expires: Date): Promise<void>;
  /** The account a live session belongs to. */
  sessionAccount(token: string): Promise<string | null>;
  endSession(token: string): Promise<void>;
  endSessions(account: string): Promise<void>;
}

/** A player's account. Every secret in it is a hash — see accounts.ts. */
export interface Account {
  id: string;
  name: string;
  password: string;
  code: string;
  created: string;
  /** Kept off every leaderboard by the owner. */
  banned?: true;
}

/** Rounds read from the database at a time. */
const PAGE = 1_000;

/** One dive of Deep Cut, as the server followed it. */
export interface DeepCutRun {
  /** Random, made by the browser that plays it: who may put it on the board. Never sent to anyone else. */
  id: string;
  day: string;
  /** Whose it is once it has been on the board, also after it is taken off: an account has one dive a day. */
  account: string | null;
  /** On the leaderboard under this, the account's name; null while it is not on it. */
  name: string | null;
  points: number;
  /** Takes no more answers. */
  closed: boolean;
  /** The last thing that happened in it, ISO: of two level scores the earlier is higher. */
  at: string;
  /** Epoch ms each question came on screen, the right answer, its points. */
  rounds: { started: number; pick: string | null; points: number }[];
  /** Taken off the board by the owner: it cannot go back on. */
  removed?: true;
}

/** An account's best streak in one category and level. */
export interface HigherLowerScore {
  account: string;
  name: string;
  category: string;
  level: string;
  score: number;
  /** When it was made, ISO: of two level scores the earlier is higher. */
  at: string;
}

export interface SocialCounts {
  fetched: string;
  counts: Record<string, number>;
}

/** The UTC hour a moment falls in, "YYYY-MM-DDTHH" — the funnel's key, and sortable as text. */
export const hourKey = (at: Date): string => at.toISOString().slice(0, 13);

export async function openStore(): Promise<Store> {
  const url = process.env.DATABASE_URL;
  if (url) return PostgresStore.open(url);
  const dir = process.env.DATA_DIR ?? path.join(process.cwd(), 'server', '.data');
  return FileStore.open(dir);
}

// ----------------------------------------------------------------- Postgres --

class PostgresStore implements Store {
  private constructor(private readonly pool: pg.Pool) {}

  static async open(url: string): Promise<PostgresStore> {
    // Heroku's Postgres needs TLS and presents a certificate Node will not
    // verify out of the box; a local database needs neither.
    const local = /localhost|127\.0\.0\.1/.test(url);
    const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false } });
    // A database restart drops the idle connections, and without a listener
    // that error ends the process. The pool opens new ones by itself.
    pool.on('error', (error) => console.error('database connection lost:', error.message));
    await pool.query(`
      create table if not exists rounds (
        id bigserial primary key,
        at timestamptz not null default now(),
        game text not null,
        body jsonb not null
      );
      create index if not exists rounds_at on rounds (at);
      create table if not exists support (
        id bigserial primary key,
        at timestamptz not null default now(),
        status text not null default 'new',
        body jsonb not null
      );
      create table if not exists client_errors (
        id bigserial primary key,
        at timestamptz not null default now(),
        body jsonb not null
      );
      create table if not exists liquipedia_changes (
        id bigserial primary key,
        at timestamptz not null default now(),
        body jsonb not null
      );
      create table if not exists daily_puzzles (
        day text primary key,
        at timestamptz not null default now(),
        body jsonb not null
      );
      create table if not exists social_counts (
        platform text primary key,
        body jsonb not null
      );
      create table if not exists social_state (
        key text primary key,
        body jsonb not null
      );
      create table if not exists settings (
        key text primary key,
        body jsonb not null
      );
      create table if not exists counters (
        key text not null,
        field text not null,
        n integer not null,
        primary key (key, field)
      );
      create table if not exists deep_cut_runs (
        id text primary key,
        day text not null,
        account text,
        body jsonb not null
      );
      create unique index if not exists deep_cut_accounts on deep_cut_runs (day, account) where account is not null;
      create index if not exists deep_cut_by_account on deep_cut_runs (account) where account is not null;
      create table if not exists accounts (
        id text primary key,
        name_key text not null unique,
        body jsonb not null
      );
      create table if not exists higher_lower_scores (
        category text not null,
        level text not null,
        account text not null references accounts (id) on delete cascade,
        score integer not null,
        body jsonb not null,
        primary key (category, level, account)
      );
      create table if not exists sessions (
        token text primary key,
        account text not null references accounts (id) on delete cascade,
        expires timestamptz not null
      );
      create index if not exists sessions_account on sessions (account);
      create table if not exists funnel (
        hour text not null,
        page text not null,
        step text not null,
        mode text not null,
        n integer not null,
        primary key (hour, page, step, mode)
      );
    `);
    return new PostgresStore(pool);
  }

  async addRound(body: RoundRecord): Promise<void> {
    await this.pool.query('insert into rounds (game, body) values ($1, $2)', [body.game, body]);
  }

  private static round(row: { id: string; at: Date; body: RoundRecord }): Stored<RoundRecord> {
    return { id: Number(row.id), at: new Date(row.at).toISOString(), body: row.body };
  }

  async rounds(since: Date | undefined, game: GameId): Promise<Stored<RoundRecord>[]> {
    const { rows } = await this.pool.query('select id, at, body from rounds where at >= $1 and game = $2 order by id', [
      since ?? new Date(0),
      game,
    ]);
    return rows.map(PostgresStore.round);
  }

  async roundHeads(since?: Date): Promise<Stored<RoundRecord>[]> {
    const { rows } = await this.pool.query("select id, at, body - 'r' as body from rounds where at >= $1 order by id", [
      since ?? new Date(0),
    ]);
    return rows.map(PostgresStore.round);
  }

  async *roundPages(since?: Date): AsyncGenerator<Stored<RoundRecord>[]> {
    let after = 0;
    for (;;) {
      const { rows } = await this.pool.query('select id, at, body from rounds where at >= $1 and id > $2 order by id limit $3', [
        since ?? new Date(0),
        after,
        PAGE,
      ]);
      if (rows.length) yield rows.map(PostgresStore.round);
      if (rows.length < PAGE) return;
      after = Number(rows[rows.length - 1].id);
    }
  }

  async addFunnel({ hour, page, step, mode }: Omit<FunnelCount, 'n'>): Promise<void> {
    await this.pool.query(
      `insert into funnel (hour, page, step, mode, n) values ($1, $2, $3, $4, 1)
       on conflict (hour, page, step, mode) do update set n = funnel.n + 1`,
      [hour, page, step, mode],
    );
  }

  async funnel(since?: Date): Promise<FunnelCount[]> {
    const { rows } = await this.pool.query('select hour, page, step, mode, n from funnel where hour >= $1', [
      hourKey(since ?? new Date(0)),
    ]);
    return rows.map((row) => ({ ...row, n: Number(row.n) }));
  }

  async addSupport(body: SupportRequest): Promise<void> {
    await this.pool.query('insert into support (body) values ($1)', [body]);
  }

  async support(): Promise<StoredSupport[]> {
    const { rows } = await this.pool.query('select id, at, status, body from support order by id desc limit 500');
    return rows.map((row) => ({
      id: Number(row.id),
      at: new Date(row.at).toISOString(),
      status: row.status,
      body: row.body,
    }));
  }

  async setSupportStatus(id: number, status: SupportStatus): Promise<boolean> {
    const { rowCount } = await this.pool.query('update support set status = $1 where id = $2', [status, id]);
    return (rowCount ?? 0) > 0;
  }

  async addError(body: ClientError): Promise<void> {
    await this.pool.query('insert into client_errors (body) values ($1)', [body]);
  }

  async errors(limit: number): Promise<Stored<ClientError>[]> {
    const { rows } = await this.pool.query('select id, at, body from client_errors order by id desc limit $1', [limit]);
    return rows.map((row) => ({ id: Number(row.id), at: new Date(row.at).toISOString(), body: row.body }));
  }

  async dropErrors(ids: readonly number[]): Promise<void> {
    await this.pool.query('delete from client_errors where id = any($1::bigint[])', [ids]);
  }

  async addPageChange(body: PageChange): Promise<void> {
    await this.pool.query('insert into liquipedia_changes (body) values ($1)', [body]);
  }

  async pageChanges(after: number, limit: number): Promise<Stored<PageChange>[]> {
    const { rows } = await this.pool.query(
      'select id, at, body from liquipedia_changes where id > $1 order by id limit $2',
      [after, limit],
    );
    return rows.map((row) => ({ id: Number(row.id), at: new Date(row.at).toISOString(), body: row.body }));
  }

  async pageChangesSince(since: Date, limit: number): Promise<Stored<PageChange>[]> {
    const { rows } = await this.pool.query(
      'select id, at, body from liquipedia_changes where at >= $1 order by id desc limit $2',
      [since, limit],
    );
    return rows.map((row) => ({ id: Number(row.id), at: new Date(row.at).toISOString(), body: row.body }));
  }

  async daily(day: string): Promise<DailySet | null> {
    const { rows } = await this.pool.query('select body from daily_puzzles where day = $1', [day]);
    return rows[0]?.body ?? null;
  }

  async addDaily(set: DailySet): Promise<DailySet> {
    await this.pool.query('insert into daily_puzzles (day, body) values ($1, $2) on conflict (day) do nothing', [
      set.day,
      set,
    ]);
    return (await this.daily(set.day)) ?? set;
  }

  async dailies(since: string): Promise<DailySet[]> {
    const { rows } = await this.pool.query('select body from daily_puzzles where day >= $1 order by day', [since]);
    return rows.map((row) => row.body);
  }

  async setDaily(set: DailySet): Promise<void> {
    await this.pool.query(
      'insert into daily_puzzles (day, body) values ($1, $2) on conflict (day) do update set body = excluded.body',
      [set.day, set],
    );
  }

  async socials(platform: Platform): Promise<SocialCounts | null> {
    const { rows } = await this.pool.query('select body from social_counts where platform = $1', [platform]);
    return rows[0]?.body ?? null;
  }

  async setSocials(platform: Platform, counts: SocialCounts): Promise<void> {
    await this.pool.query(
      'insert into social_counts (platform, body) values ($1, $2) on conflict (platform) do update set body = excluded.body',
      [platform, counts],
    );
  }

  async socialState(key: string): Promise<unknown> {
    const { rows } = await this.pool.query('select body from social_state where key = $1', [key]);
    return rows[0]?.body ?? null;
  }

  async setSocialState(key: string, value: unknown): Promise<void> {
    if (value === null) {
      await this.pool.query('delete from social_state where key = $1', [key]);
      return;
    }
    await this.pool.query(
      'insert into social_state (key, body) values ($1, $2) on conflict (key) do update set body = excluded.body',
      [key, JSON.stringify(value)],
    );
  }

  async setting(key: string): Promise<unknown> {
    const { rows } = await this.pool.query('select body from settings where key = $1', [key]);
    return rows[0]?.body ?? null;
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    if (value === null) {
      await this.pool.query('delete from settings where key = $1', [key]);
      return;
    }
    await this.pool.query(
      'insert into settings (key, body) values ($1, $2) on conflict (key) do update set body = excluded.body',
      [key, JSON.stringify(value)],
    );
  }

  async bump(key: string, field: string): Promise<void> {
    await this.pool.query(
      `insert into counters (key, field, n) values ($1, $2, 1)
       on conflict (key, field) do update set n = counters.n + 1`,
      [key, field],
    );
  }

  async counts(key: string): Promise<Record<string, number>> {
    const { rows } = await this.pool.query('select field, n from counters where key = $1', [key]);
    return Object.fromEntries(rows.map((row) => [row.field, Number(row.n)]));
  }

  async deepCutRun(id: string): Promise<DeepCutRun | null> {
    const { rows } = await this.pool.query('select body from deep_cut_runs where id = $1', [id]);
    return rows[0]?.body ?? null;
  }

  async saveDeepCutRun(run: DeepCutRun): Promise<boolean> {
    try {
      await this.pool.query(
        `insert into deep_cut_runs (id, day, account, body) values ($1, $2, $3, $4)
         on conflict (id) do update set account = excluded.account, body = excluded.body`,
        [run.id, run.day, run.account, run],
      );
      return true;
    } catch (error) {
      // unique_violation, on the one index an account can hit.
      if ((error as { code?: string }).code === '23505') return false;
      throw error;
    }
  }

  async deepCutBoard(day: string): Promise<DeepCutRun[]> {
    const { rows } = await this.pool.query("select body from deep_cut_runs where day = $1 and body->>'name' is not null", [day]);
    return rows.map((row) => row.body);
  }

  async clearDeepCutName(account: string): Promise<void> {
    await this.pool.query(`update deep_cut_runs set body = body || '{"name": null}' where account = $1`, [account]);
  }

  async higherLowerBoard(category: string, level: string): Promise<HigherLowerScore[]> {
    const { rows } = await this.pool.query('select body from higher_lower_scores where category = $1 and level = $2', [category, level]);
    return rows.map((row) => row.body);
  }

  async keepHigherLower(score: HigherLowerScore): Promise<void> {
    await this.pool.query(
      `insert into higher_lower_scores (category, level, account, score, body) values ($1, $2, $3, $4, $5)
       on conflict (category, level, account) do update set score = excluded.score, body = excluded.body
       where higher_lower_scores.score < excluded.score`,
      [score.category, score.level, score.account, score.score, score],
    );
  }

  async dropHigherLower(account: string, board?: { category: string; level: string }): Promise<void> {
    await this.pool.query(
      'delete from higher_lower_scores where account = $1 and ($2::text is null or (category = $2 and level = $3))',
      [account, board?.category ?? null, board?.level ?? null],
    );
  }

  async addAccount(account: Account): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'insert into accounts (id, name_key, body) values ($1, $2, $3) on conflict (name_key) do nothing',
      [account.id, nameKey(account.name), account],
    );
    return rowCount === 1;
  }

  async account(id: string): Promise<Account | null> {
    const { rows } = await this.pool.query('select body from accounts where id = $1', [id]);
    return rows[0]?.body ?? null;
  }

  async accountNamed(key: string): Promise<Account | null> {
    const { rows } = await this.pool.query('select body from accounts where name_key = $1', [key]);
    return rows[0]?.body ?? null;
  }

  async saveAccount(account: Account): Promise<void> {
    await this.pool.query('update accounts set body = $2 where id = $1', [account.id, account]);
  }

  async deleteAccount(id: string): Promise<void> {
    // One statement, so a failure cannot leave the name up with nobody to take it down.
    await this.pool.query(
      `with dives as (
         update deep_cut_runs set account = null, body = body || '{"name": null, "account": null}' where account = $1
       )
       delete from accounts where id = $1`,
      [id],
    );
  }

  async addSession(token: string, account: string, expires: Date): Promise<void> {
    await this.pool.query('delete from sessions where expires < now()');
    await this.pool.query('insert into sessions (token, account, expires) values ($1, $2, $3)', [token, account, expires]);
  }

  async sessionAccount(token: string): Promise<string | null> {
    const { rows } = await this.pool.query('select account from sessions where token = $1 and expires > now()', [token]);
    return rows[0]?.account ?? null;
  }

  async endSession(token: string): Promise<void> {
    await this.pool.query('delete from sessions where token = $1', [token]);
  }

  async endSessions(account: string): Promise<void> {
    await this.pool.query('delete from sessions where account = $1', [account]);
  }
}

// -------------------------------------------------------------------- files --

/**
 * One JSON object per line, one file per table, held in memory as well.
 *
 * For running locally and for the server's own checks — not for Heroku, whose
 * disk is wiped on every restart. There, attach Postgres.
 */
class FileStore implements Store {
  private rows: Stored<RoundRecord>[] = [];
  private tickets: StoredSupport[] = [];
  private faults: Stored<ClientError>[] = [];
  private changes: Stored<PageChange>[] = [];
  private days = new Map<string, DailySet>();
  /** The funnel's counts by `hour|page|step|mode`. On disk, one line per increment. */
  private funnelCounts = new Map<string, FunnelCount>();
  /** `bump`'s counts by key, then field. On disk, one line per increment, like the funnel. */
  private tallies = new Map<string, Map<string, number>>();
  /** Deep Cut's dives by id. On disk, one line per save; the last one stands. */
  private dives = new Map<string, DeepCutRun>();
  /** Higher or Lower's scores by "category|level|account", one small JSON file rewritten whole. */
  private streaks = new Map<string, HigherLowerScore>();
  /** Accounts by id and sessions by token hash, each one small JSON file rewritten whole. */
  private people = new Map<string, Account>();
  private sessions = new Map<string, { account: string; expires: string }>();

  private constructor(private readonly dir: string) {}

  static async open(dir: string): Promise<FileStore> {
    await mkdir(dir, { recursive: true });
    const store = new FileStore(dir);
    store.rows = await store.read('rounds');
    store.tickets = await store.read('support');
    store.faults = await store.read('errors');
    store.changes = await store.read('liquipedia');
    for (const set of await store.read<DailySet>('daily')) {
      if (!store.days.has(set.day)) store.days.set(set.day, set);
    }
    for (const key of await store.read<Omit<FunnelCount, 'n'>>('funnel')) store.count(key);
    for (const { k, f } of await store.read<{ k: string; f: string }>('counters')) store.tally(k, f);
    for (const run of await store.read<DeepCutRun>('deep-cut-runs')) store.dives.set(run.id, run);
    store.streaks = new Map(Object.entries((await store.readOne<Record<string, HigherLowerScore>>('higher-lower-scores')) ?? {}));
    store.people = new Map(Object.entries((await store.readOne<Record<string, Account>>('accounts')) ?? {}));
    store.sessions = new Map(Object.entries((await store.readOne<Record<string, { account: string; expires: string }>>('sessions')) ?? {}));
    return store;
  }

  private count(key: Omit<FunnelCount, 'n'>): void {
    const id = `${key.hour}|${key.page}|${key.step}|${key.mode}`;
    const row = this.funnelCounts.get(id) ?? { ...key, n: 0 };
    row.n++;
    this.funnelCounts.set(id, row);
  }

  private tally(key: string, field: string): void {
    let fields = this.tallies.get(key);
    if (!fields) this.tallies.set(key, (fields = new Map()));
    fields.set(field, (fields.get(field) ?? 0) + 1);
  }

  private file(name: string): string {
    return path.join(this.dir, `${name}.jsonl`);
  }

  private async read<T>(name: string): Promise<T[]> {
    try {
      const text = await readFile(this.file(name), 'utf8');
      return text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as T);
    } catch {
      return [];
    }
  }

  private async append(name: string, row: unknown): Promise<void> {
    await appendFile(this.file(name), `${JSON.stringify(row)}\n`);
  }

  private next(rows: { id: number }[]): number {
    return rows.length ? rows[rows.length - 1].id + 1 : 1;
  }

  async addRound(body: RoundRecord): Promise<void> {
    const row = { id: this.next(this.rows), at: new Date().toISOString(), body };
    this.rows.push(row);
    await this.append('rounds', row);
  }

  private after(since?: Date): Stored<RoundRecord>[] {
    return since ? this.rows.filter((row) => new Date(row.at) >= since) : [...this.rows];
  }

  async rounds(since: Date | undefined, game: GameId): Promise<Stored<RoundRecord>[]> {
    return this.after(since).filter((row) => row.body.game === game);
  }

  async roundHeads(since?: Date): Promise<Stored<RoundRecord>[]> {
    return this.after(since).map((row) => {
      const { r: _, ...head } = row.body;
      return { ...row, body: head as RoundRecord };
    });
  }

  async *roundPages(since?: Date): AsyncGenerator<Stored<RoundRecord>[]> {
    const rows = this.after(since);
    for (let i = 0; i < rows.length; i += PAGE) yield rows.slice(i, i + PAGE);
  }

  async addFunnel(key: Omit<FunnelCount, 'n'>): Promise<void> {
    this.count(key);
    await this.append('funnel', key);
  }

  async funnel(since?: Date): Promise<FunnelCount[]> {
    const from = hourKey(since ?? new Date(0));
    return [...this.funnelCounts.values()].filter((row) => row.hour >= from).map((row) => ({ ...row }));
  }

  async addSupport(body: SupportRequest): Promise<void> {
    const row: StoredSupport = { id: this.next(this.tickets), at: new Date().toISOString(), status: 'new', body };
    this.tickets.push(row);
    await this.append('support', row);
  }

  async support(): Promise<StoredSupport[]> {
    return [...this.tickets].reverse();
  }

  async setSupportStatus(id: number, status: SupportStatus): Promise<boolean> {
    const ticket = this.tickets.find((row) => row.id === id);
    if (!ticket) return false;
    ticket.status = status;
    await writeFile(this.file('support'), this.tickets.map((row) => `${JSON.stringify(row)}\n`).join(''));
    return true;
  }

  async addError(body: ClientError): Promise<void> {
    const row = { id: this.next(this.faults), at: new Date().toISOString(), body };
    this.faults.push(row);
    await this.append('errors', row);
  }

  async errors(limit: number): Promise<Stored<ClientError>[]> {
    return [...this.faults].reverse().slice(0, limit);
  }

  async dropErrors(ids: readonly number[]): Promise<void> {
    this.faults = this.faults.filter((row) => !ids.includes(row.id));
    await writeFile(this.file('errors'), this.faults.map((row) => `${JSON.stringify(row)}\n`).join(''));
  }

  async addPageChange(body: PageChange): Promise<void> {
    const row = { id: this.next(this.changes), at: new Date().toISOString(), body };
    this.changes.push(row);
    await this.append('liquipedia', row);
  }

  async pageChanges(after: number, limit: number): Promise<Stored<PageChange>[]> {
    return this.changes.filter((row) => row.id > after).slice(0, limit);
  }

  async pageChangesSince(since: Date, limit: number): Promise<Stored<PageChange>[]> {
    const from = since.toISOString();
    return this.changes.filter((row) => row.at >= from).reverse().slice(0, limit);
  }

  async daily(day: string): Promise<DailySet | null> {
    return this.days.get(day) ?? null;
  }

  async addDaily(set: DailySet): Promise<DailySet> {
    const kept = this.days.get(set.day);
    if (kept) return kept;
    this.days.set(set.day, set);
    await this.append('daily', set);
    return set;
  }

  async dailies(since: string): Promise<DailySet[]> {
    return [...this.days.values()].filter((set) => set.day >= since).sort((a, b) => a.day.localeCompare(b.day));
  }

  async setDaily(set: DailySet): Promise<void> {
    this.days.set(set.day, set);
    const all = [...this.days.values()].sort((a, b) => a.day.localeCompare(b.day));
    await writeFile(this.file('daily'), all.map((row) => `${JSON.stringify(row)}
`).join(''));
  }

  // The follower counts and their state are one small JSON file each, rewritten
  // whole: only the latest is ever kept.
  private async readOne<T>(name: string): Promise<T | null> {
    try {
      return JSON.parse(await readFile(path.join(this.dir, `${name}.json`), 'utf8')) as T;
    } catch {
      return null;
    }
  }

  private async writeOne(name: string, value: unknown): Promise<void> {
    await writeFile(path.join(this.dir, `${name}.json`), JSON.stringify(value));
  }

  async socials(platform: Platform): Promise<SocialCounts | null> {
    return this.readOne<SocialCounts>(`socials-${platform}`);
  }

  async setSocials(platform: Platform, counts: SocialCounts): Promise<void> {
    await this.writeOne(`socials-${platform}`, counts);
  }

  async socialState(key: string): Promise<unknown> {
    return (await this.readOne<Record<string, unknown>>('socials-state'))?.[key] ?? null;
  }

  async setSocialState(key: string, value: unknown): Promise<void> {
    const all = (await this.readOne<Record<string, unknown>>('socials-state')) ?? {};
    if (value === null) delete all[key];
    else all[key] = value;
    await this.writeOne('socials-state', all);
  }

  async setting(key: string): Promise<unknown> {
    return (await this.readOne<Record<string, unknown>>('settings'))?.[key] ?? null;
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    const all = (await this.readOne<Record<string, unknown>>('settings')) ?? {};
    if (value === null) delete all[key];
    else all[key] = value;
    await this.writeOne('settings', all);
  }

  async bump(key: string, field: string): Promise<void> {
    this.tally(key, field);
    await this.append('counters', { k: key, f: field });
  }

  async counts(key: string): Promise<Record<string, number>> {
    return Object.fromEntries(this.tallies.get(key) ?? []);
  }

  async deepCutRun(id: string): Promise<DeepCutRun | null> {
    return this.dives.get(id) ?? null;
  }

  async saveDeepCutRun(run: DeepCutRun): Promise<boolean> {
    const { account } = run;
    if (account && [...this.dives.values()].some((other) => other.id !== run.id && other.day === run.day && other.account === account)) {
      return false;
    }
    this.dives.set(run.id, run);
    await this.append('deep-cut-runs', run);
    return true;
  }

  async deepCutBoard(day: string): Promise<DeepCutRun[]> {
    return [...this.dives.values()].filter((run) => run.day === day && run.name !== null);
  }

  private async changeDives(account: string, change: Partial<DeepCutRun>): Promise<void> {
    for (const run of [...this.dives.values()]) {
      if (run.account === account) await this.saveDeepCutRun({ ...run, ...change });
    }
  }

  async clearDeepCutName(account: string): Promise<void> {
    await this.changeDives(account, { name: null });
  }

  private keepStreaks = () => this.writeOne('higher-lower-scores', Object.fromEntries(this.streaks));

  async higherLowerBoard(category: string, level: string): Promise<HigherLowerScore[]> {
    return [...this.streaks.values()].filter((row) => row.category === category && row.level === level);
  }

  async keepHigherLower(score: HigherLowerScore): Promise<void> {
    const key = `${score.category}|${score.level}|${score.account}`;
    if ((this.streaks.get(key)?.score ?? 0) >= score.score) return;
    this.streaks.set(key, score);
    await this.keepStreaks();
  }

  async dropHigherLower(account: string, board?: { category: string; level: string }): Promise<void> {
    for (const [key, row] of this.streaks) {
      if (row.account === account && (!board || (row.category === board.category && row.level === board.level))) this.streaks.delete(key);
    }
    await this.keepStreaks();
  }

  private keepPeople = () => this.writeOne('accounts', Object.fromEntries(this.people));
  private keepSessions = () => this.writeOne('sessions', Object.fromEntries(this.sessions));

  async addAccount(account: Account): Promise<boolean> {
    if (await this.accountNamed(nameKey(account.name))) return false;
    this.people.set(account.id, account);
    await this.keepPeople();
    return true;
  }

  async account(id: string): Promise<Account | null> {
    return this.people.get(id) ?? null;
  }

  async accountNamed(key: string): Promise<Account | null> {
    return [...this.people.values()].find((account) => nameKey(account.name) === key) ?? null;
  }

  async saveAccount(account: Account): Promise<void> {
    this.people.set(account.id, account);
    await this.keepPeople();
  }

  async deleteAccount(id: string): Promise<void> {
    await this.changeDives(id, { name: null, account: null });
    await this.dropHigherLower(id);
    await this.endSessions(id);
    this.people.delete(id);
    await this.keepPeople();
  }

  async addSession(token: string, account: string, expires: Date): Promise<void> {
    const now = new Date().toISOString();
    for (const [key, session] of this.sessions) if (session.expires < now) this.sessions.delete(key);
    this.sessions.set(token, { account, expires: expires.toISOString() });
    await this.keepSessions();
  }

  async sessionAccount(token: string): Promise<string | null> {
    const session = this.sessions.get(token);
    return session && session.expires > new Date().toISOString() ? session.account : null;
  }

  async endSession(token: string): Promise<void> {
    this.sessions.delete(token);
    await this.keepSessions();
  }

  async endSessions(account: string): Promise<void> {
    for (const [key, session] of this.sessions) if (session.account === account) this.sessions.delete(key);
    await this.keepSessions();
  }
}
