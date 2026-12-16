import { describe, expect, it } from 'vitest';
import { knotsToMs } from '@/core/units';
import type { WorldQuery } from '@/contracts';
import { FIRST_265 } from '@/contracts';
import { OPEN_WATER, steadyWind, DT } from '@/physics/harness';
import { SailboatPhysics } from '@/physics/sailboatPhysics';
import { defaultControls } from '@/contracts';
import { Simulation } from './simulation';
import { createSimModules } from '@/modules';

/** Le voilier, lancé à `kn` nœuds vers le cap `heading`, avance dans `world` jusqu'à s'arrêter. */
function runInto(world: WorldQuery, kn: number): SailboatPhysics {
  const physics = new SailboatPhysics();
  const s = physics.createInitialState(FIRST_265, world);
  s.heading = -Math.PI / 2; // vers l'ouest (x décroissant)
  s.velocity = { x: -knotsToMs(kn), y: 0 };
  for (let i = 0; i < 120 * 20 && !physics.grounded; i++) {
    physics.step(s, { dt: DT, simTime: i * DT, specs: FIRST_265, controls: defaultControls(), wind: steadyWind(0, 5), world });
  }
  return physics;
}

describe('échouage', () => {
  it('haut-fond (de l’eau mais moins que le tirant d’eau) : échouage', () => {
    const shoal: WorldQuery = { ...OPEN_WATER, depthAt: (p) => (p.x > -30 ? 5 : 1), isNavigable: (p, d) => (p.x > -30 ? 5 : 1) > d };
    const ph = runInto(shoal, 5);
    expect(ph.grounded).toBe(true);
    expect(ph.stranded).toBe(true);
  });

  it('ouvrage (ponton, digue : profondeur ≤ 0) : simple arrêt, pas d’échouage', () => {
    const pier: WorldQuery = { ...OPEN_WATER, depthAt: (p) => (p.x > -30 ? 5 : -1), isNavigable: (p, d) => (p.x > -30 ? 5 : -1) > d };
    const ph = runInto(pier, 5);
    expect(ph.grounded).toBe(true);
    expect(ph.stranded).toBe(false);
  });

  it('sur le lac : la partie s’arrête, la régate est perdue (abandon), « Relancer » remet tout à zéro', () => {
    const modules = createSimModules(3);
    const sim = new Simulation(modules, 3);
    const lake = modules.world;
    sim.dispatch({ type: 'regatta', action: 'start' });
    sim.loop.tick(1 / 60);
    const s = sim.state;
    // Point d'eau profonde (grand bassin sud, loin du port), cap droit sur la rive la plus proche.
    let p = { x: -1350, y: 50 };
    for (let k = 0; k < 400 && lake.depthAt(p) > 4; k++) {
      const n = lake.shoreNormal!(p);
      p = { x: p.x - n.x * 5, y: p.y - n.y * 5 };
    }
    const n = lake.shoreNormal!(p);
    s.boat.position = { x: p.x + n.x * 30, y: p.y + n.y * 30 };
    s.boat.heading = Math.atan2(-n.x, -n.y);
    s.boat.velocity = { x: -n.x * knotsToMs(5), y: -n.y * knotsToMs(5) };
    for (let i = 0; i < 60 * 30 && !s.stranded; i++) sim.loop.tick(1 / 60);
    expect(s.stranded).not.toBeNull();
    expect(s.stranded!.depth).toBeLessThanOrEqual(FIRST_265.draft);
    expect(s.regatta?.phase).toBe('perdue');
    expect(s.regatta?.lostReason).toContain('Échouage');
    const at = { ...s.boat.position };
    for (let i = 0; i < 120; i++) sim.loop.tick(1 / 60);
    expect(s.boat.position).toEqual(at);

    sim.dispatch({ type: 'regatta', action: 'stop' });
    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    expect(s.stranded).toBeNull();
    expect(s.regatta).toBeNull();
  });

  it('touche R confirmée pendant la régate : abandon (course perdue)', () => {
    const modules = createSimModules(4);
    const sim = new Simulation(modules, 4);
    sim.dispatch({ type: 'regatta', action: 'start' });
    sim.loop.tick(1 / 60);
    (sim.state.regatta as { phase: string }).phase = 'course';
    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    expect(sim.state.regatta?.phase).toBe('perdue');
    expect(sim.state.regatta?.lostReason).toContain('Abandon');
  });
});
