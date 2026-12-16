import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { FLEE_DISTANCE, SeagullsModel } from './seagullsModel';

const lake = getForetOrientLake();
const dist = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);

describe('mouettes du lac', () => {
  const model = (): SeagullsModel => new SeagullsModel(lake, new Rng(42), { resting: 100, flocks: 8 });

  it('100 mouettes posées sur l’eau libre, éparpillées sur le lac', () => {
    const m = model();
    expect(m.resting).toHaveLength(100);
    for (const g of m.resting) expect(m.isOpenWater(g.pose)).toBe(true);
    const xs = m.resting.map((g) => g.pose.x);
    const ys = m.resting.map((g) => g.pose.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1500);
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1500);
    // groupes : 5 à 10 oiseaux, 8 groupes
    expect(m.flocks).toHaveLength(8);
    for (const f of m.flocks) expect(f.birds.length).toBeGreaterThanOrEqual(5);
    for (const f of m.flocks) expect(f.birds.length).toBeLessThanOrEqual(10);
  });

  it('s’envole à moins de 50 m d’un bateau et se repose ≈ 500 m plus loin, sur l’eau', () => {
    const m = model();
    const g = m.resting[0]!;
    const start = { x: g.pose.x, y: g.pose.y };
    const far = { x: start.x + 5000, y: start.y + 5000 };
    m.update(0, [far], 0);
    m.update(0.5, [far], 0);
    expect(g.flight).toBeNull();
    const boat = { x: start.x + FLEE_DISTANCE * 0.8, y: start.y };
    m.update(1, [boat], 0);
    expect(g.flight).not.toBeNull();
    let t = 1;
    let maxAlt = 0;
    while (g.flight && t < 200) {
      t += 0.1;
      m.update(t, [boat], 0);
      maxAlt = Math.max(maxAlt, g.pose.alt);
    }
    expect(g.flight).toBeNull();
    expect(maxAlt).toBeGreaterThan(5);
    expect(g.pose.alt).toBe(0);
    expect(m.isOpenWater(g.pose)).toBe(true);
    const d = dist(start, g.pose);
    expect(d).toBeGreaterThan(250);
    expect(d).toBeLessThan(700);
    // plus loin du bateau qu'avant
    expect(dist(boat, g.pose)).toBeGreaterThan(150);
  });

  it('les groupes passent au-dessus du bateau, en hauteur', () => {
    const m = model();
    const boat = lake.spawn.position;
    const f = m.flocks[0]!;
    let minD = Infinity;
    for (let t = 0; t < 200; t += 0.25) {
      m.update(t, [boat], 0);
      if (f.pass) {
        const lead = f.birds[0]!.pose;
        expect(lead.alt).toBeGreaterThan(14);
        minD = Math.min(minD, dist(lead, boat));
      }
    }
    expect(minD).toBeLessThan(40);
  });
});
