import { useEffect, useState } from 'react';
import { AccountForm } from '@/account/AccountForm';
import { useAccount } from '@/account/client';
import { DIFFICULTY_META } from '@/games/shared/difficulty';
import { plural } from '@/lib/format';
import type { Deal } from './deal';
import { CATEGORIES, type Choice, type Difficulty } from './engine';
import { fetchBoard, leaveBoard, sendRun, type Board } from './online';

/** A finished run as the board takes it. */
export interface FinishedRun {
  deal: Deal;
  /** From the server when the run began; null when it could not be reached. */
  token: Promise<string | null>;
  answers: string;
}

/** Rows shown before "Show more". */
const SHORT = 10;

/**
 * The best streaks in one category and level: every account's best one. Under
 * a finished run it sends the run in as well; with no account logged in it
 * says the place it would take, and logging in there puts it on.
 */
export function Leaderboard({ category, level, run }: { category: Choice; level: Difficulty; run?: FinishedRun }) {
  const account = useAccount();
  const [board, setBoard] = useState<Board | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [all, setAll] = useState(false);

  useEffect(() => {
    // Not known yet whether anyone is logged in: the answer decides whose run it is.
    if (account === undefined) return;
    let live = true;
    setError(null);
    void (async () => {
      const token = run ? await run.token : null;
      let got = run && token ? await sendRun(run.deal, token, run.answers) : await fetchBoard(category, level);
      let note = run && !token ? 'The site could not be reached when this run began, so it is not on the leaderboard.' : null;
      // A run the server refused still has a board to read.
      if ('error' in got && run && token) {
        note = `${got.error}.`;
        got = await fetchBoard(category, level);
      }
      if (!live) return;
      setBoard('board' in got ? got.board : null);
      setError(note ?? ('error' in got ? `${got.error}.` : null));
    })();
    return () => {
      live = false;
    };
  }, [category, level, run, account]);

  const mine = board?.rows.find((row) => row.you);
  const rows = board?.rows.filter((row, i) => all || i < SHORT || row.you) ?? [];
  const title = category === 'mixed' ? 'Mixed' : CATEGORIES.find((item) => item.id === category)!.title;

  return (
    <section className="card stack-sm" aria-labelledby="hl-ranks">
      <div id="hl-ranks" className="card__title" style={{ marginBottom: 0 }}>
        🏆 Best streaks · {title}, {DIFFICULTY_META[level].label}
      </div>
      {board?.run && board.run.score > 0 && account === null ? (
        <div className="stack-sm">
          <p className="small" style={{ margin: 0 }}>
            Your streak of {board.run.score} would be <strong>#{board.run.rank}</strong>. Create an account to appear on the
            leaderboard: just a nickname and a password, no email.
          </p>
          {asking ? (
            <AccountForm />
          ) : (
            <button type="button" className="btn btn--block" onClick={() => setAsking(true)}>
              Create an account or log in
            </button>
          )}
        </div>
      ) : null}
      {board?.run && mine && account ? (
        <p className="small" style={{ margin: 0 }}>
          {board.run.score >= mine.score ? (
            <>
              Your best streak here: <strong>#{mine.rank}</strong> of {plural(board.players, 'player')}.
            </>
          ) : (
            <>
              Your best of {mine.score} stays: <strong>#{mine.rank}</strong> of {plural(board.players, 'player')}.
            </>
          )}
        </p>
      ) : null}
      {error ? <p className="small muted" style={{ margin: 0 }}>{error}</p> : null}
      {!board ? (
        error ? null : <p className="small muted" style={{ margin: 0 }}>Loading…</p>
      ) : rows.length === 0 ? (
        <p className="small muted" style={{ margin: 0 }}>Nobody is on it yet.</p>
      ) : (
        <ol className="list-reset">
          {rows.map((row) => (
            <li key={row.name} className={`hl-rank${row.you ? ' hl-rank--mine' : ''}`}>
              <span className="hl-rank__place">#{row.rank}</span>
              <span className="hl-rank__name">
                {row.name}
                {row.you ? <span className="muted"> · you</span> : null}
              </span>
              <strong>{row.score}</strong>
            </li>
          ))}
        </ol>
      )}
      {board && (board.rows.length > SHORT || mine) ? (
        <div className="row" style={{ justifyContent: 'center' }}>
          {board.rows.length > SHORT ? (
            <button type="button" className="icon-btn" onClick={() => setAll(!all)}>
              {all ? 'Show less' : 'Show more'}
            </button>
          ) : null}
          {mine ? (
            <button
              type="button"
              className="icon-btn"
              onClick={() =>
                void leaveBoard(category, level).then((got) => ('board' in got ? setBoard(got.board) : setError(`${got.error}.`)))
              }
            >
              Take my score off
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
