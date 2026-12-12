import { describe, expect, it } from 'vitest';
import { Simulation } from './simulation';
import { createSimModules } from '@/modules';
import { LAKE_WIND_DEFAULTS } from '@/contracts';

describe('Simulation (avec bouchons)', () => {
  it('tire un vent de départ conforme aux réglages du lac', () => {
    for (let seed = 1; seed < 50; seed++) {
      const { windSettings } = new Simulation(createSimModules(), seed).state;
      expect(windSettings.meanSpeed).toBeGreaterThanOrEqual(LAKE_WIND_DEFAULTS.speedMin);
      expect(windSettings.meanSpeed).toBeLessThanOrEqual(LAKE_WIND_DEFAULTS.speedMax);
      const off = Math.min(windSettings.meanFrom, 2 * Math.PI - windSettings.meanFrom);
      expect(off).toBeLessThanOrEqual(LAKE_WIND_DEFAULTS.fromSpread + 1e-9);
    }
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
    sim.dispatch({ type: 'wind', patch: { meanSpeed: 4, meanFrom: Math.PI } });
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
});
