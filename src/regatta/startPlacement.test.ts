import { describe, expect, it } from 'vitest';
import { bearingToUnit } from '@/core/frame';
import { degToRad, msToKnots, radToDeg, wrapAnglePi } from '@/core/units';
import { createSimModules } from '@/modules';
import { Simulation } from '@/sim/simulation';
import { LINE_CENTRE, lineSide } from './course';
import { courseFor } from './gates';
import { CLOSE_HAULED, PLACE_DISTANCE, startPlacement } from './startPlacement';

const distance = (p: { x: number; y: number }): number => Math.hypot(p.x - LINE_CENTRE.x, p.y - LINE_CENTRE.y);

describe('place de départ', () => {
  it('à 90 m, du côté départ, cap sur la ligne : à l’est en classique, à l’ouest en brume et tempête', () => {
    for (const [id, heading] of [['classique', 270], ['brume', 90], ['tempete', 90]] as const) {
      const c = courseFor(id);
      const p = startPlacement(c, 0);
      expect(distance(p.position)).toBeCloseTo(PLACE_DISTANCE, 6);
      expect(lineSide(c, p.position)).toBeLessThan(0);
      expect(radToDeg(p.heading)).toBeCloseTo(heading, 6);
      expect(p.closeHauled).toBe(false);
    }
  });
  it('vent de face : au près, du bord qui s’écarte le moins de la ligne', () => {
    const p = startPlacement(courseFor('classique'), degToRad(290));
    expect(p.closeHauled).toBe(true);
    expect(wrapAnglePi(p.heading - degToRad(290))).toBeCloseTo(-CLOSE_HAULED, 6);
  });
  it('place occupée par un autre bateau : décalée, toujours à 90 m', () => {
    const c = courseFor('classique');
    const first = startPlacement(c, 0).position;
    const p = startPlacement(c, 0, [first]).position;
    expect(distance(p)).toBeCloseTo(PLACE_DISTANCE, 6);
    expect(Math.hypot(p.x - first.x, p.y - first.y)).toBeGreaterThanOrEqual(45);
  });

  it('sans toucher à rien, le bateau garde de la vitesse et ne part pas dans le vent, par tous les vents', () => {
    const slow: string[] = [];
    for (const course of ['classique', 'brume'] as const) {
      for (const speedKmh of [15, 30, 55, 70]) {
        for (let fromDeg = 0; fromDeg < 360; fromDeg += 30) {
          const sim = new Simulation(createSimModules(3), 3);
          sim.dispatch({ type: 'regatta', action: 'start', course, wind: { fromDeg, speedKmh } });
          const { boat } = sim.state;
          const u = bearingToUnit(boat.heading);
          expect(msToKnots(boat.velocity.x * u.x + boat.velocity.y * u.y)).toBeCloseTo(3, 6);
          let min = Infinity;
          // Jusqu'à la ligne : au-delà, sans personne à la barre, il finirait sur la bouée ou le comité.
          for (let i = 0; i < 12 * 60 && !(sim.state.regatta!.lineDistance <= 20); i++) {
            sim.loop.tick(1 / 60);
            min = Math.min(min, msToKnots(sim.state.telemetry.speedThroughWater));
          }
          if (min < 1.5) slow.push(`${course} ${fromDeg}° ${speedKmh} km/h : ${min.toFixed(2)} nd`);
        }
      }
    }
    expect(slow).toEqual([]);
  }, 60000);
});
