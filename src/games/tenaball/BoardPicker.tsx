import { useCallback, useMemo, useState } from 'react';
import { StatusDot, StatusLegend } from '@/components/ui';
import type { Board } from '@/data/liquipedia/rankings';
import type { Roster } from '@/data/liquipedia/roster';
import { categorySearch } from '@/lib/category-search';
import { plural } from '@/lib/format';
import { pickFresh, type PuzzleStatus } from '@/games/shared/progress';
import {
  browseFields,
  facetsOf,
  homeRegions,
  NO_FILTERS,
  passes,
  REGIONS,
  SERIES,
  TOPICS,
  type Facets,
  type Filters,
} from './board-facets';
import { boardQualities, pickerLabel } from './board-quality';

type StatusOf = (board: string) => PuzzleStatus | null;

/** Boards a section shows before its "Show all", which never hides fewer than three. */
const PREVIEW = 8;
const fits = (total: number, limit: number) => total <= limit + 2;
/** Results of a search shown before "Show more": the best match is first, so the tail is rarely wanted. */
const RESULTS = 40;

const GROUPINGS = [
  { id: 'topic', label: 'Type' },
  { id: 'region', label: 'Region' },
  { id: 'year', label: 'Year' },
  { id: 'series', label: 'Tournament' },
] as const;
type Grouping = (typeof GROUPINGS)[number]['id'];

const ALL_TIME = 'All time';
const NO_SERIES = 'Everything else';

/** The section a board goes under: the first tournament for one about several. */
function sectionOf({ topic, region, year, series }: Facets, by: Grouping): string {
  if (by === 'topic') return topic;
  if (by === 'region') return region;
  if (by === 'year') return year === null ? ALL_TIME : String(year);
  return series[0] ?? NO_SERIES;
}

/** Sections in a fixed order, so one is always where you last found it: by size of scene, newest year first. */
function sectionOrder(by: Grouping, names: readonly string[]): string[] {
  if (by === 'year') return [...names].sort((a, b) => (a === ALL_TIME ? -1 : b === ALL_TIME ? 1 : Number(b) - Number(a)));
  const order: readonly string[] = by === 'topic' ? TOPICS : by === 'region' ? REGIONS : [...SERIES, NO_SERIES];
  return [...names].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/**
 * The category browser: about thirteen hundred boards behind a search box and
 * four filters — region, year, tournament and type — that combine with it.
 *
 * It replaced one long scroller of sixty headings ("Div Cups — C6S3", "FNCS
 * finals — other regions"), in which the only way to a region's boards was to
 * know the words to type (the user, 27 Dec 2026: "Sort categories better. Maybe
 * even sort them by region. And do a better search of a category"). Each
 * filter says how many boards every choice would leave, and a choice that
 * would leave none cannot be made. Unsearched, the boards are in sections, by
 * type or by whichever of the four you ask for, best boards first in each.
 */
export function BoardPicker({
  boards,
  roster,
  statusOf,
  onPick,
}: {
  boards: readonly Board[];
  roster: Roster;
  statusOf: StatusOf;
  onPick: (board: Board) => void;
}) {
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [by, setBy] = useState<Grouping>('topic');
  /** Sections opened to their full length, and whether the search results are. */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const quality = useMemo(() => {
    const tiers = new Map(roster.players.map((player) => [player.id, player.tier]));
    return boardQualities(boards, (key) => tiers.get(key));
  }, [boards, roster]);
  const scoreOf = useCallback((board: Board) => quality.get(board.id) ?? 0, [quality]);
  const facets = useMemo(() => {
    const homes = homeRegions(roster);
    return new Map(boards.map((board) => [board.id, facetsOf(board, homes)]));
  }, [boards, roster]);
  const index = useMemo(() => categorySearch(boards, (board) => browseFields(board, facets.get(board.id)!), scoreOf), [boards, facets, scoreOf]);

  const searching = query.trim() !== '';
  /** Best match first, or best board first with nothing typed. */
  const found = useMemo(() => index.search(query), [index, query]);
  const shown = useMemo(() => found.filter((board) => passes(facets.get(board.id)!, filters)), [found, facets, filters]);
  const filtered = Object.values(filters).some((value) => value !== null);

  /** How many boards a choice in one filter leaves, the others and the search as they are. */
  const count = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    found.reduce((n, board) => n + Number(passes(facets.get(board.id)!, { ...filters, [key]: value })), 0);
  /** Types this set has at all: there are no follower boards without the follower counts. */
  const topics = useMemo(() => TOPICS.filter((topic) => [...facets.values()].some((it) => it.topic === topic)), [facets]);
  const years = useMemo(
    () => [...new Set([...facets.values()].flatMap(({ year }) => year ?? []))].sort((a, b) => b - a),
    [facets],
  );

  const sections = useMemo(() => {
    if (searching) return [];
    const out = new Map<string, Board[]>();
    for (const board of shown) {
      const name = sectionOf(facets.get(board.id)!, by);
      out.set(name, [...(out.get(name) ?? []), board]);
    }
    return sectionOrder(by, [...out.keys()]).map((name) => [name, out.get(name)!] as const);
  }, [searching, shown, facets, by]);

  const narrow = (change: Partial<Filters>) => {
    setFilters({ ...filters, ...change });
    setOpen(new Set());
  };
  const chips = (list: readonly Board[]) => (
    <div className="picker-list__group">
      {list.map((board) => (
        <BoardOption key={board.id} board={board} status={statusOf(board.id)} onPick={onPick} />
      ))}
    </div>
  );
  const more = (name: string, total: number, limit: number) =>
    !fits(total, limit) ? (
      <button
        type="button"
        className="tb-more"
        onClick={() => setOpen(new Set(open.has(name) ? [...open].filter((entry) => entry !== name) : [...open, name]))}
        aria-expanded={open.has(name)}
      >
        {open.has(name) ? 'Show fewer' : `Show all ${total}`}
      </button>
    ) : null;
  const upTo = (name: string, list: readonly Board[], limit: number) => (open.has(name) || fits(list.length, limit) ? list : list.slice(0, limit));

  return (
    <section className="card stack">
      <div className="row-between">
        <div className="card__title" style={{ marginBottom: 0 }}>
          All categories
        </div>
        <span className="tiny faint" aria-live="polite">
          {filtered || searching ? `${shown.length} of ${boards.length}` : boards.length}
        </span>
      </div>
      <input
        className="input"
        value={query}
        placeholder="Search — “wc”, “eu 2025”, “bugha”, “lan”…"
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(new Set());
        }}
        aria-label="Search categories"
        autoComplete="off"
        spellCheck={false}
      />
      <div className="tb-filters">
        <Filter
          label="Region"
          any="Any region"
          value={filters.region}
          options={REGIONS.map((region) => ({ value: region, label: region, count: count('region', region) }))}
          onChange={(region) => narrow({ region })}
        />
        <Filter
          label="Year"
          any="Any year"
          value={filters.year}
          options={(['all', ...years] as const).map((year) => ({
            value: year,
            label: year === 'all' ? ALL_TIME : String(year),
            count: count('year', year),
          }))}
          onChange={(year) => narrow({ year })}
        />
        <Filter
          label="Tournament"
          any="Any tournament"
          value={filters.series}
          options={SERIES.map((series) => ({ value: series, label: series, count: count('series', series) }))}
          onChange={(series) => narrow({ series })}
        />
        <Filter
          label="Type"
          any="Any type"
          value={filters.topic}
          options={topics.map((topic) => ({ value: topic, label: topic, count: count('topic', topic) }))}
          onChange={(topic) => narrow({ topic })}
        />
      </div>
      <div className="tb-browse">
        {searching ? (
          <span className="tiny faint">Best match first</span>
        ) : (
          <div className="tb-by" role="group" aria-label="Sort into sections by">
            <span className="tiny faint">Sort by</span>
            {GROUPINGS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`tb-by__btn${by === id ? ' is-on' : ''}`}
                aria-pressed={by === id}
                onClick={() => {
                  setBy(id);
                  setOpen(new Set());
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <span className="tb-browse__actions">
          {filtered || searching ? (
            <button
              type="button"
              className="tb-more"
              onClick={() => {
                setQuery('');
                narrow(NO_FILTERS);
              }}
            >
              Clear
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn--ghost"
            disabled={shown.length === 0}
            onClick={() => {
              const board = pickFresh(shown, statusOf);
              if (board) onPick(board);
            }}
          >
            🎲 Random from {plural(shown.length, 'category', 'categories')}
          </button>
        </span>
      </div>
      <StatusLegend statuses={shown.map((board) => statusOf(board.id))} />
      {shown.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          {searching ? `Nothing matches “${query.trim()}”` : 'No category fits'}
          {filtered ? ' with these filters.' : '.'}
        </p>
      ) : searching ? (
        <div className="stack-sm">
          {chips(upTo('results', shown, RESULTS))}
          {more('results', shown.length, RESULTS)}
        </div>
      ) : (
        <div className="tb-sections">
          {sections.map(([name, list]) => (
            <div key={name} className="stack-sm">
              <h3 className="picker-list__head">
                {name} <span className="tiny faint">{list.length}</span>
              </h3>
              {chips(upTo(name, list, PREVIEW))}
              {more(name, list.length, PREVIEW)}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** One filter: a plain select, so it works the same on a phone. */
function Filter<V extends string | number>({
  label,
  any,
  value,
  options,
  onChange,
}: {
  label: string;
  any: string;
  value: V | null;
  options: readonly { value: V; label: string; count: number }[];
  onChange: (value: V | null) => void;
}) {
  return (
    <select
      className={`input tb-filter${value === null ? '' : ' is-on'}`}
      aria-label={label}
      value={value === null ? '' : String(value)}
      onChange={(event) => onChange(options.find((option) => String(option.value) === event.target.value)?.value ?? null)}
    >
      <option value="">{any}</option>
      {options.map((option) => (
        <option key={option.value} value={String(option.value)} disabled={option.count === 0 && option.value !== value}>
          {option.label} ({option.count})
        </option>
      ))}
    </select>
  );
}

/**
 * One board in a picker, by its short name ("Career earnings": every board is
 * a top ten, so the "Top 10" in front of each said nothing), with its dot:
 * green completed, yellow tried, a ring for not played yet. (The rings were
 * taken out on 20 Dec 2026 and put back the same day — the user: "I liked
 * having played, completed for tenite categories".)
 */
export function BoardOption({
  board,
  status,
  onPick,
}: {
  board: Board;
  status: PuzzleStatus | null;
  onPick: (board: Board) => void;
}) {
  return (
    <button type="button" className="picker-option" title={board.title} onClick={() => onPick(board)}>
      <StatusDot status={status} />
      {pickerLabel(board.title)}
    </button>
  );
}
