import { useContext, useEffect, useMemo, useState } from 'react';
import type { BoardRow } from '@/analytics/aggregate';
import { DEFAULT_POPULAR, fetchPopular, POPULAR_SETTING, type PopularBoard } from '@/games/tenaball/popular';
import { AdminContext, api } from './api';
import { categorySearch } from '@/lib/category-search';
import { Card, RowSearch } from './ui';

/**
 * Tenite's popular boards, edited here: the twelve or so a newcomer sees
 * before the full list (the user, 19 Dec 2026: "Give me a possibility to add
 * category to popular… In analytics").
 *
 * Boards are added from the ones people have played in the dashboard's range,
 * busiest first, so the list can follow what gets played. Saved to the server;
 * the game picks it up within a minute (the setting is cached that long).
 */
export function TenitePopular({ played }: { played: readonly BoardRow[] }) {
  const { onOut } = useContext(AdminContext);
  const [list, setList] = useState<PopularBoard[] | null>(null);
  const [custom, setCustom] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [text, setText] = useState('');

  useEffect(() => {
    void fetchPopular(true).then((saved) => {
      setList(saved ? [...saved] : [...DEFAULT_POPULAR]);
      setCustom(Boolean(saved));
    });
  }, []);

  const onList = useMemo(() => new Set(list?.map((board) => board.id)), [list]);
  // The same forgiving search as Tenite's own picker ("wc", "eu", typos), busiest first among equals.
  const index = useMemo(() => categorySearch(played, (row) => ({ title: row.name }), (row) => row.plays), [played]);
  const candidates = useMemo(
    () =>
      index
        .search(text)
        .filter((row) => !onList.has(row.id))
        .slice(0, text ? 30 : 12),
    [index, onList, text],
  );

  const change = (next: PopularBoard[]) => {
    setList(next);
    setDirty(true);
    setStatus('');
  };
  const move = (index: number, by: number) => {
    if (!list) return;
    const next = [...list];
    const [board] = next.splice(index, 1);
    next.splice(index + by, 0, board);
    change(next);
  };

  const save = async (value: PopularBoard[] | null) => {
    setStatus('Saving…');
    const { status: code } = await api(`settings/${POPULAR_SETTING}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    });
    if (code === 401) return onOut();
    if (code !== 204) return setStatus('Could not save. Try again.');
    if (value === null) setList([...DEFAULT_POPULAR]);
    setCustom(value !== null);
    setDirty(false);
    setStatus(value === null ? 'Back to the built-in list.' : 'Saved. Tenite shows it within a minute.');
  };

  if (!list) return <Card title="Popular boards">{<p className="small muted">Loading…</p>}</Card>;

  return (
    <Card
      title="Popular boards"
      aside={<span className="tiny muted">{custom ? 'Your list' : 'The built-in list'}</span>}
    >
      <p className="small muted" style={{ margin: 0 }}>
        The boards Tenite’s setup screen shows first, in this order; “Random popular category” draws from them. Everything else
        stays under “All categories”.
      </p>
      <ol className="an-popular">
        {list.map((board, index) => (
          <li key={board.id} className="an-popular__row">
            <span className="an-popular__name">{board.name}</span>
            <span className="an-popular__tools">
              <button
                type="button"
                className="btn"
                aria-label={`Move ${board.name} up`}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              >
                ↑
              </button>
              <button
                type="button"
                className="btn"
                aria-label={`Move ${board.name} down`}
                disabled={index === list.length - 1}
                onClick={() => move(index, 1)}
              >
                ↓
              </button>
              <button
                type="button"
                className="btn"
                aria-label={`Remove ${board.name}`}
                onClick={() => change(list.filter((other) => other.id !== board.id))}
              >
                ✕
              </button>
            </span>
          </li>
        ))}
      </ol>
      {list.length === 0 ? <p className="small muted">Empty: Tenite would fall back to the built-in list.</p> : null}

      <div className="stack-sm">
        <div className="row-between">
          <strong className="small">Add a board</strong>
          <RowSearch value={text} onChange={setText} placeholder="Find a played board…" />
        </div>
        {candidates.length ? (
          <ul className="an-popular">
            {candidates.map((row) => (
              <li key={row.id} className="an-popular__row">
                <span className="an-popular__name">
                  {row.name} <span className="tiny muted">· {row.plays} play{row.plays === 1 ? '' : 's'}</span>
                </span>
                <button
                  type="button"
                  className="btn"
                  disabled={list.length >= 40}
                  onClick={() => change([...list, { id: row.id, name: row.name }])}
                >
                  + Add
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="tiny muted" style={{ margin: 0 }}>
            {text ? 'No played board matches.' : 'Every board played in this range is on the list.'}
          </p>
        )}
        <p className="tiny faint" style={{ margin: 0 }}>
          Only boards someone has played in the range above can be added: play a board once to make it appear here.
        </p>
      </div>

      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn btn--primary" disabled={!dirty || list.length === 0} onClick={() => void save(list)}>
          Save
        </button>
        <button type="button" className="btn" disabled={!custom && !dirty} onClick={() => void save(null)}>
          Reset to built-in
        </button>
        <span className="small muted" aria-live="polite">
          {status}
        </span>
      </div>
    </Card>
  );
}
