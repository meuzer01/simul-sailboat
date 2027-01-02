import { describe, expect, it } from 'vitest';
import { createSimModules } from '@/modules';
import { Simulation } from '@/sim/simulation';
import { msToKmh } from '@/core/units';
import { formatRaceTime } from './regatta';
import { equivalentTime } from './speed';

describe('vitesse de la régate', () => {
  it('équivalent ×2 : moitié du temps, plus 3,5 %', () => {
    expect(formatRaceTime(equivalentTime(28 * 60 + 16, 1))).toBe('14:37,6');
    expect(equivalentTime(856, 2)).toBe(856);
  });

  it('×2 par défaut, ×1 au choix, bloquée pendant la course, vitesse d’avant rendue à la fin', () => {
    const sim = new Simulation(createSimModules(), 1);
    const o = sim.state.options;
    sim.dispatch({ type: 'regatta', action: 'start', speed: 1 });
    expect([o.speedFactor, sim.state.regatta!.speed]).toEqual([1, 1]);
    sim.dispatch({ type: 'toggleOption', option: 'speedFactor' });
    sim.loop.tick(1 / 60);
    expect(o.speedFactor).toBe(1);
    // « Recommencer » en ×2, sans passer par la fin : c'est toujours la vitesse d'avant la régate qui revient.
    sim.dispatch({ type: 'regatta', action: 'start' });
    expect([o.speedFactor, sim.state.regatta!.speed]).toEqual([2, 2]);
    sim.dispatch({ type: 'regatta', action: 'start', speed: 1 });
    sim.dispatch({ type: 'regatta', action: 'stop' });
    expect(o.speedFactor).toBe(2);
  });

  it('tempête : en ×1 elle se lève deux fois plus lentement, donc au même endroit du parcours', () => {
    const windAt = (speed: 1 | 2, seconds: number): number => {
      const sim = new Simulation(createSimModules(1), 1);
      sim.dispatch({ type: 'regatta', action: 'start', course: 'tempete', speed });
      Object.assign(sim.state.regatta!, { phase: 'course', nextMark: 1 });
      sim.state.boat.position = { x: 0, y: 2500 };
      for (let t = 0; t < seconds * 60; t++) sim.loop.tick(1 / 60);
      return msToKmh(sim.state.windSettings.meanSpeed);
    };
    const fast = windAt(2, 20);
    expect(fast).toBeGreaterThan(35);
    expect(windAt(1, 40)).toBeCloseTo(fast, 1);
  }, 30000);
});
