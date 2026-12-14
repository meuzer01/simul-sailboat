import { describe, expect, it } from 'vitest';
import { degToRad } from '@/core/units';
import { sailPath } from './windPanel';

/** Points SVG « x y » d'un chemin M … Q … … */
function pts(d: string): number[][] {
  const n = d.replace(/[MQ]/g, ' ').trim().split(/\s+/).map(Number);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4, 6)];
}

describe('sailPath : creux des voiles dans la rose', () => {
  for (const id of ['main', 'jib'] as const) {
    for (const deg of [5, 30, 60, 85]) {
      it(`${id} à ${deg}° : bâbord = miroir de tribord`, () => {
        const sb = pts(sailPath(id, degToRad(deg), -1));
        const pt = pts(sailPath(id, degToRad(-deg), 1));
        for (let i = 0; i < 3; i++) {
          // Miroir autour de l'axe du bateau (vertical à l'écran, x = 100).
          expect(pt[i]![0]).toBeCloseTo(200 - sb[i]![0]!, 1);
          expect(pt[i]![1]).toBeCloseTo(sb[i]![1]!, 1);
        }
      });
    }
  }
});
