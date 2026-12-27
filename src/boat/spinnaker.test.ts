import { describe, expect, it } from 'vitest';
import { FIRST_265_GEOMETRY, type SpinnakerState } from '@/contracts';
import { degToRad } from '@/core/units';
import { idealSpinnakerTrim } from '@/physics/spinnaker';
import { spinnakerArea, spinnakerCorners, spinnakerPoint } from './spinnakerShape';

const g = FIRST_265_GEOMETRY;
const trimmed = (awaDeg: number): SpinnakerState => ({ hoist: 1, side: Math.sign(awaDeg), curl: 0, collapse: 0, ...idealSpinnakerTrim(degToRad(awaDeg)) });

describe('forme du spi', () => {
  it('a la surface du spi constructeur (53,5 m²) à 10 % près', () => {
    const s = trimmed(120);
    expect(spinnakerArea(spinnakerCorners(g, s), s)).toBeGreaterThan(53.5 * 0.9);
    expect(spinnakerArea(spinnakerCorners(g, s), s)).toBeLessThan(53.5 * 1.1);
  });

  it('tient par le bout du tangon, le point d’écoute et la tête', () => {
    const s = trimmed(130);
    const c = spinnakerCorners(g, s);
    for (const [u, v, p] of [[0, 0, c.tack], [1, 0, c.clew], [0.5, 1, c.head]] as const) {
      const q = spinnakerPoint(c, s, 0, u, v);
      expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z)).toBeLessThan(0.05);
    }
  });

  it('passe devant l’étai à toutes les allures portantes, sur les deux amures', () => {
    for (const awa of [75, 90, 110, 130, 150, 170, -75, -110, -150]) {
      const s = trimmed(awa);
      const c = spinnakerCorners(g, s);
      const jib = g.sails.jib;
      for (let j = 1; j < 38; j++) {
        const v = j / 40;
        // Point de la tranche qui croise le plan de l'étai (y = 0) : il doit être en avant.
        for (let i = 0; i < 200; i++) {
          const a = spinnakerPoint(c, s, 0, i / 200, v);
          const b = spinnakerPoint(c, s, 0, (i + 1) / 200, v);
          if (a.y * b.y > 0) continue;
          const stayX = jib.tack.x + ((jib.head.x - jib.tack.x) * (a.z - jib.tack.z)) / (jib.head.z - jib.tack.z);
          expect(a.x - stayX, `awa ${awa}, v ${v}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('l’empannage est continu : la toile ne saute pas quand le tangon change de bord', () => {
    const pose = (side: number): ReturnType<typeof spinnakerPoint> => {
      const s = { ...trimmed(178), side };
      // Le guindant change de bord : on suit le même coin de toile, à tribord.
      return spinnakerPoint(spinnakerCorners(g, s), s, 0, side >= 0 ? 0.2 : 0.8, 0.5);
    };
    const a = pose(0.001);
    const b = pose(-0.001);
    expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.05);
  });
});
