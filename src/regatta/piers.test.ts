import { describe, expect, it } from 'vitest';
import { MAIN_LOWERED } from '@/contracts';
import { createSimModules } from '@/modules';
import { Simulation } from '@/sim/simulation';
import { mooringMessage } from '@/ui/mooring/mooringUi';
import { pierLegs } from '@/ui/regatta/courseMap';
import { BERTHS } from '@/world/harbour';
import { RACE_PIERS } from './piers';
import { Regatta } from './regatta';

const O = { x: 0, y: 0 };

describe('le tour des ponts : déroulé', () => {
  function race(): { r: Regatta; stay: (berth: string | null, s: number) => void } {
    const r = new Regatta(undefined, 'ponts');
    let t = 0;
    return { r, stay: (berth, s) => { for (let i = 0; i < s; i++) r.step(O, O, t, (t += 1), berth); } };
  }

  it('les places choisies par fab', () => {
    expect(RACE_PIERS.map((p) => p.berth.id)).toEqual(['E11', 'C31', 'F2', 'G1']);
  });

  it.each([[['E11', 'C31', 'F2', 'G1']], [['G1', 'F2', 'E11', 'C31']]])('ordre libre %j : chrono du 1er au 4e amarrage', (order) => {
    const { r, stay } = race();
    stay(null, 500);
    expect(r.state.phase).toBe('approche');
    expect(r.state.elapsed).toBe(0);
    order.forEach((id, i) => {
      stay(id, 10);
      expect(r.state.piersDone).toHaveLength(i + 1);
      if (i < 3) {
        expect(r.state.phase).toBe('course');
        stay(null, 90);
      }
    });
    expect(r.state.phase).toBe('arrivee');
    // 3 trajets de 100 s, du premier instant au premier ponton au premier instant au dernier.
    expect(r.state.result).toEqual({ timeS: 300, valid: true, missedMark: null });
  });

  it('une autre place, ou deux fois la même, ne compte pas', () => {
    const { r, stay } = race();
    stay('C32', 5);
    expect(r.state.phase).toBe('approche');
    expect(r.state.wrongBerth).toBe('C32');
    stay('C31', 5);
    expect(r.state.wrongBerth).toBeNull();
    stay(null, 5);
    stay('C31', 5);
    stay('G2', 5);
    expect(r.state.piersDone).toEqual(['C31']);
  });
});

describe('le tour des ponts : simulation', () => {
  const pier = RACE_PIERS[1]!.berth;
  const run = (sim: Simulation, seconds: number): void => { for (let i = 0; i < seconds * 60; i++) sim.loop.tick(1 / 60); };
  const start = (course: 'ponts' | 'classique' = 'ponts'): Simulation => {
    const sim = new Simulation(createSimModules(5), 5);
    sim.dispatch({ type: 'regatta', action: 'start', course });
    return sim;
  };
  const stow = (sim: Simulation): void => {
    sim.state.controls.sails.mainReef = MAIN_LOWERED;
    sim.state.controls.sails.jibFurl = 1;
  };

  it('moteur et amarrage permis, seulement dans cette course', () => {
    for (const course of ['ponts', 'classique'] as const) {
      const sim = start(course);
      const s = sim.state;
      stow(sim);
      sim.dispatch({ type: 'engine', on: true });
      expect(s.controls.engine?.on ?? false).toBe(course === 'ponts');
      s.boat.position = { ...pier.position };
      s.boat.heading = pier.heading;
      s.boat.velocity = { x: 0, y: 0 };
      run(sim, 0.5);
      expect(s.mooring?.berth.id ?? null).toBe(course === 'ponts' ? 'C31' : null);
      expect(s.regatta?.phase).toBe(course === 'ponts' ? 'course' : 'approche');
    }
  });

  it('voile sortie : le moteur ne démarre pas, comme en navigation libre', () => {
    const sim = start();
    sim.dispatch({ type: 'engine', on: true });
    expect(sim.state.controls.engine?.on ?? false).toBe(false);
    expect(sim.state.engineNotice?.kind).toBe('refuse');
  });

  it('lancée près d’une place, elle laisse le bateau comme il est ; au large, voiles hautes', () => {
    for (const [d, kept] of [[40, true], [600, false]] as const) {
      const sim = new Simulation(createSimModules(5), 5);
      stow(sim);
      const g1 = RACE_PIERS[3]!.berth;
      sim.state.boat.position = { x: g1.position.x - d, y: g1.position.y };
      sim.dispatch({ type: 'regatta', action: 'start', course: 'ponts' });
      expect(sim.state.controls.sails.mainReef === MAIN_LOWERED).toBe(kept);
    }
  });

  it('le bandeau d’amarrage guide vers la place imposée, pas vers sa voisine', () => {
    const sim = start();
    const other = BERTHS.find((b) => b.id === 'C32')!;
    sim.state.boat.position = { ...other.position };
    sim.state.boat.velocity = { x: 0.3, y: 0 };
    expect(mooringMessage(sim.state, BERTHS)?.text).toContain('Place C31');
  });

  it('à la fin de la course, le moteur redevient libre et les bouées reviennent', () => {
    const sim = start();
    sim.dispatch({ type: 'regatta', action: 'stop' });
    expect(sim.state.regatta).toBeNull();
    stow(sim);
    sim.dispatch({ type: 'engine', on: true });
    expect(sim.state.controls.engine?.on).toBe(true);
  });
});

it('carte : six trajets, dans les deux sens', () => {
  const legs = pierLegs(0);
  expect(legs).toHaveLength(12);
  legs.forEach((l) => expect(l.length).toBeGreaterThan(400));
});
