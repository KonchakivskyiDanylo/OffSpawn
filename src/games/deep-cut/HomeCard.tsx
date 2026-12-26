import { Link } from 'react-router-dom';
import { shortDate } from '@/daily/day';
import { useCountdown, useToday } from '@/daily/useDay';
import { gameStyle } from '@/games/theme';
import { useLocalState } from '@/lib/storage';
import { Ocean } from './Ocean';
import { depth, FRESH, hasStarted, isOver, MAX_TOTAL, roundRow, SECONDS, totalOf, type DayState } from './play';
import { deepCutLabel, ROUNDS, stateKey } from './questions';
import './deep-cut.css';

/**
 * Today's Deep Cut, at the top of the home page (the user, 20 Dec 2026: "do it
 * in the beginning of the website").
 *
 * It does not show a question: the clock starts when one appears, and reading
 * it here first would be free time. No player data and no request either.
 */
export function DeepCutHomeCard() {
  const day = useToday();
  const [state] = useLocalState<DayState>(stateKey(day), FRESH);
  const over = isOver(state);
  const started = hasStarted(state);
  const countdown = useCountdown();
  const total = totalOf(state);

  return (
    <section className="dc-home" data-theme="dark" style={gameStyle('deep-cut')} aria-labelledby="dc-home-title">
      <Ocean points={total} small />
      <div className="dc-home__top">
        <div className="dc-home__titles">
          <h2 id="dc-home-title" className="dc-home__title">
            Today’s Deep Cut {deepCutLabel(day)}
          </h2>
          <span className="dc-home__sub">
            {shortDate(day)} · new dive in <span className="dc-home__clock">{countdown}</span>
          </span>
        </div>
      </div>

      <p className="dc-home__question">
        {over ? `You dived ${depth(total)}` : `${ROUNDS} questions. Name the pro nobody else will.`}
      </p>

      <div className="dc-home__foot">
        <p className="dc-home__line">
          {over ? (
            <>
              <strong className="dc-home__points">
                {total}/{MAX_TOTAL}
              </strong>{' '}
              <span aria-hidden="true">{roundRow(state)}</span>
            </>
          ) : started ? (
            `${state.rounds.length} of ${ROUNDS} done · ${depth(total)} so far`
          ) : (
            `${SECONDS} seconds each. The rarer your answer, the deeper you go.`
          )}
        </p>
        <Link to="/game/deep-cut" className={`btn ${over ? '' : 'btn--primary '}btn--lg dc-home__play`}>
          {over ? 'See results' : started ? 'Keep going' : 'Dive in'}
        </Link>
      </div>
    </section>
  );
}
