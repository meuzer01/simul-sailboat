import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_LOWERED } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import { kmhToMs, msToKnots, radToDeg, wrapAnglePi } from '@/core/units';
import { createSimModules } from '@/modules';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { KeyboardInput } from '@/ui/keyboardInput';
import { allSailsDown } from './sailStowing';
import { Simulation } from './simulation';

/** Bateau arrêté au large, voiles affalées, cap au nord, vent régulier venant de `fromDeg`. */
function motorboat(windKmh: number, fromDeg = 0): Simulation {
  const sim = new Simulation(createSimModules(5), 5);
  const s = sim.state;
  sim.dispatch({ type: 'wind', patch: { meanSpeed: kmhToMs(windKmh), meanFrom: (fromDeg * Math.PI) / 180, gustiness: 0, shiftAmplitude: 0 } });
  s.boat.position = { x: -1500, y: 2500 };
  s.boat.velocity = { x: 0, y: 0 };
  s.boat.heading = 0;
  s.controls.sails.mainReef = MAIN_LOWERED;
  s.controls.sails.jibFurl = 1;
  return sim;
}
function start(sim: Simulation, throttle: number): void {
  sim.dispatch({ type: 'engine', on: true });
  sim.state.controls.engine!.throttle = throttle;
}
const run = (sim: Simulation, seconds: number, each?: () => void): void => {
  for (let i = 0; i < seconds * 60; i++) {
    each?.();
    sim.loop.tick(1 / 60);
  }
};
const knots = (sim: Simulation): number => msToKnots(sim.state.telemetry.speedThroughWater);

describe('moteur', () => {
  it('avance et recule, sans dépasser 3 nœuds, et tient tête au vent', () => {
    for (const [wind, from, min] of [[2, 0, 2.8], [30, 0, 2.7], [30, 180, 2.8], [60, 0, 2.3]] as const) {
      const sim = motorboat(wind, from);
      start(sim, 1);
      let top = 0;
      run(sim, 40, () => (top = Math.max(top, knots(sim))));
      expect(top, `vent ${wind}`).toBeLessThanOrEqual(3.01);
      expect(knots(sim), `vent ${wind}`).toBeGreaterThan(min);
    }
    const back = motorboat(20);
    start(back, -1);
    run(back, 40);
    expect(knots(back)).toBeLessThan(-2.5);
    expect(knots(back)).toBeGreaterThan(-3.01);
  });

  it('le démarreur tourne avant que l’hélice pousse, et le moteur arrêté ne pousse plus', () => {
    const sim = motorboat(2);
    start(sim, 1);
    run(sim, 1);
    expect(sim.state.boat.engine?.running).toBe(false);
    expect(Math.abs(knots(sim))).toBeLessThan(0.1);
    run(sim, 25);
    expect(knots(sim)).toBeGreaterThan(2.5);
    sim.dispatch({ type: 'engine' });
    run(sim, 90);
    expect(sim.state.boat.engine).toBeUndefined();
    expect(knots(sim)).toBeLessThan(1.2);
  });

  it('petit régime : on tient une vitesse de manœuvre sous 0,2 nœud, et on casse l’erre en arrière', () => {
    const sim = motorboat(5);
    start(sim, 0.1);
    run(sim, 60);
    expect(knots(sim)).toBeGreaterThan(0);
    expect(knots(sim)).toBeLessThan(0.3);
    const stop = motorboat(5);
    start(stop, 1);
    run(stop, 30);
    let time = 0;
    stop.state.controls.engine!.throttle = -1;
    while (knots(stop) > 0.2 && time < 60) {
      run(stop, 0.5);
      time += 0.5;
    }
    expect(time).toBeLessThan(20);
  });

  it('se dirige à l’arrêt grâce à l’hélice, et tient son cap vent de travers', () => {
    const sim = motorboat(5);
    start(sim, 1);
    sim.state.controls.rudder = 1;
    run(sim, 12);
    expect(radToDeg(wrapAnglePi(sim.state.boat.heading))).toBeGreaterThan(30);
    const cross = motorboat(30, 90);
    start(cross, 1);
    run(cross, 60, () => {
      const b = cross.state.boat;
      cross.state.controls.rudder = Math.max(-1, Math.min(1, -4 * wrapAnglePi(b.heading) - 3 * b.yawRate));
    });
    expect(Math.abs(radToDeg(wrapAnglePi(cross.state.boat.heading)))).toBeLessThan(10);
    expect(knots(cross)).toBeGreaterThan(2);
  });

  it('sous voiles, il ne pousse ni ne freine au-delà de 3 nœuds', () => {
    const speed = (engine: boolean): number => {
      const sim = motorboat(30, 90);
      sim.state.controls.sails = { mainSheet: 0.4, jibSheet: 0.4, jibFurl: 0, mainReef: 0 };
      if (engine) start(sim, 1);
      run(sim, 40, () => { sim.state.controls.rudder = Math.max(-1, Math.min(1, -4 * wrapAnglePi(sim.state.boat.heading) - 3 * sim.state.boat.yawRate)); });
      return knots(sim);
    };
    expect(speed(false)).toBeGreaterThan(5);
    expect(Math.abs(speed(true) - speed(false))).toBeLessThan(0.2);
  });

  it('bute contre un ouvrage, puis se dégage en marche arrière', () => {
    const lake = getForetOrientLake();
    // Du milieu du port, on cherche un cap qui bute sur un quai ou un ponton (à sec).
    const from = lake.spawn.position;
    const wall = Array.from({ length: 72 }, (_, i) => (i * Math.PI) / 36).find((h) => {
      const u = bearingToUnit(h);
      for (let r = 0; r < 150; r += 0.5) {
        const p = { x: from.x + u.x * r, y: from.y + u.y * r };
        if (lake.depthAt(p) <= 0) return r > 10;
        if (!lake.isNavigable(p, 1.5)) return false;
      }
      return false;
    });
    expect(wall).toBeDefined();
    const sim = motorboat(2);
    const s = sim.state;
    s.boat.position = { ...from };
    s.boat.heading = wall!;
    start(sim, 0.4);
    run(sim, 90);
    expect(s.stranded).toBeNull();
    const at = { ...s.boat.position };
    run(sim, 2);
    expect(Math.hypot(s.boat.position.x - at.x, s.boat.position.y - at.y)).toBeLessThan(0.1);
    s.controls.engine!.throttle = -0.5;
    run(sim, 10);
    expect(Math.hypot(s.boat.position.x - at.x, s.boat.position.y - at.y)).toBeGreaterThan(3);
  });

  it('interdit en régate : coupé au départ, et il ne redémarre pas', () => {
    const sim = motorboat(20);
    start(sim, 1);
    run(sim, 3);
    sim.dispatch({ type: 'regatta', action: 'start' });
    expect(sim.state.controls.engine).toBeUndefined();
    expect(sim.state.boat.engine).toBeUndefined();
    expect(allSailsDown(sim.state.controls.sails)).toBe(false);
    sim.dispatch({ type: 'engine' });
    expect(sim.state.controls.engine?.on ?? false).toBe(false);
    sim.dispatch({ type: 'regatta', action: 'stop' });
    sim.dispatch({ type: 'engine' });
    expect(sim.state.controls.engine!.on).toBe(true);
  });

  it('pas de fenêtre « face au vent » au moteur', () => {
    const sim = motorboat(30);
    sim.state.controls.sails.mainReef = 0;
    start(sim, 0);
    run(sim, 10);
    expect(sim.state.inIrons).toBeNull();
  });
});

describe('affaler toutes les voiles', () => {
  it('affale tout, puis remet la voilure d’avant', () => {
    const sim = motorboat(10, 60);
    const sails = sim.state.controls.sails;
    sails.mainReef = 1;
    sails.jibFurl = 0.3;
    sim.dispatch({ type: 'sails' });
    run(sim, 4);
    expect(allSailsDown(sails)).toBe(true);
    sim.dispatch({ type: 'sails' });
    run(sim, 4);
    expect(sails.mainReef).toBe(1);
    expect(sails.jibFurl).toBeCloseTo(0.3, 5);
  });

  it('un second appui pendant la manœuvre rehisse', () => {
    const sim = motorboat(10, 60);
    const sails = sim.state.controls.sails;
    sails.mainReef = 0;
    sails.jibFurl = 0;
    sim.dispatch({ type: 'sails' });
    run(sim, 1);
    sim.dispatch({ type: 'sails' });
    run(sim, 3);
    expect(sails).toMatchObject({ mainReef: 0, jibFurl: 0 });
  });

  it('sous spi : le spi rentre, le génois reste enroulé puis revient', () => {
    const sim = motorboat(15, 180);
    const sails = sim.state.controls.sails;
    sails.mainReef = 0;
    sails.jibFurl = 0;
    sim.dispatch({ type: 'spinnaker', up: true });
    run(sim, 12);
    expect(sails.jibFurl).toBeGreaterThan(0.9);
    sim.dispatch({ type: 'sails' });
    run(sim, 12);
    expect(sim.state.boat.spinnaker).toBeUndefined();
    expect(allSailsDown(sails)).toBe(true);
    sim.dispatch({ type: 'sails', up: true });
    run(sim, 4);
    expect(sails).toMatchObject({ mainReef: 0, jibFurl: 0 });
  });
});

describe('manette au clavier', () => {
  const listeners = new Map<string, (e: unknown) => void>();
  beforeEach(() => {
    vi.stubGlobal('HTMLElement', class {});
    vi.stubGlobal('window', { addEventListener: (n: string, f: (e: unknown) => void) => listeners.set(n, f), removeEventListener: () => {} });
  });
  afterEach(() => vi.unstubAllGlobals());
  const key = (type: 'keydown' | 'keyup', k: string): void => listeners.get(type)!({ key: k, target: null, repeat: false, preventDefault: () => {} });

  it('reste où on la laisse et s’arrête au point mort tant qu’on ne relâche pas', () => {
    const sim = motorboat(5);
    const input = new KeyboardInput();
    input.attach(null as never, sim);
    const c = sim.state.controls;
    const hold = (k: string, seconds: number): void => {
      key('keydown', k);
      for (let t = 0; t < seconds * 60; t++) input.update(1 / 60, c);
      key('keyup', k);
      input.update(1 / 60, c);
    };
    hold('ArrowUp', 1);
    expect(c.engine).toBeUndefined(); // moteur arrêté : les flèches n'agissent pas
    key('keydown', 'g');
    expect(c.engine).toEqual({ on: true, throttle: 0 });
    hold('ArrowUp', 1);
    expect(c.engine!.throttle).toBeCloseTo(0.6, 1);
    hold('ArrowDown', 3);
    expect(c.engine!.throttle).toBe(0);
    hold('ArrowDown', 3);
    expect(c.engine!.throttle).toBe(-1);
  });
});
