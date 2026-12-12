import { describe, expect, it } from 'vitest';
import { degToRad } from '@/core/units';
import { foilCoefficients, foilForce, type FoilParams } from './foil';

const P: FoilParams = { clMax: 1.5, alphaStall: degToRad(20), stallBlend: degToRad(12), cd0: 0.03, inducedK: 0.1, cn90: 1.3 };

describe('foilCoefficients', () => {
  it('portance maximale au décrochage, puis chute ; traînée croissante', () => {
    const at = (d: number) => foilCoefficients(degToRad(d), P);
    expect(at(0).cl).toBeCloseTo(0);
    expect(at(10).cl).toBeLessThan(at(20).cl);
    expect(at(20).cl).toBeCloseTo(1.5);
    expect(at(45).cl).toBeLessThan(at(20).cl);
    expect(at(90).cl).toBeCloseTo(0, 5);
    expect(at(90).cd).toBeCloseTo(1.3 + 0.03);
    for (let d = 0; d < 75; d += 5) expect(at(d + 5).cd).toBeGreaterThanOrEqual(at(d).cd - 1e-9);
    expect(at(5).stall).toBe(0);
    expect(at(40).stall).toBe(1);
  });

  it('continu (pas de saut à l’entrée du décrochage)', () => {
    for (let d = 0; d < 179; d += 0.5) {
      const a = foilCoefficients(degToRad(d), P);
      const b = foilCoefficients(degToRad(d + 0.5), P);
      expect(Math.abs(b.cl - a.cl)).toBeLessThan(0.1);
      expect(Math.abs(b.cd - a.cd)).toBeLessThan(0.1);
    }
  });
});

describe('foilForce', () => {
  it('voile au près, vent de tribord : effort vers l’avant et vers bâbord', () => {
    // Vent apparent à 30° tribord : l'air va vers l'arrière et vers bâbord.
    const awa = degToRad(30);
    const f = foilForce(-Math.cos(awa) * 5, -Math.sin(awa) * 5, degToRad(-10), 1.225, 20, P);
    expect(f.alpha).toBeCloseTo(degToRad(20));
    expect(f.fx).toBeGreaterThan(0);
    expect(f.fy).toBeLessThan(0);
  });

  it('vent arrière, voile ouverte : poussée vers l’avant par la traînée', () => {
    const f = foilForce(5, 0, degToRad(-80), 1.225, 20, P);
    expect(f.fx).toBeGreaterThan(0);
    expect(f.drag).toBeGreaterThan(f.lift);
  });

  it('quille : s’oppose à la dérive', () => {
    // Bateau qui avance et glisse vers tribord → l'eau arrive de l'avant-tribord.
    const f = foilForce(-2, -0.2, 0, 1000, 1, P);
    expect(f.fy).toBeLessThan(0);
  });
});
