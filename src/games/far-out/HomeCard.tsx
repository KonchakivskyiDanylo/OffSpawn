import { Link } from 'react-router-dom';
import { useToday } from '@/daily/useDay';
import { useLocalState } from '@/lib/storage';
import { farOutLabel, FRESH, hasStarted, isOver, MAX_TOTAL, ROUNDS, stateKey, stopFor, totalOf, type Run } from './engine';
import './far-out.css';

/** Today's Far Out on the home page. No question on it: reading one there would be free thinking time. */
export function FarOutHomeCard() {
  const day = useToday();
  const [run] = useLocalState<Run>(stateKey(day), FRESH);
  const over = isOver(run);
  const total = totalOf(run);
  return (
    <section className="fo-home" aria-labelledby="fo-home-title">
      <div>
        <h2 id="fo-home-title" className="fo-kicker">
          Today’s Far Out {farOutLabel(day)}
        </h2>
        <p className="fo-home__line">
          {over ? `You reached ${stopFor(total).name} ${stopFor(total).icon}` : 'General knowledge. Skip the obvious answer.'}
        </p>
        <p className="small fo-home__sub">
          {over
            ? `${total}/${MAX_TOTAL} points`
            : hasStarted(run)
              ? `${run.rounds.length} of ${ROUNDS} done, ${total} points so far`
              : `${ROUNDS} questions, no Fortnite needed. A rare-answer game for Krillion fans.`}
        </p>
      </div>
      <Link to="/game/far-out" className="btn btn--lg fo-go">
        {over ? 'See results' : hasStarted(run) ? 'Keep going' : 'Lift off'}
      </Link>
    </section>
  );
}
