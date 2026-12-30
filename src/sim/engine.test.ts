import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAIN_LOWERED, allSailsDown } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import { kmhToMs, msToKnots, radToDeg, wrapAnglePi } from '@/core/units';
import { createSimModules } from '@/modules';
import { WAVE_BREAKER } from '@/world/port';
import { engineNoticeText } from '@/ui/engine/engineNotice';
import { KeyboardInput } from '@/ui/keyboardInput';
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

  it('refuse de démarrer tant qu’une voile est un peu sortie, et dit laquelle', () => {
    const sim = motorboat(10, 60);
    const s = sim.state;
    for (const [patch, sails] of [[{ mainReef: 3 }, ['main']], [{ jibFurl: 0.97 }, ['jib']], [{ mainReef: 0, jibFurl: 0 }, ['main', 'jib']]] as const) {
      Object.assign(s.controls.sails, { mainReef: MAIN_LOWERED, jibFurl: 1 }, patch);
      sim.dispatch({ type: 'engine' });
      expect(s.controls.engine?.on ?? false).toBe(false);
      expect(s.engineNotice).toEqual({ kind: 'refuse', sails });
    }
    Object.assign(s.controls.sails, { mainReef: MAIN_LOWERED, jibFurl: 1 });
    sim.dispatch({ type: 'engine' });
    expect(s.controls.engine!.on).toBe(true);
    expect(s.engineNotice).toBeNull();
  });

  it('ressortir une voile, même le spi, coupe le moteur', () => {
    const out: ((sim: Simulation) => void)[] = [
      (sim) => sim.dispatch({ type: 'reef', delta: -1 }),
      (sim) => (sim.state.controls.sails.jibFurl = 0.9),
      (sim) => sim.dispatch({ type: 'spinnaker', up: true }),
    ];
    for (const [i, sailOut] of out.entries()) {
      const sim = motorboat(10, 180);
      start(sim, 1);
      run(sim, 4);
      expect(sim.state.boat.engine?.running).toBe(true);
      sailOut(sim);
      run(sim, 0.1);
      expect(sim.state.controls.engine).toEqual({ on: false, throttle: 0 });
      expect(sim.state.engineNotice).toEqual({ kind: 'coupe', sails: [(['main', 'jib', 'spinnaker'] as const)[i]] });
    }
  });

  it('bute contre un ouvrage, puis se dégage en marche arrière', () => {
    // Face au milieu du brise-vague du port, à 30 m.
    const w = WAVE_BREAKER;
    const wall = Math.atan2(-w.dir.y, w.dir.x);
    const u = bearingToUnit(wall);
    const from = { x: w.root.x + (w.dir.x * w.length) / 2 - 30 * u.x, y: w.root.y + (w.dir.y * w.length) / 2 - 30 * u.y };
    const sim = motorboat(2);
    const s = sim.state;
    s.boat.position = from;
    s.boat.heading = wall;
    start(sim, 0.4);
    run(sim, 60);
    // L'étrave touche le ponton.
    expect(Math.hypot(s.boat.position.x - from.x, s.boat.position.y - from.y)).toBeGreaterThan(20);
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
    Object.assign(sim.state.controls.sails, { mainReef: MAIN_LOWERED, jibFurl: 1 });
    sim.dispatch({ type: 'engine' });
    expect(sim.state.controls.engine!.on).toBe(true);
  });

  it('pas de fenêtre « face au vent » au moteur', () => {
    const sim = motorboat(30);
    start(sim, 0);
    run(sim, 10);
    expect(sim.state.controls.engine!.on).toBe(true);
    expect(sim.state.inIrons).toBeNull();
  });

  it('messages : les touches sur ordinateur, pas sur téléphone', () => {
    const n = { kind: 'refuse', sails: ['main', 'jib'] } as const;
    expect(engineNoticeText({ ...n, sails: [...n.sails] }, true)).toContain('la grand-voile (P) et le génois (D)');
    expect(engineNoticeText({ ...n, sails: [...n.sails] }, false)).not.toContain('(');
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

  it('P puis D rangent toute la toile', () => {
    const sim = motorboat(5);
    const c = sim.state.controls;
    Object.assign(c.sails, { mainReef: 0, jibFurl: 0 });
    const input = new KeyboardInput();
    input.attach(null as never, sim);
    for (let i = 0; i < 4; i++) key('keydown', 'p');
    key('keydown', 'd');
    for (let t = 0; t < 6 * 60; t++) input.update(1 / 60, c);
    expect(allSailsDown(c.sails)).toBe(true);
  });
});
