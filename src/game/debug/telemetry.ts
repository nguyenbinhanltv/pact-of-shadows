/** Records what happened in a run and renders it as Markdown. */
import { ECHOES } from '../config/echoes';
import { FLOORS } from '../config/floors';
import type { ArchetypeId } from '../types';

export interface FloorStats {
  floor: number;
  seconds: number;
  attempts: number;
  damageDealt: number;
  damageTaken: number;
  healed: number;
  hits: number;
  crits: number;
  guards: number;
  parries: number;
  blocks: number;
  dodges: number;
  perfectDodges: number;
  toughnessBreaks: number;
  extractions: number;
  coresCollected: number;
  summons: number;
  overloads: number;
  kills: number;
  draft: string;
}

export type Counter = Exclude<{ [K in keyof FloorStats]: FloorStats[K] extends number ? K : never }[keyof FloorStats], 'floor'>;

export type RunOutcome = 'in progress' | 'victory' | 'defeat';

export interface DeckLine {
  slot: string;
  archetype: ArchetypeId;
  stars: number;
}

const blank = (floor: number): FloorStats => ({
  floor, seconds: 0, attempts: 1, damageDealt: 0, damageTaken: 0, healed: 0, hits: 0, crits: 0, guards: 0, parries: 0, blocks: 0, dodges: 0, perfectDodges: 0,
  toughnessBreaks: 0, extractions: 0, coresCollected: 0, summons: 0, overloads: 0, kills: 0, draft: '',
});

export class Telemetry {
  readonly floors: FloorStats[] = [];
  outcome: RunOutcome = 'in progress';
  private current: FloorStats = blank(1);

  reset(): void {
    this.floors.length = 0;
    this.outcome = 'in progress';
  }

  enterFloor(floor: number): void {
    const again = this.floors.find((f) => f.floor === floor);
    if (again) {
      again.attempts++;
      this.current = again;
      return;
    }
    this.current = blank(floor);
    this.floors.push(this.current);
  }

  add(key: Counter, n = 1): void {
    this.current[key] += n;
  }

  draft(text: string): void {
    this.current.draft = text;
  }

  total(key: Counter): number {
    return this.floors.reduce((n, f) => n + f[key], 0);
  }

  toMarkdown(ctx: { deck: readonly DeckLine[]; hunger: number; resonance: string; notes?: readonly string[] }): string {
    const t = (k: Counter): string => String(Math.round(this.total(k)));
    const seconds = this.total('seconds');
    const rate = (a: number, b: number): string => (b ? `${Math.round((a / b) * 100)}%` : 'n/a');
    const lines = [
      '# Hollow Pact: run telemetry',
      '',
      ...(ctx.notes ?? []).flatMap((n) => [n, '']),
      `- Outcome: **${this.outcome}**, ${this.floors.length} of ${FLOORS.length} floors entered`,
      `- Combat time: ${formatTime(seconds)} (simulated seconds)`,
      `- Damage dealt ${t('damageDealt')} (${seconds ? Math.round(this.total('damageDealt') / seconds) : 0}/s), taken ${t('damageTaken')}, healed ${t('healed')}`,
      `- Parries ${t('parries')} of ${t('guards')} guards (${rate(this.total('parries'), this.total('guards'))}), perfect dodges ${t('perfectDodges')} of ${t('dodges')} Shadow Steps (${rate(this.total('perfectDodges'), this.total('dodges'))})`,
      `- Toughness breaks ${t('toughnessBreaks')}, cores extracted ${t('extractions')}, cores collected ${t('coresCollected')}, summons ${t('summons')} (${t('overloads')} Tri-Pact Overloads)`,
      '',
      '## Floors',
      '',
      '| Floor | Time | Tries | Dealt | Taken | Hits | Crit | Parry | Block | Perfect dodge | Breaks | Extracted | Summons | Kills |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...this.floors.map((f) => `| ${f.floor}. ${FLOORS[f.floor - 1]?.name ?? '?'} | ${formatTime(f.seconds)} | ${f.attempts} | ${Math.round(f.damageDealt)} | ${Math.round(f.damageTaken)} | ${f.hits} | ${rate(f.crits, f.hits)} | ${f.parries} | ${f.blocks} | ${f.perfectDodges} | ${f.toughnessBreaks} | ${f.extractions} | ${f.summons} | ${f.kills} |`),
      '',
      '## Drafts',
      '',
      ...(this.floors.some((f) => f.draft) ? this.floors.filter((f) => f.draft).map((f) => `- Floor ${f.floor}: ${f.draft}`) : ['- None yet']),
      '',
      '## Final deck',
      '',
      ...ctx.deck.map((d) => `- ${d.slot}: ${ECHOES[d.archetype].name} (${'★'.repeat(d.stars)}, ${ECHOES[d.archetype].element})`),
      `- Resonance: ${ctx.resonance}`,
      `- Soul Hunger: ${ctx.hunger}`,
      '',
    ];
    return lines.join('\n');
  }
}

export function formatTime(s: number): string {
  const m = Math.floor(s / 60);
  return `${m}:${(s % 60).toFixed(1).padStart(4, '0')}`;
}
