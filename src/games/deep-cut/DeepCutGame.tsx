import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { LiquipediaGate } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { ShareRound } from '@/components/ShareRound';
import { addDays, shortDate } from '@/daily/day';
import { useCountdown, useToday } from '@/daily/useDay';
import type { RosterPlayer } from '@/data/liquipedia/roster';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame, START_HERE, type GameMeta } from '@/games/registry';
import { plural } from '@/lib/format';
import { useLocalState } from '@/lib/storage';
import { fetchCounts, sendPick, useCounts } from './counts';
import {
  answersFor,
  board,
  NO_COUNTS,
  pointsFor,
  shareOf,
  standing,
  withPick,
  type Answer,
  type Counts,
  type DeepCutData,
  type Row,
} from './engine';
import { FRESH, isOut, isOver, shareLine, TRIES, type DayState } from './play';
import { deepCutLabel, deepCutNumber, questionFor, questionText, stateKey, type Question } from './questions';
import './deep-cut.css';

const meta = getGame('deep-cut')!;

/** "13%", "<1%", "100%". */
export function percent(share: number): string {
  if (share >= 0.995) return '100%';
  if (share > 0 && share < 0.01) return '<1%';
  return `${Math.round(share * 100)}%`;
}

export default function DeepCutGame() {
  const { roster, error: rosterError } = useRoster();
  const { facts, error: factsError } = useFacts();
  return (
    <LiquipediaGate error={rosterError ?? factsError} ready={Boolean(roster && facts)}>
      {roster && facts ? <Game data={{ roster, facts }} /> : null}
    </LiquipediaGate>
  );
}

function Game({ data }: { data: DeepCutData }) {
  const day = useToday();
  const question = useMemo(() => questionFor(day), [day]);
  const answers = useMemo(() => answersFor(question, data, day), [question, data, day]);
  const right = useMemo(() => new Set(answers.map((a) => a.player.id)), [answers]);
  const people = useMemo(() => new Map(data.roster.players.map((p) => [p.id, p])), [data.roster]);
  const label = deepCutLabel(day);
  const [state, setState] = useLocalState<DayState>(stateKey(day), FRESH);
  const over = isOver(state);
  const [counts, setCounts] = useCounts(day, over);
  const [scoring, setScoring] = useState(false);
  // Only a round finished on this page load is recorded: reopening a played day just shows it.
  const [endedHere, setEndedHere] = useState(false);
  const text = questionText(question);

  /** Scores `id` against `got` (the day's counts with your pick in them), or the prior alone. */
  const settle = (prev: DayState, id: string, got: Counts | null): DayState => {
    const used = got ?? withPick(NO_COUNTS, id);
    const share = shareOf(id, answers, used);
    return { ...prev, pick: id, points: pointsFor(share), share, live: Boolean(got) };
  };

  // A pick made but not scored — the tab closed while the request was out. Scored
  // from what the server has now, counting the pick once whether or not it arrived.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !state.pick || state.points !== null) return;
    resumed.current = true;
    const id = state.pick;
    void fetchCounts(day).then((got) => {
      const used = got && got.picks[id] ? got : got ? withPick(got, id) : null;
      setCounts(used);
      setState((prev) => settle(prev, id, used));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.pick, state.points, day]);

  const onPick = async (player: RosterPlayer) => {
    if (over || scoring || isOut(state) || state.tries.some((t) => t.id === player.id)) return;
    // Once a day, at the first name tried: it also keeps the site-wide play streak.
    if (state.tries.length === 0) sendStart('deep-cut', true);
    const correct = right.has(player.id);
    const tries = [...state.tries, { id: player.id, correct }];
    if (!correct) {
      const out = tries.length >= TRIES;
      setState({ ...state, tries, ...(out ? { points: 0, share: null, live: false } : {}) });
      if (out) setEndedHere(true);
      return;
    }
    // This page scores its own pick: the resume above is for one left unscored by an earlier visit.
    resumed.current = true;
    setScoring(true);
    setState({ ...state, tries, pick: player.id });
    const got = await sendPick(day, player.id);
    setCounts(got);
    setState((prev) => settle(prev, player.id, got));
    setScoring(false);
    setEndedHere(true);
  };

  useRoundRecorder('deep-cut', endedHere && over, () => {
    const pick = state.pick ? people.get(state.pick) : undefined;
    return {
      title: `Deep Cut ${label} — ${text}`,
      data: data.facts.generated,
      setup: { daily: day },
      outcome: state.pick ? 'won' : 'lost',
      r: {
        day,
        question: { id: question.id, name: text },
        tries: state.tries.map((t) => ({ name: people.get(t.id)?.name ?? t.id, correct: t.correct })),
        pick: pick ? { id: pick.id, name: pick.name } : null,
        points: state.points ?? 0,
        ...(state.share !== null ? { share: Number(state.share.toFixed(4)) } : {}),
      },
    };
  });

  const tried = useMemo(() => new Set(state.tries.map((t) => t.id)), [state.tries]);
  const left = TRIES - state.tries.length;
  const last = state.tries[state.tries.length - 1];
  const lastPlayer = last ? people.get(last.id) : undefined;

  return (
    <GameShell game={meta}>
      <div className="stack dc-play">
        <section className="card dc-question" aria-labelledby="dc-question">
          <div className="dc-question__top">
            <span className="dc-kicker">
              Deep Cut {label} · {shortDate(day)}
            </span>
            <span className="dc-kicker dc-kicker--muted">{plural(answers.length, 'right answer')}</span>
          </div>
          <h2 id="dc-question" className="dc-question__text">
            {text}
          </h2>
          {!over && !scoring ? (
            <p className="small muted dc-question__hint">
              Every right answer scores. The fewer people name the same player, the more it scores.
            </p>
          ) : null}
        </section>

        {answers.length === 0 ? (
          <p className="small muted center">Today’s question has no answers in this data. Come back tomorrow.</p>
        ) : over ? (
          <End
            day={day}
            label={label}
            state={state}
            answers={answers}
            counts={counts}
            people={people}
            data={data}
            question={question}
          />
        ) : (
          <div className="stack-sm">
            <TryDots state={state} />
            <p
              className={`small center dc-feedback${last && !last.correct ? ' dc-feedback--wrong' : ''}`}
              aria-live="polite"
            >
              {scoring
                ? 'Counting today’s picks…'
                : last && !last.correct && lastPlayer
                  ? `✗ ${standing(question, lastPlayer, data, day)}. ${plural(left, 'try', 'tries')} left.`
                  : `${plural(left, 'try', 'tries')} to name a right answer. Your first right one is your pick.`}
            </p>
            <PlayerSearch
              players={data.roster.players}
              exclude={tried}
              onPick={(player) => void onPick(player)}
              placeholder="Name a player…"
              buttonLabel="Lock in"
              disabled={scoring}
              autoFocus
            />
            {state.tries.some((t) => !t.correct) ? (
              <ul className="list-reset dc-tries" aria-label="Your tries">
                {state.tries.map((t) => {
                  const player = people.get(t.id);
                  return player ? (
                    <li key={t.id} className="dc-try dc-try--wrong">
                      <span aria-hidden="true">✗</span> {standing(question, player, data, day)}
                    </li>
                  ) : null;
                })}
              </ul>
            ) : null}
          </div>
        )}
      </div>
    </GameShell>
  );
}

/** Three slots: red for a miss, green for the right one, empty for a try still to come. */
function TryDots({ state }: { state: DayState }) {
  return (
    <div className="dc-dots" role="img" aria-label={`${state.tries.length} of ${TRIES} tries used`}>
      {Array.from({ length: TRIES }, (_, i) => {
        const t = state.tries[i];
        return (
          <span
            key={i}
            className={`dc-dot${t ? (t.correct ? ' dc-dot--right' : ' dc-dot--wrong') : ''}`}
            aria-hidden="true"
          />
        );
      })}
    </div>
  );
}

// -------------------------------------------------------------------- end --

function End({
  day,
  label,
  state,
  answers,
  counts,
  people,
  data,
  question,
}: {
  day: string;
  label: string;
  state: DayState;
  answers: readonly Answer[];
  counts: Counts | null | undefined;
  people: ReadonlyMap<string, RosterPlayer>;
  data: DeepCutData;
  question: Question;
}) {
  const countdown = useCountdown();
  const pick = state.pick ? people.get(state.pick) : undefined;
  // The live counts when there are any, your pick in them even if a cached read predates it;
  // the scoring's own fallback (just you) when there are none.
  const live = useMemo(
    () => (counts && state.pick && !counts.picks[state.pick] ? withPick(counts, state.pick) : (counts ?? null)),
    [counts, state.pick],
  );
  const rows = useMemo(
    () => board(answers, live ?? (state.pick ? withPick(NO_COUNTS, state.pick) : NO_COUNTS)),
    [answers, live, state.pick],
  );
  const total = rows.reduce((n, row) => n + row.picks, 0);
  const mine = pick ? rows.find((row) => row.player.id === pick.id) : undefined;
  const top = rows.filter((row) => row.picks > 0).slice(0, 5);
  const rarest = [...rows]
    .filter((row) => row.picks === 0)
    .sort((a, b) => b.points - a.points)
    .slice(0, 5);

  return (
    <div className="stack">
      <section className="card dc-result" aria-live="polite">
        {pick ? (
          <>
            <div className="dc-result__points">
              <span className="dc-result__number">{state.points}</span>
              <span className="dc-result__unit">points</span>
            </div>
            <p className="dc-result__pick">
              <CountryBadge code={pick.country} name={pick.countryName} /> <strong>{pick.name}</strong>
            </p>
            <p className="small muted dc-result__why">✓ {standing(question, pick, data, day)}</p>
            <p className="small dc-result__share">
              {counts === undefined
                ? 'Counting today’s picks…'
                : live && mine
                  ? total <= 1
                    ? 'You are the first to play today.'
                    : mine.picks <= 1
                      ? total === 2
                        ? `The one other player today picked someone else.`
                        : `None of the other ${total - 1} players today picked ${pick.name}.`
                      : `${percent(mine.picks / total)} of players today picked ${pick.name} (${mine.picks} of ${total}).`
                  : 'Live counts unavailable: scored on how well known each right answer is.'}
            </p>
          </>
        ) : (
          <>
            <div className="dc-result__points">
              <span className="dc-result__number">0</span>
              <span className="dc-result__unit">points</span>
            </div>
            <p className="small muted">No right answer in three tries. Here is who would have counted.</p>
          </>
        )}
        <TryDots state={state} />
        <ul className="list-reset dc-tries">
          {state.tries.map((t) => {
            const player = people.get(t.id);
            return player ? (
              <li key={t.id} className={`dc-try${t.correct ? ' dc-try--right' : ' dc-try--wrong'}`}>
                <span aria-hidden="true">{t.correct ? '✓' : '✗'}</span> {standing(question, player, data, day)}
              </li>
            ) : null;
          })}
        </ul>
        <ShareRound game={meta} lines={[shareLine(label, state)]} challenge={null} label="Share your result" />
        <p className="small muted center dc-next">
          Next Deep Cut in <strong className="dc-next__clock">{countdown}</strong>
        </p>
      </section>

      {live && top.length > 0 ? (
        <section className="card stack-sm">
          <div className="card__title" style={{ marginBottom: 0 }}>
            Most picked today · {plural(total, 'player')}
          </div>
          <ol className="list-reset dc-rows">
            {top.map((row) => (
              <PickRow key={row.player.id} row={row} total={total} mine={row.player.id === state.pick} />
            ))}
          </ol>
        </section>
      ) : null}

      {rarest.length > 0 ? (
        <section className="card stack-sm">
          <div className="card__title" style={{ marginBottom: 0 }}>
            Deep cuts nobody picked{live ? '' : ' yet'}
          </div>
          <ol className="list-reset dc-rows">
            {rarest.map((row) => (
              <PickRow key={row.player.id} row={row} total={total} mine={false} />
            ))}
          </ol>
        </section>
      ) : null}

      <details className="card dc-all">
        <summary>
          Show all {plural(answers.length, 'right answer')}
        </summary>
        <ol className="list-reset dc-rows">
          {rows.map((row) => (
            <PickRow key={row.player.id} row={row} total={total} mine={row.player.id === state.pick} />
          ))}
        </ol>
      </details>

      <Yesterday today={day} data={data} />

      <MoreGames />
    </div>
  );
}

/** One right answer: the player, how many picked them today, and what they score now. */
function PickRow({ row, total, mine }: { row: Row; total: number; mine: boolean }) {
  return (
    <li className={`dc-row${mine ? ' dc-row--mine' : ''}`}>
      <span className="dc-row__name">
        <CountryBadge code={row.player.country} name={row.player.countryName} /> {row.player.name}
        {mine ? <span className="dc-row__you"> · you</span> : null}
      </span>
      <span className="dc-row__picks tiny muted">
        {row.picks > 0 && total > 0 ? `${percent(row.picks / total)} · ${plural(row.picks, 'pick')}` : 'no picks'}
      </span>
      <span className="dc-row__points">{row.points}</span>
    </li>
  );
}

/** Yesterday's question and what people named, folded away. Only once there has been a numbered yesterday. */
function Yesterday({ today, data }: { today: string; data: DeepCutData }) {
  const day = addDays(today, -1);
  const [open, setOpen] = useState(false);
  const question = useMemo(() => questionFor(day), [day]);
  const answers = useMemo(() => (open ? answersFor(question, data, day) : []), [open, question, data, day]);
  const [counts] = useCounts(day, open);
  if (deepCutNumber(day) < 1) return null;
  const rows = counts ? board(answers, counts).filter((row) => row.picks > 0) : [];
  const total = rows.reduce((n, row) => n + row.picks, 0);
  return (
    <details className="card dc-all" onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
      <summary>Yesterday’s Deep Cut {deepCutLabel(day)}</summary>
      <div className="stack-sm" style={{ marginTop: 10 }}>
        <p className="bold" style={{ margin: 0 }}>
          {questionText(question)}
        </p>
        {counts === undefined ? (
          <p className="small muted">Loading…</p>
        ) : counts === null ? (
          <p className="small muted">Live counts unavailable.</p>
        ) : rows.length === 0 ? (
          <p className="small muted">Nobody played it.</p>
        ) : (
          <>
            <p className="small muted" style={{ margin: 0 }}>
              {plural(total, 'player')} · {plural(answers.length, 'right answer')} · {plural(rows.length, 'different pick')}
            </p>
            <ol className="list-reset dc-rows">
              {rows.slice(0, 5).map((row) => (
                <PickRow key={row.player.id} row={row} total={total} mine={false} />
              ))}
            </ol>
          </>
        )}
      </div>
    </details>
  );
}

/** Somewhere to go after the day's one question. */
function MoreGames() {
  const games = START_HERE.slice(0, 3)
    .map((id) => getGame(id))
    .filter((game): game is GameMeta => Boolean(game) && !game!.hidden);
  return (
    <section className="stack-sm">
      <div className="card__title" style={{ marginBottom: 0 }}>
        While you wait
      </div>
      <div className="game-grid">
        {games.map((game) => (
          <Link key={game.id} to={`/game/${game.slug}`} className="game-card">
            <span className="game-card__icon" aria-hidden="true">
              {game.icon}
            </span>
            <span className="game-card__body">
              <span className="game-card__title">{game.title}</span>
              <span className="game-card__tagline">{game.tagline}</span>
            </span>
            <span className="game-card__go" aria-hidden="true">
              →
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
