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
  const title = `${streak}-day streak${today ? '' : ': play any game today to keep it'}. Best: ${best}.`;
  return (
    <span className={`streak-chip${today ? '' : ' streak-chip--due'}`} title={title} aria-label={title}>
      🔥 {streak}
    </span>
  );
}

/** The home page's line about it, under the welcome. */
export function StreakLine() {
  const { streak, best, today } = usePlayStreak();
  if (streak === 0) {
    return <p className="streak-line">🔥 Play a game on days in a row to build a streak. It is kept in this browser.</p>;
  }
  const days = `${streak}-day streak`;
  return (
    <p className="streak-line">
      🔥 <strong>{days}</strong>
      {today ? ' — you have played today.' : ' — play any game today to keep it going.'}
      {best > streak ? ` Best: ${best} days.` : ''}
    </p>
  );
}
