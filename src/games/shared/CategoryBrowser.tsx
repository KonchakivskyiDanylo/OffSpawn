import { useMemo, useState, type ReactNode } from 'react';
import { StatusDot, StatusLegend } from '@/components/ui';
import { categorySearch, type SearchFields } from '@/lib/category-search';
import { plural } from '@/lib/format';
import { pickFresh, type PuzzleStatus } from './progress';
import { useLocalState } from '@/lib/storage';
import { NO_FILTERS, passes, REGIONS, SERIES, type Facets, type Filters } from './category-facets';
import './category-browser.css';

type StatusOf = (board: string) => PuzzleStatus | null;

/** How many a section shows before its "Show all", which never hides fewer than three. */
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

/** The section one goes under: the first tournament for one about several. */
function sectionOf({ topic, region, year, series }: Facets, by: Grouping): string {
  if (by === 'topic') return topic;
  if (by === 'region') return region;
  if (by === 'year') return year === null ? ALL_TIME : String(year);
  return series[0] ?? NO_SERIES;
}

/** Sections in a fixed order, so one is always where you last found it: by size of scene, newest year first. */
function sectionOrder(by: Grouping, names: readonly string[], topics: readonly string[]): string[] {
  if (by === 'year') return [...names].sort((a, b) => (a === ALL_TIME ? -1 : b === ALL_TIME ? 1 : Number(b) - Number(a)));
  const order: readonly string[] = by === 'topic' ? topics : by === 'region' ? REGIONS : [...SERIES, NO_SERIES];
  return [...names].sort((a, b) => order.indexOf(a) - order.indexOf(b));
}

/** What one game's categories are, for the browser. */
export interface Catalogue<T extends { id: string }> {
  items: readonly T[];
  facetsOf: (item: T) => Facets;
  /** What the search finds one by. */
  fieldsOf: (item: T, facets: Facets) => SearchFields;
  /** How good a choice each is; the best come first. */
  scoreOf: (item: T) => number;
  labelOf: (item: T) => ReactNode;
  /** The full name, shown on hover. */
  titleOf: (item: T) => string;
  /** Kinds of question, in order. */
  topics: readonly string[];
}

/**
 * The category browser: Tenite's thirteen hundred boards and List's four
 * hundred lists, behind a search box and filters — region, year, tournament,
 * type and "not played yet" — that combine with it.
 *
 * It replaced one long scroller of sixty headings ("Div Cups — C6S3", "FNCS
 * finals — other regions"), in which the only way to a region's boards was to
 * know the words to type (the user, 27 Dec 2026: "Sort categories better. Maybe
 * even sort them by region. And do a better search of a category", then "for
 * list pretty much the same as for tenite"). Each filter says how many every
 * choice would leave, and a choice that would leave none cannot be made.
 * Unsearched, they are in sections, by type or by whichever of the four you
 * ask for, best first in each.
 *
 * "Not played yet" is remembered per game (`id`): someone working through them
 * comes back here after every round. The other filters start afresh.
 */
export function CategoryBrowser<T extends { id: string }>({
  id,
  heading,
  noun,
  placeholder,
  catalogue,
  statusOf,
  onPick,
}: {
  id: string;
  heading: string;
  /** One and many: "category", "categories". */
  noun: readonly [string, string];
  placeholder: string;
  /** Kept between renders by the caller: the index is built from it. */
  catalogue: Catalogue<T>;
  statusOf: StatusOf;
  onPick: (item: T) => void;
}) {
  const { items } = catalogue;
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [onlyNew, setOnlyNew] = useLocalState(`browser:${id}:new`, false);
  const [by, setBy] = useState<Grouping>('topic');
  /** Sections opened to their full length, and whether the search results are. */
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());

  const facets = useMemo(() => new Map(items.map((item) => [item.id, catalogue.facetsOf(item)])), [items, catalogue]);
  const index = useMemo(
    () => categorySearch(items, (item) => catalogue.fieldsOf(item, facets.get(item.id)!), catalogue.scoreOf),
    [items, facets, catalogue],
  );

  const searching = query.trim() !== '';
  /** Best match first, or the best first with nothing typed. */
  const matching = useMemo(() => index.search(query), [index, query]);
  const isNew = (item: T) => statusOf(item.id) === null;
  const found = useMemo(
    () => (onlyNew ? matching.filter((item) => statusOf(item.id) === null) : matching),
    [matching, onlyNew, statusOf],
  );
  const shown = useMemo(() => found.filter((item) => passes(facets.get(item.id)!, filters)), [found, facets, filters]);
  const narrowed = matching.filter((item) => passes(facets.get(item.id)!, filters));
  const filtered = onlyNew || Object.values(filters).some((value) => value !== null);

  /** How many boards a choice in one filter leaves, the others and the search as they are. */
  const count = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    found.reduce((n, item) => n + Number(passes(facets.get(item.id)!, { ...filters, [key]: value })), 0);
  /** Types this set has at all: nothing about followers without the follower counts. */
  const topics = useMemo(() => catalogue.topics.filter((topic) => [...facets.values()].some((it) => it.topic === topic)), [facets, catalogue]);
  const years = useMemo(
    () => [...new Set([...facets.values()].flatMap(({ year, otherYear }) => [year ?? [], otherYear ?? []].flat()))].sort((a, b) => b - a),
    [facets],
  );

  const sections = useMemo(() => {
    if (searching) return [];
    const out = new Map<string, T[]>();
    for (const item of shown) {
      const name = sectionOf(facets.get(item.id)!, by);
      out.set(name, [...(out.get(name) ?? []), item]);
    }
    return sectionOrder(by, [...out.keys()], catalogue.topics).map((name) => [name, out.get(name)!] as const);
  }, [searching, shown, facets, by, catalogue]);

  const narrow = (change: Partial<Filters>) => {
    setFilters({ ...filters, ...change });
    setOpen(new Set());
  };
  const chips = (list: readonly T[]) => (
    <div className="picker-list__group">
      {list.map((item) => (
        <CategoryOption key={item.id} label={catalogue.labelOf(item)} title={catalogue.titleOf(item)} status={statusOf(item.id)} onPick={() => onPick(item)} />
      ))}
    </div>
  );
  const more = (name: string, total: number, limit: number) =>
    !fits(total, limit) ? (
      <button
        type="button"
        className="cat-more"
        onClick={() => setOpen(new Set(open.has(name) ? [...open].filter((entry) => entry !== name) : [...open, name]))}
        aria-expanded={open.has(name)}
      >
        {open.has(name) ? 'Show fewer' : `Show all ${total}`}
      </button>
    ) : null;
  const upTo = (name: string, list: readonly T[], limit: number) => (open.has(name) || fits(list.length, limit) ? list : list.slice(0, limit));

  return (
    <section className="card stack">
      <div className="row-between">
        <div className="card__title" style={{ marginBottom: 0 }}>
          {heading}
        </div>
        <span className="tiny faint" aria-live="polite">
          {filtered || searching ? `${shown.length} of ${items.length}` : items.length}
        </span>
      </div>
      <input
        className="input"
        value={query}
        placeholder={placeholder}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(new Set());
        }}
        aria-label={`Search ${noun[1]}`}
        autoComplete="off"
        spellCheck={false}
      />
      <div className="cat-filters">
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
        <button
          type="button"
          className={`input cat-new${onlyNew ? ' is-on' : ''}`}
          aria-pressed={onlyNew}
          onClick={() => {
            setOnlyNew(!onlyNew);
            setOpen(new Set());
          }}
        >
          {onlyNew ? '✓ ' : ''}Not played yet ({narrowed.filter(isNew).length})
        </button>
      </div>
      <div className="cat-browse">
        {searching ? (
          <span className="tiny faint">Best match first</span>
        ) : (
          <div className="cat-by" role="group" aria-label="Sort into sections by">
            <span className="tiny faint">Sort by</span>
            {GROUPINGS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                className={`cat-by__btn${by === id ? ' is-on' : ''}`}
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
        <span className="cat-browse__actions">
          {filtered || searching ? (
            <button
              type="button"
              className="cat-more"
              onClick={() => {
                setQuery('');
                setOnlyNew(false);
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
              const picked = pickFresh(shown, statusOf);
              if (picked) onPick(picked);
            }}
          >
            🎲 Random from {plural(shown.length, noun[0], noun[1])}
          </button>
        </span>
      </div>
      <StatusLegend statuses={narrowed.map((item) => statusOf(item.id))} />
      {shown.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>
          {onlyNew && narrowed.length > 0 ? (
            `You have played all ${narrowed.length} of these.`
          ) : (
            <>
              {searching ? `Nothing matches “${query.trim()}”` : `No ${noun[0]} fits`}
              {filtered ? ' with these filters.' : '.'}
            </>
          )}
        </p>
      ) : searching ? (
        <div className="stack-sm">
          {chips(upTo('results', shown, RESULTS))}
          {more('results', shown.length, RESULTS)}
        </div>
      ) : (
        <div className="cat-sections">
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
      className={`input cat-filter${value === null ? '' : ' is-on'}`}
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
 * One category to pick, with its dot: green completed, yellow tried, a ring
 * for not played yet. (The rings were taken out on 20 Dec 2026 and put back
 * the same day — the user: "I liked having played, completed for tenite
 * categories".)
 */
export function CategoryOption({
  label,
  title,
  status,
  onPick,
}: {
  label: ReactNode;
  title: string;
  status: PuzzleStatus | null;
  onPick: () => void;
}) {
  return (
    <button type="button" className="picker-option" title={title} onClick={onPick}>
      <StatusDot status={status} />
      {label}
    </button>
  );
}
