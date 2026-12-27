import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Dashboard, FunnelTotals, Traffic } from '@/analytics/aggregate';
import { GAME_IDS, type GameId } from '@/analytics/types';
import { getGame } from '@/games/registry';
import { dayMonthYear } from '@/lib/format';
import { useScope } from './api';
import { compact, LineChart, shortDay, type Series } from './charts';
import { gameTitle, pct } from './labels';
import { Card, ShareBars } from './ui';

/**
 * The dashboard read out loud.
 *
 * The tiles, tables and charts hold every number, but on their own they leave
 * the reading to you: is anyone coming, is it growing, which games do people
 * play and which do they walk away from. These cards answer that in words and
 * in a few plain charts, from the same `Dashboard` the rest of the page uses —
 * nothing new is recorded or stored for them.
 *
 * Almost all of it rests on the funnel counts (`traffic`), which follow the
 * range, the game and daily-or-not only, like the tiles. The hardest and
 * easiest games come from the finished rounds and follow every filter, like
 * the games table.
 */

const WEEKDAY_NAMES = ['Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays', 'Sundays'];

/** The games the site shows. */
const LIVE_IDS: GameId[] = GAME_IDS.filter((id) => !getGame(id)?.hidden);

/** "in the last 30 days", "in the last 24 hours", "since counting began on 4 Oct 2026". */
function rangeWords(data: Dashboard): string {
  if (data.range === 0) {
    const since = data.traffic.countingSince;
    return since ? `since counting began on ${dayMonthYear(since.slice(0, 10))}` : 'so far';
  }
  return data.range === 1 ? 'in the last 24 hours' : `in the last ${data.range} days`;
}

const beforeWords = (range: number) => (range === 1 ? 'the 24 hours before' : `the ${range} days before`);

/** ", up 40% on the 30 days before" — or nothing, when there is no period before to set it against. */
function versus(now: number, before: number | undefined, range: number): ReactNode {
  if (before === undefined || range === 0) return null;
  if (before === 0) return now > 0 ? <>, where {beforeWords(range)} had none</> : null;
  const change = Math.round(((now - before) / before) * 100);
  if (Math.abs(change) < 5) return <>, about the same as {beforeWords(range)}</>;
  return (
    <>
      , <strong>{change > 0 ? `up ${change}%` : `down ${-change}%`}</strong> on {beforeWords(range)}
    </>
  );
}

const plural = (n: number, one: string, many = `${one}s`) => `${compact(n)} ${n === 1 ? one : many}`;

/** "3.4" below ten, "12" above. */
const decimal = (n: number) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(Math.round(n)));

/** "Tenite, Contextinho and Pyramid". */
function andList(items: ReactNode[]): ReactNode {
  return items.map((item, i) => (
    <span key={i}>
      {i === 0 ? '' : i === items.length - 1 ? ' and ' : ', '}
      {item}
    </span>
  ));
}

/** Every game the site shows, at zero if it has no counts, plus a hidden one that has some. */
function gameRows(traffic: Traffic): { game: GameId; all: FunnelTotals }[] {
  const zero: FunnelTotals = { visits: 0, opens: 0, engaged: 0, starts: 0, finished: 0, tracked: 0, won: 0 };
  const counted = new Map(traffic.games.map((g) => [g.game, g.all]));
  const ids = [...new Set([...LIVE_IDS, ...counted.keys()])];
  return ids.map((game) => ({ game, all: counted.get(game) ?? zero }));
}

// ------------------------------------------------------------------ summary --

/**
 * "In short": a handful of sentences that say what the numbers mean, each only
 * when there is something to say. On a game's own page, the same about it.
 */
export function Summary({ data, game }: { data: Dashboard; game?: GameId }) {
  const { totals, previous, days, landing, hours } = data.traffic;
  const range = data.range;
  const lines: ReactNode[] = [];
  const dayCount = range > 0 ? range : Math.max(1, days.length);

  // How many come.
  if (game) {
    if (totals.opens === 0) {
      lines.push(<>Nobody opened {gameTitle(game)} {rangeWords(data)}.</>);
    } else {
      lines.push(
        <>
          {gameTitle(game)} was opened <strong>{plural(totals.opens, 'time')}</strong> {rangeWords(data)}
          {versus(totals.opens, previous?.opens, range)}.{' '}
          {totals.visits > 0
            ? `${plural(totals.visits, 'visit')} started straight on its page — from a shared link, a bookmark or a search.`
            : 'Every open came from inside the site: nobody landed on it directly.'}
        </>,
      );
    }
  } else if (totals.visits === 0) {
    lines.push(<>No visits {rangeWords(data)}.</>);
  } else {
    lines.push(
      <>
        <strong>{plural(totals.visits, 'visit')}</strong> {rangeWords(data)} — about {decimal(totals.visits / dayCount)} a
        day{versus(totals.visits, previous?.visits, range)}.
      </>,
    );
  }

  // Do they play.
  if (totals.opens > 0) {
    const depth = totals.engaged > 0 ? totals.starts / totals.engaged : 0;
    lines.push(
      <>
        <strong>{pct(totals.engaged, totals.opens)}</strong> of the times {game ? 'it was' : 'a game was'} opened led to at
        least one round; the rest left without playing.
        {depth > 0 ? (
          <>
            {' '}
            Once someone starts, they play about <strong>{decimal(depth)}</strong> {depth < 1.5 ? 'round' : 'rounds'}
            {game ? '' : ' of that game'} before leaving.
          </>
        ) : null}
      </>,
    );
  }

  // Do they finish and win.
  if (totals.finished > 0) {
    lines.push(
      <>
        <strong>{plural(totals.finished, 'round')}</strong> {totals.finished === 1 ? 'was' : 'were'} played to the end
        {totals.starts > 0 ? <> ({pct(totals.tracked, totals.starts)} of the rounds started; the rest were left halfway)</> : null}, and{' '}
        <strong>{pct(totals.won, totals.finished)}</strong> of them were won.
      </>,
    );
  }

  if (!game) {
    const games = gameRows(data.traffic);

    // What they play.
    const played = games.filter((g) => g.all.finished > 0).sort((a, b) => b.all.finished - a.all.finished);
    if (played.length > 0) {
      const top = played.slice(0, 3);
      const share = top.reduce((n, g) => n + g.all.finished, 0);
      lines.push(
        <>
          Most played:{' '}
          {andList(
            top.map((g) => (
              <>
                <strong>{gameTitle(g.game)}</strong> ({plural(g.all.finished, 'round')})
              </>
            )),
          )}
          {played.length > top.length ? <> — {pct(share, totals.finished)} of all finished rounds between them</> : null}.
        </>,
      );
    }

    // What nobody plays.
    const unplayed = games.filter((g) => g.all.finished === 0 && LIVE_IDS.includes(g.game)).map((g) => gameTitle(g.game));
    if (unplayed.length > 0 && totals.finished > 0) {
      const shown = unplayed.slice(0, 6);
      lines.push(
        <>
          <strong>{plural(unplayed.length, 'game')}</strong> had no finished rounds: {shown.join(', ')}
          {unplayed.length > shown.length ? ` and ${unplayed.length - shown.length} more` : ''}.
        </>,
      );
    }

    // Where people walk away, on enough opens to mean something.
    const leaky = games
      .filter((g) => g.all.opens >= 5)
      .map((g) => ({ ...g, rate: g.all.engaged / g.all.opens }))
      .sort((a, b) => a.rate - b.rate)[0];
    if (leaky && leaky.rate < 0.6) {
      lines.push(
        <>
          <strong>{gameTitle(leaky.game)}</strong> loses the most people before they play: opened{' '}
          {plural(leaky.all.opens, 'time')}, and only {pct(leaky.all.engaged, leaky.all.opens)} of those led to a round. Its
          setup screen or rules may be putting people off.
        </>,
      );
    }

    // Hardest and easiest, on enough rounds.
    const rated = data.games
      // An endless run is never won, however easy.
      .filter((g) => g.rounds >= 10 && g.game !== 'higher-lower')
      .map((g) => ({ game: g.game, rate: (g.outcomes.won + g.outcomes.cleared) / g.rounds }))
      .sort((a, b) => a.rate - b.rate);
    if (rated.length >= 2) {
      const hard = rated[0];
      const easy = rated[rated.length - 1];
      lines.push(
        <>
          Hardest: <strong>{gameTitle(hard.game)}</strong>, won in {Math.round(hard.rate * 100)}% of rounds. Easiest:{' '}
          <strong>{gameTitle(easy.game)}</strong>, won in {Math.round(easy.rate * 100)}%.
        </>,
      );
    }

    // Where they arrive.
    const entries = landing.reduce((n, c) => n + c.count, 0);
    const home = landing.find((c) => c.label === 'home')?.count ?? 0;
    const direct = landing.filter((c) => c.label !== 'home').sort((a, b) => b.count - a.count)[0];
    if (entries >= 5) {
      lines.push(
        <>
          {pct(home, entries)} of visits started on the home page
          {direct ? (
            <>
              ; the rest landed straight on a game, most often <strong>{gameTitle(direct.label)}</strong> (
              {compact(direct.count)}). Those come from shared links, bookmarks and search results
            </>
          ) : null}
          .
        </>,
      );
    }
  }

  // When.
  const key = game ? 'opens' : 'visits';
  const busiest = days.reduce<(typeof days)[number] | null>((best, d) => (!best || d[key] > best[key] ? d : best), null);
  if (busiest && busiest[key] > 0 && range !== 1 && days.length > 1) {
    lines.push(
      <>
        Busiest day: <strong>{shortDay(busiest.day)}</strong>, with {plural(busiest[key], game ? 'open' : 'visit')}.
      </>,
    );
  }
  const opensTotal = hours.flat().reduce((a, b) => a + b, 0);
  if (opensTotal >= 30) {
    const byDay = hours.map((row) => row.reduce((a, b) => a + b, 0));
    const byHour = hours[0].map((_, h) => hours.reduce((n, row) => n + row[h], 0));
    const day = byDay.indexOf(Math.max(...byDay));
    const hour = byHour.indexOf(Math.max(...byHour));
    const slot = (h: number) => `${String(h).padStart(2, '0')}:00`;
    lines.push(
      <>
        People come most on <strong>{WEEKDAY_NAMES[day]}</strong>, and most often between{' '}
        <strong>
          {slot(hour)} and {slot((hour + 1) % 24)}
        </strong>{' '}
        Berlin time: a good time to post.
      </>,
    );
  }

  const base = game ? totals.opens : totals.visits;
  return (
    <Card
      title="In short"
      aside={
        <a className="tiny" href="#meaning">
          What the numbers mean ↓
        </a>
      }
    >
      <ul className="an-summary">
        {lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
      {base > 0 && base < 100 ? (
        <p className="tiny faint" style={{ margin: 0 }}>
          These are small numbers: one person playing a lot can move any of them, so read them as hints, not trends.
        </p>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------- funnel --

interface Step {
  label: string;
  hint: string;
  value: number;
  /** What happened between the step before and this one, e.g. "65% of opens". */
  between?: string;
}

/** Steps as bars on one scale, each with the share that made it from the step before. */
function Steps({ title, steps }: { title: string; steps: Step[] }) {
  const longest = Math.max(1, ...steps.map((s) => s.value));
  return (
    <div className="stack-sm">
      <div className="field-label">{title}</div>
      <ol className="an-funnel list-reset">
        {steps.map((step) => (
          <li key={step.label} className="an-funnel__step">
            {step.between ? <div className="an-funnel__between tiny faint">↓ {step.between}</div> : null}
            <div className="an-funnel__row">
              <span className="an-funnel__label">
                <span className="small">{step.label}</span>
                <span className="tiny faint">{step.hint}</span>
              </span>
              <span className="an-funnel__track" aria-hidden="true">
                <span className="an-funnel__fill" style={{ width: `${(step.value / longest) * 100}%` }} />
              </span>
              <strong className="an-funnel__value small">{compact(step.value)}</strong>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

/**
 * From arriving to winning, in two halves that do not share a unit: people's
 * page loads and game opens first, then the rounds they played. One open can
 * hold many rounds, so the second half is not a slice of the first.
 */
export function Funnel({ totals, since, game }: { totals: FunnelTotals; since: string; game?: boolean }) {
  const untracked = totals.finished - totals.tracked;
  const per = totals.visits > 0 ? totals.opens / totals.visits : 0;
  const people: Step[] = [
    ...(game
      ? []
      : [{ label: 'Visits', hint: 'page loads of the site', value: totals.visits }]),
    {
      label: game ? 'Opens' : 'Game opens',
      hint: game ? 'its page opened' : 'a game’s page opened',
      value: totals.opens,
      between: game || !totals.visits ? undefined : `${decimal(per)} game ${per === 1 ? 'open' : 'opens'} per visit`,
    },
    {
      label: 'Played',
      hint: 'opens that led to a round',
      value: totals.engaged,
      between: totals.opens ? `${pct(totals.engaged, totals.opens)} of opens; the rest left without playing` : undefined,
    },
  ];
  const rounds: Step[] = [
    { label: 'Rounds started', hint: 'new puzzles dealt', value: totals.starts },
    {
      label: 'Rounds finished',
      hint: 'played to the end',
      value: totals.tracked,
      between: totals.starts ? `${pct(totals.tracked, totals.starts)} finished; the rest were left halfway` : undefined,
    },
    {
      label: 'Rounds won',
      hint: 'solved or cleared',
      value: totals.won,
      between: totals.finished ? `${pct(totals.won, totals.finished)} of finished rounds` : undefined,
    },
  ];
  return (
    <Card title="From arriving to winning">
      <div className="an-grid-2">
        <Steps title="People" steps={people} />
        <Steps title="Rounds" steps={rounds} />
      </div>
      {untracked > 0 ? (
        <p className="tiny faint" style={{ margin: 0 }}>
          Starts are counted from {since ? dayMonthYear(since.slice(0, 10)) : 'when the funnel began'}, so the{' '}
          {plural(untracked, 'round')} finished before then {untracked === 1 ? 'is' : 'are'} left out of “Rounds
          finished” here, and counted in the tiles.
        </p>
      ) : null}
    </Card>
  );
}

// ------------------------------------------------------------------- games --

/**
 * Which games get played: every game the site shows, ranked by rounds played
 * to the end, with how often an open turned into a round and how often a
 * round was won under each.
 */
export function GameRanking({ traffic }: { traffic: Traffic }) {
  const { search } = useScope();
  const rows = gameRows(traffic).sort((a, b) => b.all.finished - a.all.finished || b.all.opens - a.all.opens);
  const played = rows.filter((row) => row.all.finished > 0);
  const idle = rows.filter((row) => row.all.finished === 0);
  return (
    <Card title="Which games get played" aside={<span className="tiny faint">rounds played to the end</span>}>
      <ShareBars
        scale="max"
        empty="No finished rounds in this range yet."
        items={played.map((row) => ({
          key: row.game,
          label: (
            <Link to={{ pathname: `/analytics/game/${row.game}`, search: `?${search}` }} className="an-game-link">
              <span aria-hidden="true">{getGame(row.game)?.icon}</span> {gameTitle(row.game)}
            </Link>
          ),
          hint: `${plural(row.all.opens, 'open')} · ${pct(row.all.engaged, row.all.opens)} played · ${pct(row.all.won, row.all.finished)} won`,
          count: row.all.finished,
        }))}
      />
      {idle.length ? (
        <p className="tiny faint" style={{ margin: 0 }}>
          No finished rounds: {idle.map((row) => `${gameTitle(row.game)}${row.all.opens ? ` (${plural(row.all.opens, 'open')})` : ''}`).join(', ')}.
        </p>
      ) : null}
      <p className="tiny faint" style={{ margin: 0 }}>
        The percentage is the game’s share of all finished rounds. “Played” is how many of its opens led to a round; “won”
        is how many of its finished rounds were won.
      </p>
    </Card>
  );
}

// ----------------------------------------------------------------- traffic --

type Unit = 'day' | 'week';

/** The Monday of a "YYYY-MM-DD" day's week, in UTC. */
function mondayOf(day: string): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

/** Days summed into Monday-to-Sunday weeks, each keyed by its Monday. */
function byWeek(days: Traffic['days']): Traffic['days'] {
  const weeks = new Map<string, Traffic['days'][number]>();
  for (const day of days) {
    const monday = mondayOf(day.day);
    const week = weeks.get(monday) ?? { day: monday, visits: 0, opens: 0, engaged: 0, starts: 0, finished: 0, tracked: 0, won: 0 };
    for (const k of ['visits', 'opens', 'engaged', 'starts', 'finished', 'tracked', 'won'] as const) week[k] += day[k];
    weeks.set(monday, week);
  }
  return [...weeks.values()];
}

/**
 * The traffic line chart with a Days / Weeks switch. A few visits a day make
 * a jagged line that is hard to read a trend from; summed by week the same
 * numbers show which way things are going. Long ranges open on weeks.
 */
export function TrafficCard({
  days,
  series,
  label,
}: {
  days: Traffic['days'];
  series: { key: keyof FunnelTotals; label: string; color: string }[];
  label: string;
}) {
  const [unit, setUnit] = useState<Unit>(days.length > 31 ? 'week' : 'day');
  const canWeek = days.length > 14;
  const shown = unit === 'week' && canWeek ? byWeek(days) : days;
  const weekly = shown !== days;
  const lines: Series[] = series.map((s) => ({ ...s, key: s.key, values: shown.map((d) => d[s.key]) }));
  return (
    <Card
      title="Traffic"
      aside={
        canWeek ? (
          <div className="an-unit" role="group" aria-label="Show per day or per week">
            {(['day', 'week'] as const).map((u) => (
              <button key={u} type="button" className="an-unit__btn" aria-pressed={unit === u} onClick={() => setUnit(u)}>
                {u === 'day' ? 'Days' : 'Weeks'}
              </button>
            ))}
          </div>
        ) : (
          <span className="tiny faint">per day, UTC</span>
        )
      }
    >
      <LineChart
        label={`${label} per ${weekly ? 'week' : 'day'}`}
        days={shown.map((d) => d.day)}
        series={lines}
        formatX={weekly ? (day) => `w/c ${shortDay(day)}` : shortDay}
        xName={weekly ? 'Week' : 'Day'}
      />
      <p className="tiny faint" style={{ margin: 0 }}>
        {weekly
          ? 'Each point is one week, Monday to Sunday (UTC), marked by its Monday. The first and last weeks of the range are only partly inside it, so they read low.'
          : 'Each point is one day (UTC). With only a few visits a day the line jumps around; switch to Weeks to see the trend.'}
      </p>
    </Card>
  );
}

// ----------------------------------------------------------------- glossary --

const MEANINGS: { term: string; meaning: string }[] = [
  {
    term: 'Visit',
    meaning:
      'Someone loading the site: following a link, typing the address, opening a new tab or reloading. It counts page loads, not people — the site keeps no ids, so one person coming back three times is three visits.',
  },
  { term: 'Game open', meaning: 'A game’s page opened. One visit can open several games; the home page is not a game open.' },
  { term: 'Played', meaning: 'A game open that led to at least one round. The rest are people who looked and left.' },
  {
    term: 'Round started',
    meaning: 'A new puzzle dealt: the first deal on opening a game, and every “Play again”. On a daily, the first move.',
  },
  {
    term: 'Round finished',
    meaning: 'A round played to its end — won, lost or given up. Rounds left halfway are started but never finished.',
  },
  { term: 'Won', meaning: 'A finished round that was solved, or cleared to the end on Higher or Lower and List.' },
  {
    term: 'Landing',
    meaning:
      'The page a visit started on. A game there means the person came straight to it from outside: a shared link, a bookmark or a search result.',
  },
  {
    term: 'Range and filters',
    meaning:
      'The range covers the last 24 hours, 7, 30 or 90 days, or all time, and every change is set against the same length of time just before it. The filters for region, difficulty, level and outcome only reach the finished rounds: a visit or an open does not know them.',
  },
  {
    term: 'Where it comes from',
    meaning:
      'Anonymous counts sent by the site as people play: no names, no device ids, no IP addresses. Your own plays on the live site count too. Days are in UTC; the hours chart is Berlin time.',
  },
];

/** "What the numbers mean": every word the dashboard leans on, said once. */
export function Meaning() {
  return (
    <section id="meaning" className="card stack">
      <div className="card__title" style={{ marginBottom: 0 }}>
        What the numbers mean
      </div>
      <dl className="an-meaning">
        {MEANINGS.map((m) => (
          <div key={m.term}>
            <dt className="small">{m.term}</dt>
            <dd className="small muted">{m.meaning}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
