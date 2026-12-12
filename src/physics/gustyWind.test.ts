import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import { degToRad, wrapAnglePi } from '@/core/units';
import { GustyWind } from './gustyWind';

const ORIGIN = { x: 0, y: 0 };
const DT = 1 / 120;

function run(w: GustyWind, seconds: number, each: (t: number) => void = () => {}): void {
  for (let i = 0; i < seconds / DT; i++) {
    w.update(DT, i * DT);
    each(i * DT);
  }
}

describe('GustyWind', () => {
  const base = { meanSpeed: 3, meanFrom: 0, gustiness: 0.3, shiftAmplitude: degToRad(8) };

  it('sans rafales ni bascules, donne exactement le vent réglé', () => {
    const w = new GustyWind({ ...base, gustiness: 0, shiftAmplitude: 0 }, new Rng(1));
    run(w, 30, () => {
      const s = w.sample(ORIGIN, 0);
      expect(s.speed).toBe(3);
      expect(s.from).toBe(0);
    });
  });

  it('le vecteur vitesse va dans le sens opposé à la direction d’où vient le vent', () => {
    const w = new GustyWind({ ...base, gustiness: 0, shiftAmplitude: 0, meanFrom: degToRad(90) }, new Rng(1));
    const s = w.sample(ORIGIN, 0);
    expect(s.velocity.x).toBeCloseTo(-3); // vent d'Est → l'air va vers l'Ouest
    expect(s.velocity.y).toBeCloseTo(0);
  });

  it('rafales : moyenne proche du réglage, pointes ≤ +60 %, jamais négatif', () => {
    const w = new GustyWind({ ...base, gustiness: 1 }, new Rng(7));
    let sum = 0;
    let n = 0;
    let max = 0;
    let min = Infinity;
    run(w, 1800, () => {
      const s = w.sample(ORIGIN, 0).speed;
      sum += s;
      n++;
      max = Math.max(max, s);
      min = Math.min(min, s);
    });
    const mean = sum / n;
    expect(mean).toBeGreaterThan(3 * 0.95);
    expect(mean).toBeLessThan(3 * 1.3);
    expect(max).toBeGreaterThan(3 * 1.25); // il y a bien eu des rafales
    expect(max).toBeLessThan(3 * 1.8);
    expect(min).toBeGreaterThanOrEqual(0);
  });

  it('bascules bornées par shiftAmplitude', () => {
    const w = new GustyWind({ ...base, meanFrom: degToRad(5) }, new Rng(3));
    let maxOff = 0;
    run(w, 1200, () => {
      maxOff = Math.max(maxOff, Math.abs(wrapAnglePi(w.sample(ORIGIN, 0).from - degToRad(5))));
    });
    expect(maxOff).toBeLessThanOrEqual(base.shiftAmplitude + 1e-9);
    expect(maxOff).toBeGreaterThan(base.shiftAmplitude * 0.3);
  });

  it('reproductible à graine égale', () => {
    const a = new GustyWind(base, new Rng(42));
    const b = new GustyWind(base, new Rng(42));
    run(a, 120);
    run(b, 120);
    expect(a.sample(ORIGIN, 0)).toEqual(b.sample(ORIGIN, 0));
  });

  it('les réglages sont appliqués tout de suite et bornés', () => {
    const w = new GustyWind(base, new Rng(1));
    w.setSettings({ meanSpeed: -2, meanFrom: -Math.PI / 2, gustiness: 3 });
    expect(w.settings.meanSpeed).toBe(0);
    expect(w.settings.meanFrom).toBeCloseTo(1.5 * Math.PI);
    expect(w.settings.gustiness).toBe(1);
    expect(w.sample(ORIGIN, 0).speed).toBe(0);
  });
});
