import { useState } from 'react';
import { Link } from 'react-router-dom';
import { VISIBLE_GAMES, type GameMeta } from '@/games/registry';
import { challengeUrl, type Challenge } from '@/lib/challenge';
import { shareText } from '@/lib/share';
import './share.css';

/**
 * The text a round's Share button sends: the game, the result in a line or
 * two, and a link that opens the same puzzle for whoever taps it.
 *
 *   OffSpawn · Tenite
 *   Top 10 by career earnings — 8/10
 *   🟩🟩🟩🟩🟩🟩🟩🟩⬛⬛
 *   Can you beat it? https://offspawn.app/game/tenite?c=…
 */
export function roundShareText(game: GameMeta, lines: readonly string[], challenge?: Challenge | null): string {
  return [
    `OffSpawn · ${game.title}`,
    ...lines,
    `${challenge ? 'Can you beat it?' : 'Play it:'} ${challengeUrl(game.slug, challenge)}`,
  ].join('\n');
}

/**
 * Share, at the end of every unlimited round.
 *
 * Until 19 Dec 2026 only the daily puzzle had a Share button, and with the
 * dailies off nothing on the site could be sent to anyone. This puts one under
 * every finished round, with a challenge link (`lib/challenge.ts`) so the
 * friend plays the same puzzle rather than a different one. `challenge` is
 * null for a round that cannot be dealt again; the link is then the game.
 */
export function ShareRound({
  game,
  lines,
  challenge,
  label = 'Challenge a friend',
}: {
  game: GameMeta;
  /** The result: a headline line, then any emoji rows. */
  lines: readonly string[];
  challenge?: Challenge | null;
  label?: string;
}) {
  const [state, setState] = useState<'shared' | 'copied' | 'failed' | null>(null);
  const text = roundShareText(game, lines, challenge);
  return (
    <div className="stack-sm">
      <button type="button" className="btn btn--block share-round" onClick={async () => setState(await shareText(text))}>
        {state === 'copied' ? '✓ Copied: paste it to a friend' : state === 'shared' ? '✓ Shared' : `📤 ${label}`}
      </button>
      {state === 'failed' ? (
        <textarea
          className="input share-round__fallback"
          readOnly
          value={text}
          rows={lines.length + 2}
          onFocus={(event) => event.target.select()}
        />
      ) : null}
      {/* Deep Cut ends with cards of its own. */}
      {game.id === 'deep-cut' ? null : <PlayNext game={game} />}
    </div>
  );
}

/** The next three games in the site's order, so a finished round leads somewhere and every game gets its turn. */
function PlayNext({ game }: { game: GameMeta }) {
  const at = VISIBLE_GAMES.findIndex((other) => other.id === game.id);
  const next = [1, 2, 3].map((step) => VISIBLE_GAMES[(at + step) % VISIBLE_GAMES.length]);
  return (
    <nav className="play-next" aria-label="Play next">
      <span className="small muted">Play next</span>
      {next.map((other) => (
        <Link key={other.id} to={`/game/${other.slug}`}>
          <span aria-hidden="true">{other.icon}</span> {other.title}
        </Link>
      ))}
    </nav>
  );
}

/**
 * What a challenged player sees above the puzzle: that a friend sent it, and
 * the friend's result to beat when the link carried one.
 */
export function ChallengeNote({ challenge, done = false }: { challenge: Challenge | null; done?: boolean }) {
  if (!challenge) return null;
  return (
    <p className="challenge-note" role="status">
      <span aria-hidden="true">🎯</span>{' '}
      {challenge.b ? (
        <>
          {done ? 'Your friend got ' : 'A friend sent you this puzzle and got '}
          <strong>{challenge.b}</strong>
          {done ? ' on it.' : '. Same puzzle, your turn.'}
        </>
      ) : (
        'A friend sent you this puzzle. Same puzzle, your turn.'
      )}
    </p>
  );
}
