import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { gameColours, gameStyle } from '@/games/theme';
import type { GameMeta } from '@/games/registry';
import { useCanvas } from '@/lib/canvas';
import { drawScene } from './scenes';

/** A moment a few seconds in, when every scene has something in it. */
const STILL = 5.2;

/** A game's scene. `playing` off is a still picture of it. */
export function GameArt({ id, playing = true, className }: { id: string; playing?: boolean; className?: string }) {
  const [a, b] = gameColours(id);
  const ref = useCanvas((c, w, h, t) => drawScene(id, c, w, h, t + STILL, a, b), { playing, still: id, fps: 30 });
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** A game's poster on the home page: its scene, still until you point at it, with the name and pitch. */
export function GameCard({
  game,
  featured = false,
  done = false,
  badge,
}: {
  game: GameMeta;
  featured?: boolean;
  done?: boolean;
  /** Beside the name: New, or the day's result. */
  badge?: ReactNode;
}) {
  const [live, setLive] = useState(false);
  return (
    <Link
      to={`/game/${game.slug}`}
      className={`game-card${featured ? ' game-card--featured' : ''}${done ? ' game-card--done' : ''}`}
      style={gameStyle(game.id)}
      onPointerEnter={() => setLive(true)}
      onPointerLeave={() => setLive(false)}
      onFocus={() => setLive(true)}
      onBlur={() => setLive(false)}
    >
      <span className="game-card__art">
        <GameArt id={game.id} playing={live} />
      </span>
      <span className="game-card__body">
        <span className="game-card__title">
          {game.title}
          {badge}
        </span>
        <span className="game-card__tagline">{game.tagline}</span>
      </span>
    </Link>
  );
}
