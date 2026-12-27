import { describe, expect, it } from 'vitest';
import { NAUTICAL_BASES } from './bases';
import { getForetOrientLake } from './foretOrientLake';
import { pointInPolygon } from './geometry';

const lake = getForetOrientLake();

describe('Abords des bases nautiques', () => {
  for (const base of NAUTICAL_BASES) {
    it(`${base.label} : bateaux et bâtiments à terre, sans arbre dessus`, () => {
      for (const b of [...base.boats.map((x) => x.position), ...base.buildings.map((x) => x.center)]) {
        const where = `(${b.x.toFixed(0)}, ${b.y.toFixed(0)})`;
        expect(lake.naturalShoreDistance(b), `${where} à terre`).toBeLessThan(0);
        expect(base.clear.some((poly) => pointInPolygon(b, poly)), `${where} dégagé`).toBe(true);
      }
    });
  }
});
