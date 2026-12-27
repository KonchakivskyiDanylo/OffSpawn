import { useCallback, useEffect, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { GuessChips } from '@/components/ClueControls';
import { CountryBadge } from '@/components/CountryBadge';
import { GameShell } from '@/components/GameShell';
import { GiveUpButton } from '@/components/GiveUpButton';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { SecretCard } from '@/components/SecretCard';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Hearts, Stat } from '@/components/ui';
import { clueGrid } from '@/daily/clue-round';
import type { Bios } from '@/data/liquipedia/bios';
import type { Facts } from '@/data/liquipedia/facts';
import type { Orgs } from '@/data/liquipedia/orgs';
import { EXPORT_DATE, type Roster } from '@/data/liquipedia/roster';
import { useBios } from '@/data/liquipedia/useBios';
import { useFacts } from '@/data/liquipedia/useFacts';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { getGame } from '@/games/registry';
import { cluesLeft, giveUp, skip } from '@/games/shared/clue-round';
import { dealFresh, LEVEL_IDS, LEVEL_LABEL, levelPlayers, type Level } from '@/games/shared/levels';
import { heartsLeft, submitGuess } from '@/games/shared/heart-round';
import { LIVES } from '@/games/shared/lives';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { avatarColors, initials } from '@/lib/text';
import { plural } from '@/lib/format';
import {
  canHint,
  createGame,
  eligible,
  FACT_IDS,
  factOf,
  lengthOf,
  MIN_ORGS,
  record as roundRecord,
  span,
  takeHint,
  type FactId,
  type GameState,
  type OrgCard,
} from './engine';
import './transfer-window.css';

const meta = getGame('transfer-window')!;

const LEVELS: LevelOption<Level>[] = [
  { id: 'easy', label: LEVEL_LABEL.easy, hint: 'The names everyone knows.' },
  { id: 'medium', label: LEVEL_LABEL.medium, hint: 'The regulars of the scene too.' },
  { id: 'hard', label: LEVEL_LABEL.hard, hint: `Anyone with ${MIN_ORGS} organisations or more.` },
];

const FACTS: Record<FactId, { button: string; label: string }> = {
  country: { button: '🌍 Their country', label: 'Country' },
  titles: { button: '🏆 FNCS titles', label: 'FNCS titles' },
  earnings: { button: '💰 Prize money', label: 'Prize money' },
};

export default function TransferWindowGame() {
  const { roster, error } = useRoster();
  const { bios } = useBios();
  const { orgs, error: orgsError } = useOrgs();
  /** For the trophies on a card; not waited for — without it the cards carry none. */
  const { facts, error: factsError } = useFacts();
  // A friend's challenge link does wait for both: the org names, the trophies
  // and which eight cards a long career keeps all come from them.
  const { challenge } = useChallenge();
  const settled = Boolean((orgs || orgsError) && (facts || factsError));
  const ready = Boolean(roster && bios && (settled || !challenge));
  return (
    <LiquipediaGate error={error} ready={ready}>
      {roster && bios && ready ? <Game roster={roster} bios={bios} orgs={orgs} facts={facts} /> : null}
    </LiquipediaGate>
  );
}

/**
 * The round a friend's challenge link names: their player, whose cards are the
 * same for everyone. The player is looked up by page
 * name rather than dealt, so this browser's own rotation does not move. Null
 * when the link names nobody with enough organisations on record.
 */
function fromChallenge(
  challenge: Challenge | null,
  roster: Roster,
  bios: Bios,
  orgs: Orgs | null,
  facts: Facts | null,
): { level: Level; game: GameState } | null {
  if (!challenge) return null;
  const secret = roster.players.find((player) => player.id === challenge.s);
  if (!secret || eligible(bios)([secret]).length === 0) return null;
  return {
    level: option(challenge, 'level', LEVEL_IDS, 'easy'),
    game: createGame(secret, bios, orgs, facts),
  };
}

function Game({ roster, bios, orgs, facts }: { roster: Roster; bios: Bios; orgs: Orgs | null; facts: Facts | null }) {
  const { pools } = usePools();
  const { challenge, clear } = useChallenge();
  // A friend's link opens straight on their player; a link to nobody we know opens the setup.
  const [opened] = useState(() => fromChallenge(challenge, roster, bios, orgs, facts));
  /** The challenge this round is, until the player deals one of their own (`clear`). */
  const friend = opened ? challenge : null;
  const [level, setLevel] = useState<Level>(opened?.level ?? 'easy');
  const [game, setGame] = useState<GameState | null>(opened?.game ?? null);
  const [error, setError] = useState<string | null>(null);

  const counted = useRef(false);
  useEffect(() => {
    // Once: StrictMode runs a mount effect twice in development.
    if (!opened || counted.current) return;
    counted.current = true;
    sendStart('transfer-window', false);
  }, [opened]);

  useRoundRecorder('transfer-window', game !== null && game.status !== 'playing', () => ({
    title: `Transfer Window — ${game!.secret.name}`,
    data: bios.generated ?? EXPORT_DATE,
    setup: { level, mode: game!.mode, ...(friend ? { challenge: true } : {}) },
    ...roundRecord(game!),
  }));

  const start = useCallback(() => {
    clear();
    const pick = dealFresh(meta.id, [level], levelPlayers(roster, level, eligible(bios)));
    if (!pick) {
      setError(`Nobody at this level has ${MIN_ORGS} organisations on record.`);
      return;
    }
    setError(null);
    sendStart('transfer-window', false);
    setGame(createGame(pick, bios, orgs, facts));
  }, [roster, bios, orgs, facts, level, clear]);

  if (!game) {
    return (
      <GameShell game={meta}>
        <div className="stack">
          <LevelSetup
            pools={pools}
            event={null}
            levels={LEVELS}
            value={level}
            onChange={setLevel}
            onStart={start}
          />
          {error ? (
            <Banner tone="danger" title="Cannot start">
              {error}
            </Banner>
          ) : null}
        </div>
      </GameShell>
    );
  }

  const finished = game.status !== 'playing';
  const newest = finished ? -1 : game.revealed - 1;
  const hintable = FACT_IDS.filter((id) => canHint(game, id));

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      toolbar={
        <>
          <button type="button" className="icon-btn" onClick={start}>
            ↺ New player
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              clear();
              setGame(null);
            }}
          >
            ⚙ Setup
          </button>
        </>
      }
    >
      <div className="stack">
        <ChallengeNote challenge={finished ? null : friend} />
        <div className="stats">
          <Stat label="Clues used" value={`${finished ? game.earned : game.revealed}/${game.clues.length}`} />
          <Stat label="Hearts" value={<Hearts left={heartsLeft(game)} total={LIVES} />} />
        </div>

        <section className="card stack">
          <div className="card__title">
            {game.mode === 'timeline' ? 'Career, oldest first' : 'Organisations, in no order'}
          </div>
          <ol className="tw-path list-reset">
            {game.clues.map((card, index) => (
              <li key={`${card.org}-${index}`} className="tw-step">
                <Card
                  card={card}
                  hidden={index >= game.revealed}
                  isNew={index === newest}
                  late={finished && index >= game.earned}
                />
                {index < game.clues.length - 1 ? (
                  <span className="tw-arrow" aria-hidden="true">
                    {game.mode === 'timeline' ? '→' : '·'}
                  </span>
                ) : null}
              </li>
            ))}
          </ol>
          {game.hints.length ? (
            <dl className="tw-facts" aria-live="polite">
              {game.hints.map((id) => (
                <div key={id} className="tw-fact">
                  <dt>{FACTS[id].label}</dt>
                  <dd>
                    {id === 'country' && game.secret.country ? (
                      <CountryBadge code={game.secret.country} name={game.secret.countryName} />
                    ) : null}{' '}
                    {factOf(game.secret, id)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          {hintable.length ? (
            <div className="board-hints">
              {hintable.map((id) => (
                <button key={id} type="button" className="btn btn--ghost" onClick={() => setGame(takeHint(game, id))}>
                  {FACTS[id].button} (−1 ♥)
                </button>
              ))}
            </div>
          ) : null}
        </section>

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={
                game.status === 'won'
                  ? `Got it in ${plural(game.earned, 'clue')}!`
                  : game.gaveUp
                    ? 'Round over'
                    : 'Out of hearts'
              }
            >
              Those moves were <strong>{game.secret.name}</strong>’s.
            </Banner>
            <SecretCard player={game.secret} />
            <ChallengeNote challenge={friend} done />
            <ShareRound
              game={meta}
              lines={shareLines(game, level)}
              challenge={{ s: game.secret.id, o: { level }, b: `${score(game)} clues` }}
            />
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              Next player
            </button>
          </div>
        ) : (
          <div className="stack-sm">
            <PlayerSearch
              players={roster.players}
              onPick={(player) => setGame(submitGuess(game, player))}
              exclude={new Set(game.guesses.map((g) => g.id))}
              autoFocus
            />
            <div className="action-pair">
              <button type="button" className="btn" onClick={() => setGame(skip(game))} disabled={cluesLeft(game) === 0}>
                {cluesLeft(game) > 0 ? `Skip to the next move (${cluesLeft(game)} left)` : 'All moves revealed'}
              </button>
              <GiveUpButton onGiveUp={() => setGame(giveUp(game))} variant="danger" />
            </div>
          </div>
        )}

        <GuessChips guesses={game.guesses} secretId={game.secret.id} />
      </div>
    </GameShell>
  );
}

/** "4/11" — the clues it took, X for a miss, as the daily clue games score. */
function score(game: GameState): string {
  return `${game.status === 'won' ? game.earned : 'X'}/${game.clues.length}`;
}

/** What Share sends: how many clues it took, never whose career it was. */
function shareLines(game: GameState, level: Level): string[] {
  const result = game.status === 'won' ? `got it in ${score(game)} clues` : `missed it: ${score(game)} clues`;
  // `clueGrid` reads only ids off the steps, which every guess here has.
  const hints = game.hints.length ? [`with ${plural(game.hints.length, 'hint')}`] : [];
  return [`${LEVEL_LABEL[level]} · ${result}`, ...hints, ...clueGrid(game as unknown as Parameters<typeof clueGrid>[0])];
}

function Card({
  card,
  hidden,
  isNew,
  late,
}: {
  card: OrgCard;
  hidden: boolean;
  isNew: boolean;
  late: boolean;
}) {
  if (hidden) {
    return (
      <div className="tw-card tw-card--hidden" aria-label="Not revealed yet">
        <span className="tw-crest tw-crest--hidden" aria-hidden="true">
          ?
        </span>
      </div>
    );
  }
  const [from, to] = avatarColors(card.org);
  const when = span(card);
  return (
    <div className={`tw-card${isNew ? ' tw-card--new' : ''}${late ? ' tw-card--late' : ''}${card.current ? ' tw-card--now' : ''}`}>
      <span className="tw-crest" style={{ background: `linear-gradient(135deg, ${from}, ${to})` }} aria-hidden="true">
        {initials(card.name)}
      </span>
      <span className="tw-card__name">{card.name}</span>
      {when ? <span className="tw-card__when">{when}</span> : null}
      <span className="tw-card__meta">
        {card.days !== null ? <span>{lengthOf(card.days)}</span> : null}
        {card.spells > 1 ? <span>{card.spells} spells</span> : null}
        {card.titles ? (
          <span className="tw-card__titles" title={plural(card.titles, 'FNCS title')}>
            🏆{card.titles > 1 ? `×${card.titles}` : ''}
          </span>
        ) : null}
      </span>
    </div>
  );
}
