import { describe, expect, it } from 'vitest';
import {
  bearingToUnit,
  boatToWorld,
  relativeWindAngle,
  unitToBearing,
  windFromToVector,
  windVectorToFrom,
  worldToBoat,
  worldToThree,
} from './frame';
import { degToRad, kmhToMs, knotsToMs, wrapAnglePi } from './units';

describe('conventions d\'angles', () => {
  it('relèvement 0 = Nord, π/2 = Est', () => {
    expect(bearingToUnit(0).y).toBeCloseTo(1);
    expect(bearingToUnit(Math.PI / 2).x).toBeCloseTo(1);
    expect(unitToBearing({ x: -1, y: 0 })).toBeCloseTo(1.5 * Math.PI);
  });

  it('un vent du Nord souffle vers le Sud', () => {
    const v = windFromToVector(0, 5);
    expect(v.y).toBeCloseTo(-5);
    const back = windVectorToFrom(v);
    expect(back.from).toBeCloseTo(0);
    expect(back.speed).toBeCloseTo(5);
  });

  it('vent venant de tribord = angle relatif positif', () => {
    // Cap Ouest (270°), vent du Nord : il vient de la droite du bateau.
    expect(relativeWindAngle(0, degToRad(270))).toBeCloseTo(Math.PI / 2);
  });

  it('repère bateau aller-retour', () => {
    const h = degToRad(37);
    const v = { x: 3, y: -2 };
    const b = worldToBoat(v, h);
    const w = boatToWorld(b.fwd, b.stbd, h);
    expect(w.x).toBeCloseTo(3);
    expect(w.y).toBeCloseTo(-2);
  });

  it('Nord monde = -Z Three.js', () => {
    expect(worldToThree({ x: 0, y: 10 }).z).toBe(-10);
  });

  it('conversions d\'unités', () => {
    expect(kmhToMs(36)).toBeCloseTo(10);
    expect(knotsToMs(1)).toBeCloseTo(0.5144, 3);
    expect(wrapAnglePi(degToRad(270))).toBeCloseTo(-Math.PI / 2);
  });
});
