import { useSyncExternalStore } from 'react';
import type { Game } from '../game/Game';
import { DraftModal } from './DraftModal';
import { Hud } from './Hud';
import { PerfOverlay } from './PerfOverlay';
import { LoadingScreen, PauseMenu, ResultScreen, TitleScreen } from './Screens';

export function GameUi({ game }: { game: Game }) {
  const hud = useSyncExternalStore(game.hud.subscribe, game.hud.get);
  const playing = hud.phase === 'intro' || hud.phase === 'combat' || hud.phase === 'clear';
  return (
    <div className="ui">
      {hud.phase === 'boot' && <LoadingScreen hud={hud} />}
      {hud.phase === 'title' && <TitleScreen game={game} />}
      {playing && <Hud hud={hud} game={game} />}
      {hud.phase === 'draft' && <DraftModal hud={hud} game={game} />}
      {(hud.phase === 'victory' || hud.phase === 'defeat') && <ResultScreen game={game} hud={hud} />}
      {hud.paused && <PauseMenu game={game} hud={hud} />}
      <PerfOverlay game={game} />
    </div>
  );
}
