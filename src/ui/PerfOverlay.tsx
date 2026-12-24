import { useSyncExternalStore } from 'react';
import type { Game } from '../game/Game';

const n = (v: number): string => Math.round(v).toLocaleString('en-US');

/** Toggle with F3 or the backquote key. */
export function PerfOverlay({ game }: { game: Game }) {
  const p = useSyncExternalStore(game.perf.subscribe, game.perf.get);
  if (!p) return null;
  const rows: [string, string][] = [
    ['FPS', `${p.fps.toFixed(0)} (${p.frameMs.toFixed(1)} ms, worst ${p.worstMs.toFixed(1)})`],
    ['Draw calls', n(p.drawCalls)],
    ['Triangles', n(p.triangles)],
    ['GPU assets', `${p.geometries} geometries, ${p.textures} textures, ${p.programs} programs`],
    ['Tracked', `${p.tracked} (${p.trackedFloor} on this floor, ${p.disposed} freed)`],
    ['Resolution', `${p.width} × ${p.height} at ${p.dpr.toFixed(2)}×`],
  ];
  return (
    <dl className="perf">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
