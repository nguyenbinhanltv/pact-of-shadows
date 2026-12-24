/**
 * All time manipulation in one place. Durations are real seconds, so a hit-stop
 * lasts equally long whatever else is slowing the world down.
 *
 *   world scale  drives the fixed-step accumulator (player, enemies, VFX)
 *   enemy scale  multiplies enemy time only (perfect-dodge "witch time")
 */
import { DODGE } from '../config/balance';

export class TimeController {
  /** Debug and accessibility override, multiplied into everything. */
  timeScale = 1;

  private hitStopLeft = 0;
  private slowLeft = 0;
  private slowTotal = 1;
  private slowScale = 1;
  private holdLeft = 0;
  private enemySlowLeft = 0;

  hitStop(seconds: number): void {
    this.hitStopLeft = Math.max(this.hitStopLeft, seconds);
  }

  /** Slow the whole world, easing back to normal over the last 40%. */
  slowMotion(scale: number, seconds: number): void {
    this.slowScale = scale;
    this.slowLeft = seconds;
    this.slowTotal = seconds;
  }

  perfectDodge(): void {
    this.holdLeft = DODGE.dilationHold;
    this.enemySlowLeft = DODGE.enemySlowRelease;
  }

  reset(): void {
    this.hitStopLeft = 0;
    this.slowLeft = 0;
    this.holdLeft = 0;
    this.enemySlowLeft = 0;
  }

  /** Advance real time and return this frame's world scale. */
  update(realDt: number): number {
    let scale = this.timeScale;
    if (this.hitStopLeft > 0) {
      this.hitStopLeft -= realDt;
      return 0;
    }
    if (this.holdLeft > 0) {
      this.holdLeft -= realDt;
      return scale * DODGE.dilationScale;
    }
    if (this.enemySlowLeft > 0) this.enemySlowLeft -= realDt;
    if (this.slowLeft > 0) {
      this.slowLeft -= realDt;
      const tail = Math.min(1, Math.max(0, this.slowLeft / (this.slowTotal * 0.4)));
      scale *= this.slowScale + (1 - this.slowScale) * (1 - tail);
    }
    return scale;
  }

  get enemyScale(): number {
    if (this.enemySlowLeft <= 0) return 1;
    const k = 1 - this.enemySlowLeft / DODGE.enemySlowRelease;
    return DODGE.enemySlowScale + (1 - DODGE.enemySlowScale) * k * k * k;
  }

  /** 0..1 strength of the perfect-dodge screen treatment. */
  get dilation(): number {
    if (this.holdLeft > 0) return 1;
    return this.enemySlowLeft > 0 ? this.enemySlowLeft / DODGE.enemySlowRelease : 0;
  }

  get frozen(): boolean {
    return this.hitStopLeft > 0;
  }
}
