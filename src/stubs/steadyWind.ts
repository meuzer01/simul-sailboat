import type { WindModel, WindSample, WindSettings } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import { windFromToVector } from '@/core/frame';

/** BOUCHON : vent établi, sans rafales ni bascules (gustiness et shiftAmplitude ignorés). */
export class SteadyWind implements WindModel {
  private s: WindSettings;

  constructor(initial: WindSettings) {
    this.s = { ...initial };
  }

  get settings(): Readonly<WindSettings> {
    return this.s;
  }

  setSettings(patch: Partial<WindSettings>): void {
    this.s = { ...this.s, ...patch };
  }

  update(): void {}

  sample(_position: Vec2): WindSample {
    return { from: this.s.meanFrom, speed: this.s.meanSpeed, velocity: windFromToVector(this.s.meanFrom, this.s.meanSpeed) };
  }
}
