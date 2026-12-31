import { LINE_CENTRE } from '@/regatta/course';
import { describe, expect, it } from 'vitest';
import { MAIN_LOWERED, type Berth } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import { kmhToMs, knotsToMs, radToDeg, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import { createSimModules } from '@/modules';
import { mooringMessage } from '@/ui/mooring/mooringUi';
import { BERTHS } from '@/world/harbour';
import { StatsRecorder } from '@/stats/recorder';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { Simulation } from './simulation';
import { trialStart } from './trialStart';

const lake = getForetOrientLake();

/**
 * Voilier voiles affalées, devant la place `b`, à `out` m de son centre du côté d'où l'on arrive.
 * `astern` : il y entre en marche arrière. Le long d'un ponton, il arrive du large, bien aligné.
 */
function approach(b: Berth, astern: boolean, out: number, knots: number, windKmh = 1): Simulation {
  const sim = new Simulation(createSimModules(5), 5);
  const s = sim.state;
  sim.dispatch({ type: 'wind', patch: { meanSpeed: kmhToMs(windKmh), gustiness: 0, shiftAmplitude: 0 } });
  sim.dispatch({ type: 'options', patch: { speedFactor: 1 } });
  s.controls.sails.mainReef = MAIN_LOWERED;
  s.controls.sails.jibFurl = 1;
  // Direction d'entrée : vers le ponton pour un catway, vers la rive pour un quai (son cap pointe au large).
  const inward = b.kind === 'catway' ? b.heading : wrapAngle2Pi(b.heading + Math.PI);
  const u = bearingToUnit(inward);
  s.boat.position = { x: b.position.x - u.x * out, y: b.position.y - u.y * out };
  s.boat.heading = astern ? wrapAngle2Pi(inward + Math.PI) : inward;
  s.boat.velocity = { x: u.x * knotsToMs(knots), y: u.y * knotsToMs(knots) };
  return sim;
}
const run = (sim: Simulation, seconds: number, each?: () => boolean | void): void => {
  for (let i = 0; i < seconds * 60; i++) {
    if (each?.()) return;
    sim.loop.tick(1 / 60);
  }
};
const toBerth = (sim: Simulation, b: Berth): number => Math.hypot(sim.state.boat.position.x - b.position.x, sim.state.boat.position.y - b.position.y);

describe('amarrage', () => {
  it('les 10 places choisies par fab', () => {
    expect(BERTHS.map((b) => b.id).sort()).toEqual(['A3', 'B2', 'B4', 'C31', 'C32', 'E11', 'F1', 'F2', 'G1', 'G2']);
  });

  for (const b of BERTHS) {
    for (const astern of [false, true]) {
      it(`${b.id}, ${astern ? 'en marche arrière' : 'en marche avant'} : on entre, on s'amarre, on repart`, () => {
        const sim = approach(b, astern, 14, 0);
        const s = sim.state;
        const way = astern ? -1 : 1;
        const stats = new StatsRecorder();
        const record = () => stats.sample(s, 1 / 60);
        sim.dispatch({ type: 'engine', on: true });
        // Le pilote vise 0,6 nœud, puis freine à l'hélice à 1,5 m du but.
        run(sim, 90, () => {
          record();
          const u = bearingToUnit(s.boat.heading);
          const along = (s.boat.velocity.x * u.x + s.boat.velocity.y * u.y) * way;
          s.controls.engine!.throttle = toBerth(sim, b) > 1.5 ? way * (along < knotsToMs(0.6) ? 0.3 : 0) : -way * 0.3;
          // Tout droit, le long de l'axe de la place.
          s.controls.rudder = -way * 2 * wrapAnglePi(s.boat.heading - (Math.abs(wrapAnglePi(s.boat.heading - b.heading)) < 1.57 ? b.heading : b.heading + Math.PI));
          return s.mooring !== null;
        });
        expect(s.wreck).toBeNull();
        expect(s.stranded).toBeNull();
        expect(s.mooring?.berth.id).toBe(b.id);
        run(sim, 20, record);
        expect(stats.summary()).toMatchObject({ engineStarts: 1, dockings: 1 });
        expect(toBerth(sim, b)).toBeLessThan(0.01);
        const gap = Math.abs(radToDeg(wrapAnglePi(s.boat.heading - b.heading)));
        // En catway, étrave au ponton en marche avant ; le long d'un quai, c'est l'inverse (on arrive du large).
        expect(gap).toBeCloseTo(astern === (b.kind === 'catway') ? 180 : 0, 3);
        expect(s.telemetry.speedThroughWater).toBe(0);
        expect(s.inIrons).toBeNull();
        // Départ par où l'on est venu.
        s.controls.rudder = 0;
        run(sim, 40, () => void (s.controls.engine!.throttle = -way * 0.4));
        expect(s.wreck).toBeNull();
        expect(s.stranded).toBeNull();
        expect(s.mooring).toBeNull();
        expect(toBerth(sim, b)).toBeGreaterThan(10);
      });
    }
  }

  it('amarré par grand vent, voiles hautes et sans moteur, le voilier ne bouge pas', () => {
    const b = BERTHS.find((x) => x.id === 'C31')!;
    const sim = approach(b, false, 0.5, 0, 50);
    run(sim, 1);
    expect(sim.state.mooring?.berth.id).toBe('C31');
    sim.state.controls.sails.mainReef = 0;
    sim.state.controls.sails.jibFurl = 0;
    run(sim, 60);
    expect(toBerth(sim, b)).toBeLessThan(0.01);
    expect(mooringMessage(sim.state, BERTHS)?.text).toContain('rangez les voiles, démarrez le moteur');
  });

  it('trop vite dans la place, on ne s’amarre pas ; hors des places non plus', () => {
    const b = BERTHS.find((x) => x.id === 'E11')!;
    const sim = approach(b, false, 0, 0.5);
    run(sim, 0.1);
    expect(sim.state.mooring).toBeNull();
    const away = approach(b, false, 20, 0);
    run(away, 2);
    expect(away.state.mooring).toBeNull();
  });

  it('lancer une régate ou recommencer libère le voilier', () => {
    const b = BERTHS.find((x) => x.id === 'G1')!;
    for (const cmd of [{ type: 'reset' }, { type: 'regatta', action: 'start' }] as const) {
      const sim = approach(b, false, 0, 0);
      run(sim, 1);
      expect(sim.state.mooring).not.toBeNull();
      sim.dispatch(cmd);
      run(sim, 1);
      expect(sim.state.mooring).toBeNull();
      // Reparti du point de départ, ou posé à 90 m de la ligne pour la régate (procédure de départ).
      const [from, max] = cmd.type === 'reset' ? [lake.spawn.position, 20] : [LINE_CENTRE, 100];
      expect(Math.hypot(sim.state.boat.position.x - from.x, sim.state.boat.position.y - from.y)).toBeLessThan(max);
    }
  });
});

describe('départ d’essai', () => {
  it('près de la Picarde : en eau libre, voiles rangées, et encore après une réinitialisation', () => {
    const sim = new Simulation(createSimModules(5), 5);
    expect(trialStart(sim, 'picarde')).toBe(true);
    for (let k = 0; k < 2; k++) {
      expect(sim.state.stranded).toBeNull();
      const p = sim.state.boat.position;
      expect(lake.isNavigable(p, 1.5)).toBe(true);
      expect(toBerth(sim, BERTHS.find((b) => b.id === 'G1')!)).toBeLessThan(60);
      run(sim, 15);
      expect(sim.state.stranded).toBeNull();
      sim.dispatch({ type: 'engine', on: true });
      expect(sim.state.controls.engine?.on).toBe(true);
      sim.dispatch({ type: 'reset' });
      run(sim, 0.1);
    }
  });
});

describe('chocs à quai', () => {
  const pontoon = BERTHS.find((x) => x.id === 'C31')!;
  const hit = (knots: number, turn = 0): Simulation => {
    const sim = approach(pontoon, false, 1.2, knots);
    sim.state.boat.heading = wrapAngle2Pi(sim.state.boat.heading + turn);
    run(sim, 4, () => sim.state.lastCollision !== null);
    return sim;
  };

  it('au-delà de 1,5 nœud le voilier coule ; en dessous, un choc et rien d’autre', () => {
    const fast = hit(1.9).state;
    expect(fast.wreck?.kind).toBe('ponton');
    const slow = hit(1);
    expect(slow.state.wreck).toBeNull();
    expect(slow.state.lastCollision?.outcome).toBe('choc');
    expect(slow.state.lastCollision!.speedKnots).toBeGreaterThan(0.3);
    run(slow, 5);
    expect(slow.state.wreck).toBeNull();
  });

  it('un catway et un bateau à quai comptent aussi', () => {
    for (const kind of ['catway', 'amarre'] as const) {
      const o = lake.docks.find((d) => d.kind === kind && lake.shoreDistance({ x: d.position.x, y: d.position.y }) < 0)!;
      const u = bearingToUnit(o.heading);
      const sim = approach(pontoon, false, 30, 0);
      const s = sim.state;
      // Par le bout, côté allée : l'opposé du ponton le plus proche.
      const ends = [1, -1].map((k) => ({ k, p: { x: o.position.x + u.x * k * 12, y: o.position.y + u.y * k * 12 } }));
      const free = ends.find((e) => lake.shoreDistance(e.p) > 0)!;
      s.boat.position = free.p;
      s.boat.heading = wrapAngle2Pi(o.heading + (free.k > 0 ? Math.PI : 0));
      s.boat.velocity = { x: -u.x * free.k * knotsToMs(2.5), y: -u.y * free.k * knotsToMs(2.5) };
      run(sim, 10, () => s.lastCollision !== null);
      expect(s.lastCollision?.kind, kind).toBe(kind);
      expect(s.wreck, kind).not.toBeNull();
    }
  });

  it('moteur à fond contre le ponton, la coque ne le traverse jamais', () => {
    const sim = approach(pontoon, false, 1.2, 0.4);
    const s = sim.state;
    sim.dispatch({ type: 'engine', on: true });
    let worst = Infinity;
    run(sim, 30, () => {
      if (s.controls.engine) s.controls.engine.throttle = 1;
      s.controls.rudder = 1;
      const u = bearingToUnit(s.boat.heading);
      for (const k of [-3.9, 0, 3.9]) {
        const p = { x: s.boat.position.x + u.x * k, y: s.boat.position.y + u.y * k };
        for (const o of lake.docks) {
          const w = bearingToUnit(o.heading);
          const dx = p.x - o.position.x;
          const dy = p.y - o.position.y;
          const t = Math.max(-o.halfLength, Math.min(o.halfLength, dx * w.x + dy * w.y));
          worst = Math.min(worst, Math.hypot(dx - w.x * t, dy - w.y * t) - o.radius);
        }
      }
    });
    expect(worst).toBeGreaterThan(-0.1);
  });
});
