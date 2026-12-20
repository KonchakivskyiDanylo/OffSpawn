import type { RosterPlayer } from '@/data/liquipedia/roster';
import { money, plural } from '@/lib/format';
import { questionCount, QUESTIONS, type Bank } from './engine';

/**
 * Pure helpers for a possible quiz page per player (`/quiz/peterbot`, "How
 * well do you know Peterbot?"), described in GAME_IDEAS.md. The owner is
 * still deciding on it, so there is no route yet; these are what the page,
 * the prerender and the sitemap would need, kept beside the questions they
 * depend on so they cannot drift apart.
 */

/**
 * A player's page name as an address: `Peterbot` -> "peterbot",
 * `Aqua_(Japanese_player)` -> "aqua-japanese-player". Unique because page
 * names are, and readable because the parenthetical is what tells two
 * players with one handle apart.
 */
export function quizSlug(id: string): string {
  return id
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The player a quiz address is for, or null. */
export function playerForSlug<T extends { id: string }>(players: readonly T[], slug: string): T | null {
  const wanted = slug.toLowerCase();
  return players.find((player) => quizSlug(player.id) === wanted) ?? null;
}

/**
 * Who would get a quiz page: the easy and medium fame bands — names someone
 * might search for — with at least ten different questions about them, so
 * the page's quiz is about them rather than filled up. Two players whose
 * page names make the same address would share one page; neither gets it.
 *
 * Takes the bank rather than the roster: whether ten questions exist is a
 * question about the majors, the facts and the bios as much as the roster.
 */
export function quizPlayers(bank: Bank): string[] {
  const players = bank.ctx.data.roster.players.filter((player) => player.tier === 'easy' || player.tier === 'medium');
  const slugs = new Map<string, number>();
  for (const player of bank.ctx.data.roster.players) slugs.set(quizSlug(player.id), (slugs.get(quizSlug(player.id)) ?? 0) + 1);
  return players
    .filter((player) => slugs.get(quizSlug(player.id)) === 1 && questionCount(bank, player.id) >= QUESTIONS)
    .map((player) => player.id);
}

/** The page's title and search description, from what the roster knows about the player. */
export function quizMeta(player: RosterPlayer): { title: string; description: string } {
  const facts = [
    player.countryName ? `from ${player.countryName}` : null,
    player.fncsWins > 0 ? `${plural(player.fncsWins, 'FNCS title')}` : null,
    player.earningsKnown ? `${money(player.earnings)} in prize money` : null,
  ].filter(Boolean);
  return {
    title: `How well do you know ${player.name}? A Fortnite quiz`,
    description: `Ten questions on ${player.name}${facts.length ? ` (${facts.join(', ')})` : ''}: their teams, results, teammates and earnings. A competitive Fortnite quiz built from the real record.`,
  };
}
