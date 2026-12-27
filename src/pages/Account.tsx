import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AccountForm } from '@/account/AccountForm';
import { deleteAccount, logOut, useAccount } from '@/account/client';
import { getGame } from '@/games/registry';
import { ACCOUNT_META, usePageMeta } from '@/lib/seo';

/** Creating an account, logging in and out, and deleting it. What an account is: `server/accounts.ts`. */
export function Account() {
  usePageMeta(ACCOUNT_META);
  const name = useAccount();
  return (
    <div className="page page--narrow stack-lg">
      <div className="stack-sm">
        <Link to="/" className="small muted" style={{ width: 'fit-content' }}>
          ← All games
        </Link>
        <h1>Your account</h1>
        <p className="muted small" style={{ margin: 0 }}>
          Every game works without one. An account puts your name on the{' '}
          <Link to={`/game/${getGame('deep-cut')?.slug}`} className="link">
            Deep Cut
          </Link>{' '}
          and{' '}
          <Link to={`/game/${getGame('higher-lower')?.slug}`} className="link">
            Higher or Lower
          </Link>{' '}
          leaderboards. Streaks and best scores stay in this browser either way.
        </p>
      </div>
      {name === undefined ? (
        <p className="muted">Loading…</p>
      ) : name === null ? (
        <section className="card">
          <AccountForm />
        </section>
      ) : (
        <LoggedIn key={name} name={name} />
      )}
    </div>
  );
}

function LoggedIn({ name }: { name: string }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const failed = await action();
    // On success the page is already back to the form.
    if (failed) {
      setError(failed);
      setBusy(false);
    }
  };

  return (
    <>
      <section className="card stack-sm">
        <p style={{ margin: 0 }}>
          Logged in as <strong>{name}</strong>
        </p>
        <button type="button" className="btn" disabled={busy} onClick={() => void run(logOut)}>
          Log out
        </button>
        {error ? (
          <p className="small" role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
            {error}
          </p>
        ) : null}
      </section>
      <details className="card">
        <summary>Delete your account</summary>
        <form
          className="stack-sm"
          style={{ marginTop: 12 }}
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => deleteAccount(password));
          }}
        >
          <p className="small" style={{ margin: 0 }}>
            This deletes the account and takes your name off every leaderboard. It cannot be undone.
          </p>
          <input type="hidden" name="username" autoComplete="username" value={name} readOnly />
          <label htmlFor="delete-password">
            <span className="field-label">Password</span>
          </label>
          <input
            id="delete-password"
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            required
            onChange={(event) => setPassword(event.target.value)}
          />
          <button type="submit" className="btn btn--danger" disabled={busy || !password}>
            Delete account
          </button>
        </form>
      </details>
    </>
  );
}
