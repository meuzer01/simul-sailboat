/**
 * Digue en enrochement du port de Mesnil : profil trapézoïdal extrudé le long de
 * l'axe, bosselé, fermé à chaque bout en demi-rond (musoir au large, pied dans la berge). Le calcul de la forme
 * est séparé du maillage : l'écume suit la vraie ligne d'eau des rochers.
 */
import * as THREE from 'three';
import type { Vec2 } from '@/core/frame';
import { fbm, hash2 } from '../geometry';
import { BREAKWATER_AXIS, BREAKWATER_CREST } from '../port';

/** Demi-profil, du pied à la crête : distance à l'axe, altitude (m). */
const HALF_PROFILE: readonly (readonly [number, number])[] = [
  [9, -3],
  [6, 0],
  [3.6, 1.7],
  [1.8, BREAKWATER_CREST],
];
const NP = HALF_PROFILE.length;
/** Facettes d'un bout arrondi (demi-tour). */
const HEAD_STEPS = 7;

interface Vertex {
  /** Position dans le plan monde et altitude. */
  x: number;
  y: number;
  h: number;
  crest: boolean;
  shade: number;
}

export interface BreakwaterShape {
  vertices: readonly Vertex[];
  /** Triangles, faces vers l'extérieur. */
  index: readonly number[];
}

export function breakwaterShape(axis: readonly Vec2[] = BREAKWATER_AXIS): BreakwaterShape {
  const vertices: Vertex[] = [];
  const index: number[] = [];
  /** Demi-profil posé en `p` vers `dir` ; `seed` et `k` choisissent les bosses. */
  const addHalf = (p: Vec2, dir: Vec2, seed: number, kOf: (k: number) => number): number[] =>
    HALF_PROFILE.map(([off, alt], k) => {
      const crest = k === NP - 1;
      const bump = crest ? 0 : (fbm(seed * 1.7, kOf(k) * 2.1, 2, 31) - 0.5) * 2.2;
      const o = off + bump * 0.6 * (kOf(k) < NP ? -1 : 1);
      vertices.push({
        x: p.x + dir.x * o,
        y: p.y + dir.y * o,
        h: alt + bump * 0.5,
        crest,
        shade: hash2(seed, kOf(k), 33) * 0.6 + (alt < 0.5 ? 0.3 : 0),
      });
      return vertices.length - 1;
    });
  const quad = (a: number, b: number, a2: number, b2: number): void => void index.push(a, a2, b, b, a2, b2);

  // Corps : à chaque point de l'axe, le profil complet (droite du sens de marche, puis gauche).
  const rows = axis.map((p, i) => {
    const a = axis[Math.max(0, i - 1)]!;
    const b = axis[Math.min(axis.length - 1, i + 1)]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
    const right = addHalf(p, { x: -n.x, y: -n.y }, i, (k) => k);
    const left = addHalf(p, n, i, (k) => 2 * NP - 1 - k);
    return { n, ids: [...right, ...left.reverse()] };
  });
  for (let i = 0; i + 1 < rows.length; i++) {
    for (let k = 0; k < 2 * NP - 1; k++) quad(rows[i]!.ids[k]!, rows[i]!.ids[k + 1]!, rows[i + 1]!.ids[k]!, rows[i + 1]!.ids[k + 1]!);
  }

  // Bouts arrondis : le demi-profil fait un demi-tour en sens direct, de `from` vers `to`.
  const roundEnd = (p: Vec2, n: Vec2, from: number[], to: number[], seed: number): void => {
    const fan = [from];
    for (let j = 1; j < HEAD_STEPS; j++) {
      const a = (j / HEAD_STEPS) * Math.PI;
      const dir = { x: n.x * Math.cos(a) - n.y * Math.sin(a), y: n.y * Math.cos(a) + n.x * Math.sin(a) };
      fan.push(addHalf(p, dir, seed + j, (k) => k));
    }
    fan.push(to);
    for (let j = 0; j < HEAD_STEPS; j++) {
      for (let k = 0; k + 1 < NP; k++) quad(fan[j]![k]!, fan[j]![k + 1]!, fan[j + 1]![k]!, fan[j + 1]![k + 1]!);
      // Dessus : éventail depuis le premier coin de la crête, bord à bord avec le corps.
      if (j > 0) index.push(from[NP - 1]!, fan[j]![NP - 1]!, fan[j + 1]![NP - 1]!);
    }
  };
  const right = (ids: number[]): number[] => ids.slice(0, NP);
  const left = (ids: number[]): number[] => ids.slice(NP).reverse();
  const first = rows[0]!;
  const last = rows[rows.length - 1]!;
  roundEnd(axis[axis.length - 1]!, { x: -last.n.x, y: -last.n.y }, right(last.ids), left(last.ids), axis.length);
  roundEnd(axis[0]!, first.n, left(first.ids), right(first.ids), axis.length + HEAD_STEPS);
  return { vertices, index };
}

/**
 * Ligne d'eau des rochers (altitude 0) : boucle fermée (dernier point = premier) qui
 * part du pied de la digue, dans la berge. L'eau est à DROITE du sens de parcours.
 */
export function breakwaterWaterline(shape: BreakwaterShape): Vec2[] {
  const { vertices, index } = shape;
  const points = new Map<string, Vec2>();
  const next = new Map<string, string>();
  for (let i = 0; i < index.length; i += 3) {
    let from = '';
    let to = '';
    for (let e = 0; e < 3; e++) {
      const ia = index[i + e]!;
      const ib = index[i + ((e + 1) % 3)]!;
      const a = vertices[ia]!;
      const b = vertices[ib]!;
      if (a.h >= 0 === b.h >= 0) continue;
      const key = ia < ib ? `${ia}-${ib}` : `${ib}-${ia}`;
      const f = a.h / (a.h - b.h);
      points.set(key, { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
      // Triangle en sens direct vu du dessus : de l'arête qui descend à celle qui remonte, l'eau est à droite.
      if (a.h < 0) to = key;
      else from = key;
    }
    if (!from) continue;
    next.set(from, to);
  }
  const start = next.keys().next().value!;
  const line: Vec2[] = [points.get(start)!];
  for (let key = next.get(start); key !== undefined; key = next.get(key)) {
    line.push(points.get(key)!);
    if (key === start) break;
  }
  return line;
}

export function buildBreakwater(shape: BreakwaterShape): THREE.Mesh {
  const rock = new THREE.Color().setHex(0x9a8a69, THREE.SRGBColorSpace);
  const rockDark = new THREE.Color().setHex(0x6e6552, THREE.SRGBColorSpace);
  const path = new THREE.Color().setHex(0x9c968a, THREE.SRGBColorSpace);
  const c = new THREE.Color();
  const pos: number[] = [];
  const col: number[] = [];
  for (const v of shape.vertices) {
    pos.push(v.x, v.h, -v.y);
    if (v.crest) c.copy(path);
    else c.copy(rock).lerp(rockDark, v.shade);
    col.push(c.r, c.g, c.b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex([...shape.index]);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals(); // facettes : aspect d'enrochement
  const mesh = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  mesh.name = 'digue';
  return mesh;
}
