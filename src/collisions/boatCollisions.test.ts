import { describe, expect, it } from 'vitest';
import { bearingToUnit } from '@/core/frame';
import { degToRad, knotsToMs, msToKnots, radToDeg } from '@/core/units';
import type { BoatState, CollisionEvent, HullObstacle } from '@/contracts';
import { FIRST_265, collisionOutcome } from '@/contracts';
import { BoatCollisions, contact, headingGapDeg, sailboatHull } from './boatCollisions';
import { Simulation } from '@/sim/simulation';
import { createSimModules } from '@/modules';

const hull = sailboatHull(FIRST_265);

/** Autre voilier immobile, cap au Nord, centré à l'origine. */
const other: HullObstacle = { kind: 'voilier', index: 0, position: { x: 0, y: 0 }, heading: 0, ...hull };

function boat(headingDeg: number, knots: number, start: { x: number; y: number }): BoatState {
  const u = bearingToUnit(degToRad(headingDeg));
  const v = knotsToMs(knots);
  return {
    position: { ...start },
    velocity: { x: u.x * v, y: u.y * v },
    heading: degToRad(headingDeg),
    yawRate: 0,
    heel: 0,
    heelRate: 0,
    sailAngles: { main: 0, jib: 0 },
    rudderAngle: 0,
  };
}

/**
 * Fait avancer le voilier (cinématique simple : il garde sa vitesse, comme s'il
 * était propulsé) vers l'autre bateau et renvoie le premier choc et l'état final.
 */
function run(b: BoatState, seconds = 12): { first: CollisionEvent | null; b: BoatState; minGap: number } {
  const col = new BoatCollisions(hull);
  const dt = 1 / 60;
  let first: CollisionEvent | null = null;
  let minGap = Infinity;
  const speed = Math.hypot(b.velocity.x, b.velocity.y);
  for (let t = 0; t < seconds; t += dt) {
    // Propulsion : la vitesse se remet le long du cap (comme les voiles et la quille).
    const u = bearingToUnit(b.heading);
    const cur = Math.hypot(b.velocity.x, b.velocity.y);
    const v = cur + (speed - cur) * 0.02;
    b.velocity = { x: u.x * v, y: u.y * v };
    b.position.x += b.velocity.x * dt;
    b.position.y += b.velocity.y * dt;
    const ev = col.step(b, [other], dt, t);
    first ??= ev;
    if (ev?.outcome === 'naufrage') break;
    minGap = Math.min(minGap, contact(b.position, b.heading, hull, other).distance);
  }
  return { first, b, minGap };
}

describe('collisions : règle de fab', () => {
  it('naufrage seulement au-delà de 25° ET de 3 nœuds', () => {
    expect(collisionOutcome(90, 5)).toBe('naufrage');
    expect(collisionOutcome(26, 3.1)).toBe('naufrage');
    expect(collisionOutcome(170, 4)).toBe('naufrage');
    expect(collisionOutcome(25, 9)).toBe('calage');
    expect(collisionOutcome(10, 9)).toBe('calage');
    expect(collisionOutcome(60, 3)).toBe('calage');
    expect(collisionOutcome(150, 2)).toBe('calage');
  });

  it('écart entre les caps, de 0 à 180°', () => {
    expect(headingGapDeg(degToRad(350), degToRad(10))).toBeCloseTo(20, 6);
    expect(headingGapDeg(degToRad(0), degToRad(180))).toBeCloseTo(180, 6);
    expect(headingGapDeg(degToRad(90), degToRad(45))).toBeCloseTo(45, 6);
  });
});

describe('collisions : chocs simulés', () => {
  it('perpendiculaire à 5 nœuds : naufrage', () => {
    const { first } = run(boat(90, 5, { x: -20, y: 0 }));
    expect(first?.outcome).toBe('naufrage');
    expect(first?.angleDeg).toBeCloseTo(90, 3);
    expect(first?.speedKnots).toBeCloseTo(5, 1);
  });

  it('face à face à 4 nœuds (180°) : naufrage', () => {
    expect(run(boat(180, 4, { x: 0.5, y: 25 })).first?.outcome).toBe('naufrage');
  });

  it('perpendiculaire à 2 nœuds : calage, il s’aligne et repart le long de l’autre', () => {
    const { first, b, minGap } = run(boat(80, 2, { x: -10, y: -3 }), 25);
    expect(first?.outcome).toBe('calage');
    // Jamais à travers l'autre coque (petit recouvrement d'un pas toléré).
    expect(minGap).toBeGreaterThan(2 * hull.radius - 0.1);
    // Il a pivoté vers l'axe de l'autre bateau (cap Nord), longé son bord puis dépassé son étrave.
    expect(headingGapDeg(b.heading, 0)).toBeLessThan(20);
    expect(b.position.y).toBeGreaterThan(6);
  });

  it('angle fin (15°) à 8 nœuds : il glisse le long et garde de la vitesse', () => {
    const { first, b, minGap } = run(boat(15, 8, { x: -6, y: -12 }), 6);
    expect(first?.outcome).toBe('calage');
    expect(first?.speedKnots).toBeGreaterThan(7);
    expect(minGap).toBeGreaterThan(2 * hull.radius - 0.15);
    expect(msToKnots(Math.hypot(b.velocity.x, b.velocity.y))).toBeGreaterThan(5);
    expect(b.position.y).toBeGreaterThan(10);
  });

  it('au-delà de 90° à moins de 3 nœuds (presque face à face) : calage, il repart dans l’autre sens', () => {
    const { first, b } = run(boat(160, 2.5, { x: -4, y: 10 }), 25);
    expect(first?.outcome).toBe('calage');
    expect(first!.angleDeg).toBeGreaterThan(90);
    // Calé contre le bord de l'autre, cap au Sud, et reparti le long de lui.
    expect(Math.abs(radToDeg(b.heading) - 180)).toBeLessThan(3);
    expect(b.position.y).toBeLessThan(-10);
  });
});

describe('collisions : dans la simulation', () => {
  it('naufrage contre une barque : tout s’arrête, régate perdue ; R relance la partie', () => {
    const modules = createSimModules(5);
    const sim = new Simulation(modules, 5);
    const f = modules.fishing![0]!;
    sim.dispatch({ type: 'regatta', action: 'start' });
    // Voilier lancé à 6 nœuds, perpendiculaire à la barque, 15 m avant elle.
    const h = f.heading + Math.PI / 2;
    const u = bearingToUnit(h);
    const s = sim.state;
    s.boat.heading = h;
    s.boat.position = { x: f.position.x - u.x * 15, y: f.position.y - u.y * 15 };
    s.boat.velocity = { x: u.x * knotsToMs(6), y: u.y * knotsToMs(6) };
    for (let i = 0; i < 600 && !s.wreck; i++) sim.loop.tick(1 / 60);
    expect(s.wreck?.kind).toBe('peche');
    expect(s.wreck?.index).toBe(0);
    expect(s.regatta?.phase).toBe('perdue');
    const at = { ...s.boat.position };
    for (let i = 0; i < 120; i++) sim.loop.tick(1 / 60);
    expect(s.boat.position).toEqual(at);

    sim.dispatch({ type: 'reset' });
    sim.loop.tick(1 / 60);
    expect(s.wreck).toBeNull();
  });
});
