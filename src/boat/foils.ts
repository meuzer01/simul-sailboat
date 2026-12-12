/**
 * Appendices : quille et safran, profils NACA 00xx lissés entre emplanture et saumon.
 */
import * as THREE from 'three';
import type { FoilGeometry } from '@/contracts';
import { b3 } from './coords';

/** Demi-épaisseur NACA 00xx (fraction de corde) à l'abscisse relative t ∈ [0, 1]. */
export function nacaHalfThickness(t: number, thickness: number): number {
  return 5 * thickness * (0.2969 * Math.sqrt(t) - 0.126 * t - 0.3516 * t * t + 0.2843 * t ** 3 - 0.1036 * t ** 4);
}

/**
 * Maillage d'un aileron. `origin` (x bateau) permet de centrer le maillage sur
 * un axe de rotation (mèche de safran) : les x sont alors relatifs à cet axe.
 */
export function buildFoilGeometry(f: FoilGeometry, origin = { x: 0, z: 0 }, rows = 10, cols = 18): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  // Répartition en cosinus le long de la corde (plus de points au bord d'attaque).
  const ts: number[] = [];
  for (let c = 0; c <= cols; c++) ts.push((1 - Math.cos((Math.PI * c) / cols)) / 2);
  const ring = cols * 2; // extrados tribord puis intrados bâbord, bord de fuite commun
  for (let r = 0; r <= rows; r++) {
    const k = r / rows;
    const le = {
      x: f.rootLeadingEdge.x + (f.tipLeadingEdge.x - f.rootLeadingEdge.x) * k,
      z: f.rootLeadingEdge.z + (f.tipLeadingEdge.z - f.rootLeadingEdge.z) * k,
    };
    const chord = f.rootChord + (f.tipChord - f.rootChord) * k;
    for (let i = 0; i < ring; i++) {
      const upper = i <= cols;
      const t = upper ? ts[i]! : ts[ring - i]!;
      const y = (upper ? 1 : -1) * nacaHalfThickness(t, f.thicknessRatio) * chord;
      b3(le.x - t * chord - origin.x, y, le.z - origin.z, v);
      pos.push(v.x, v.y, v.z);
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < ring; i++) {
      const a = r * ring + i;
      const b = r * ring + ((i + 1) % ring);
      const d = a + ring;
      const e = b + ring;
      idx.push(a, b, d, b, e, d);
    }
  }
  // Saumon : éventail depuis le centre de la dernière section.
  const tipCenter = pos.length / 3;
  const chordTip = f.tipChord;
  b3(f.tipLeadingEdge.x - chordTip * 0.4 - origin.x, 0, f.tipLeadingEdge.z - origin.z - 0.01, v);
  pos.push(v.x, v.y, v.z);
  for (let i = 0; i < ring; i++) {
    const a = rows * ring + i;
    const b = rows * ring + ((i + 1) % ring);
    idx.push(tipCenter, a, b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
