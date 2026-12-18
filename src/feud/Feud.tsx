import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { applyTheme, THEMES, type ThemeId } from '../lib/themes';
import { store } from '../lib/util';
import { CHRISTMAS } from './christmas';
import GameTabs from '../GameTabs';
import AnswerBox from './AnswerBox';
import {
  boardSize,
  current,
  FEUD_GAME_KEY,
  apply,
  FEUD_SETUP_KEY,
  hit,
  newFeud,
  next,
  parseFeud,
  points,
  replayFeud,
  remoteRoom,
  totalRounds,
  type Feud as Game,
  type Move,
} from './rules';

type Setup = { teams: number; members: number; names: string[]; src: string; theme: ThemeId };

const defaults: Setup = { teams: 2, members: 4, names: [], src: CHRISTMAS, theme: 'festive' };

export default function Feud() {
  const [game, setGame] = useState<Game | null>(() => {
    const g = store.get<Game>(FEUD_GAME_KEY);
    return g && !g.code ? { ...g, code: String(Math.floor(1000 + Math.random() * 9000)) } : g;
  });
  useEffect(() => (game ? store.set(FEUD_GAME_KEY, game) : store.del(FEUD_GAME_KEY)), [game]);

  return game ? (
    <Board
      game={game}
      setGame={setGame}
      onExit={() => confirm('End this game and go back to setup?') && setGame(null)}
    />
  ) : (
    <SetupScreen onStart={setGame} />
  );
}

function SetupScreen({ onStart }: { onStart: (g: Game) => void }) {
  const [s, setS] = useState<Setup>(() => ({ ...defaults, ...store.get<Setup>(FEUD_SETUP_KEY) }));
  const set = (patch: Partial<Setup>) => setS((x) => ({ ...x, ...patch }));
  const { qs, err } = useMemo(() => parseFeud(s.src), [s.src]);
  const names = Array.from({ length: s.teams }, (_, i) => s.names[i] ?? '');
  const rounds = Math.floor(qs.length / s.teams);
  const size = boardSize(s.members);
  const short = qs.filter((q) => q.answers.length < size).length;

  useEffect(() => store.set(FEUD_SETUP_KEY, s), [s]);
  useEffect(() => applyTheme(s.theme), [s.theme]);

  return (
    <main className="page setup">
      <h1 className="brand">Trivia Party</h1>
      <GameTabs active="feud" />

      <div className="card">
        <h2>Teams</h2>
        <div className="row">
          <label className="field">
            <span className="muted small">Number of teams</span>
            <select value={s.teams} onChange={(e) => set({ teams: Number(e.target.value) })}>
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} teams
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="muted small">People per team</span>
            <select value={s.members} onChange={(e) => set({ members: Number(e.target.value) })}>
              {[2, 3, 4, 5, 6].map((n) => (
                <option key={n} value={n}>
                  {n} people · top {boardSize(n)} answers
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="team-names">
          {names.map((n, i) => (
            <input
              key={i}
              value={n}
              maxLength={24}
              placeholder={`Team ${i + 1}`}
              onChange={(e) => {
                const next = [...names];
                next[i] = e.target.value;
                set({ names: next });
              }}
            />
          ))}
        </div>
      </div>

      <div className="card">
        <h2>Theme</h2>
        <div className="themes">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={`swatch ${t.id === s.theme ? 'on' : ''}`}
              data-swatch={t.id}
              onClick={() => set({ theme: t.id })}
            >
              {t.name}
            </button>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="row">
          <h2>Questions</h2>
          <button
            className="ghost sm"
            onClick={() => confirm('Replace with the 20 Christmas questions?') && set({ src: CHRISTMAS })}
          >
            Christmas set
          </button>
        </div>
        <p className="muted small">
          Question on the first line, then its answers one per line, most popular first. Blank line between
          questions. Each round every team gets its own question, so {s.teams} teams use {s.teams} questions a round.
        </p>
        <textarea value={s.src} onChange={(e) => set({ src: e.target.value })} spellCheck={false} rows={14} />
        <div className="row">
          <span className={err || !rounds ? 'error' : 'ok'}>
            {err ??
              (rounds
                ? `${qs.length} questions · ${rounds} round${rounds > 1 ? 's' : ''} with ${s.teams} teams`
                : `Need at least ${s.teams} questions for ${s.teams} teams.`)}
          </span>
          <button
            disabled={!!err || !rounds}
            onClick={() =>
              onStart(
                newFeud(
                  names.map((n, i) => n.trim() || `Team ${i + 1}`),
                  s.members,
                  qs.slice(0, rounds * s.teams),
                ),
              )
            }
          >
            Start game
          </button>
        </div>
        {short > 0 && (
          <p className="muted small">
            {short} question{short > 1 ? 's have' : ' has'} fewer than {size} answers; their board will be shorter.
          </p>
        )}
      </div>
    </main>
  );
}

function Board({
  game,
  setGame,
  onExit,
}: {
  game: Game;
  setGame: (g: Game | null) => void;
  onExit: () => void;
}) {
  const history = useRef<Game[]>([]);
  const ref = useRef(game);
  ref.current = game;
  const [flash, setFlash] = useState(0);
  const [qr, setQr] = useState('');
  const chan = useRef<RealtimeChannel | null>(null);

  const move = (m: Move) => {
    const before = ref.current;
    if (m.type === 'undo') {
      const prev = history.current.pop();
      if (prev) {
        ref.current = prev;
        setGame(prev);
      }
      return;
    }
    const after = apply(before, m);
    if (after === before) return;
    history.current.push(before);
    ref.current = after;
    setGame(after);
    if (m.type === 'miss') setFlash(Date.now());
  };
  const act = (f: (g: Game) => Game) => {
    const before = ref.current;
    const after = f(before);
    if (after === before) return;
    history.current.push(before);
    ref.current = after;
    setGame(after);
  };
  const undo = () => move({ type: 'undo' });
  const wrong = () => move({ type: 'miss' });

  useEffect(() => applyTheme(store.get<Setup>(FEUD_SETUP_KEY)?.theme ?? 'festive'), []);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(0), 900);
    return () => clearTimeout(t);
  }, [flash]);

  // Phone remote: it sends moves, we send back the game (with the answers) after every change.
  const remoteUrl = `${location.origin}/feud/remote?code=${game.code}`;
  const sendState = () =>
    void chan.current?.send({
      type: 'broadcast',
      event: 'state',
      payload: { game: ref.current, canUndo: history.current.length > 0 },
    });
  useEffect(() => {
    if (!supabase) return;
    const ch = supabase.channel(remoteRoom(game.code), { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'move' }, ({ payload }) => move(payload as Move))
      .on('broadcast', { event: 'hello' }, () => sendState())
      .subscribe();
    chan.current = ch;
    const t = setInterval(sendState, 3000);
    return () => {
      clearInterval(t);
      void supabase!.removeChannel(ch);
    };
  }, [game.code]);
  useEffect(sendState, [game]);
  useEffect(() => {
    if (qr === 'show') QRCode.toDataURL(remoteUrl, { margin: 1, width: 360 }).then(setQr, () => setQr(''));
  }, [qr, remoteUrl]);

  // Keys: 1–9 and 0 reveal answers, X = wrong, Enter = pass / next, Backspace = undo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (/^[0-9]$/.test(e.key)) act((g) => hit(g, e.key === '0' ? 9 : Number(e.key) - 1));
      else if (e.key === 'x' || e.key === 'X') wrong();
      else if (e.key === 'Enter') act(next);
      else if (e.key === 'Backspace') undo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (game.phase === 'end') {
    const list = [...game.teams].sort((a, b) => b.score - a.score);
    const top = list[0].score;
    return (
      <main className="page feud">
        <section className="stage">
          <h1 className="qtext">Final scores</h1>
          <ol className="feud-final">
            {list.map((t) => (
              <li key={t.name} className={t.score === top ? 'win' : ''}>
                <span>{t.score === top ? '🏆 ' : ''}{t.name}</span>
                <b>{t.score}</b>
              </li>
            ))}
          </ol>
          <div className="actions">
            <button className="ghost" onClick={undo}>
              Undo
            </button>
            <button className="ghost" onClick={() => setGame(replayFeud(game))}>
              Play again
            </button>
            <button onClick={() => setGame(null)}>New game</button>
          </div>
        </section>
      </main>
    );
  }

  const { passed, team, owner, q, board, nextTeam } = current(game);
  const half = Math.ceil(board.length / 2);
  const cols = [board.slice(0, half), board.slice(half)];
  const lastRound = game.round + 1 >= totalRounds(game);
  const lastQuestion = lastRound && game.turn >= game.teams.length * 2 - 2;

  return (
    <main className="page feud">
      <header className="top">
        <span className="brand sm">Top Answers</span>
        <span className="muted">
          Round {game.round + 1} of {totalRounds(game)}
        </span>
        <span className="gap">
          {supabase && (
            <button className="ghost sm" onClick={() => setQr('show')}>
              Phone remote
            </button>
          )}
          <button className="ghost sm" disabled={!history.current.length} onClick={undo} title="Backspace">
            Undo
          </button>
          <button className="ghost sm" onClick={onExit}>
            End game
          </button>
        </span>
      </header>

      <div className="feud-teams">
        {game.teams.map((t, i) => (
          <div key={i} className={`feud-team ${i === team && game.phase === 'play' ? 'on' : ''}`}>
            <span>{t.name}</span>
            <b>{t.score}</b>
          </div>
        ))}
      </div>

      <section className="stage">
        <div className="feud-status">
          <span>
            <b>{game.teams[team].name}</b>
            {passed ? (
              <>
                {' '}
                · passed from {game.teams[owner].name} · <span className="hl">half points</span>
              </>
            ) : (
              <> · full points</>
            )}
          </span>
          <span className="feud-guess">
            {game.phase === 'play' ? `Player ${game.guesses + 1} of ${game.members}` : 'Turn over'}
            <span className="strikes">
              {Array.from({ length: game.misses }, (_, i) => (
                <i key={i}>✗</i>
              ))}
            </span>
          </span>
        </div>

        <h1 className="qtext">{q.text}</h1>

        <AnswerBox
          board={board}
          found={game.found}
          disabled={game.phase !== 'play'}
          onHit={(rank) => move({ type: 'hit', rank })}
          onMiss={wrong}
          autoFocus
        />

        <div className="feud-board">
          {cols.map((col, c) => (
            <div key={c} className="feud-col">
              {col.map((a, j) => {
                const rank = c * half + j;
                const by = game.found[rank];
                const open = by !== null || game.showAll;
                return (
                  <button
                    key={rank}
                    className={`tile ${open ? 'open' : ''} ${by === null && game.showAll ? 'missed' : ''}`}
                    disabled={open || game.phase !== 'play'}
                    onClick={() => act((g) => hit(g, rank))}
                    title={`Key ${(rank + 1) % 10}`}
                  >
                    <span className="tile-n">{rank + 1}</span>
                    {open ? (
                      <>
                        <span className="tile-a">{a}</span>
                        <b className="tile-p">
                          {by === null ? '' : points(rank, board.length, by !== owner)}
                        </b>
                        {by !== null && <span className="tile-by">{game.teams[by].name}</span>}
                      </>
                    ) : (
                      <span className="tile-a" />
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="actions">
          {game.phase === 'play' && (
            <button className="wrong" onClick={wrong} title="X">
              ✗ Wrong
            </button>
          )}
          {game.phase === 'turnDone' && (
            <button onClick={() => act(next)} title="Enter">
              Pass to {game.teams[nextTeam].name} →
            </button>
          )}
          {game.phase === 'questionDone' && (
            <>
              {!game.showAll && board.some((_, i) => game.found[i] === null) && (
                <button className="ghost" onClick={() => act((g) => ({ ...g, showAll: true }))}>
                  Show all answers
                </button>
              )}
              <button onClick={() => act(next)} title="Enter">
                {lastQuestion ? 'Final scores' : 'Next question →'}
              </button>
            </>
          )}
        </div>
        <p className="muted small center">
          Type what the player said, or click the answer (keys 1–9, 0) · X = wrong · Enter = next · Backspace = undo
        </p>
      </section>

      {flash > 0 && <div className="big-x">✗</div>}

      {qr && (
        <div className="overlay" role="dialog" aria-label="Phone remote" onClick={() => setQr('')}>
          <section className="card center remote-qr">
            <h2>Host remote</h2>
            <p className="muted">
              Scan with your phone to see the answers privately and run the board from there.
            </p>
            {qr.startsWith('data:') && <img className="qr" src={qr} alt="QR code for the host remote" />}
            <p className="muted small">
              Or open <b>{location.host}/feud/remote</b> and enter code <b className="hl">{game.code}</b>
            </p>
            <button className="ghost" onClick={() => setQr('')}>
              Close
            </button>
          </section>
        </div>
      )}
    </main>
  );
}
