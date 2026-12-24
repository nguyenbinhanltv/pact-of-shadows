/**
 * The three bound echoes: cooldowns, stars, resonance, and the between-floor
 * Keep / Devour choice. Pure state; it knows nothing about rendering.
 *
 *   Keep    feed the new core to a bound echo: +1 star, the core is lost
 *   Devour  eat a bound echo and bind the new core in its slot: +1 Soul Hunger
 */
import { HUNGER, MAX_STARS } from '../config/balance';
import { ECHOES, ELEMENTS } from '../config/echoes';
import type { ArchetypeId, ElementId } from '../types';

export interface EchoSlot {
  archetype: ArchetypeId;
  stars: number;
  cooldown: number;
  cooldownMax: number;
}

export interface EchoOffer {
  archetype: ArchetypeId;
  /** Cores torn out by Extraction arrive at 2 stars, dropped ones at 1. */
  stars: number;
  extracted: boolean;
}

export type ResonanceTier = 'none' | 'dual' | 'tri';

export interface Resonance {
  tier: ResonanceTier;
  element: ElementId | null;
  name: string;
  effect: string;
}

export interface SummonOrder {
  slots: number[];
  overload: boolean;
}

export const SLOT_COUNT = 3;
export const SLOT_NAMES = ['Slot I', 'Slot II', 'Slot III'] as const;

/** What each element adds once two echoes share it. Ruin only resonates with itself when nothing else is bound. */
const PERK: Record<ElementId, string> = {
  umbra: '+15% critical chance',
  ember: 'strikes ignite',
  tide: 'strikes chill',
  ruin: '+25% Toughness damage',
};

const NO_RESONANCE: Resonance = { tier: 'none', element: null, name: 'Dissonant', effect: 'Bind two echoes of one element to resonate' };

/** Dual needs two echoes of one element, Tri-Pact Overload needs three. Ruin counts as any element. */
export function resonanceOf(archetypes: readonly ArchetypeId[]): Resonance {
  const count = new Map<ElementId, number>();
  let wild = 0;
  for (const a of archetypes) {
    const e = ECHOES[a].element;
    if (e === 'ruin') wild++;
    else count.set(e, (count.get(e) ?? 0) + 1);
  }
  let element: ElementId = 'ruin';
  let best = 0;
  for (const [e, n] of count) {
    if (n > best) {
      best = n;
      element = e;
    }
  }
  const total = best + wild;
  if (total >= 3) return { tier: 'tri', element, name: `Tri-Pact Overload: ${ELEMENTS[element].name}`, effect: `+40% damage, +50% Toughness damage${element === 'ruin' ? '' : `, ${PERK[element]}`}. Summon calls all three echoes once all are ready` };
  if (total === 2) return { tier: 'dual', element, name: `Dual Resonance: ${ELEMENTS[element].name}`, effect: `+18% damage, ${PERK[element]}` };
  return NO_RESONANCE;
}

export class EchoDeck {
  slots: EchoSlot[] = [];
  hunger = 0;
  private cached: Resonance = NO_RESONANCE;

  constructor(start: readonly ArchetypeId[] = ['wraith_blade', 'cinder_hound', 'tide_warden']) {
    this.reset(start);
  }

  reset(start: readonly ArchetypeId[]): void {
    this.slots = start.slice(0, SLOT_COUNT).map((a) => makeSlot(a, 1));
    this.hunger = 0;
    this.refresh();
  }

  /** Bind a saved set of slots (floor retry, debug). */
  restore(slots: readonly { archetype: ArchetypeId; stars: number }[], hunger: number): void {
    this.slots = slots.slice(0, SLOT_COUNT).map((s) => makeSlot(s.archetype, s.stars));
    this.hunger = Math.min(HUNGER.maxStacks, Math.max(0, hunger));
    this.refresh();
  }

  get resonance(): Resonance {
    return this.cached;
  }

  has(tier: ResonanceTier, element: ElementId): boolean {
    const r = this.cached;
    return r.element === element && (r.tier === tier || (tier === 'dual' && r.tier === 'tri'));
  }

  get damageMultiplier(): number {
    const r = this.cached.tier === 'tri' ? 1.4 : this.cached.tier === 'dual' ? 1.18 : 1;
    return r * (1 + this.hunger * HUNGER.damagePerStack);
  }

  get damageTakenMultiplier(): number {
    return 1 + this.hunger * HUNGER.takenPerStack;
  }

  get toughnessMultiplier(): number {
    if (this.cached.tier === 'tri') return 1.5;
    return this.has('dual', 'ruin') ? 1.25 : 1;
  }

  get critChance(): number {
    return 0.08 + (this.has('dual', 'umbra') ? 0.15 : 0);
  }

  /** Damage multiplier an echo gains from its stars. */
  static starPower(stars: number): number {
    return 1 + (stars - 1) * 0.35;
  }

  update(dt: number): void {
    for (const s of this.slots) s.cooldown = Math.max(0, s.cooldown - dt);
  }

  ready(slot: number): boolean {
    return (this.slots[slot]?.cooldown ?? 1) <= 0;
  }

  refund(seconds: number): void {
    for (const s of this.slots) s.cooldown = Math.max(0, s.cooldown - seconds);
  }

  /** Spend cooldowns for a summon. Without a slot, the first ready echo answers. */
  summon(slot?: number): SummonOrder | null {
    const allReady = this.slots.every((s) => s.cooldown <= 0);
    if (this.cached.tier === 'tri' && allReady && slot === undefined) {
      for (const s of this.slots) s.cooldown = s.cooldownMax;
      return { slots: this.slots.map((_, i) => i), overload: true };
    }
    const pick = slot ?? this.slots.findIndex((s) => s.cooldown <= 0);
    const s = this.slots[pick];
    if (!s || s.cooldown > 0) return null;
    s.cooldown = s.cooldownMax;
    return { slots: [pick], overload: false };
  }

  canUpgrade(slot: number): boolean {
    return (this.slots[slot]?.stars ?? MAX_STARS) < MAX_STARS;
  }

  keep(slot: number): void {
    const s = this.slots[slot];
    if (!s) throw new RangeError(`No echo in slot ${slot}`);
    this.slots[slot] = makeSlot(s.archetype, Math.min(MAX_STARS, s.stars + 1));
    this.refresh();
  }

  devour(slot: number, offer: EchoOffer): void {
    if (!this.slots[slot]) throw new RangeError(`No echo in slot ${slot}`);
    this.slots[slot] = makeSlot(offer.archetype, offer.stars);
    this.hunger = Math.min(HUNGER.maxStacks, this.hunger + 1);
    this.refresh();
  }

  /** Resonance the deck would have after devouring `slot` for `offer`. */
  previewDevour(slot: number, offer: EchoOffer): Resonance {
    return resonanceOf(this.slots.map((s, i) => (i === slot ? offer.archetype : s.archetype)));
  }

  private refresh(): void {
    this.cached = resonanceOf(this.slots.map((s) => s.archetype));
  }
}

function makeSlot(archetype: ArchetypeId, stars: number): EchoSlot {
  return { archetype, stars, cooldown: 0, cooldownMax: ECHOES[archetype].cooldown * (1 - (stars - 1) * 0.1) };
}
