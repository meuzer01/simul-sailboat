import { describe, expect, it } from 'vitest';
import { defaultControls } from '@/contracts';
import { degToRad, kmhToMs, msToKmh, radToDeg } from '@/core/units';
import { createSimModules } from '@/modules';
import { Simulation } from '@/sim/simulation';
import { STORM, raceStorm } from './storm';

const base = { meanSpeed: kmhToMs(20), meanFrom: degToRad(340) };
const at = (min: number) => raceStorm(min * 60, base);

describe('course « tempête » : scénario de fab', () => {
  it('rien ne change avant 9 minutes', () => {
    for (const m of [0, 5, 9]) {
      expect(at(m).sky).toBe(0);
      expect(at(m).sea).toBe(0);
      expect(at(m).meanSpeed).toBeCloseTo(base.meanSpeed, 9);
      expect(at(m).meanFrom).toBeCloseTo(base.meanFrom, 9);
    }
  });
  it('pleine tempête de 10 à 15 minutes : 70 km/h, vent tourné de 70° sens horaire', () => {
    for (const m of [10, 12, 15]) {
      expect(at(m).sky).toBe(1);
      expect(msToKmh(at(m).meanSpeed)).toBeCloseTo(70, 6);
      expect(radToDeg(at(m).meanFrom - base.meanFrom)).toBeCloseTo(70, 6);
    }
    expect(at(12).sea).toBe(1);
  });
  it('à 16 minutes : beau temps, 30 km/h, la nouvelle direction reste ; la mer finit par s’aplatir', () => {
    for (const m of [16, 20, 60]) {
      expect(at(m).sky).toBe(0);
      expect(msToKmh(at(m).meanSpeed)).toBeCloseTo(30, 6);
      expect(radToDeg(at(m).meanFrom - base.meanFrom)).toBeCloseTo(70, 6);
    }
    expect(at(18).sea).toBe(0);
  });
  it('tout est progressif : pas de saut de vent, de ciel ni de mer', () => {
    for (let t = 0; t < 20 * 60; t++) {
      const a = raceStorm(t, base);
      const b = raceStorm(t + 1, base);
      expect(Math.abs(b.meanSpeed - a.meanSpeed)).toBeLessThan(0.4);
      expect(Math.abs(radToDeg(b.meanFrom - a.meanFrom))).toBeLessThan(2);
      expect(Math.abs(b.sky - a.sky)).toBeLessThan(0.03);
      expect(Math.abs(b.sea - a.sea)).toBeLessThan(0.05);
    }
  });
});

describe('course « tempête » dans la simulation', () => {
  function race(spi: boolean): Simulation {
    const sim = new Simulation(createSimModules(1), 1);
    sim.dispatch({ type: 'regatta', action: 'start', course: 'tempete', wind: { fromDeg: 0, speedKmh: 25 }, stormAt: 1 });
    // Seul le temps de course compte ici : on fait comme si la ligne était franchie, bateau au large.
    const r = sim.state.regatta!;
    r.phase = 'course';
    sim.state.boat.position = { x: 0, y: 2500 };
    Object.assign(sim.state.controls, defaultControls());
    if (spi) {
      sim.state.boat.heading = degToRad(180);
      sim.dispatch({ type: 'spinnaker', up: true });
    }
    return sim;
  }
  const run = (sim: Simulation, seconds: number): void => {
    for (let t = 0; t < seconds * 60; t++) sim.loop.tick(1 / 60);
  };

  it('le spi se déchire, ne pousse plus et ne se renvoie pas', () => {
    const sim = race(true);
    run(sim, STORM.transition + 5);
    expect(msToKmh(sim.state.windSettings.meanSpeed)).toBeCloseTo(70, 3);
    expect(sim.state.spinnakerTorn).not.toBeNull();
    expect(sim.state.boat.spinnaker?.torn).toBe(true);
    const force = sim.state.telemetry.spinnaker!.force;
    expect(force).toBeLessThan(400);
    sim.dispatch({ type: 'spinnaker', up: false });
    run(sim, 8);
    expect(sim.state.boat.spinnaker).toBeUndefined();
    sim.dispatch({ type: 'spinnaker', up: true });
    expect(sim.state.controls.sails.spinnaker?.up).toBe(false);
    // Nouvelle course : spi neuf et vent de la semaine.
    sim.dispatch({ type: 'regatta', action: 'start', course: 'tempete', wind: { fromDeg: 0, speedKmh: 25 } });
    expect(sim.state.spinnakerTorn).toBeNull();
    expect(msToKmh(sim.state.windSettings.meanSpeed)).toBeCloseTo(25, 6);
  }, 20000);
  it('spi affalé à temps : rien ne se déchire ; hors tempête, jamais de scénario', () => {
    const sim = race(false);
    run(sim, STORM.transition + 5);
    expect(sim.state.spinnakerTorn).toBeNull();
    sim.dispatch({ type: 'regatta', action: 'stop' });
    expect(sim.state.storm).toBeNull();
    sim.dispatch({ type: 'regatta', action: 'start', course: 'brume' });
    expect(sim.state.storm).toBeNull();
  }, 20000);
});
