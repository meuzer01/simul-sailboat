import { describe, expect, it } from 'vitest';
import { BREAKWATER_AXIS, BREAKWATER_HALF_WIDTH, BREAKWATER_TIP } from '../port';
import { getForetOrientLake } from '../foretOrientLake';
import { closestOnPolyline } from '../geometry';
import { breakwaterShape, breakwaterWaterline } from './breakwater3d';

const shape = breakwaterShape();
const line = breakwaterWaterline(shape);

describe('digue du port de Mesnil', () => {
  it('est fermée partout au-dessus de l’eau, aux deux bouts', () => {
    const uses = new Map<string, number>();
    for (let i = 0; i < shape.index.length; i++) {
      const a = shape.index[i]!;
      const b = shape.index[i % 3 === 2 ? i - 2 : i + 1]!;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
    for (const [key, n] of uses) {
      if (n === 2) continue;
      const [a, b] = key.split('-').map((k) => shape.vertices[Number(k)]!);
      expect(n === 1 && a!.h < -1.5 && b!.h < -1.5, `arête ${key}`).toBe(true);
    }
  });

  it('part de la berge', () => {
    expect(getForetOrientLake().depthAt(BREAKWATER_AXIS[0]!)).toBeLessThanOrEqual(0);
    expect(getForetOrientLake().shoreDistance(BREAKWATER_AXIS[0]!)).toBeLessThan(0);
  });

  it('a toutes ses faces tournées vers le haut', () => {
    for (let i = 0; i < shape.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => shape.vertices[shape.index[i + k]!]!);
      expect((b!.x - a!.x) * (c!.y - a!.y) - (b!.y - a!.y) * (c!.x - a!.x)).toBeGreaterThan(0);
    }
  });

  it('a une ligne d’eau fermée qui fait le tour du musoir, l’eau à droite', () => {
    expect(line.length).toBeGreaterThan(2 * BREAKWATER_AXIS.length);
    for (let i = 0; i + 1 < line.length; i++) {
      const a = line[i]!;
      const b = line[i + 1]!;
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      expect(l).toBeLessThan(12);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d = closestOnPolyline(mid, BREAKWATER_AXIS).d;
      expect(d).toBeGreaterThan(3);
      expect(d).toBeLessThan(BREAKWATER_HALF_WIDTH);
      if (l < 0.5) continue;
      const out = { x: mid.x + (b.y - a.y) / l, y: mid.y - (b.x - a.x) / l };
      expect(closestOnPolyline(out, BREAKWATER_AXIS).d).toBeGreaterThan(d);
    }
    expect(line[line.length - 1]).toEqual(line[0]);
    // Le musoir est contourné au large du dernier point de l'axe.
    const u = BREAKWATER_AXIS[BREAKWATER_AXIS.length - 2]!;
    const ahead = line.some((p) => (p.x - BREAKWATER_TIP.x) * (BREAKWATER_TIP.x - u.x) + (p.y - BREAKWATER_TIP.y) * (BREAKWATER_TIP.y - u.y) > 4 * Math.hypot(BREAKWATER_TIP.x - u.x, BREAKWATER_TIP.y - u.y));
    expect(ahead).toBe(true);
  });
});
