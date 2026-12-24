import { useEffect, useRef, useState } from 'react';
import { Game, type GameOptions } from './game/Game';
import { installDebug } from './game/debug/snapshot';
import { GameUi } from './ui/GameUi';

/** URL overrides for testing: ?dpr=1&adaptive=0&shadow=1024&samples=0&seed=7 */
function optionsFromUrl(): GameOptions {
  const q = new URLSearchParams(location.search);
  const num = (k: string): number | undefined => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : undefined);
  return { dpr: num('dpr'), shadowSize: num('shadow'), samples: num('samples'), seed: num('seed'), adaptive: q.has('adaptive') ? q.get('adaptive') !== '0' : undefined };
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);

  useEffect(() => {
    // A disposed WebGL context cannot be revived, so every mount gets its own canvas.
    const canvas = document.createElement('canvas');
    canvas.className = 'stage-canvas';
    const numbers = document.createElement('div');
    numbers.className = 'numbers';
    numbers.setAttribute('aria-hidden', 'true');
    host.current!.append(canvas, numbers);
    const g = new Game(canvas, numbers, optionsFromUrl());
    const uninstall = installDebug(g);
    setGame(g);
    void g.boot();
    return () => {
      uninstall();
      g.dispose();
      canvas.remove();
      numbers.remove();
      setGame(null);
    };
  }, []);

  return (
    <main className="app">
      <div ref={host} className="stage" />
      {game && <GameUi game={game} />}
    </main>
  );
}
