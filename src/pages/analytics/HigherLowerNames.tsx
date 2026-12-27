import { useCallback, useContext, useEffect, useState } from 'react';
import { dayKey } from '@/daily/day';
import { choicesOn } from '@/games/higher-lower/deal';
import type { Board } from '@/games/higher-lower/online';
import { DIFFICULTIES, DIFFICULTY_META } from '@/games/shared/difficulty';
import { AdminContext, api } from './api';
import { categoryLabel } from './labels';
import { Card } from './ui';

/** Higher or Lower's leaderboards, and buttons to take a score off one or its account off every board. */
export function HigherLowerNames() {
  const { onOut, tick } = useContext(AdminContext);
  const [category, setCategory] = useState('earnings');
  const [level, setLevel] = useState('easy');
  const [board, setBoard] = useState<Board | null>(null);

  const load = useCallback(async () => {
    const res = await api<Board>(`higher-lower?${new URLSearchParams({ category, level })}`);
    if (res.status === 401) return onOut();
    if (res.status === 200) setBoard(res.body);
  }, [category, level, onOut]);
  useEffect(() => {
    setBoard(null);
    void load();
  }, [load, tick]);

  const remove = async (name: string, ban: boolean) => {
    const res = await api(`higher-lower`, { method: 'DELETE', body: JSON.stringify({ category, level, name, ban }) });
    if (res.status === 401) return onOut();
    await load();
  };

  return (
    <Card
      title="Higher or Lower leaderboard"
      aside={
        <span className="row">
          <select className="input" aria-label="Category" value={category} onChange={(event) => setCategory(event.target.value)}>
            {choicesOn(dayKey()).map((id) => (
              <option key={id} value={id}>
                {categoryLabel(id)}
              </option>
            ))}
          </select>
          <select className="input" aria-label="Level" value={level} onChange={(event) => setLevel(event.target.value)}>
            {DIFFICULTIES.map((id) => (
              <option key={id} value={id}>
                {DIFFICULTY_META[id].label}
              </option>
            ))}
          </select>
        </span>
      }
    >
      {!board ? (
        <p className="small muted">Loading…</p>
      ) : board.rows.length === 0 ? (
        <p className="small muted">Nobody is on it yet.</p>
      ) : (
        <ol className="list-reset" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {board.rows.map((row) => (
            <li key={row.name} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
              <span className="small">
                #{row.rank} <strong>{row.name}</strong> · {row.score}
              </span>
              <span className="row">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    if (window.confirm(`Take “${row.name}” off this board? Their next run can put them back on.`)) void remove(row.name, false);
                  }}
                >
                  Remove
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => {
                    if (window.confirm(`Ban “${row.name}”? Their name leaves every board, and they cannot join one again.`)) void remove(row.name, true);
                  }}
                >
                  Ban
                </button>
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
