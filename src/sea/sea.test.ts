import { describe, expect, it } from 'vitest';
import { bearingToUnit } from '@/core/frame';
import { degToRad } from '@/core/units';
import type { RaceStorm } from '@/regatta/storm';
import { BoatRide } from './boatRide';
import { StormSea } from './stormSea';

const FULL: RaceStorm = { sky: 1, sea: 1, seaFrom: 0, meanSpeed: 19.4, meanFrom: 0, tearsSpinnaker: true, full: true };

describe('mer formée', () => {
  it('eau plate sans tempête, et loin du bateau', () => {
    const sea = new StormSea();
    sea.step(0.016, null, 0, 0);
    expect(sea.height(3, 4)).toBe(0);
    sea.step(0.016, FULL, 0, 0);
    expect(sea.height(145, 0)).toBe(0);
  });
  it('vagues d’un mètre environ, autour du niveau du lac', () => {
    const sea = new StormSea();
    sea.step(0.016, FULL, 0, 0);
    let [min, max, sum, n] = [0, 0, 0, 0];
    for (let x = -60; x <= 60; x += 1.3) for (let z = -60; z <= 60; z += 1.3) {
      const h = sea.height(x, z);
      min = Math.min(min, h);
      max = Math.max(max, h);
      sum += h;
      n++;
    }
    expect(max - min).toBeGreaterThan(0.9);
    expect(max - min).toBeLessThan(1.7);
    expect(Math.abs(sum / n)).toBeLessThan(0.05);
  });
  it('les vagues ne sautent pas quand le bateau avance, et suivent le vent', () => {
    const sea = new StormSea();
    sea.step(0.016, FULL, 0, 0);
    const before = sea.height(5, 5);
    sea.step(0, FULL, 12, -7);
    expect(sea.height(5, 5)).toBeCloseTo(before, 9);
    // Vent du Nord : la houle principale va vers le Sud (z croissant).
    const w = sea.uniforms.uSeaWaves.value[0]!;
    expect(w.y).toBeGreaterThan(0);
    expect(w.x).toBeCloseTo(0, 9);
  });
  it('la mer retombe toute seule quand la course s’arrête', () => {
    const sea = new StormSea();
    sea.step(0.016, FULL, 0, 0);
    for (let i = 0; i < 240; i++) sea.step(1 / 60, null, 0, 0);
    expect(sea.level).toBe(0);
  });
});

describe('voilier dans les vagues', () => {
  function sail(twaDeg: number): { slams: number; strong: number; pitch: number } {
    const sea = new StormSea();
    const ride = new BoatRide();
    const u = bearingToUnit(degToRad(twaDeg));
    let [x, z] = [0, 0];
    const out = { slams: 0, strong: 0, pitch: 0 };
    for (let i = 0; i < 65 * 60; i++) {
      x += (u.x * 8) / 60;
      z -= (u.y * 8) / 60;
      sea.step(1 / 60, FULL, x, z);
      const hit = ride.step(1 / 60, (f, s) => sea.height(x + u.x * f + u.y * s, z - u.y * f + u.x * s));
      if (i < 300) continue; // mise en route
      if (hit > 0) out.slams++;
      if (hit > 0.5) out.strong++;
      out.pitch = Math.max(out.pitch, Math.abs(ride.pitch));
    }
    return out;
  }
  it('au près il tape dans les vagues, au portant il les accompagne', () => {
    const close = sail(45);
    const run = sail(160);
    expect(close.strong).toBeGreaterThan(15);
    expect(run.strong).toBeLessThan(3);
    expect(close.pitch).toBeLessThan(degToRad(20));
  });
  it('sur l’eau plate, il ne bouge pas', () => {
    const ride = new BoatRide();
    for (let i = 0; i < 100; i++) expect(ride.step(1 / 60, () => 0)).toBe(0);
    expect(ride.pitch).toBe(0);
  });
});
