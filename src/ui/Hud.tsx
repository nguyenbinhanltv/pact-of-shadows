import type { CSSProperties } from 'react';
import { SLOT_NAMES } from '../game/combat/EchoDeck';
import { ECHOES, ELEMENTS } from '../game/config/echoes';
import type { Game } from '../game/Game';
import type { HudSnapshot, SlotHud, TargetHud } from '../game/hud/HudStore';
import type { ArchetypeId } from '../game/types';

const pct = (a: number, b: number): string => String(Math.max(0, Math.min(1, b > 0 ? a / b : 0)));
export const accent = (id: ArchetypeId): CSSProperties => ({ '--el': ELEMENTS[ECHOES[id].element].color }) as CSSProperties;
const ROMAN = ['I', 'II', 'III'] as const;

export function Stars({ n, max = 3 }: { n: number; max?: number }) {
  return (
    <span className="stars" role="img" aria-label={`${n} of ${max} stars`}>
      {Array.from({ length: max }, (_, i) => (
        <i key={i} className={i < n ? 'on' : ''} />
      ))}
    </span>
  );
}

export function ElementBadge({ id }: { id: ArchetypeId }) {
  const el = ELEMENTS[ECHOES[id].element];
  return (
    <span className="element" style={{ color: el.color }}>
      <b aria-hidden="true">{el.glyph}</b> {el.name}
    </span>
  );
}

export function Hud({ hud, game }: { hud: HudSnapshot; game: Game }) {
  return (
    <section className="hud" aria-label="Combat status">
      <FloorBadge hud={hud} />
      {hud.target && hud.phase !== 'clear' && <TargetBar t={hud.target} locked={hud.locked} />}
      <Vitals hud={hud} />
      <Pacts hud={hud} game={game} />
      {hud.prompt && (
        <p className={`prompt ${hud.prompt}`} style={hud.target ? accent(hud.target.archetype) : undefined}>
          <kbd>E</kbd> {hud.prompt === 'sever' ? 'Sever the pact' : 'Extract core'}
        </p>
      )}
      {hud.banner && (
        <div key={hud.banner.id} className={`banner ${hud.banner.tone}`} role="status">
          <h2>{hud.banner.title}</h2>
          <p>{hud.banner.sub}</p>
        </div>
      )}
      {hud.phase === 'intro' && hud.floor.index === 1 && <Primer />}
    </section>
  );
}

function FloorBadge({ hud }: { hud: HudSnapshot }) {
  return (
    <div className="floor-badge">
      <span className="floor-num">{hud.floor.index}</span>
      <div>
        <h1>{hud.floor.name}</h1>
        <p>
          Floor {hud.floor.index} of {hud.floor.total}
          {hud.wave.total > 1 && `, wave ${hud.wave.index} of ${hud.wave.total}`}
        </p>
      </div>
    </div>
  );
}

function TargetBar({ t, locked }: { t: TargetHud; locked: boolean }) {
  const status = t.state === 'CORE_EXPOSED' ? 'Core exposed' : t.state === 'STAGGERED' ? 'Staggered' : '';
  return (
    <div className={`target${t.boss ? ' boss' : ''}${status ? ' open' : ''}`} style={accent(t.archetype)}>
      <div className="target-head">
        <strong>{t.name}</strong>
        {t.boss && <span>Phase {t.phase} of {t.phases}</span>}
        {locked && <span className="lock">Locked</span>}
        <em>{status}</em>
      </div>
      <div className="bar hp" role="meter" aria-label={`${t.name} health`} aria-valuemin={0} aria-valuemax={t.maxHp} aria-valuenow={Math.round(t.hp)}>
        <i className="lag" style={{ scale: `${pct(t.hp, t.maxHp)} 1` }} />
        <i className="fill" style={{ scale: `${pct(t.hp, t.maxHp)} 1` }} />
        {t.phases > 1 && Array.from({ length: t.phases - 1 }, (_, i) => <b key={i} style={{ left: `${((i + 1) / t.phases) * 100}%` }} />)}
      </div>
      <div className="bar tough" role="meter" aria-label={`${t.name} toughness`} aria-valuemin={0} aria-valuemax={t.maxToughness} aria-valuenow={Math.round(t.toughness)}>
        <i className="fill" style={{ scale: `${pct(t.toughness, t.maxToughness)} 1` }} />
      </div>
    </div>
  );
}

function Vitals({ hud }: { hud: HudSnapshot }) {
  const low = hud.hp / hud.maxHp < 0.3;
  return (
    <div className={`vitals${low ? ' low' : ''}`}>
      <div className="vitals-head">
        <strong>{Math.ceil(hud.hp)}</strong>
        <span>/ {hud.maxHp} HP</span>
        {hud.barrier > 0 && <span className="barrier">+{Math.ceil(hud.barrier)} barrier</span>}
      </div>
      <div className="bar hp" role="meter" aria-label="Your health" aria-valuemin={0} aria-valuemax={hud.maxHp} aria-valuenow={Math.ceil(hud.hp)}>
        <i className="lag" style={{ scale: `${pct(hud.hp, hud.maxHp)} 1` }} />
        <i className="fill" style={{ scale: `${pct(hud.hp, hud.maxHp)} 1` }} />
        <i className="shield" style={{ scale: `${pct(hud.barrier, hud.maxHp)} 1` }} />
      </div>
      {hud.hunger > 0 && (
        <p className="hunger">
          Soul Hunger <span aria-hidden="true">{Array.from({ length: hud.hunger }, (_, i) => <i key={i} />)}</span> {hud.hunger}
        </p>
      )}
    </div>
  );
}

function Pacts({ hud, game }: { hud: HudSnapshot; game: Game }) {
  const tier = hud.resonance.tier;
  const el = hud.resonance.element ? ELEMENTS[hud.resonance.element].color : undefined;
  const allReady = hud.slots.every((s) => s.cooldown <= 0);
  return (
    <div className="pacts">
      <p className={`resonance ${tier}${tier === 'tri' && allReady ? ' armed' : ''}`} style={{ '--el': el } as CSSProperties}>
        <span aria-hidden="true">
          <i /> <i /> <i />
        </span>
        {hud.resonance.name}
      </p>
      <ul>
        {hud.slots.map((s, i) => (
          <PactSlot key={i} s={s} index={i} portrait={game.portraits[s.archetype]} />
        ))}
        <li className={`skill${hud.skill.cooldown > 0 ? '' : ' ready'}`}>
          <div className="chip">
            <svg viewBox="0 0 40 48" aria-hidden="true">
              <path d="M9 43C6 26 15 9 33 4 21 14 17 27 20 40 16 36 12 38 9 43Z" />
            </svg>
            <Cooldown left={hud.skill.cooldown} max={hud.skill.max} />
          </div>
          <kbd>E</kbd>
          <span className="sr">Rift Cleave</span>
        </li>
      </ul>
    </div>
  );
}

function PactSlot({ s, index, portrait }: { s: SlotHud; index: number; portrait?: string }) {
  const info = ECHOES[s.archetype];
  return (
    <li className={s.cooldown > 0 ? '' : 'ready'} style={accent(s.archetype)}>
      <div className="chip">
        {portrait && <img src={portrait} alt="" />}
        <Cooldown left={s.cooldown} max={s.cooldownMax} />
        <b className="glyph" aria-hidden="true">{ELEMENTS[info.element].glyph}</b>
        <span className="roman" aria-hidden="true">{ROMAN[index]}</span>
        <Stars n={s.stars} />
      </div>
      <kbd>{index + 1}</kbd>
      <span className="sr">
        {SLOT_NAMES[index]}: {info.name}, {ELEMENTS[info.element].name}
      </span>
    </li>
  );
}

function Cooldown({ left, max }: { left: number; max: number }) {
  if (left <= 0) return null;
  return (
    <>
      <i className="cooldown" style={{ scale: `1 ${pct(left, max)}` }} />
      <span className="cooldown-n">{left < 1 ? left.toFixed(1) : Math.ceil(left)}</span>
    </>
  );
}

function Primer() {
  return (
    <ul className="primer">
      <li><kbd>J</kbd> Strike</li>
      <li><kbd>F</kbd> Parry the gold glint</li>
      <li><kbd>Space</kbd> Step through crimson</li>
      <li><kbd>E</kbd> Tear out an exposed core</li>
    </ul>
  );
}
