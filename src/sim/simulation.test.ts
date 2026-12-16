import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { createSimModules } from '@/modules';
import { LAKE_WIND_DEFAULTS } from '@/contracts';

describe('Simulation', () => {
  it('démarre à 30 km/h, direction tirée autour du Nord', () => {
    for (let seed = 1; seed < 50; seed++) {
      const { windSettings } = new Simulation(createSimModules(), seed).state;
      expect(windSettings.meanSpeed * 3.6).toBeCloseTo(30, 6);
      const off = Math.min(windSettings.meanFrom, 2 * Math.PI - windSettings.meanFrom);
      expect(off).toBeLessThanOrEqual(LAKE_WIND_DEFAULTS.fromSpread + 1e-9);
    }
  });

  it('prend et largue les ris (0 à 3, puis 4 = GV affalée), effet immédiat', () => {
    const sim = new Simulation(createSimModules(), 3);
    const reef = () => sim.state.controls.sails.mainReef;
    expect(reef()).toBe(0);
    sim.dispatch({ type: 'reef', delta: -1 });
    expect(reef()).toBe(0);
    for (let i = 0; i < 3; i++) sim.dispatch({ type: 'reef', delta: 1 });
    expect(reef()).toBe(3);
    // Un appui de plus après le 3e ris : GV affalée ; on ne va pas plus loin.
    for (let i = 0; i < 3; i++) sim.dispatch({ type: 'reef', delta: 1 });
    expect(reef()).toBe(4);
    sim.dispatch({ type: 'reef', delta: -1 });
    expect(reef()).toBe(3);
    sim.dispatch({ type: 'reef', value: 1 });
    expect(reef()).toBe(1);
    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    expect(reef()).toBe(0);
  });

  it('régate : vent verrouillé à 30 km/h du Nord et ×2 imposé, puis vent d’avant rendu', () => {
    const sim = new Simulation(createSimModules(), 7);
    sim.dispatch({ type: 'wind', patch: { meanSpeed: 3, meanFrom: 1 } });
    sim.dispatch({ type: 'toggleOption', option: 'speedFactor' });
    sim.loop.tick(1 / 60);
    const before = { ...sim.state.windSettings };
    expect(sim.state.options.speedFactor).toBe(1);

    sim.dispatch({ type: 'regatta', action: 'start' });
    expect(sim.state.regatta?.phase).toBe('approche');
    expect(sim.state.windLocked).toBe(true);
    expect(sim.state.windSettings.meanSpeed * 3.6).toBeCloseTo(30, 6);
    expect(sim.state.windSettings.meanFrom).toBe(0);
    expect(sim.state.options.speedFactor).toBe(2);
    sim.dispatch({ type: 'wind', patch: { meanSpeed: 1 } });
    sim.dispatch({ type: 'randomizeWind' });
    sim.dispatch({ type: 'toggleOption', option: 'speedFactor' });
    for (let i = 0; i < 30; i++) sim.loop.tick(1 / 60);
    expect(sim.state.windSettings.meanSpeed * 3.6).toBeCloseTo(30, 6);
    expect(sim.state.options.speedFactor).toBe(2);
    expect(sim.state.regatta!.lineDistance).toBeGreaterThan(50);

    sim.dispatch({ type: 'regatta', action: 'stop' });
    expect(sim.state.regatta).toBeNull();
    expect(sim.state.windLocked).toBe(false);
    expect(sim.state.windSettings).toEqual(before);
  });

  it('régate du challenge : vent de la semaine imposé (55 km/h de 225°)', () => {
    const sim = new Simulation(createSimModules(), 7);
    sim.dispatch({ type: 'regatta', action: 'start', wind: { fromDeg: 225, speedKmh: 55 } });
    expect(sim.state.windLocked).toBe(true);
    expect(sim.state.windSettings.meanSpeed * 3.6).toBeCloseTo(55, 6);
    expect(sim.state.windSettings.meanFrom).toBeCloseTo((225 * Math.PI) / 180, 9);
    for (let i = 0; i < 30; i++) sim.loop.tick(1 / 60);
    expect(sim.state.windSettings.meanSpeed * 3.6).toBeCloseTo(55, 6);
  });

  it('est reproductible à graine égale', () => {
    const a = new Simulation(createSimModules(), 42);
    const b = new Simulation(createSimModules(), 42);
    for (const s of [a, b]) {
      s.state.controls.rudder = 0.5;
      for (let i = 0; i < 120; i++) s.loop.tick(1 / 60);
    }
    expect(a.state.boat).toEqual(b.state.boat);
    expect(a.state.windSettings).toEqual(b.state.windSettings);
  });

  it('applique les commandes de vent et de réinitialisation au pas suivant', () => {
    const sim = new Simulation(createSimModules(), 7);
    sim.dispatch({ type: 'wind', patch: { meanSpeed: 4, meanFrom: Math.PI, gustiness: 0, shiftAmplitude: 0 } });
    sim.state.controls.rudder = 1;
    sim.loop.tick(1 / 60);
    expect(sim.state.wind.speed).toBe(4);
    expect(sim.state.wind.from).toBe(Math.PI);
    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    expect(sim.state.controls.rudder).toBe(0);
  });

  it('active les réglages avancés à la demande', () => {
    const sim = new Simulation(createSimModules(), 7);
    expect(sim.state.controls.sails.advanced).toBeUndefined();
    sim.dispatch({ type: 'options', patch: { advancedControls: true } });
    sim.loop.tick(1 / 60);
    expect(sim.state.controls.sails.advanced).toBeDefined();
  });

  it('pause immédiate', () => {
    const sim = new Simulation(createSimModules(), 7);
    sim.dispatch({ type: 'pause' });
    const t = sim.state.simTime;
    sim.loop.tick(0.2);
    expect(sim.state.simTime).toBe(t);
  });

  it('tourne 5 minutes avec la vraie physique sans valeur aberrante', () => {
    const sim = new Simulation(createSimModules(), 2026);
    for (let i = 0; i < 300 * 60; i++) {
      sim.state.controls.rudder = Math.sin(i / 600) * 0.3;
      sim.loop.tick(1 / 60);
    }
    const b = sim.state.boat;
    for (const v of [b.position.x, b.position.y, b.heading, b.heel, b.velocity.x, b.velocity.y]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(b.heel)).toBeLessThan(Math.PI / 2);
    expect(sim.state.telemetry.apparentWindSpeed).toBeGreaterThan(0);
  });
});

describe('facteur de déplacement (vitesse ×2)', () => {
  it('double la distance parcourue sans changer la vitesse affichée', () => {
    const run = (factor: number) => {
      const sim = new Simulation(createSimModules(5), 5);
      sim.dispatch({ type: 'options', patch: { speedFactor: factor } });
      sim.dispatch({ type: 'wind', patch: { meanSpeed: 5, meanFrom: 0, gustiness: 0, shiftAmplitude: 0 } });
      const p0 = { ...sim.state.boat.position };
      for (let i = 0; i < 120 * 20; i++) sim.loop.tick(1 / 120);
      const d = Math.hypot(sim.state.boat.position.x - p0.x, sim.state.boat.position.y - p0.y);
      return { d, v: sim.state.telemetry.speedThroughWater };
    };
    const a = run(1);
    const b = run(2);
    expect(a.d).toBeGreaterThan(5);
    expect(b.d / a.d).toBeGreaterThan(1.6);
    expect(b.v).toBeCloseTo(a.v, 0);
  });

  it('touche V : alterne entre ×1 et ×2', () => {
    const sim = new Simulation(createSimModules(), 1);
    expect(sim.state.options.speedFactor).toBe(2);
    sim.dispatch({ type: 'toggleOption', option: 'speedFactor' });
    sim.loop.tick(1 / 60);
    expect(sim.state.options.speedFactor).toBe(1);
    sim.dispatch({ type: 'toggleOption', option: 'showTrack' });
    sim.loop.tick(1 / 60);
    expect(sim.state.options.showTrack).toBe(false);
  });
});

describe('Simulation : départ lancé', () => {
  it('le voilier part à 2 nœuds, droit devant (au lancement et après R)', async () => {
    const { START_SPEED_KNOTS } = await import('./simulation');
    const { msToKnots } = await import('@/core/units');
    const sim = new Simulation(createSimModules(), 3);
    const speed = () => msToKnots(Math.hypot(sim.state.boat.velocity.x, sim.state.boat.velocity.y));
    expect(speed()).toBeCloseTo(START_SPEED_KNOTS, 6);
    for (let i = 0; i < 600; i++) sim.loop.tick(1 / 60);
    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    expect(speed()).toBeGreaterThan(1.5);
  });
});
