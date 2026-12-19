import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sendStart, useRoundRecorder } from '@/analytics/client';
import { ClueActions, GuessChips } from '@/components/ClueControls';
import { GameShell } from '@/components/GameShell';
import { LiquipediaGate, RosterNote } from '@/components/LiquipediaGate';
import { PlayerSearch } from '@/components/PlayerSearch';
import { LevelSetup, type LevelOption } from '@/components/PoolSetup';
import { SecretCard } from '@/components/SecretCard';
import { ChallengeNote, ShareRound } from '@/components/ShareRound';
import { Banner, Stat } from '@/components/ui';
import { clueGrid } from '@/daily/clue-round';
import type { Bios } from '@/data/liquipedia/bios';
import { EXPORT_DATE, type Roster, type RosterPlayer } from '@/data/liquipedia/roster';
import { useBios } from '@/data/liquipedia/useBios';
import { useMajors } from '@/data/liquipedia/useMajors';
import { useOrgs } from '@/data/liquipedia/useOrgs';
import { usePools } from '@/data/liquipedia/usePools';
import { useRoster } from '@/data/liquipedia/useRoster';
import { useTeammates } from '@/data/liquipedia/useTeammates';
import { getGame } from '@/games/registry';
import { giveUp, guess, skip } from '@/games/shared/clue-round';
import { dealFresh, LEVEL_IDS, LEVEL_LABEL, levelPlayers, type Level } from '@/games/shared/levels';
import { option, useChallenge, type Challenge } from '@/lib/challenge';
import { plural } from '@/lib/format';
import { createGame, eligible, record as roundRecord, type GameState, type Sources } from './engine';
import './irl.css';
import { useSocials } from '@/data/useSocials';

const meta = getGame('irl')!;

const LEVELS: LevelOption<Level>[] = [
  { id: 'easy', label: LEVEL_LABEL.easy, hint: 'The names everyone knows.' },
  { id: 'medium', label: LEVEL_LABEL.medium, hint: 'The regulars of the scene too.' },
  { id: 'hard', label: LEVEL_LABEL.hard, hint: 'Anyone with a published real name.' },
];

export default function IrlGame() {
  const { roster, error } = useRoster();
  const { bios } = useBios();
  /*
   * Four sources that each add a line to the dossier, loaded behind the setup
   * screen and not waited for: a missing one costs its line, not the game.
   * A friend's challenge link does wait for them, because a line one of them
   * adds was part of the file the friend played.
   */
  const { orgs, error: orgsError } = useOrgs();
  const { teammates, error: matesError } = useTeammates();
  const { majors, error: majorsError } = useMajors();
  const socials = useSocials();
  const sources = useMemo<Sources>(() => ({ orgs, teammates, majors, socials }), [orgs, teammates, majors, socials]);
  const { challenge } = useChallenge();
  const settled = Boolean((orgs || orgsError) && (teammates || matesError) && (majors || majorsError) && socials);
  const ready = Boolean(roster && bios && (settled || !challenge));
  return (
    <LiquipediaGate error={error} ready={ready}>
      {roster && bios && ready ? <Game roster={roster} bios={bios} sources={sources} /> : null}
    </LiquipediaGate>
  );
}

/**
 * The round a friend's challenge link names, at their level. The secret is
 * looked up by page name rather than dealt, so this browser's own rotation
 * does not move. Null when the link names nobody with a real name on record.
 */
function fromChallenge(
  challenge: Challenge | null,
  bios: Bios,
  sources: Sources,
  byId: ReadonlyMap<string, RosterPlayer>,
): { level: Level; game: GameState } | null {
  const secret = challenge ? byId.get(challenge.s) : undefined;
  if (!secret || eligible(bios)([secret]).length === 0) return null;
  return { level: option(challenge, 'level', LEVEL_IDS, 'easy'), game: createGame(secret, bios, sources, byId) };
}

function Game({ roster, bios, sources }: { roster: Roster; bios: Bios; sources: Sources }) {
  const { pools } = usePools();
  const byId = useMemo(() => new Map(roster.players.map((player) => [player.id, player])), [roster]);
  const { challenge, clear } = useChallenge();
  // A friend's link opens straight on their file; a link to nobody we know opens the setup.
  const [opened] = useState(() => fromChallenge(challenge, bios, sources, byId));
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
    sendStart('irl', false);
  }, [opened]);

  useRoundRecorder('irl', game !== null && game.status !== 'playing', () => ({
    title: `IRL — ${game!.secret.name}`,
    data: bios.generated ?? EXPORT_DATE,
    setup: { level, ...(friend ? { challenge: true } : {}) },
    ...roundRecord(game!),
  }));

  const start = useCallback(() => {
    clear();
    const pick = dealFresh(meta.id, [level], levelPlayers(roster, level, eligible(bios)));
    if (!pick) {
      setError('Nobody at this level publishes a real name.');
      return;
    }
    setError(null);
    sendStart('irl', false);
    setGame(createGame(pick, bios, sources, byId));
  }, [roster, bios, level, sources, byId, clear]);

  if (!game) {
    return (
      <GameShell game={meta}>
        <div className="stack">
          <LevelSetup pools={pools} event={null} levels={LEVELS} value={level} onChange={setLevel} onStart={start} />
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
  const [name, ...lines] = game.clues;

  return (
    <GameShell
      game={meta}
      dataNote={<RosterNote />}
      toolbar={
        <>
          <button type="button" className="icon-btn" onClick={start}>
            ↺ New file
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
      <div className="stack irl-play">
        <ChallengeNote challenge={finished ? null : friend} />
        <div className="stats">
          <Stat label="Lines" value={`${finished ? game.earned : game.revealed}/${game.clues.length}`} />
          <Stat label="Guesses" value={game.guesses.length} />
        </div>

        <article className={`irl-file${finished ? ` irl-file--${game.status}` : ''}`} aria-label="Player file">
          <header className="irl-file__head">
            <span className="irl-file__org">OffSpawn · player file</span>
            <span className="irl-file__ref">{finished ? 'Declassified' : 'Classified'}</span>
          </header>
          <div className="irl-file__id">
            <div className="irl-file__photo" aria-hidden="true">
              {finished ? game.secret.name.slice(0, 2).toUpperCase() : '?'}
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="irl-file__label">{name.label}</div>
              <div className="irl-file__name">{name.value}</div>
              <div className="irl-file__handle">
                {finished ? (
                  <>
                    aka <strong>{game.secret.name}</strong>
                  </>
                ) : (
                  'aka ???'
                )}
              </div>
            </div>
            {finished ? (
              <span className="irl-stamp" aria-hidden="true">
                {game.status === 'won' ? 'Identified' : 'Unsolved'}
              </span>
            ) : null}
          </div>
          <dl className="irl-file__lines">
            {lines.map((line, i) => {
              const index = i + 1;
              const open = index < game.revealed;
              const late = finished && index >= game.earned;
              const isNew = !finished && index === game.revealed - 1;
              return (
                <div
                  key={line.id}
                  className={`irl-line${open ? '' : ' irl-line--closed'}${isNew ? ' irl-line--new' : ''}${late ? ' irl-line--late' : ''}`}
                >
                  <dt>{line.label}</dt>
                  <dd aria-label={open ? undefined : 'Not revealed yet'}>
                    {open ? (
                      <span className={line.id === 'handle' ? 'irl-line__shape' : undefined}>{line.value}</span>
                    ) : (
                      <span className="irl-redacted" style={{ width: `${40 + ((index * 37) % 45)}%` }} />
                    )}
                  </dd>
                </div>
              );
            })}
          </dl>
        </article>

        {finished ? (
          <div className="stack">
            <Banner
              tone={game.status === 'won' ? 'success' : 'danger'}
              title={
                game.status === 'won'
                  ? `Identified in ${plural(game.earned, 'line')}!`
                  : game.gaveUp
                    ? 'Round over'
                    : 'Out of lines'
              }
            >
              {name.value} is <strong>{game.secret.name}</strong>.
            </Banner>
            <SecretCard player={game.secret} />
            <ChallengeNote challenge={friend} done />
            <ShareRound
              game={meta}
              lines={shareLines(game, level)}
              challenge={{ s: game.secret.id, o: { level }, b: `${score(game)} lines` }}
            />
            <button type="button" className="btn btn--primary btn--lg btn--block" onClick={start}>
              Next file
            </button>
          </div>
        ) : (
          <div className="stack-sm">
            <PlayerSearch
              players={roster.players}
              onPick={(player) => setGame(guess(game, player))}
              exclude={new Set(game.guesses.map((g) => g.id))}
              autoFocus
            />
            <ClueActions round={game} noun="line" onReveal={() => setGame(skip(game))} onGiveUp={() => setGame(giveUp(game))} />
          </div>
        )}

        <GuessChips guesses={game.guesses} secretId={game.secret.id} />
      </div>
    </GameShell>
  );
}

/** "4/11" — the lines it took, X for a miss, as the daily clue games score. */
function score(game: GameState): string {
  return `${game.status === 'won' ? game.earned : 'X'}/${game.clues.length}`;
}

/** What Share sends: how many lines it took, never the name or the handle. */
function shareLines(game: GameState, level: Level): string[] {
  const result = game.status === 'won' ? `identified in ${score(game)} lines` : `missed it: ${score(game)} lines`;
  // `clueGrid` reads only ids off the steps, which every guess here has.
  return [`${LEVEL_LABEL[level]} · ${result}`, ...clueGrid(game as unknown as Parameters<typeof clueGrid>[0])];
}
