import { describe, expect, it } from 'vitest';
import type { BoatState } from '@/contracts';
import { bearingToUnit, windFromToVector } from '@/core/frame';
import { Rng } from '@/core/rng';
import { degToRad, kmhToMs, radToDeg, wrapAnglePi } from '@/core/units';
import { createSimModules, fishingFleet } from '@/modules';
import { OPEN_WATER } from '@/physics/harness';
import { GATES } from '@/regatta/gates';
import { Simulation } from '@/sim/simulation';
import { trialStart } from '@/sim/trialStart';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { GATE_BOAT_ID, GateTraffic, LOOP_LENGTH, gateLoops, onLoop } from './gateBoats';
import { GhostTraffic } from './ghostBoat';

const none = { boats: [], step: () => {} };
const gate = GATES[1]!;
const axis = bearingToUnit(degToRad(gate.headingDeg));
const WINDS = Array.from({ length: 24 }, (_, i) => i * 15);
const far: BoatState = {
  position: { x: 0, y: 0 }, velocity: { x: 0, y: 0 }, heading: 0, yawRate: 0, heel: 0, heelRate: 0,
  sailAngles: { main: 0, jib: 0 }, rudderAngle: 0,
};
const input = (deg: number, kmh: number, course?: 'portes' | 'classique', dt = 1 / 20) => {
  const v = kmhToMs(kmh);
  const from = degToRad(deg);
  const wind = { from, speed: v, velocity: windFromToVector(from, v) };
  return { dt, simTime: 0, windAt: () => wind, player: far, advanceFactor: 2, regatta: !!course, course };
};

describe('voiliers gêneurs devant la porte Est', () => {
  it('eau libre sur tout le trajet, sans mordre sur la porte, par tous les vents', () => {
    const lake = getForetOrientLake();
    const fishing = [1, 2, 3, 4, 5, 6].flatMap((seed) => fishingFleet(seed).map((f) => f.position));
    for (const deg of WINDS) {
      for (const [n, loop] of gateLoops(gate, degToRad(deg)).entries()) {
        for (let s = 0; s < LOOP_LENGTH; s += 15) {
          const { position: p } = onLoop(loop, s);
          expect(lake.depthAt(p)).toBeGreaterThan(4);
          expect(lake.shoreDistance!(p)).toBeGreaterThan(60);
          expect(Math.min(...fishing.map((f) => Math.hypot(p.x - f.x, p.y - f.y)))).toBeGreaterThan(20);
          // Distance restant à faire jusqu'à la porte : jamais dedans ; la troisième boucle est derrière.
          const before = (gate.centre.x - p.x) * axis.x + (gate.centre.y - p.y) * axis.y;
          expect(n === 2 ? -before : before).toBeGreaterThan(8);
          for (const b of [gate.a, gate.b]) expect(Math.hypot(p.x - b.x, p.y - b.y)).toBeGreaterThan(25);
        }
      }
    }
  });

  it.each(WINDS)('vent du %i° : cinq voiliers coupent la route, sans se toucher ni rester face au vent', (deg) => {
    const t = new GateTraffic(none);
    const i = input(deg, 30, 'portes');
    let crossings = 0;
    let exits = 0;
    let closest = Infinity;
    const side: number[] = [];
    for (let k = 0; k < 400 / i.dt; k++) {
      t.step(i);
      t.boats.forEach((b, n) => {
        const p = b.state.position;
        const now = Math.sign((p.x - gate.centre.x) * axis.y - (p.y - gate.centre.y) * axis.x);
        if (side[n] !== undefined && side[n] !== now) {
          if (n < 4) crossings++;
          else exits++;
          // Angle avec la route du joueur : toujours un vrai croisement.
          const a = Math.abs(Math.sin(b.state.heading - degToRad(gate.headingDeg)));
          expect(a).toBeGreaterThan(Math.sin(degToRad(35)));
          expect(Math.abs(radToDeg(wrapAnglePi(degToRad(deg) - b.state.heading)))).toBeGreaterThan(44);
        }
        side[n] = now;
        for (const o of t.boats.slice(n + 1)) closest = Math.min(closest, Math.hypot(p.x - o.state.position.x, p.y - o.state.position.y));
      });
    }
    expect(t.boats).toHaveLength(5);
    expect(closest).toBeGreaterThan(20);
    // Sur les 300 m d'approche (une cinquantaine de secondes), on en croise au moins un ou deux.
    expect(400 / crossings).toBeLessThan(30);
    expect(exits).toBeGreaterThan(2);
  });

  it('seulement pendant une régate « portes », fantôme compris', () => {
    const t = new GhostTraffic(new GateTraffic(none), OPEN_WATER, new Rng(1), { normal: false, regatta: true });
    const list = t.boats;
    const ids = (): number[] => list.map((b) => b.id).sort();
    t.step(input(0, 30));
    expect(ids()).toEqual([]);
    t.step(input(0, 30, 'classique'));
    expect(ids()).toEqual([100]);
    t.step(input(0, 30, 'portes'));
    expect(ids()).toEqual([100, 101, 102, 103, 104, 105]);
    t.step(input(0, 30, 'classique'));
    expect(ids()).toEqual([100]);
  });

  it('un voilier coulé reste sur place, le suivant s’arrête avant lui', () => {
    const t = new GateTraffic(none);
    const i = input(0, 30, 'portes');
    t.step(i);
    t.sink(GATE_BOAT_ID);
    const at = { ...t.boats[0]!.state.position };
    for (let k = 0; k < 200 / i.dt; k++) t.step(i);
    expect(t.boats[0]!.state.position).toEqual(at);
    const p = t.boats[1]!.state.position;
    expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeGreaterThan(8);
  });

  it('départ d’essai : régate partie, voilier à 300 m de la porte, R recommence', () => {
    const sim = new Simulation(createSimModules(3), 3);
    expect(trialStart(sim, 'porte-b', 270)).toBe(true);
    const check = (): void => {
      const s = sim.state;
      expect(s.regatta?.course).toBe('portes');
      expect(s.regatta?.phase).toBe('course');
      expect(Math.hypot(s.boat.position.x - gate.centre.x, s.boat.position.y - gate.centre.y)).toBeCloseTo(300, -1);
    };
    check();
    for (let k = 0; k < 20 * 60; k++) sim.loop.tick(1 / 60);
    expect(sim.state.traffic.filter((b) => b.pattern === 'porte')).toHaveLength(5);
    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    check();
    expect(sim.state.regatta!.elapsed).toBeLessThan(1);
  });
});
