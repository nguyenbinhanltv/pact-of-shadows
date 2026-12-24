import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EchoDeck, resonanceOf, SLOT_NAMES } from '../game/combat/EchoDeck';
import { HUNGER, MAX_STARS } from '../game/config/balance';
import { ECHOES } from '../game/config/echoes';
import type { Game } from '../game/Game';
import type { HudSnapshot } from '../game/hud/HudStore';
import { accent, ElementBadge, Stars } from './Hud';

const power = (stars: number): string => `${Math.round(EchoDeck.starPower(stars) * 100)}%`;

export function DraftModal({ hud, game }: { hud: HudSnapshot; game: Game }) {
  const [offerIndex, setOffer] = useState(0);
  const [slot, setSlot] = useState(0);
  const root = useRef<HTMLDialogElement>(null);
  const offer = hud.offers[offerIndex] ?? hud.offers[0]!;
  const bound = hud.slots[slot]!;
  const canKeep = bound.stars < MAX_STARS;
  const after = useMemo(() => resonanceOf(hud.slots.map((s, i) => (i === slot ? offer.archetype : s.archetype))), [hud.slots, slot, offer.archetype]);

  const choose = useCallback((c: 'keep' | 'devour') => game.resolveDraft(c, slot, offerIndex), [game, slot, offerIndex]);

  useEffect(() => {
    root.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^Digit[1-3]$/.test(e.code)) setSlot(Number(e.code.at(-1)) - 1);
      else if (e.code === 'KeyA' || e.code === 'ArrowLeft') setOffer((i) => (i + hud.offers.length - 1) % hud.offers.length);
      else if (e.code === 'KeyD' || e.code === 'ArrowRight') setOffer((i) => (i + 1) % hud.offers.length);
      else if (e.code === 'KeyK') choose('keep');
      else if (e.code === 'KeyV') choose('devour');
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [choose, hud.offers.length]);

  const info = ECHOES[offer.archetype];
  const old = ECHOES[bound.archetype];
  return (
    <dialog open ref={root} tabIndex={-1} className="draft" aria-labelledby="draft-title">
      <header>
        <h2 id="draft-title">Keep or devour</h2>
        <p>Spend one core before you climb to floor {hud.floor.index + 1}.</p>
      </header>

      <div className="draft-offer" style={accent(offer.archetype)}>
        <div className="offer-card">
          <img src={game.portraits[offer.archetype]} alt="" />
          <div>
            <h3>{info.name}</h3>
            <p className="meta"><ElementBadge id={offer.archetype} /> <Stars n={offer.stars} /></p>
            <p>{info.assist}</p>
          </div>
        </div>
        {hud.offers.length > 1 && (
          <div className="offer-tabs" role="group" aria-label="Cores from this floor">
            {hud.offers.map((o, i) => (
              <button key={o.archetype} type="button" aria-pressed={i === offerIndex} onClick={() => setOffer(i)} style={accent(o.archetype)}>
                <img src={game.portraits[o.archetype]} alt="" />
                <span className="sr">{ECHOES[o.archetype].name}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="draft-pacts">
        <ul>
          {hud.slots.map((s, i) => (
            <li key={i}>
              <button type="button" aria-pressed={i === slot} onClick={() => setSlot(i)} style={accent(s.archetype)}>
                <img src={game.portraits[s.archetype]} alt="" />
                <span className="slot-name"><kbd>{i + 1}</kbd> {SLOT_NAMES[i]}</span>
                <strong>{ECHOES[s.archetype].name}</strong>
                <span className="meta"><ElementBadge id={s.archetype} /> <Stars n={s.stars} /></span>
              </button>
            </li>
          ))}
        </ul>

        <div className="choices">
          <button type="button" className="choice keep" disabled={!canKeep} onClick={() => choose('keep')} style={accent(bound.archetype)}>
            <span className="verb">Keep <kbd>K</kbd></span>
            <span className="what">Feed the core to {old.name}</span>
            {canKeep ? (
              <dl>
                <div><dt>Stars</dt><dd>{bound.stars} to {bound.stars + 1}</dd></div>
                <div><dt>Echo damage</dt><dd>{power(bound.stars)} to {power(bound.stars + 1)}</dd></div>
                <div><dt>You recover</dt><dd>{Math.round(hud.maxHp * 0.3)} HP</dd></div>
              </dl>
            ) : (
              <p>{old.name} is already at {MAX_STARS} stars.</p>
            )}
          </button>
          <button type="button" className="choice devour" onClick={() => choose('devour')} style={accent(offer.archetype)}>
            <span className="verb">Devour <kbd>V</kbd></span>
            <span className="what">Eat {old.name}, bind {info.name}</span>
            <dl>
              <div><dt>Soul Hunger</dt><dd>{hud.hunger} to {Math.min(HUNGER.maxStacks, hud.hunger + 1)}</dd></div>
              <div><dt>Per stack</dt><dd>+{HUNGER.damagePerStack * 100}% dealt, +{HUNGER.takenPerStack * 100}% taken</dd></div>
              <div><dt>Resonance</dt><dd className={after.tier}>{after.name}</dd></div>
            </dl>
          </button>
        </div>
      </div>
      <footer>
        Bound now: {hud.resonance.name}. {hud.resonance.effect}.
      </footer>
    </dialog>
  );
}
