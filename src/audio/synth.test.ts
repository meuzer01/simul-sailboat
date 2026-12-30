import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import { bandNoise, crySample, flapSample, lapSample, seaSlamSample, snapSample, tearSample, wingsSample } from './synth';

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
    for (const make of [flapSample, snapSample, lapSample, crySample, wingsSample, seaSlamSample, tearSample]) {
      const x = make(new Rng(2));
      expect(x.every(Number.isFinite), make.name).toBe(true);
      expect(Math.abs(x[0]!), make.name).toBeLessThan(0.02);
      expect(last(x), make.name).toBeLessThan(0.02);
      expect(x.reduce((m, v) => Math.max(m, Math.abs(v)), 0), make.name).toBeGreaterThan(0.5);
    }
  });
});
