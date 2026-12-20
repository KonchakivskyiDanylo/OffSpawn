import { Link } from 'react-router-dom';
import { shortDate } from '@/daily/day';
import { useCountdown, useToday } from '@/daily/useDay';
import { plural } from '@/lib/format';
import { useLocalState } from '@/lib/storage';
import { useCounts } from './counts';
import { FRESH, isOver, tryRow, type DayState } from './play';
import { deepCutLabel, questionFor, questionText, stateKey } from './questions';
import './deep-cut.css';

/**
 * Today's Deep Cut, at the top of the home page (the user, 20 Dec 2026: "do it
 * in the beginning of the website").
 *
 * The question comes from the schedule alone, so the card is whole on the
 * first paint: no player data, no request. Once you have played, it shows your
 * points, and the day's player count from the server — in a line that is
 * always there, so nothing below moves when the count arrives.
 */
export function DeepCutHomeCard() {
  const day = useToday();
  const question = questionFor(day);
  const [state] = useLocalState<DayState>(stateKey(day), FRESH);
  const played = isOver(state);
  const started = state.tries.length > 0;
  const [counts] = useCounts(day, played);
  const countdown = useCountdown();

  return (
    <section className="dc-home" aria-labelledby="dc-home-title">
      <div className="dc-home__top">
        <span className="dc-home__badge" aria-hidden="true">
          💎
        </span>
        <div className="dc-home__titles">
          <h2 id="dc-home-title" className="dc-home__title">
            Today’s Deep Cut {deepCutLabel(day)}
          </h2>
          <span className="dc-home__sub">
            {shortDate(day)} · new question in <span className="dc-home__clock">{countdown}</span>
          </span>
        </div>
      </div>

      <p className="dc-home__question">{questionText(question)}</p>

      <div className="dc-home__foot">
        <p className="dc-home__line">
          {played ? (
            <>
              <strong className="dc-home__points">
                {state.pick ? plural(state.points ?? 0, 'point') : 'No right answer'}
              </strong>{' '}
              <span aria-hidden="true">{tryRow(state)}</span>
              <span className="dc-home__count">
                {/* Reserved, so the count arriving does not move the card. */}
                {counts ? ` · ${plural(counts.total, 'player')} today` : '\u00a0'}
              </span>
            </>
          ) : (
            'Every right answer scores. Name the one nobody else will.'
          )}
        </p>
        <Link to="/game/deep-cut" className={`btn ${played ? '' : 'btn--primary '}btn--lg dc-home__play`}>
          {played ? 'See results' : started ? 'Keep going' : 'Play'}
        </Link>
      </div>
    </section>
  );
}
