import { describe, expect, it } from 'vitest';
import { FIRST_WAVENUMBER, OCTAVES, WAVENUMBER_RATIO, WaterMotion, octaveDir, type PlaneVec, type WaveTrain } from './waterMotion';
import { GustyWind } from '@/physics';
import { Rng } from '@/core/rng';
import { LAKE_WIND_DEFAULTS } from '@/contracts';

const DT = 1 / 60;

/** Phase de l'octave i au point p, comme dans le shader. */
function phaseAt(m: WaterMotion, t: WaveTrain, i: number, p: PlaneVec): number {
  const d = octaveDir(t.dir, i);
  return FIRST_WAVENUMBER * WAVENUMBER_RATIO ** i * (d.x * (p.x - m.pivot.x) + d.y * (p.y - m.pivot.y)) + t.phases[i]!;
}
const wrapped = (a: number): number => Math.abs(Math.atan2(Math.sin(a), Math.cos(a)));

describe('Mouvement de la surface du lac', () => {
  it('ne saute jamais, même loin du port, après 20 minutes de vent irrégulier', () => {
    const wind = new GustyWind({ ...LAKE_WIND_DEFAULTS, meanFrom: 0, meanSpeed: 30 / 3.6, gustiness: 1 }, new Rng(7));
    const m = new WaterMotion();
    const boat = { x: -900, y: -2200 };
    const point = { x: boat.x + 60, y: boat.y - 80 };
    let maxGust = 0;
    let maxRipple = 0;
    let maxPhase = 0;
    for (let f = 0; f < 20 * 60 * 60; f++) {
      wind.update(DT, f * DT);
      const v = wind.sample({ x: 0, y: 0 }).velocity;
      const train = m.current;
      const before = { g: { ...m.gustDrift }, r: { ...m.rippleDrift }, ph: Array.from({ length: OCTAVES }, (_, i) => phaseAt(m, train, i, point)) };
      boat.x += 4 * DT; // la caméra suit le voilier
      m.step(DT, { x: v.x, y: -v.y }, boat);
      maxGust = Math.max(maxGust, Math.hypot(m.gustDrift.x - before.g.x, m.gustDrift.y - before.g.y) / DT);
      maxRipple = Math.max(maxRipple, Math.hypot(m.rippleDrift.x - before.r.x, m.rippleDrift.y - before.r.y) / DT);
      if (m.current === train) before.ph.forEach((ph, i) => (maxPhase = Math.max(maxPhase, wrapped(phaseAt(m, train, i, point) - ph))));
    }
    expect(maxGust).toBeLessThan(6); // m/s
    expect(maxRipple).toBeLessThan(2); // m/s
    expect(maxPhase).toBeLessThan(0.1); // rad par image
  });

  it('déplacer la caméra ne déplace pas les vagues', () => {
    const m = new WaterMotion();
    m.step(DT, { x: 3, y: 4 }, { x: 100, y: 200 });
    const p = { x: 130, y: 170 };
    const before = m.current.phases.map((_, i) => phaseAt(m, m.current, i, p));
    m.step(0, { x: 3, y: 4 }, { x: 180, y: 90 });
    before.forEach((ph, i) => expect(wrapped(phaseAt(m, m.current, i, p) - ph)).toBeLessThan(1e-6));
  });

  it('suit le vent qui tourne par un fondu vers de nouvelles vagues', () => {
    const m = new WaterMotion();
    const cam = { x: 0, y: 0 };
    m.step(DT, { x: 0, y: 8 }, cam);
    m.step(DT, { x: 8, y: 0 }, cam);
    expect(m.current.dir).toEqual({ x: 0, y: 1 });
    expect(m.fade).toBeGreaterThan(0);
    for (let i = 0; i < 6 * 60; i++) m.step(DT, { x: 8, y: 0 }, cam);
    expect(m.fade).toBe(0);
    expect(m.current.dir).toEqual({ x: 1, y: 0 });
  });
});
