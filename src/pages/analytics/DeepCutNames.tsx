import { useCallback, useContext, useEffect, useState } from 'react';
import { addDays, shortDate } from '@/daily/day';
import type { Board } from '@/games/deep-cut/counts';
import { AdminContext, api } from './api';
import { Card } from './ui';

/** Deep Cut's leaderboards, and buttons to take a dive off one, or its account off all of them: a nickname is the only thing players write that others see. */
export function DeepCutNames({ today }: { today: string }) {
  const { onOut, tick } = useContext(AdminContext);
  const [day, setDay] = useState(today);
  const [board, setBoard] = useState<Board | null>(null);

  const load = useCallback(
    async (init?: RequestInit) => {
      const res = await api<Board>(`deep-cut/${day}`, init);
      if (res.status === 401) return onOut();
      if (res.status === 200) setBoard(res.body);
    },
    [day, onOut],
  );
  useEffect(() => {
    setBoard(null);
    void load();
  }, [load, tick]);

  return (
    <Card
      title={`Deep Cut leaderboard · ${shortDate(day)}`}
      aside={
        <span className="row">
          <button type="button" className="icon-btn" aria-label="The day before" onClick={() => setDay(addDays(day, -1))}>
            ←
          </button>
          <button type="button" className="icon-btn" aria-label="The day after" disabled={day >= today} onClick={() => setDay(addDays(day, 1))}>
            →
          </button>
        </span>
      }
    >
      {!board ? (
        <p className="small muted">Loading…</p>
      ) : board.rows.length === 0 ? (
        <p className="small muted">Nobody joined it.</p>
      ) : (
        <ol className="list-reset" style={{ maxHeight: 320, overflowY: 'auto' }}>
          {board.rows.map((row) => (
            <li key={row.name} className="row" style={{ justifyContent: 'space-between', padding: '4px 0' }}>
              <span className="small">
                #{row.rank} <strong>{row.name}</strong> · {row.points}
              </span>
              <span className="row">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    if (window.confirm(`Take “${row.name}” off this board? This dive cannot rejoin; their next one can.`)) {
                      void load({ method: 'DELETE', body: JSON.stringify({ name: row.name }) });
                    }
                  }}
                >
                  Remove
                </button>
                <button
                  type="button"
                  className="icon-btn icon-btn--danger"
                  onClick={() => {
                    if (window.confirm(`Ban “${row.name}”? Their name leaves every board, and they cannot join one again.`)) {
                      void load({ method: 'DELETE', body: JSON.stringify({ name: row.name, ban: true }) });
                    }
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
