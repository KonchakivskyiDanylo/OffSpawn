import { useState, type ReactNode } from 'react';
import type { Count, Dashboard, HitRow } from '@/analytics/aggregate';
import { moneyShort } from '@/lib/format';
import { pct, words } from './labels';
import { DataTable } from './ui';

/**
 * The "Detail" tables of the five games from 19–20 Dec 2026: Standings, Cash
 * Out, Link Up, Duo Match and Trivia. Each answers the owner's question about
 * its game — which tournaments, players or questions are too hard, and who
 * fools people — from the numbers `aggregate.ts` works out on the server.
 *
 * `has` is the Detail card's search box. A dashboard from a server older than
 * these tables has none of the fields, so each section checks before reading.
 */
export type Has = (...names: string[]) => boolean;

const OLD_SERVER = <p className="small muted">The server has not been updated for this table yet.</p>;

const Label = ({ children }: { children: ReactNode }) => <div className="field-label">{children}</div>;
const Note = ({ children }: { children: ReactNode }) => (
  <p className="tiny muted" style={{ margin: 0 }}>
    {children}
  </p>
);

/** A name that opens a table under it: a tournament's teams, an event's duos. */
function Expand({ name, open, onToggle, children }: { name: string; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="stack-sm">
      <button type="button" className="link-btn an-link-left" aria-expanded={open} onClick={onToggle}>
        {name}
      </button>
      {open ? children : null}
    </div>
  );
}

/** Per team, worst first: how often it was got right of the rounds it was in. */
function Hits({ rows, head, right, limit = 20 }: { rows: HitRow[]; head: string; right: string; limit?: number }) {
  return (
    <DataTable
      columns={[
        { head, cell: (row) => row.name, sort: (row) => row.name },
        { head: right, cell: (row) => `${row.hit}/${row.seen}`, sort: (row) => row.hit / row.seen, align: 'right' },
        { head: 'Share', cell: (row) => pct(row.hit, row.seen), sort: (row) => row.hit / row.seen, align: 'right' },
      ]}
      rows={rows}
      limit={limit}
    />
  );
}

function Counts({ rows, head }: { rows: Count[]; head: string }) {
  return (
    <DataTable
      columns={[
        { head, cell: (row) => row.label, sort: (row) => row.label },
        { head: 'Times', cell: (row) => row.count, sort: (row) => row.count, align: 'right' },
      ]}
      rows={rows}
      limit={10}
    />
  );
}

// --------------------------------------------------------------- Standings --

export function StandingsDetail({ data, has }: { data: Dashboard; has: Has }) {
  const [open, setOpen] = useState<string | null>(null);
  const s = data.standings;
  if (!s) return OLD_SERVER;
  return (
    <div className="stack">
      <Label>Tournaments</Label>
      <DataTable
        columns={[
          {
            head: 'Tournament',
            cell: (row) => (
              <Expand name={row.name} open={open === row.id} onToggle={() => setOpen(open === row.id ? null : row.id)}>
                <Hits rows={row.teams} head="Team" right="In its place" />
              </Expand>
            ),
            sort: (row) => row.name,
          },
          { head: 'Plays', cell: (row) => row.plays, sort: (row) => row.plays, align: 'right' },
          { head: 'Avg score', cell: (row) => row.avgScore, sort: (row) => row.avgScore, align: 'right' },
          { head: 'All ten right', cell: (row) => pct(row.solved, row.plays), sort: (row) => row.solved / row.plays, align: 'right' },
          { head: 'Gave up', cell: (row) => row.gaveUp, sort: (row) => row.gaveUp, align: 'right' },
          { head: 'Avg checks', cell: (row) => row.avgChecks, sort: (row) => row.avgChecks, align: 'right' },
          { head: 'Avg hints', cell: (row) => row.avgHints, sort: (row) => row.avgHints, align: 'right' },
        ]}
        rows={s.events.filter((row) => has(row.name, ...row.teams.map((team) => team.name)))}
      />
      <Note>Scores are out of 100. Open a tournament to see which of its teams people put in the wrong place.</Note>
      <Label>Teams, across every tournament</Label>
      <Hits rows={s.teams.filter((row) => has(row.name))} head="Team" right="In its place" limit={30} />
      <Label>Head to Head</Label>
      <DataTable
        columns={[
          { head: 'Level', cell: (run) => words(run.level), sort: (run) => run.level },
          { head: 'Runs', cell: (run) => run.plays, sort: (run) => run.plays, align: 'right' },
          { head: 'Avg right of 10', cell: (run) => run.avgScore, sort: (run) => run.avgScore, align: 'right' },
          { head: 'Best', cell: (run) => run.best, sort: (run) => run.best, align: 'right' },
        ]}
        rows={s.h2h}
        empty="No Head to Head runs yet."
      />
      <Label>Head to Head pairs people call wrong most</Label>
      <Hits rows={s.pairs.filter((row) => has(row.name))} head="Pair" right="Called right" />
    </div>
  );
}

// ---------------------------------------------------------------- Cash Out --

const CASH_CATEGORY: Record<string, string> = { career: 'Career earnings', year: 'One year', mix: 'Mix' };

/** The typical guess against the real number: "2.1× too high", "about right". */
function howFar(ratio: number): string {
  if (!ratio) return '—';
  if (ratio >= 0.9 && ratio <= 1.1) return 'about right';
  const times = (x: number) => `${x < 10 ? x.toFixed(1).replace(/\.0$/, '') : Math.round(x)}×`;
  return ratio > 1 ? `${times(ratio)} too high` : `${times(1 / ratio)} too low`;
}

export function CashOutDetail({ data, has }: { data: Dashboard; has: Has }) {
  const c = data.cashOut;
  if (!c) return OLD_SERVER;
  return (
    <div className="stack">
      <Label>By category and level</Label>
      <DataTable
        columns={[
          { head: 'Category', cell: (run) => CASH_CATEGORY[run.category] ?? words(run.category), sort: (run) => run.category },
          { head: 'Level', cell: (run) => words(run.level), sort: (run) => run.level },
          { head: 'Games', cell: (run) => run.plays, sort: (run) => run.plays, align: 'right' },
          { head: 'Avg score', cell: (run) => run.avgScore, sort: (run) => run.avgScore, align: 'right' },
          { head: 'Best', cell: (run) => run.best, sort: (run) => run.best, align: 'right' },
          { head: 'Took the hint', cell: (run) => pct(run.hinted, run.plays), sort: (run) => run.hinted / run.plays, align: 'right' },
        ]}
        rows={c.runs}
      />
      <Label>Players priced</Label>
      <DataTable
        columns={[
          { head: 'Player', cell: (row) => row.name, sort: (row) => row.name },
          { head: 'Seen', cell: (row) => row.seen, sort: (row) => row.seen, align: 'right' },
          { head: 'Avg points', cell: (row) => row.avgPoints, sort: (row) => row.avgPoints, align: 'right' },
          { head: 'Typical guess', cell: (row) => moneyShort(row.medianGuess), sort: (row) => row.medianGuess, align: 'right' },
          { head: 'Real number', cell: (row) => (row.actual ? moneyShort(row.actual) : '—'), sort: (row) => row.actual, align: 'right' },
          {
            head: 'How far off',
            cell: (row) => howFar(row.ratio),
            // Furthest off either way first when sorted high to low.
            sort: (row) => (row.ratio ? Math.abs(Math.log(row.ratio)) : -1),
            align: 'right',
          },
        ]}
        rows={c.items.filter((row) => has(row.name))}
      />
      <Note>
        Points are out of 100 a player. The typical guess is the middle one; "2.1× too high" means people usually guess about twice
        the real number. Sort by How far off to see who fools people most.
      </Note>
    </div>
  );
}

// ----------------------------------------------------------------- Link Up --

export function LinkUpDetail({ data, has }: { data: Dashboard; has: Has }) {
  const l = data.linkUp;
  if (!l) return OLD_SERVER;
  return (
    <div className="stack">
      <Label>By level and par</Label>
      <DataTable
        columns={[
          { head: 'Level', cell: (row) => words(row.level), sort: (row) => row.level },
          { head: 'Par', cell: (row) => row.par, sort: (row) => row.par, align: 'right' },
          { head: 'Plays', cell: (row) => row.plays, sort: (row) => row.plays, align: 'right' },
          { head: 'Won', cell: (row) => pct(row.won, row.plays), sort: (row) => row.won / row.plays, align: 'right' },
          { head: 'Gave up', cell: (row) => row.gaveUp, sort: (row) => row.gaveUp, align: 'right' },
          { head: 'Links over par', cell: (row) => row.avgOver ?? '—', sort: (row) => row.avgOver ?? 99, align: 'right' },
          { head: 'Avg wrong names', cell: (row) => row.avgWrong, sort: (row) => row.avgWrong, align: 'right' },
          { head: 'Avg hints', cell: (row) => row.avgHints, sort: (row) => row.avgHints, align: 'right' },
        ]}
        rows={l.levels}
      />
      <Note>Par is the links in the shortest chain. Links over par is over won rounds: 0 means people found a shortest chain.</Note>
      <Label>Puzzles</Label>
      <DataTable
        columns={[
          { head: 'Ends', cell: (row) => row.name, sort: (row) => row.name },
          { head: 'Par', cell: (row) => row.par, sort: (row) => row.par, align: 'right' },
          { head: 'Plays', cell: (row) => row.plays, sort: (row) => row.plays, align: 'right' },
          { head: 'Won', cell: (row) => pct(row.won, row.plays), sort: (row) => row.won / row.plays, align: 'right' },
        ]}
        rows={l.puzzles.filter((row) => has(row.name))}
        limit={20}
      />
      <div className="an-grid-2">
        <div className="stack-sm">
          <Label>Players chains went through most</Label>
          <Counts rows={l.middles.filter((row) => has(row.label))} head="Player" />
        </div>
        <div className="stack-sm">
          <Label>Wrong names typed most</Label>
          <Counts rows={l.wrong.filter((row) => has(row.label))} head="Name" />
        </div>
      </div>
    </div>
  );
}

// --------------------------------------------------------------- Duo Match --

export function DuoMatchDetail({ data, has }: { data: Dashboard; has: Has }) {
  const [open, setOpen] = useState<string | null>(null);
  const d = data.duoMatch;
  if (!d) return OLD_SERVER;
  return (
    <div className="stack">
      <Label>By team size</Label>
      <DataTable
        columns={[
          { head: 'Teams', cell: (row) => words(row.mode), sort: (row) => row.mode },
          { head: 'Plays', cell: (row) => row.plays, sort: (row) => row.plays, align: 'right' },
          { head: 'Won', cell: (row) => pct(row.won, row.plays), sort: (row) => row.won / row.plays, align: 'right' },
          { head: 'Avg mistakes', cell: (row) => row.avgMistakes, sort: (row) => row.avgMistakes, align: 'right' },
        ]}
        rows={d.modes}
      />
      <Label>Events</Label>
      <DataTable
        columns={[
          {
            head: 'Event',
            cell: (row) => (
              <Expand name={row.name} open={open === row.id} onToggle={() => setOpen(open === row.id ? null : row.id)}>
                <Hits rows={row.teams} head="Team" right="Found" />
              </Expand>
            ),
            sort: (row) => row.name,
          },
          { head: 'Teams of', cell: (row) => words(row.mode), sort: (row) => row.mode },
          { head: 'Plays', cell: (row) => row.plays, sort: (row) => row.plays, align: 'right' },
          { head: 'Won', cell: (row) => pct(row.won, row.plays), sort: (row) => row.won / row.plays, align: 'right' },
          { head: 'Avg mistakes', cell: (row) => row.avgMistakes, sort: (row) => row.avgMistakes, align: 'right' },
          { head: 'Avg hints', cell: (row) => row.avgHints, sort: (row) => row.avgHints, align: 'right' },
        ]}
        rows={d.events.filter((row) => has(row.name, ...row.teams.map((team) => team.name)))}
      />
      <Note>Open an event to see which of its teams people missed.</Note>
      <Label>Teams, across every event</Label>
      <Hits rows={d.teams.filter((row) => has(row.name))} head="Team" right="Found" limit={30} />
    </div>
  );
}

// ------------------------------------------------------------------ Trivia --

export function TriviaDetail({ data, has }: { data: Dashboard; has: Has }) {
  const t = data.trivia;
  if (!t) return OLD_SERVER;
  return (
    <div className="stack">
      <Label>Question types, hardest first</Label>
      <DataTable
        columns={[
          { head: 'Type', cell: (row) => words(row.kind), sort: (row) => row.kind },
          { head: 'Asked', cell: (row) => row.asked, sort: (row) => row.asked, align: 'right' },
          { head: 'Right', cell: (row) => pct(row.right, row.asked), sort: (row) => row.right / row.asked, align: 'right' },
        ]}
        rows={t.kinds.filter((row) => has(row.kind))}
      />
      <Label>Themes</Label>
      <DataTable
        columns={[
          { head: 'Theme', cell: (row) => row.name, sort: (row) => row.name },
          { head: 'Plays', cell: (row) => row.plays, sort: (row) => row.plays, align: 'right' },
          { head: 'Avg score', cell: (row) => row.avgScore, sort: (row) => row.avgScore, align: 'right' },
          { head: 'Right', cell: (row) => pct(row.right, row.asked), sort: (row) => (row.asked ? row.right / row.asked : 0), align: 'right' },
        ]}
        rows={t.themes.filter((row) => has(row.name))}
      />
      <Label>Hardest questions</Label>
      <DataTable
        columns={[
          { head: 'Question', cell: (row) => row.text, sort: (row) => row.text },
          { head: 'Type', cell: (row) => words(row.kind), sort: (row) => row.kind },
          { head: 'Right', cell: (row) => `${row.right}/${row.asked}`, sort: (row) => row.right / row.asked, align: 'right' },
        ]}
        rows={t.hardest.filter((row) => has(row.text, row.kind))}
        limit={20}
        empty="No question has been asked three times yet."
      />
      <Note>A question shows here once it has been asked three times or more.</Note>
    </div>
  );
}
