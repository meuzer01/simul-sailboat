/**
 * Passage du repère bateau (x avant, y tribord, z haut ; voir contracts/boatGeometry.ts)
 * au repère local Three.js du modèle (X = tribord, Y = haut, avant vers −Z).
 */
import * as THREE from 'three';
import type { BoatVec3 } from '@/contracts';

export function b3(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(y, z, -x);
}

export function fromBoat(p: Readonly<BoatVec3>, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(p.y, p.z, -p.x);
}

/** Interpolation par morceaux (Catmull-Rom non uniforme si `smooth`, sinon linéaire) d'une table [abscisse, valeur]. */
export function table(points: ReadonlyArray<readonly [number, number]>, s: number, smooth = true): number {
  const n = points.length;
  const first = points[0]!;
  const last = points[n - 1]!;
  if (s <= first[0]) return first[1];
  if (s >= last[0]) return last[1];
  let i = 0;
  while (i < n - 2 && s > points[i + 1]![0]) i++;
  const [s1, v1] = points[i]!;
  const [s2, v2] = points[i + 1]!;
  const t = (s - s1) / (s2 - s1);
  if (!smooth) return v1 + (v2 - v1) * t;
  // Tangentes de type Catmull-Rom (différences finies), atténuées pour limiter les dépassements.
  const p0 = points[i - 1] ?? points[i]!;
  const p3 = points[i + 2] ?? points[i + 1]!;
  const h = s2 - s1;
  const m1 = p0 === points[i] ? (v2 - v1) / h : (v2 - p0[1]) / (s2 - p0[0]);
  const m2 = p3 === points[i + 1] ? (v2 - v1) / h : (p3[1] - v1) / (p3[0] - s1);
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * v1 + (t3 - 2 * t2 + t) * h * m1 + (-2 * t3 + 3 * t2) * v2 + (t3 - t2) * h * m2;
}
