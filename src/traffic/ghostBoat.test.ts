import { describe, expect, it } from 'vitest';
import type { BoatState } from '@/contracts';
import { bearingToUnit, windFromToVector } from '@/core/frame';
import { Rng } from '@/core/rng';
import { degToRad, kmhToMs, knotsToMs, wrapAnglePi } from '@/core/units';
import { createSimModules } from '@/modules';
import { OPEN_WATER } from '@/physics/harness';
import { REGATTA_COURSE } from '@/regatta/course';
import { Simulation } from '@/sim/simulation';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { GHOST_ID, GhostTraffic } from './ghostBoat';

const none = { boats: [], step: () => {} };
const wind = { from: 0, speed: kmhToMs(30), velocity: windFromToVector(0, kmhToMs(30)) };
const DT = 1 / 30;

/** Fait naviguer un joueur scripté (cap en fonction du temps) et observe le fantôme. */
function escort(seconds: number, headingDeg: (t: number, p: BoatState) => number, seed: number, world = OPEN_WATER, knots = 6, start = { x: 0, y: 0 }) {
  const traffic = new GhostTraffic(none, world, new Rng(seed), { normal: true, regatta: true });
  const player: BoatState = {
    position: { ...start }, velocity: { x: 0, y: 0 }, heading: 0, yawRate: 0, heel: 0, heelRate: 0,
    sailAngles: { main: 0, jib: 0 }, rudderAngle: 0,
  };
  const r = { encounters: 0, closest: Infinity, farthest: 0, inIrons: 0, minShore: Infinity, inZone: 0, tacks: 0, ahead: 0 };
  let abeam = 0;
  let lastCross = 0;
  let lastHeading = 0;
  let tack = 0;
  for (let t = 0; t < seconds; t += DT) {
    player.heading = degToRad(headingDeg(t, player));
    const u = bearingToUnit(player.heading);
    const v = knotsToMs(knots);
    player.velocity = { x: u.x * v, y: u.y * v };
    player.position.x += u.x * v * DT * 2;
    player.position.y += u.y * v * DT * 2;
    traffic.step({ dt: DT, simTime: t, windAt: () => wind, player, advanceFactor: 2 });
    const g = traffic.boats[0]!.state;
    const dx = g.position.x - player.position.x;
    const dy = g.position.y - player.position.y;
    const d = Math.hypot(dx, dy);
    r.closest = Math.min(r.closest, d);
    if (t > 200) r.farthest = Math.max(r.farthest, d);
    // Croisement : le fantôme coupe la route du joueur à moins de 250 m (une fois par minute au plus).
    // Quand c'est le joueur qui change de cap, sa ligne de cap balaie le fantôme : ce n'est pas un croisement.
    const now = Math.sign(dx * u.y - dy * u.x);
    if (now !== abeam && Math.abs(player.heading - lastHeading) < 0.005 && d < 250 && t - lastCross > 60) {
      r.encounters++;
      if (dx * u.x + dy * u.y > 0) r.ahead++;
      lastCross = t;
    }
    abeam = now;
    lastHeading = player.heading;
    const twa = wrapAnglePi(wind.from - g.heading);
    if (Math.abs(twa) > degToRad(40) && Math.sign(twa) !== tack) {
      tack = Math.sign(twa);
      r.tacks++;
    }
    if (Math.abs(twa) < degToRad(35)) r.inIrons += DT;
    if (world !== OPEN_WATER) {
      r.minShore = Math.min(r.minShore, world.shoreDistance!(g.position));
      if (world.zoneAt!(g.position)) r.inZone++;
    }
  }
  return r;
}

describe('voilier fantôme : croisements avec le joueur', () => {
  const routes: [string, (t: number) => number, number][] = [
    ['travers', () => 90, 7],
    ['portant', () => 200, 6],
    ['près', () => 50, 5],
    ['louvoyage du joueur', (t) => (Math.floor(t / 150) % 2 ? 48 : -48), 5],
    ['joueur arrêté', () => 90, 0],
  ];
  it.each(routes)('%s : un croisement toutes les 5 minutes environ, sans collision', (_name, heading, knots) => {
    let encounters = 0;
    let ahead = 0;
    const out = [];
    for (const seed of [1, 2, 3]) {
      const r = escort(3600, heading, seed, OPEN_WATER, knots);
      out.push(r);
      encounters += r.encounters;
      ahead += r.ahead;
      expect(r.closest).toBeGreaterThan(10);
      expect(r.farthest).toBeLessThan(800);
      // Il ne reste jamais planté face au vent : il ne fait que le traverser en virant.
      expect(r.inIrons).toBeLessThan(r.tacks * 10 + 10);
    }
    if (process.env.GHOST_LOG) console.log(_name, out);
    const every = (3 * 3600) / encounters;
    // Un joueur qui louvoie lui-même coupe aussi la route du fantôme : un peu plus de croisements.
    expect(every).toBeGreaterThan(_name.startsWith('louvoyage') ? 200 : 240);
    expect(every).toBeLessThan(360);
    expect(ahead).toBeGreaterThan(0);
  }, 30_000); // 3 h simulées : plus de 5 s sur une machine de CI chargée
});

describe('voilier fantôme : sur le lac', () => {
  it('suit deux tours du parcours de régate sans toucher la rive ni entrer dans une zone', () => {
    const lake = getForetOrientLake();
    const marks = [...REGATTA_COURSE.marks.map((m) => ({
      x: m.position.x + m.outward.x * 25,
      y: m.position.y + m.outward.y * 25,
    })), { x: REGATTA_COURSE.lineA.x, y: (REGATTA_COURSE.lineA.y + REGATTA_COURSE.lineB.y) / 2 }];
    for (const seed of [1, 2]) {
      let i = 0;
      const r = escort(2400, (_t, p) => {
        const m = marks[i % marks.length]!;
        const dx = m.x - p.position.x;
        const dy = m.y - p.position.y;
        if (Math.hypot(dx, dy) < 15) i++;
        return (Math.atan2(dx, dy) * 180) / Math.PI;
      }, seed, lake, 6, { x: marks[3]!.x, y: marks[3]!.y });
      if (process.env.GHOST_LOG) console.log('lac', i, r);
      expect(r.minShore).toBeGreaterThan(5);
      expect(r.inZone).toBe(0);
      expect(r.closest).toBeGreaterThan(10);
      expect(r.encounters).toBeGreaterThanOrEqual(4);
      expect(r.encounters).toBeLessThanOrEqual(12);
    }
  }, 30_000);
});

describe('voilier fantôme : activation', () => {
  const run = (sim: Simulation, s: number) => {
    for (let i = 0; i < s * 60; i++) sim.loop.tick(1 / 60);
  };
  const present = (sim: Simulation) => sim.state.traffic.some((b) => b.id === GHOST_ID);

  it('désactivé par défaut, et les autres voiliers ne changent pas quand il est là', () => {
    const a = new Simulation(createSimModules(5), 5);
    const b = new Simulation(createSimModules(5, { normal: true, regatta: false }), 5);
    run(a, 1);
    run(b, 1);
    expect(present(a)).toBe(false);
    expect(present(b)).toBe(true);
    expect(b.state.traffic.slice(0, 10).map((x) => x.state.position)).toEqual(a.state.traffic.map((x) => x.state.position));
  });
  it('un interrupteur par mode : apparaît ou disparaît au lancement et à la fin de la régate', () => {
    for (const modes of [{ normal: true, regatta: false }, { normal: false, regatta: true }]) {
      const sim = new Simulation(createSimModules(5, modes), 5);
      run(sim, 1);
      expect(present(sim)).toBe(modes.normal);
      sim.dispatch({ type: 'regatta', action: 'start' });
      run(sim, 1);
      expect(present(sim)).toBe(modes.regatta);
      sim.dispatch({ type: 'regatta', action: 'stop' });
      run(sim, 1);
      expect(present(sim)).toBe(modes.normal);
    }
  });
  it('coulé il reste sur place, puis repart près du joueur à la nouvelle partie', () => {
    const modules = createSimModules(5, { normal: true, regatta: true });
    const sim = new Simulation(modules, 5);
    run(sim, 1);
    const g = sim.state.traffic.find((b) => b.id === GHOST_ID)!;
    modules.traffic!.sink!(GHOST_ID);
    const at = { ...g.state.position };
    run(sim, 2);
    expect(g.state.position).toEqual(at);
    sim.dispatch({ type: 'reset' });
    run(sim, 2);
    expect(g.state.velocity.x ** 2 + g.state.velocity.y ** 2).toBeGreaterThan(0.1);
  });
});
