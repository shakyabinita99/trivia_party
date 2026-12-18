import { useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { applyTheme } from '../lib/themes';
import { store } from '../lib/util';
import AnswerBox from './AnswerBox';
import { current, points, remoteRoom, totalRounds, type Feud, type Move } from './rules';

/** The host's phone: sees every answer privately and runs the big-screen board. */
export default function Remote() {
  const [code, setCode] = useState(() => new URLSearchParams(location.search).get('code')?.replace(/\D/g, '') ?? '');
  const [joined, setJoined] = useState(() => /^\d{4}$/.test(code));

  useEffect(() => applyTheme(store.get('trivia-theme')), []);

  if (!joined)
    return (
      <main className="page join-page">
        <h1 className="brand">Host remote</h1>
        <p className="muted tagline">Enter the code from the board's Phone remote button</p>
        <form
          className="card stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (/^\d{4}$/.test(code)) setJoined(true);
          }}
        >
          <input
            inputMode="numeric"
            placeholder="4-digit code"
            maxLength={4}
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
          />
          <button type="submit" disabled={!/^\d{4}$/.test(code)}>
            Connect
          </button>
        </form>
      </main>
    );
  return <Controls code={code} onLeave={() => setJoined(false)} />;
}

function Controls({ code, onLeave }: { code: string; onLeave: () => void }) {
  const [game, setGame] = useState<Feud | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [err, setErr] = useState('');
  const chan = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    const ch = supabase!.channel(remoteRoom(code), { config: { broadcast: { self: false } } });
    ch.on('broadcast', { event: 'state' }, ({ payload }) => {
      const p = payload as { game: Feud | null; canUndo: boolean };
      setGame(p.game);
      setCanUndo(p.canUndo);
    }).subscribe((s, e) => {
      if (s === 'SUBSCRIBED') {
        setErr('');
        void ch.send({ type: 'broadcast', event: 'hello', payload: {} });
      } else if (s === 'CHANNEL_ERROR' || s === 'TIMED_OUT') setErr(e?.message || s);
    });
    chan.current = ch;
    // Ask again until the board answers (it may have been closed or not open yet).
    const t = setInterval(() => void ch.send({ type: 'broadcast', event: 'hello', payload: {} }), 4000);
    return () => {
      clearInterval(t);
      void supabase!.removeChannel(ch);
    };
  }, [code]);

  const send = (m: Move) => void chan.current?.send({ type: 'broadcast', event: 'move', payload: m });

  if (!game)
    return (
      <main className="page player">
        <header className="top">
          <b>Host remote · {code}</b>
          <button className="ghost sm" onClick={onLeave}>
            Change code
          </button>
        </header>
        <section className="pbody">
          <div className="spinner" />
          <p className="muted">{err ? `Can't connect: ${err}` : 'Looking for the board… keep it open on the big screen.'}</p>
        </section>
      </main>
    );

  if (game.phase === 'end') {
    const list = [...game.teams].sort((a, b) => b.score - a.score);
    return (
      <main className="page player">
        <header className="top">
          <b>Final scores</b>
          <button className="ghost sm" disabled={!canUndo} onClick={() => send({ type: 'undo' })}>
            Undo
          </button>
        </header>
        <ol className="feud-final remote">
          {list.map((t) => (
            <li key={t.name}>
              <span>{t.name}</span>
              <b>{t.score}</b>
            </li>
          ))}
        </ol>
        <p className="muted small center">Use the big screen for Play again or New game.</p>
      </main>
    );
  }

  const { passed, team, owner, q, board, nextTeam } = current(game);

  return (
    <main className="page player remote">
      <header className="top">
        <b>
          Round {game.round + 1}/{totalRounds(game)}
        </b>
        <button className="ghost sm" disabled={!canUndo} onClick={() => send({ type: 'undo' })}>
          Undo
        </button>
      </header>

      <div className="remote-status">
        <b>{game.teams[team].name}</b>
        <span className="muted">
          {passed ? `passed from ${game.teams[owner].name} · half points` : 'full points'}
        </span>
        <span>
          {game.phase === 'play' ? `Player ${game.guesses + 1} of ${game.members}` : 'Turn over'}
          {game.misses > 0 && <span className="strikes"> {'✗'.repeat(game.misses)}</span>}
        </span>
      </div>

      <p className="ptext">{q.text}</p>

      <AnswerBox
        board={board}
        found={game.found}
        disabled={game.phase !== 'play'}
        onHit={(rank) => send({ type: 'hit', rank })}
        onMiss={() => send({ type: 'miss' })}
      />

      <div className="remote-answers">
        {board.map((a, rank) => {
          const by = game.found[rank];
          return (
            <button
              key={rank}
              className={`ranswer ${by !== null ? 'done' : ''}`}
              disabled={by !== null || game.phase !== 'play'}
              onClick={() => send({ type: 'hit', rank })}
            >
              <span className="tile-n">{rank + 1}</span>
              <span className="ranswer-a">{a}</span>
              <span className="muted small">
                {by !== null ? game.teams[by].name : `+${points(rank, board.length, passed)}`}
              </span>
            </button>
          );
        })}
      </div>

      <div className="remote-actions">
        {game.phase === 'play' && (
          <button className="wrong" onClick={() => send({ type: 'miss' })}>
            ✗ Wrong
          </button>
        )}
        {game.phase === 'turnDone' && (
          <button onClick={() => send({ type: 'next' })}>Pass to {game.teams[nextTeam].name} →</button>
        )}
        {game.phase === 'questionDone' && (
          <>
            {!game.showAll && board.some((_, i) => game.found[i] === null) && (
              <button className="ghost" onClick={() => send({ type: 'showAll' })}>
                Show all answers on TV
              </button>
            )}
            <button onClick={() => send({ type: 'next' })}>Next question →</button>
          </>
        )}
      </div>

      <div className="remote-scores">
        {game.teams.map((t, i) => (
          <span key={i} className={i === team ? 'on' : ''}>
            {t.name} <b>{t.score}</b>
          </span>
        ))}
      </div>
    </main>
  );
}
