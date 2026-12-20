import { CountryBadge } from '@/components/CountryBadge';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { ordinal } from '@/lib/format';
import type { Graph } from './engine';

/*
 * Pieces both Link Up modes show. Here rather than in `LinkUpGame.tsx` so the
 * Chain mode can use them without the two files importing each other.
 */

/** A player's team majors, newest first, folded away until asked for. */
export function TeamMajors({ graph, player, id }: { graph: Graph; player: RosterPlayer | undefined; id: string }) {
  const played = [...(graph.played.get(id) ?? [])].reverse();
  return (
    <details className="lu-events">
      <summary>
        <CountryBadge code={player?.country ?? null} name={player?.countryName} /> {player?.name ?? id}’s team
        majors ({played.length})
      </summary>
      <ul className="list-reset lu-events__list">
        {played.map((shared) => (
          <li key={shared.event}>
            {shared.label} <span className="faint">· {ordinal(shared.placement)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
