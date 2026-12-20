import type { Majors } from '@/data/liquipedia/majors';
import type { Roster, RosterPlayer } from '@/data/liquipedia/roster';
import { OptionCard, OptionGrid } from '@/components/ui';
import type { Graph } from './engine';

export type LinkUpMode = 'connect' | 'chain';

/**
 * The two ways to play Link Up, at the top of both setup screens. Connect is
 * the default, as it was the whole game before Chain joined it.
 */
export function ModeSwitch({ value, onChange }: { value: LinkUpMode; onChange: (next: LinkUpMode) => void }) {
  return (
    <section className="card stack">
      <div className="card__title">Mode</div>
      <OptionGrid>
        <OptionCard
          label="🔗 Connect two pros"
          hint="Two pros who never played together. Join them through teammates."
          selected={value === 'connect'}
          onClick={() => onChange('connect')}
        />
        <OptionCard
          label="⛓️ Chain"
          hint="A teammate, then a teammate of theirs, and on. Nobody twice."
          selected={value === 'chain'}
          onClick={() => onChange('chain')}
        />
      </OptionGrid>
    </section>
  );
}

/** What each mode's screen is given by the page. */
export interface ModeProps {
  graph: Graph;
  people: ReadonlyMap<string, RosterPlayer>;
  roster: Roster;
  majors: Majors;
  /** Switches to the other mode, from a setup screen. */
  onMode: (mode: LinkUpMode) => void;
}
