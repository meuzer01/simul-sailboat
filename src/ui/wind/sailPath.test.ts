import { describe, expect, it } from 'vitest';
import { degToRad } from '@/core/units';
import { sailFillSide, sailPath } from './windPanel';

/** Points SVG « x y » d'un chemin M … Q … … */
function pts(d: string): number[][] {
  const n = d.replace(/[MQ]/g, ' ').trim().split(/\s+/).map(Number);
  return [n.slice(0, 2), n.slice(2, 4), n.slice(4, 6)];
}

describe('sailPath : creux des voiles dans la rose', () => {
  for (const id of ['main', 'jib'] as const) {
    for (const deg of [5, 30, 60, 85]) {
      it(`${id} à ${deg}° : bâbord = miroir de tribord`, () => {
        // Voile à tribord, vent de bâbord (awa < 0) et son miroir.
        const sb = pts(sailPath(id, degToRad(deg), degToRad(-(deg + 40))));
        const pt = pts(sailPath(id, degToRad(-deg), degToRad(deg + 40)));
        for (let i = 0; i < 3; i++) {
          // Miroir autour de l'axe du bateau (vertical à l'écran, x = 100).
          expect(pt[i]![0]).toBeCloseTo(200 - sb[i]![0]!, 1);
          expect(pt[i]![1]).toBeCloseTo(sb[i]![1]!, 1);
        }
      });
    }
  }

  it('GV bordée à fond restée un poil au vent : creux quand même sous le vent', () => {
    // Grand largue tribord amures (vent apparent à 120° tribord), GV à +0,5° (côté tribord = au vent).
    const a = degToRad(0.5);
    expect(sailFillSide(a, degToRad(120))).toBe(-1);
    // Le point de contrôle du creux est à bâbord de l'axe (x écran < 100).
    expect(pts(sailPath('main', a, degToRad(120)))[1]![0]).toBeLessThan(100);
  });

  it('vent arrière, voile à tribord : creux vers l\'avant (sous le vent)', () => {
    expect(sailFillSide(degToRad(80), degToRad(-175))).toBe(1);
    // À bâbord, la normale « tribord » pointe vers l'arrière : -1 = vers l'avant.
    expect(sailFillSide(degToRad(-80), degToRad(175))).toBe(-1);
  });

  it('près tribord amures : les deux voiles se creusent à bâbord', () => {
    expect(sailFillSide(degToRad(-10), degToRad(35))).toBe(-1);
  });
});
