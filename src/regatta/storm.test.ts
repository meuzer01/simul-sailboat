import { describe, expect, it } from 'vitest';
import { MAIN_LOWERED } from '@/contracts';
import { degToRad, kmhToMs, msToKmh, radToDeg } from '@/core/units';
import { createSimModules } from '@/modules';
import { Simulation } from '@/sim/simulation';
import { BRUME_COURSE } from './gates';
import { sheetsFor } from './startPlacement';
import { STORM, STORM_START_WIND, raceStorm } from './storm';
import { FLOG_LIMIT, StormDamage } from './stormDamage';
import { tornBubbleHtml } from '@/ui/regatta/startBubble';

const base = { meanSpeed: kmhToMs(25), meanFrom: degToRad(170) };
const turned = (s: { meanFrom: number }): number => radToDeg(s.meanFrom - base.meanFrom);

describe('course « tempête » : scénario de fab', () => {
  it('avant l’entrée, rien ne change', () => {
    expect(raceStorm(null, null, base)).toMatchObject({ sky: 0, sea: 0, tearsSpinnaker: false, full: false, ...base });
  });
  it('70 km/h en 45 s, rotation de 85° en 2 minutes', () => {
    expect(msToKmh(raceStorm(45, null, base).meanSpeed)).toBeCloseTo(70, 6);
    expect(raceStorm(45, null, base)).toMatchObject({ sky: 1, full: true });
    expect(turned(raceStorm(60, null, base))).toBeCloseTo(42.5, 6);
    expect(turned(raceStorm(120, null, base))).toBeCloseTo(85, 6);
    expect(raceStorm(120, null, base).sea).toBe(1);
  });
  it('le spi se déchire à partir de 60 km/h', () => {
    for (let t = 0; t <= 60; t += 0.5) {
      const now = raceStorm(t, null, base);
      expect(now.tearsSpinnaker).toBe(msToKmh(now.meanSpeed) >= 60);
    }
  });
  it('après la sortie : 25 km/h en 45 s, la direction reste ; la mer finit par s’aplatir', () => {
    const calm = raceStorm(345, 45, base);
    expect(calm).toMatchObject({ sky: 0, full: false, tearsSpinnaker: false });
    expect(msToKmh(calm.meanSpeed)).toBeCloseTo(25, 6);
    expect(turned(calm)).toBeCloseTo(85, 6);
    expect(raceStorm(440, 140, base).sea).toBe(0);
  });
  it.each([20, 300])('tout est progressif, même sorti après %i s', (stay) => {
    const at = (t: number) => raceStorm(t, t < stay ? null : t - stay, base);
    for (let t = 0; t < 600; t++) {
      const [a, b] = [at(t), at(t + 1)];
      expect(Math.abs(msToKmh(b.meanSpeed - a.meanSpeed))).toBeLessThan(1.6);
      expect(Math.abs(turned(b) - turned(a))).toBeLessThan(1.5);
      expect(Math.abs(b.sky - a.sky)).toBeLessThan(0.04);
      expect(Math.abs(b.sea - a.sea)).toBeLessThan(0.05);
    }
  });
});

describe('voiles déchirées', () => {
  const flog = (d: StormDamage, seconds: number, luffing: number, full = true) => {
    for (let t = 0; t < seconds; t++) if (d.step('main', full, { luffing, area: 17 }, 1)) return t;
    return null;
  };
  it('15 s de faseyement au vent maximum', () => {
    expect(flog(new StormDamage(), 14, 1)).toBeNull();
    expect(flog(new StormDamage(), 40, 1)).toBe(FLOG_LIMIT);
    expect(flog(new StormDamage(), 100, 1, false)).toBeNull();
    expect(flog(new StormDamage(), 100, 0.2)).toBeNull();
  });
  it('une voile qui reporte se repose', () => {
    const d = new StormDamage();
    flog(d, 12, 1);
    flog(d, 7, 0);
    expect(d.flogged.main).toBe(0);
  });
});

describe('course « tempête » dans la simulation', () => {
  const north = BRUME_COURSE.marks.find((m) => m.id === STORM.mark)!.position;
  /** Course lancée, bouée Est passée, bateau à `d` m au sud de la bouée Nord. */
  function race(d: number, jibFurl = 0.5): Simulation {
    const sim = new Simulation(createSimModules(1), 1);
    sim.dispatch({ type: 'regatta', action: 'start', course: 'tempete' });
    Object.assign(sim.state.regatta!, { phase: 'course', nextMark: 1 });
    Object.assign(sim.state.controls.sails, { jibFurl, mainReef: 3 });
    put(sim, d);
    return sim;
  }
  const put = (sim: Simulation, d: number): void => void (sim.state.boat.position = { x: north.x, y: north.y - d });
  /** Avance en gardant le bateau sur place. */
  const run = (sim: Simulation, seconds: number, d: number): void => {
    for (let t = 0; t < seconds * 60; t++) {
      put(sim, d);
      sim.loop.tick(1 / 60);
    }
  };
  const kmh = (sim: Simulation): number => msToKmh(sim.state.windSettings.meanSpeed);

  it('part au 170° à 25 km/h ; entre à 1100 m, sort à 900 m après la bouée', () => {
    const sim = race(1130);
    expect(radToDeg(sim.state.windSettings.meanFrom)).toBeCloseTo(STORM_START_WIND.fromDeg, 6);
    run(sim, 5, 1130);
    expect(kmh(sim)).toBeCloseTo(25, 6);
    run(sim, 50, 1090);
    expect(kmh(sim)).toBeCloseTo(70, 6);
    // Bouée pas encore passée : s'éloigner ne suffit pas.
    run(sim, 20, 1000);
    expect(kmh(sim)).toBeCloseTo(70, 6);
    sim.state.regatta!.nextMark = 2;
    run(sim, 5, 880);
    expect(kmh(sim)).toBeCloseTo(70, 6);
    run(sim, 47, 910);
    expect(kmh(sim)).toBeCloseTo(25, 6);
    expect(sim.state.boat.tornSails).toBeUndefined();
  }, 30000);

  it('bouée Est pas encore passée : pas de tempête', () => {
    const sim = race(800);
    sim.state.regatta!.nextMark = 0;
    run(sim, 5, 800);
    expect(kmh(sim)).toBeCloseTo(25, 6);
  }, 20000);

  it('génois à 100 % dans le vent maximum, bien réglé : il tient 15 s ; roulé un peu avant, il ne se déchire pas', () => {
    const sail = (sim: Simulation, seconds: number): void => {
      for (let t = 0; t < seconds * 60; t++) {
        put(sim, 1090);
        // Au travers, écoute juste bordée : il ne faseye pas.
        sim.state.boat.heading = sim.state.wind.from - Math.PI / 2;
        sim.state.controls.sails.jibSheet = sheetsFor(sim.state.specs, sim.state.telemetry.apparentWindAngle || 1).jib;
        sim.loop.tick(1 / 60);
      }
    };
    const start = (): Simulation => {
      const sim = race(1090, 0);
      sim.state.controls.sails.mainReef = MAIN_LOWERED;
      sail(sim, 52);
      expect(sim.state.storm?.full).toBe(true);
      expect(sim.state.boat.tornSails).toBeUndefined();
      return sim;
    };
    const kept = start();
    sail(kept, 12);
    expect(kept.state.boat.tornSails).toEqual({ jib: true });
    expect(kept.state.sailTorn).toMatchObject({ sail: 'jib', cause: 'toile' });
    expect(tornBubbleHtml(kept.state.sailTorn, kept.state.simTime)).toContain('déroulé à 100 %');
    const furled = start();
    furled.state.controls.sails.jibFurl = 0.3;
    sail(furled, 40);
    expect(furled.state.boat.tornSails).toBeUndefined();
  }, 30000);

  it('voiles qui faseyent 15 s au vent maximum : les deux se déchirent, une seule bulle', () => {
    const sim = race(1090, 0.5);
    const face = (seconds: number): void => {
      for (let t = 0; t < seconds * 60; t++) {
        put(sim, 1090);
        sim.state.boat.heading = sim.state.wind.from;
        sim.loop.tick(1 / 60);
      }
    };
    face(50);
    expect(sim.state.boat.tornSails).toBeUndefined();
    face(15);
    expect(sim.state.boat.tornSails).toEqual({ main: true, jib: true });
    expect(sim.state.sailTorn).toMatchObject({ sail: 'both', cause: 'faseyement' });
    expect(tornBubbleHtml(sim.state.sailTorn, sim.state.simTime)).toContain('Vos voiles ont faseyé trop longtemps');
    expect(tornBubbleHtml(sim.state.sailTorn, sim.state.simTime + 13)).toBe('');
    sim.dispatch({ type: 'regatta', action: 'start', course: 'tempete' });
    expect(sim.state.boat.tornSails).toBeUndefined();
    expect(sim.state.sailTorn).toBeNull();
  }, 20000);

  it('spi en l’air : il se déchire ; affalé, le génois revient en entier', () => {
    const sim = race(1090, 0);
    sim.state.boat.heading = degToRad(335);
    // Grand-voile affalée : sans barreur ni réglages, elle faseyerait et se déchirerait aussi.
    sim.state.controls.sails.mainReef = MAIN_LOWERED;
    sim.dispatch({ type: 'spinnaker', up: true });
    run(sim, 45, 1090);
    expect(sim.state.spinnakerTorn).not.toBeNull();
    sim.dispatch({ type: 'spinnaker', up: false });
    run(sim, 12, 1090);
    expect(sim.state.boat.spinnaker).toBeUndefined();
    expect(sim.state.controls.sails.jibFurl).toBeCloseTo(0, 2);
    expect(sim.state.boat.tornSails).toBeUndefined();
    sim.dispatch({ type: 'spinnaker', up: true });
    expect(sim.state.controls.sails.spinnaker?.up).toBe(false);
    sim.dispatch({ type: 'regatta', action: 'stop' });
    expect(sim.state.storm).toBeNull();
    expect(sim.state.spinnakerTorn).toBeNull();
  }, 20000);
});
