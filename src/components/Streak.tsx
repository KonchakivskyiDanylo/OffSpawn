import { Link } from 'react-router-dom';
import { usePlayStreak } from '@/lib/streak';
import './streak.css';

/**
 * The site-wide streak in the header: 🔥 and the days in a row (`lib/streak`).
 * Only once there is one, so a first visit is not greeted by a zero. Dimmed
 * while today is still to play.
 */
export function StreakChip() {
  const { streak, best, today } = usePlayStreak();
  if (streak === 0) return null;
  const title = `${streak}-day streak${today ? '' : ': play any game today to keep it'}. Best: ${best}. Your stats`;
  return (
    <Link to="/stats" className={`streak-chip${today ? '' : ' streak-chip--due'}`} title={title} aria-label={title}>
      🔥 {streak}
    </Link>
  );
}

/** The home page's line about it, under the welcome. */
export function StreakLine() {
  const { streak, best, today } = usePlayStreak();
  if (streak === 0) {
    return (
      <p className="streak-line">
        🔥 Play a game on days in a row to build a streak. It is kept in this browser.{' '}
        <Link to="/stats" className="link">
          Your stats
        </Link>
      </p>
    );
  }
  const days = `${streak}-day streak`;
  return (
    <p className="streak-line">
      🔥 <strong>{days}</strong>
      {today ? ' — you have played today.' : ' — play any game today to keep it going.'}
      {best > streak ? ` Best: ${best} days.` : ''}{' '}
      <Link to="/stats" className="link">
        Your stats →
      </Link>
    </p>
  );
}
