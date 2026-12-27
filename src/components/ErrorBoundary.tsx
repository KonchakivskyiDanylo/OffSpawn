import { Component, type ReactNode } from 'react';
import { reportError } from '@/analytics/client';
import { isReloading, reloadIfStale } from '@/lib/stale-build';

/**
 * What shows when a page breaks while drawing. Without this React takes the
 * whole site off the screen and leaves it blank.
 *
 * The usual cause on a healthy build is a deploy: a tab opened before it asks
 * for a game's old file, which is gone. The page reloads itself for that, once
 * (`lib/stale-build.ts`); for the rest, reloading is the first button. Results are in local storage and are not touched.
 *
 * `resetOn` clears it: moving to another page must not keep the error up.
 */
export class ErrorBoundary extends Component<{ children: ReactNode; resetOn?: string }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    if (reloadIfStale(error)) return;
    // React catches it here, so the window's own error listener never hears of it.
    reportError(error);
  }

  componentDidUpdate(before: { resetOn?: string }) {
    if (this.state.failed && before.resetOn !== this.props.resetOn) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (isReloading()) return <p className="page center muted">Loading the new version…</p>;
    return (
      <div className="page center stack" role="alert">
        <h1>This page broke</h1>
        <p className="muted">
          Sorry. Reloading usually fixes it, and your results and streaks are safe in this browser.
        </p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button type="button" className="btn btn--primary" onClick={() => window.location.reload()}>
            Reload
          </button>
          {/* A plain link: a full load, in case the router is what broke. */}
          <a href="/" className="btn">
            All games
          </a>
        </div>
      </div>
    );
  }
}
