import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import { SYNTH_RATE, bandNoise, crySample, dieselLoop, dockHitSample, flapSample, hornSample, lapSample, seaSlamSample, snapSample, starterSample, stopSample, tearSample, wingsSample } from './synth';

const last = (x: Float32Array): number => Math.abs(x[x.length - 1]!);

describe('échantillons fabriqués', () => {
  it('bruit en boucle : niveau normalisé et raccord sans saut', () => {
    const x = bandNoise(new Rng(1), 2, 110, 900, true);
    const rms = Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
    expect(rms).toBeCloseTo(1, 3);
    let step = 0;
    for (let i = 1; i < x.length; i++) step = Math.max(step, Math.abs(x[i]! - x[i - 1]!));
    expect(Math.abs(x[0]! - x[x.length - 1]!)).toBeLessThanOrEqual(step);
  });

  it('sons brefs : valeurs finies, début et fin sans clic', () => {
    for (const make of [flapSample, snapSample, lapSample, crySample, wingsSample, seaSlamSample, tearSample, dockHitSample, (rng: Rng) => hornSample(rng, 0.9)]) {
      const x = make(new Rng(2));
      expect(x.every(Number.isFinite), make.name).toBe(true);
      expect(Math.abs(x[0]!), make.name).toBeLessThan(0.02);
      expect(last(x), make.name).toBeLessThan(0.02);
      expect(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), make.name).toBeGreaterThan(0.5);
    }
  });
});

describe('moteur', () => {
  it('le diesel bat à la cadence demandée, sans raccord audible ni saturation', () => {
    const x = dieselLoop(new Rng(1), 6.4, 22);
    expect(x.length / SYNTH_RATE).toBeCloseTo(22 / 6.4, 3);
    const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(peak).toBeLessThan(9);
    expect(Math.abs(x[0]! - x[x.length - 1]!)).toBeLessThan(1);
    // Énergie concentrée juste après chaque explosion.
    const period = SYNTH_RATE / 6.4;
    const energy = (a: number, b: number): number => {
      let sum = 0;
      for (let i = 0; i < x.length; i++) if ((i / period) % 1 >= a && (i / period) % 1 < b) sum += x[i]! ** 2;
      return sum;
    };
    expect(energy(0, 0.4)).toBeGreaterThan(4 * energy(0.6, 1));
  });
  it('démarreur et arrêt : échantillons finis et finissant en silence', () => {
    for (const make of [starterSample, stopSample]) {
      const x = make(new Rng(2));
      expect(x.every(Number.isFinite)).toBe(true);
      expect(Math.abs(x[x.length - 1]!)).toBeLessThan(0.1);
    }
  });
});
