import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { chooseSide } from './inIrons';
import { createSimModules } from '@/modules';
import { OPEN_WATER } from '@/physics/harness';
import { kmhToMs, knotsToMs, radToDeg, wrapAnglePi } from '@/core/units';
import { MAIN_LOWERED } from '@/contracts';

/** Bateau arrêté presque face au vent, voiles bordées, en eau libre. */
function stopped(windKmh: number, seed = 1): Simulation {
  const sim = new Simulation({ ...createSimModules(seed), world: OPEN_WATER, traffic: undefined, fishing: [] }, seed);
  sim.dispatch({ type: 'wind', patch: { meanSpeed: kmhToMs(windKmh) } });
  sim.loop.tick(1 / 60);
  const s = sim.state;
  s.boat.heading = wrapAnglePi(s.wind.from + (seed % 2 ? 0.03 : -0.03));
  s.boat.velocity = { x: 0, y: 0 };
  s.boat.yawRate = 0;
  s.controls.sails.mainSheet = 0.05;
  s.controls.sails.jibSheet = 0.1;
  return sim;
}

/** Avance (temps réel) jusqu'à la condition ; renvoie la durée réelle, ou Infinity. */
function until(sim: Simulation, cond: () => boolean, max = 60): number {
  for (let t = 0; t < max; t += 1 / 60) {
    if (cond()) return t;
    sim.loop.tick(1 / 60);
  }
  return Infinity;
}

const knots = (sim: Simulation): number => sim.state.telemetry.speedThroughWater / knotsToMs(1);

describe('face au vent et sans vitesse', () => {
  it('prévient sous 0,3 nœud, avant que le bateau recule, une seule fois', () => {
    for (const wind of [20, 30, 50]) {
      const sim = stopped(wind);
      const { boat } = sim.state;
      boat.velocity = { x: Math.sin(boat.heading) * knotsToMs(2), y: Math.cos(boat.heading) * knotsToMs(2) };
      expect(until(sim, () => knots(sim) < 0.35)).toBeLessThan(60);
      expect(sim.state.inIrons).toBeNull();
      expect(until(sim, () => sim.state.inIrons !== null)).toBeLessThan(3);
      expect(knots(sim)).toBeLessThan(0.3);
      expect(knots(sim)).toBeGreaterThan(wind <= 30 ? 0 : -0.5);
      const first = sim.state.inIrons;
      until(sim, () => false, 20);
      expect(sim.state.inIrons).toBe(first);
    }
  });

  it.each([12, 20, 30])('un virement de bord normal par %i km/h n’ouvre pas la fenêtre', (wind) => {
    for (const rudder of [1, 0.35]) {
      const sim = stopped(wind);
      const s = sim.state;
      const twa = (): number => radToDeg(s.telemetry.trueWindAngle);
      s.boat.heading = s.wind.from + (50 * Math.PI) / 180;
      s.boat.velocity = { x: Math.sin(s.boat.heading) * knotsToMs(2.5), y: Math.cos(s.boat.heading) * knotsToMs(2.5) };
      s.controls.sails.mainSheet = 0.25;
      s.controls.sails.jibSheet = 0.2;
      // Prise de vitesse au près, bâbord amures, puis virement.
      until(sim, () => {
        s.controls.rudder = Math.max(-1, Math.min(1, (50 + twa()) / 12 - 1.5 * s.boat.yawRate));
        return false;
      }, 30);
      const tacked = until(sim, () => {
        s.controls.rudder = -rudder;
        return twa() > 42;
      }, 30);
      expect(tacked).toBeLessThan(30);
      expect(s.inIrons).toBeNull();
    }
  });

  it('ne dit rien en route normale, en régate, ni toutes voiles rentrées', () => {
    const race = stopped(30);
    race.dispatch({ type: 'regatta', action: 'start' });
    race.state.boat.heading = race.state.wind.from;
    race.state.boat.velocity = { x: 0, y: 0 };
    expect(until(race, () => race.state.inIrons !== null, 15)).toBe(Infinity);

    const bare = stopped(30);
    bare.state.controls.sails.mainReef = MAIN_LOWERED;
    bare.state.controls.sails.jibFurl = 1;
    expect(until(bare, () => bare.state.inIrons !== null, 15)).toBe(Infinity);

    const sailing = new Simulation(createSimModules(3), 3);
    sailing.state.boat.heading = sailing.state.wind.from + Math.PI / 2;
    expect(until(sailing, () => sailing.state.inIrons !== null, 5)).toBe(Infinity);
  });

  it.each([5, 10, 20, 30, 50, 70])('manœuvre automatique par %i km/h : le bateau repart et continue seul', (wind) => {
    for (const seed of [1, 2, 3, 4]) {
      const sim = stopped(wind, seed);
      until(sim, () => sim.state.inIrons !== null);
      sim.dispatch({ type: 'rescue', action: 'start' });
      const t = until(sim, () => sim.state.rescue === null);
      expect(t).toBeLessThan(wind < 10 ? 50 : 25);
      expect(sim.state.inIrons).toBeNull();
      expect(sim.loop.timeScale).toBe(1);
      expect(Math.abs(radToDeg(sim.state.telemetry.trueWindAngle))).toBeGreaterThan(45);
      const v = knots(sim);
      expect(v).toBeGreaterThan(Math.min(3, (wind / 1.852) * 0.3) * 0.7);
      // Main rendue barre au centre : le bateau ne se remet pas face au vent.
      sim.state.controls.rudder = 0;
      until(sim, () => false, 8);
      expect(sim.state.inIrons).toBeNull();
      expect(knots(sim)).toBeGreaterThan(v * 0.8);
    }
  });

  it('reprendre la barre, réinitialiser ou lancer une régate arrêtent la manœuvre', () => {
    for (const stop of [
      (s: Simulation) => s.dispatch({ type: 'rescue', action: 'stop' }),
      (s: Simulation) => s.dispatch({ type: 'reset' }),
      (s: Simulation) => s.dispatch({ type: 'regatta', action: 'start' }),
    ]) {
      const sim = stopped(10);
      until(sim, () => sim.state.inIrons !== null);
      sim.dispatch({ type: 'rescue', action: 'start' });
      expect(sim.loop.timeScale).toBeGreaterThan(1);
      stop(sim);
      sim.loop.tick(1 / 60);
      expect(sim.state.rescue).toBeNull();
      expect(sim.loop.timeScale).toBe(1);
    }
  });

  it('fonctionne sur le vrai lac, avec les autres voiliers et les barques', () => {
    const sim = new Simulation(createSimModules(2), 2);
    sim.loop.tick(1 / 60);
    sim.dispatch({ type: 'rescue', action: 'start' });
    expect(sim.state.rescue?.phase).toBe('ecarter');
  });

  it('repart du côté dégagé', () => {
    const shoreEast = { ...OPEN_WATER, isNavigable: (p: { x: number }) => p.x < 50 };
    expect(chooseSide(1, { x: 0, y: 0 }, 0, OPEN_WATER, 1.5, [])).toBe(1);
    expect(chooseSide(1, { x: 0, y: 0 }, 0, shoreEast, 1.5, [])).toBe(-1);
    expect(chooseSide(-1, { x: 0, y: 0 }, 0, OPEN_WATER, 1.5, [{ x: -87, y: 50 }])).toBe(1);
  });
});
