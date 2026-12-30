/**
 * Eau abritée des vagues : le bassin du port derrière sa digue, et le tour des pontons.
 * Sans cela, la houle passerait par-dessus les pontons et les bateaux amarrés.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import { closestOnPolyline, closestOnSegment, pointInPolygon } from './geometry';
import { DOCKS } from './harbour';
import { PORT_BASIN } from './port';

/** Ce qui reste des vagues à l'abri. */
const LEFTOVER = 0.12;
/** Autour d'un ponton : calme jusqu'à la première distance, vagues entières après la seconde (m). */
const DOCK_CALM = 20;
const DOCK_OPEN = 65;
const BASIN_OPEN = 45;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const RING = [...PORT_BASIN, PORT_BASIN[0]!];
const PIERS = DOCKS.filter((d) => d.kind === 'ponton').map((d) => {
  const u = bearingToUnit(d.heading);
  const h = d.halfLength + d.radius;
  return {
    a: { x: d.position.x - u.x * h, y: d.position.y - u.y * h },
    b: { x: d.position.x + u.x * h, y: d.position.y + u.y * h },
  };
});

/** Part des vagues du large qui arrive au point `p` : 1 = plein lac, proche de 0 = abrité. */
export function waveExposure(p: Vec2): number {
  let open = 1;
  for (const s of PIERS) open = Math.min(open, smooth(DOCK_CALM, DOCK_OPEN, closestOnSegment(p, s.a, s.b).d));
  if (open > 0) open = pointInPolygon(p, PORT_BASIN) ? 0 : Math.min(open, smooth(0, BASIN_OPEN, closestOnPolyline(p, RING).d));
  return LEFTOVER + (1 - LEFTOVER) * open;
}
