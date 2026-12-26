import { GAME_IDS, type GameId, type GamePayloads, type Outcome, type RoundRecord, type Stored } from '../types';
import { type Filter, matches } from './shared';
import { DAY, readable } from './traffic';

// ----------------------------------------------------------------- players --

/**
 * What a player was in one round.
 *
 *   secret     the answer — Fortnitedle, Guess the Player, Career Path, Who Are Ya,
 *              Curveball, Contextinho, IRL, Transfer Window
 *   guessed    typed as a guess in Guess the Player or Contextinho
 *   mistaken   a wrong guess in Career Path, Who Are Ya and the games built like them
 *   clue       one of Who Are Ya's teammate clues, shown before the round ended
 *   answer     an answer on a Tenaball board or a List
 *   fits       a Griefer card that fitted the rule
 *   griefer    a Griefer card that did not
 *   placed     a Tic Tac Toe or Bingo answer someone used
 *   tile       a Connections tile
 *   misgrouped put in a wrong four in Connections
 *   hidden     the player to call Higher or Lower on
 *   sorted     one of a Pyramid's ten
 */
export type Role =
  | 'secret'
  | 'guessed'
  | 'mistaken'
  | 'clue'
  | 'answer'
  | 'fits'
  | 'griefer'
  | 'placed'
  | 'tile'
  | 'misgrouped'
  | 'hidden'
  | 'sorted';

/** One appearance. `good` is whether whoever was playing got this player right, where that means anything. */
interface Mention {
  role: Role;
  id?: string;
  name: string;
  good?: boolean;
}

function mentions(body: RoundRecord): Mention[] {
  const out: Mention[] = [];
  const won = body.outcome === 'won' || body.outcome === 'cleared';
  const push = (role: Role, who: { id?: string; name: string }, good?: boolean) =>
    out.push({ role, id: who.id, name: who.name, good });

  switch (body.game) {
    case 'wordle': {
      push('secret', (body.r as GamePayloads['wordle']).secret, won);
      break;
    }
    case 'guess-the-player': {
      const r = body.r as GamePayloads['guess-the-player'];
      push('secret', r.secret, won);
      for (const guess of r.guesses) if (guess.id !== r.secret.id) push('guessed', guess);
      break;
    }
    case 'contextinho': {
      const r = body.r as GamePayloads['contextinho'];
      push('secret', r.secret, won);
      for (const guess of r.guesses) if (guess.id !== r.secret.id) push('guessed', guess);
      break;
    }
    // Org Chart's and Which Lobby's secrets are an org and a tournament, and
    // their clues are not all players either: nothing there is a player to index.
    case 'curveball':
    case 'irl':
    case 'transfer-window':
    case 'career-path':
    case 'who-are-ya': {
      const r = body.r as GamePayloads['career-path'];
      push('secret', r.secret, won);
      for (const step of r.steps) if (step.guess && !step.correct) push('mistaken', step.guess);
      if (body.game === 'who-are-ya') {
        const shown = Math.max(0, ...r.steps.map((step) => step.clue)) + 1;
        for (const clue of r.clues.slice(0, shown)) push('clue', clue);
      }
      break;
    }
    case 'tenaball': {
      for (const answer of (body.r as GamePayloads['tenaball']).answers) push('answer', answer, answer.found);
      break;
    }
    case 'list': {
      const r = body.r as GamePayloads['list'];
      for (const entry of r.found) push('answer', entry, true);
      for (const name of r.missed ?? []) push('answer', { name }, false);
      break;
    }
    case 'impostor': {
      // A round given up says nothing about what the player believed.
      if (body.outcome === 'gave-up') break;
      for (const card of (body.r as GamePayloads['impostor']).cards) {
        push(card.fits ? 'fits' : 'griefer', card.player, card.fits === card.picked);
      }
      break;
    }
    case 'tic-tac-toe': {
      for (const entry of (body.r as GamePayloads['tic-tac-toe']).placed) push('placed', entry.player);
      break;
    }
    case 'connections': {
      const r = body.r as GamePayloads['connections'];
      const names = new Map<string, string>();
      for (const group of r.groups) {
        const ids = new Set(group.players.map((p) => p.id));
        const solved = r.attempts.some((a) => a.correct && a.players.every((id) => ids.has(id)));
        for (const player of group.players) {
          names.set(player.id, player.name);
          push('tile', player, solved);
        }
      }
      for (const attempt of r.attempts) {
        if (attempt.correct) continue;
        for (const id of attempt.players) push('misgrouped', { id, name: names.get(id) ?? id });
      }
      break;
    }
    case 'higher-lower': {
      for (const pair of (body.r as GamePayloads['higher-lower']).pairs) push('hidden', pair.hidden, pair.correct);
      break;
    }
    case 'bingo': {
      const r = body.r as GamePayloads['bingo'];
      for (const entry of r.placed) push('placed', entry.player);
      for (const entry of r.wrong ?? []) push('mistaken', entry.player);
      break;
    }
    case 'pyramid': {
      // A tournament's items are teams, "a|b" — not one player's id.
      for (const item of (body.r as GamePayloads['pyramid']).items) {
        if (!item.id.includes('|')) push('sorted', item, item.placed);
      }
      break;
    }
  }
  return out;
}

/**
 * Who the mentions are, by player id.
 *
 * Tenaball and List answers are the catch: an answer may be a country or an
 * organisation, and a Tenaball answer carries only a name. So they count
 * towards a player only when they can be tied to one seen in a role that is
 * always a player — by id, or by a name no two of those players share — and
 * are dropped otherwise, which keeps France out of the player search.
 */
async function identities(pages: RoundPages, scope: Scope) {
  const names = new Map<string, string>();
  const byName = new Map<string, string | null>();
  for await (const { list } of parsed(pages, scope)) {
    for (const m of list) if (m.role !== 'answer' && m.id) names.set(m.id, m.name);
  }
  for (const [id, name] of names) {
    const key = name.toLowerCase();
    byName.set(key, byName.has(key) && byName.get(key) !== id ? null : id);
  }
  const idOf = (m: Mention): string | null => {
    if (m.role !== 'answer') return m.id ?? null;
    if (m.id && names.has(m.id)) return m.id;
    return byName.get(m.name.toLowerCase()) ?? null;
  };
  return { names, idOf };
}

export interface PlayerEntry {
  id: string;
  name: string;
  /** Rounds the player appeared in, any role. */
  rounds: number;
}

export interface LensRow {
  game: GameId;
  role: Role;
  /** Appearances this way. */
  rounds: number;
  /** Of the appearances with a right answer, how many were got right. */
  good: number;
  judged: number;
}

export interface PlayerLens {
  id: string;
  name: string;
  rounds: number;
  rows: LensRow[];
  /** The latest appearances, newest first. */
  recent: { at: string; game: GameId; role: Role; outcome: Outcome; good?: boolean }[];
}

type Scope = { now?: Date; days?: number; filter?: Filter };

/**
 * Rounds a page at a time, from the start on every call: read twice, once for
 * who is a player and once to count, so no more than a page is ever held.
 */
export type RoundPages = () => AsyncIterable<Stored<RoundRecord>[]> | Iterable<Stored<RoundRecord>[]>;

async function* parsed(pages: RoundPages, { now = new Date(), days = 0, filter = {} }: Scope) {
  const since = days > 0 ? now.getTime() - days * DAY : -Infinity;
  for await (const page of pages()) {
    for (const round of readable(page)) {
      if (!((Date.parse(round.at) >= since || !round.at) && matches(round.body, filter))) continue;
      let list: Mention[];
      try {
        list = mentions(round.body);
      } catch {
        continue; // malformed record — skipped, see the header comment in ../aggregate.ts
      }
      yield { round, list };
    }
  }
}

/** Everyone the stored rounds mention, most seen first — what the player search offers. */
export async function playerIndex(pages: RoundPages, scope: Scope = {}): Promise<PlayerEntry[]> {
  const { names, idOf } = await identities(pages, scope);
  const seen = new Map<string, number>();
  for await (const { list } of parsed(pages, scope)) {
    const here = new Set(list.map(idOf));
    for (const id of here) if (id) seen.set(id, (seen.get(id) ?? 0) + 1);
  }
  return [...seen]
    .map(([id, rounds]) => ({ id, name: names.get(id) ?? id, rounds }))
    .sort((a, b) => b.rounds - a.rounds || a.name.localeCompare(b.name));
}

/** Appearances a player's page lists. */
const RECENT = 30;

/** One player across every game: what they were, how often, and how people did with them. */
export async function playerLens(pages: RoundPages, id: string, scope: Scope = {}): Promise<PlayerLens> {
  const { names, idOf } = await identities(pages, scope);
  const rows = new Map<string, LensRow>();
  let rounds = 0;
  const recent: PlayerLens['recent'] = [];
  for await (const { round, list } of parsed(pages, scope)) {
    const mine = list.filter((m) => idOf(m) === id);
    if (mine.length) rounds++;
    for (const m of mine) {
      const key = `${round.body.game}|${m.role}`;
      const row = rows.get(key) ?? { game: round.body.game, role: m.role, rounds: 0, good: 0, judged: 0 };
      row.rounds++;
      if (m.good !== undefined) {
        row.judged++;
        if (m.good) row.good++;
      }
      rows.set(key, row);
      recent.push({ at: round.at, game: round.body.game, role: m.role, outcome: round.body.outcome, good: m.good });
      if (recent.length > RECENT) recent.shift();
    }
  }
  return {
    id,
    name: names.get(id) ?? id,
    rounds,
    rows: [...rows.values()].sort(
      (a, b) => GAME_IDS.indexOf(a.game) - GAME_IDS.indexOf(b.game) || b.rounds - a.rounds,
    ),
    recent: recent.reverse(),
  };
}
