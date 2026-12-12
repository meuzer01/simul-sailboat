import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import { getForetOrientLake } from './foretOrientLake';
import { placeFishingBoats, withFishingBoats } from './fishingBoats';

const lake = getForetOrientLake();

describe('bateaux de pêche', () => {
  const boats = placeFishingBoats(lake, new Rng(42).fork('peche'));

  it('place la flotte demandée, de façon reproductible', () => {
    expect(boats.length).toBe(14);
    const again = placeFishingBoats(lake, new Rng(42).fork('peche'));
    expect(again.map((b) => b.position)).toEqual(boats.map((b) => b.position));
  });

  it('évite rives, zones réglementées, départ et chenal', () => {
    for (const b of boats) {
      expect(lake.depthAt(b.position)).toBeGreaterThanOrEqual(3);
      expect(lake.shoreDistance(b.position)).toBeGreaterThanOrEqual(60);
      expect(lake.zoneAt(b.position)).toBeNull();
      expect(Math.hypot(b.position.x - lake.spawn.position.x, b.position.y - lake.spawn.position.y)).toBeGreaterThan(350);
    }
  });

  it('compte comme obstacle pour les collisions', () => {
    const world = withFishingBoats(lake, boats);
    const b = boats[0]!;
    expect(world.isNavigable(b.position, 1.5)).toBe(false);
    expect(world.shoreDistance!(b.position)).toBeLessThan(0);
    const away = { x: b.position.x + b.radius + 5, y: b.position.y };
    expect(world.isNavigable(away, 1.5)).toBe(true);
    const n = world.shoreNormal!(away);
    expect(n.x).toBeCloseTo(1, 1);
  });
});
