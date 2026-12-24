import { useEffect, useRef } from 'react';
import type { Game } from '../game/Game';
import { formatTime } from '../game/debug/telemetry';
import type { HudSnapshot } from '../game/hud/HudStore';

const CONTROLS: readonly (readonly [readonly string[], string])[] = [
  [['W', 'A', 'S', 'D'], 'Move'],
  [['J', 'Left click'], 'Four-hit combo'],
  [['Space', 'Shift'], 'Shadow Step'],
  [['F', 'Right click'], 'Guard, parry on the glint'],
  [['E', 'K'], 'Rift Cleave, extract core'],
  [['R', 'L'], 'Summon the next ready pact'],
  [['1', '2', '3'], 'Summon Slot I, II, III'],
  [['Q', 'Tab'], 'Lock on'],
  [['Mouse', 'Arrows'], 'Look'],
];

function Controls() {
  return (
    <dl className="controls">
      {CONTROLS.map(([keys, what]) => (
        <div key={what}>
          <dt>{keys.map((k) => <kbd key={k}>{k}</kbd>)}</dt>
          <dd>{what}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Moves focus to the primary button so Enter works straight away. */
function useAutoFocus() {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return ref;
}

export function LoadingScreen({ hud }: { hud: HudSnapshot }) {
  return (
    <div className="loading">
      {hud.error ? (
        <p role="alert">{hud.error}</p>
      ) : (
        <>
          <p>Opening the tower</p>
          <div className="bar"><i className="fill" style={{ scale: `${hud.loading} 1` }} /></div>
        </>
      )}
    </div>
  );
}

export function TitleScreen({ game }: { game: Game }) {
  const primary = useAutoFocus();
  return (
    <div className="title">
      <div className="title-mark">
        <h1>Hollow Pact</h1>
        <p lang="vi">Thợ Săn Khế Ước</p>
      </div>
      <button ref={primary} type="button" className="primary" onClick={() => game.startRun()}>Enter the tower</button>
      <Controls />
    </div>
  );
}

export function PauseMenu({ game, hud }: { game: Game; hud: HudSnapshot }) {
  const primary = useAutoFocus();
  return (
    <dialog open className="pause" aria-labelledby="pause-title">
      <h2 id="pause-title">Paused</h2>
      <div className="actions">
        <button ref={primary} type="button" className="primary" onClick={() => game.setPaused(false)}>Resume</button>
        <button type="button" onClick={() => game.setMuted(!hud.muted)}>{hud.muted ? 'Turn sound on' : 'Turn sound off'}</button>
        <button type="button" onClick={() => { game.setPaused(false); game.retryFloor(); }}>Restart floor</button>
        <button type="button" onClick={() => { game.setPaused(false); game.quitToTitle(); }}>Abandon the climb</button>
      </div>
      <Controls />
    </dialog>
  );
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ResultScreen({ game, hud }: { game: Game; hud: HudSnapshot }) {
  const primary = useAutoFocus();
  const t = game.telemetry;
  const won = hud.phase === 'victory';
  const stats: [string, string][] = [
    ['Combat time', formatTime(t.total('seconds'))],
    ['Damage dealt', Math.round(t.total('damageDealt')).toLocaleString('en-US')],
    ['Damage taken', Math.round(t.total('damageTaken')).toLocaleString('en-US')],
    ['Parries', String(t.total('parries'))],
    ['Perfect dodges', String(t.total('perfectDodges'))],
    ['Cores extracted', String(t.total('extractions'))],
    ['Echoes summoned', String(t.total('summons'))],
  ];
  return (
    <div className={`result ${won ? 'won' : 'lost'}`}>
      <h2>{won ? 'The tower is yours' : 'The pact goes hollow'}</h2>
      <p>{won ? 'The Ruin Sovereign answers to you now. Its echo counts as any element.' : `You fell on floor ${hud.floor.index}, ${hud.floor.name}.`}</p>
      <dl>
        {stats.map(([k, v]) => (
          <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
        ))}
      </dl>
      <div className="actions">
        {won ? (
          <button ref={primary} type="button" className="primary" onClick={() => game.startRun()}>Climb again with the Sovereign</button>
        ) : (
          <button ref={primary} type="button" className="primary" onClick={() => game.retryFloor()}>Retry floor {hud.floor.index}</button>
        )}
        {!won && <button type="button" onClick={() => game.startRun()}>New climb</button>}
        <button type="button" onClick={() => download('run-telemetry.md', game.exportTelemetry())}>Export run-telemetry.md</button>
        <button type="button" onClick={() => game.quitToTitle()}>Title screen</button>
      </div>
    </div>
  );
}
