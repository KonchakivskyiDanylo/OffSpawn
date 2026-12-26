import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AccountForm } from '@/account/AccountForm';
import { useAccount } from '@/account/client';
import { plural } from '@/lib/format';
import { fetchBoard, sendJoin, type Board } from './counts';
import { depth } from './play';

/**
 * The day's leaderboard, under a finished dive: your place and the top of the
 * board. Being on it takes an account (the user, 24 Dec 2026); with one, a
 * finished dive goes on by itself, and without one it has a place only you see.
 */
export function Leaderboard({
  day,
  run,
  points,
  onPoints,
}: {
  day: string;
  run: string | null;
  points: number;
  /** Your points as they stand now, question by question. */
  onPoints: (rounds: readonly (number | null)[]) => void;
}) {
  const account = useAccount();
  const [board, setBoard] = useState<Board | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    void fetchBoard(day, run).then((got) => live && setBoard(got));
    return () => {
      live = false;
    };
  }, [day, run]);

  const send = async (join: boolean) => {
    if (!run) return;
    setBusy(true);
    setError(null);
    const got = await sendJoin(day, run, join);
    setBusy(false);
    if ('error' in got) setError(got.error);
    else setBoard(got.board);
  };

  const you = board?.you;
  const rounds = you?.rounds;
  useEffect(() => {
    if (rounds) onPoints(rounds);
  }, [rounds, onPoints]);
  // Once per dive and account: a refusal is shown, not asked for again on every render.
  const joined = useRef('');
  const waiting = Boolean(you && you.name === null && !you.off);
  useEffect(() => {
    const key = `${run}|${account}`;
    if (!account || !waiting || joined.current === key) return;
    joined.current = key;
    void send(true);
    // `send` is new on every render; what it depends on is in the key.
  }, [account, waiting, run, day]);

  return (
    <section className="card stack-sm" aria-labelledby="dc-board">
      <div id="dc-board" className="card__title" style={{ marginBottom: 0 }}>
        🏆 Leaderboard{board?.players ? ` · ${plural(board.players, 'diver')}` : ''}
      </div>
      {board === undefined ? (
        <p className="small muted">Loading…</p>
      ) : board === null ? (
        <p className="small muted">The leaderboard cannot be reached right now.</p>
      ) : (
        <>
          {you && you.name === null && account === null ? (
            <div className="stack-sm">
              <p className="small" style={{ margin: 0 }}>
                Your {depth(you.points)} would be <strong>#{you.rank}</strong> today. Create an account to appear on the
                leaderboard: just a nickname and a password, no email.
              </p>
              {asking ? (
                <AccountForm />
              ) : (
                <button type="button" className="btn btn--primary btn--block" onClick={() => setAsking(true)}>
                  Create an account or log in
                </button>
              )}
            </div>
          ) : null}
          {you?.off && account ? (
            <div className="row">
              <span className="small muted">Your dive is off the leaderboard.</span>
              <button type="button" className="icon-btn" disabled={busy} onClick={() => void send(true)}>
                Put it back
              </button>
            </div>
          ) : null}
          {you && you.points !== points ? (
            <p className="tiny muted" style={{ margin: 0 }}>
              Only answers that reached the site in time count here: {you.points} of your {points} points.
            </p>
          ) : null}
          {!you ? (
            <p className="small muted" style={{ margin: 0 }}>
              This dive did not reach the site, so it cannot join the board.
            </p>
          ) : null}
          <p className="tiny muted" style={{ margin: 0 }}>
            Points can still move until the day ends, as more people answer. Everyone is scored on the same picks.
          </p>
          {error ? (
            <p className="small" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
              {error}
            </p>
          ) : null}
          {board.rows.length ? (
            <ol className="list-reset">
              {board.rows.map((row) => (
                <li key={row.name} className={`dc-board__row${row.you ? ' dc-row--mine' : ''}`}>
                  <span className="dc-board__rank">#{row.rank}</span>
                  <span className="dc-board__name">
                    {row.name}
                    {row.you ? <span className="dc-row__you"> · you</span> : null}
                  </span>
                  <strong>{depth(row.points)}</strong>
                </li>
              ))}
            </ol>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>
              Nobody is on it yet today.
            </p>
          )}
          {you && you.name !== null ? (
            <div className="row" style={{ justifyContent: 'center' }}>
              <button type="button" className="icon-btn" disabled={busy} onClick={() => void send(false)}>
                Take my dive off
              </button>
              {account ? (
                <Link to="/account" className="link small">
                  Your account
                </Link>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
