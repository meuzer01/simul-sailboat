/**
 * Abords des bases nautiques en 3D (voir ../bases.ts) : bâtiments, bateaux à
 * terre, chemins et plage. Tout est posé sur le terrain rendu et fusionné par
 * base en un seul maillage à couleurs par sommet.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import { degToRad } from '@/core/units';
import { NAUTICAL_BASES, type BaseBuilding, type BasePath, type HullPaint, type NauticalBase, type StoredBoat } from '../bases';
import { hash2 } from '../geometry';

type HeightAt = (p: Vec2) => number;
/** Distance à l'eau (> 0 à terre). */
type InlandAt = (p: Vec2) => number;

const srgb = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
const PAINT: Record<HullPaint, THREE.Color> = {
  blanc: srgb(0xf4f4f0),
  marine: srgb(0x26364f),
  gris: srgb(0x7d858c),
  vert: srgb(0x4b7a5c),
  rouge: srgb(0xb0483e),
  jaune: srgb(0xe0c64a),
  creme: srgb(0xe6dcae),
  orange: srgb(0xe07a45),
};
const DECK = srgb(0xe2e0d8);
const TRAMPOLINE = srgb(0x24282c);
const ALU = srgb(0xc7ccd1);
const CRADLE = srgb(0x5b5f63);
const WALL = srgb(0xe9e3d6);
const GLASS = srgb(0x405a6a);
const ROOF = { tuile: srgb(0x9a735c), sombre: srgb(0x5d5254) };
const PATH = { beton: srgb(0xa9a49a), gravier: srgb(0xb5aa94), bitume: srgb(0x6d6b6a) };
const SAND = srgb(0xcdbf9f);

export function buildNauticalBases(heightAt: HeightAt, inlandAt: InlandAt): THREE.Group {
  const group = new THREE.Group();
  group.name = 'bases-nautiques';
  const solid = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
  const ground = new THREE.MeshLambertMaterial({ vertexColors: true });
  for (const base of NAUTICAL_BASES) {
    const g = new THREE.Group();
    g.name = base.id;
    const solids = [...base.buildings.flatMap((b) => buildingParts(b, heightAt)), ...base.boats.flatMap((b, i) => boatPartsAt(b, i, heightAt))];
    const objects = new THREE.Mesh(mergeGeometries(solids)!, solid);
    objects.castShadow = true;
    objects.receiveShadow = true;
    const floor = new THREE.Mesh(mergeGeometries(groundParts(base, heightAt, inlandAt))!, ground);
    floor.receiveShadow = true;
    g.add(objects, floor);
    group.add(g);
  }
  return group;
}

/** Uniformise la géométrie (sans index ni UV) et la peint d'une couleur. */
function paint(geo: THREE.BufferGeometry, color: THREE.Color): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) color.toArray(col, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** Place un objet modélisé étrave/faîtage vers +X au point p, au cap donné (°). */
function place(parts: THREE.BufferGeometry[], p: Vec2, y: number, bearing: number): THREE.BufferGeometry[] {
  const d = bearingToUnit(degToRad(bearing));
  const m = new THREE.Matrix4().makeRotationY(Math.atan2(d.y, d.x)).setPosition(p.x, y, -p.y);
  return parts.map((g) => g.applyMatrix4(m));
}

// ------------------------------------------------------------------ bâtiments

function buildingParts(b: BaseBuilding, heightAt: HeightAt): THREE.BufferGeometry[] {
  const [len, wid, h] = b.size;
  const over = 0.5;
  // Pignon : profil des murs, faîtage compris.
  const gable = new THREE.Shape([
    new THREE.Vector2(-wid / 2, -1),
    new THREE.Vector2(wid / 2, -1),
    new THREE.Vector2(wid / 2, h),
    new THREE.Vector2(0, h + b.ridge),
    new THREE.Vector2(-wid / 2, h),
  ]);
  const extrude = (s: THREE.Shape, depth: number): THREE.BufferGeometry =>
    new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false }).translate(0, 0, -depth / 2).rotateY(Math.PI / 2);
  // Toit : deux pans épais qui débordent des murs.
  const slope = b.ridge / (wid / 2);
  const eave = h - over * slope;
  const t = 0.25;
  const roof = new THREE.Shape([
    new THREE.Vector2(-wid / 2 - over, eave),
    new THREE.Vector2(0, h + b.ridge),
    new THREE.Vector2(wid / 2 + over, eave),
    new THREE.Vector2(wid / 2 + over, eave + t),
    new THREE.Vector2(0, h + b.ridge + t),
    new THREE.Vector2(-wid / 2 - over, eave + t),
  ]);
  const parts = [paint(extrude(gable, len), WALL), paint(extrude(roof, len + 2 * over), ROOF[b.roof])];
  // Baies vitrées des longs pans.
  const bays = Math.max(2, Math.round(len / 5));
  for (let i = 0; i < bays; i++) {
    const x = ((i + 0.5) / bays - 0.5) * len;
    parts.push(paint(new THREE.BoxGeometry(1.8, 1.4, wid + 0.1).translate(x, h * 0.55, 0), GLASS));
  }
  return place(parts, b.center, Math.max(0.2, heightAt(b.center)), b.bearing);
}

// ------------------------------------------------------------------ bateaux

/** Coque vue de dessus (longueur 1, étrave vers +X) extrudée sur `h`. */
function hull(len: number, beam: number, h: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.5 * len, -0.42 * beam);
  s.lineTo(0.05 * len, -0.5 * beam);
  s.quadraticCurveTo(0.38 * len, -0.42 * beam, 0.5 * len, 0);
  s.quadraticCurveTo(0.38 * len, 0.42 * beam, 0.05 * len, 0.5 * beam);
  s.lineTo(-0.5 * len, 0.42 * beam);
  return new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 4 }).rotateX(-Math.PI / 2);
}

function boatPartsAt(b: StoredBoat, seed: number, heightAt: HeightAt): THREE.BufferGeometry[] {
  const L = b.length;
  const color = PAINT[b.paint];
  const parts: THREE.BufferGeometry[] = [];
  const mast = (x: number, y: number, h: number): void => {
    parts.push(paint(new THREE.CylinderGeometry(0.04, 0.05, h, 5).translate(x, y + h / 2, 0), ALU));
  };
  switch (b.kind) {
    case 'optimist':
    case 'deriveur': {
      const beam = b.kind === 'optimist' ? L * 0.45 : L * 0.36;
      parts.push(paint(hull(L, beam, 0.45).translate(0, 0.2, 0), color));
      // Cockpit, ou taud de protection.
      parts.push(paint(hull(L * 0.8, beam * 0.72, 0.05).translate(-L * 0.04, 0.63, 0), hash2(seed, 1, 60) < 0.4 ? color : DECK));
      if (b.mast) mast(L * 0.15, 0.6, L * 1.25);
      break;
    }
    case 'catamaran': {
      const beam = L * 0.45;
      for (const k of [-1, 1]) parts.push(paint(hull(L, 0.42, 0.5).translate(0, 0.15, (k * beam) / 2), color));
      parts.push(paint(new THREE.BoxGeometry(L * 0.42, 0.05, beam - 0.3).translate(-L * 0.12, 0.7, 0), TRAMPOLINE));
      for (const x of [0.1, -0.34]) parts.push(paint(new THREE.BoxGeometry(0.1, 0.1, beam + 0.3).translate(x * L, 0.7, 0), ALU));
      if (b.mast) mast(L * 0.1, 0.7, L * 1.45);
      break;
    }
    case 'voilier': {
      // Sur ber : coque surélevée, quille, roof.
      const beam = L * 0.33;
      parts.push(paint(hull(L * 0.86, beam * 0.6, 0.4).translate(-L * 0.03, 0.75, 0), color));
      parts.push(paint(hull(L, beam, 0.75).translate(0, 1.1, 0), color));
      parts.push(paint(hull(L * 0.45, beam * 0.6, 0.4).translate(L * 0.02, 1.85, 0), DECK));
      parts.push(paint(new THREE.BoxGeometry(L * 0.2, 0.8, 0.15).translate(0, 0.4, 0), CRADLE));
      for (const x of [-0.25, 0.22]) parts.push(paint(new THREE.BoxGeometry(0.15, 0.9, beam * 0.8).translate(x * L, 0.45, 0), CRADLE));
      if (b.mast) mast(L * 0.08, 1.9, L * 1.15);
      break;
    }
    case 'kayak':
      parts.push(paint(hull(L, 0.7, 0.35).translate(0, 0.05, 0), color));
      break;
  }
  const jitter = (hash2(seed, 2, 61) - 0.5) * 5;
  return place(parts, b.position, Math.max(0.12, heightAt(b.position)), b.bearing + jitter);
}

// ------------------------------------------------------------------ sols

/** Bord net au ras de l'eau, malgré la maille large du terrain. */
function groundLevel(p: Vec2, lift: number, heightAt: HeightAt, inlandAt: InlandAt): number {
  const d = inlandAt(p);
  // Le terrain (maille de 12 m) dépasse parfois un peu la rive : on le recouvre.
  return Math.max(heightAt(p) + lift, d < 0 ? Math.max(-0.8, d * 0.12) : Math.min(0.35, d * 0.05) + 0.05);
}

function groundParts(base: NauticalBase, heightAt: HeightAt, inlandAt: InlandAt): THREE.BufferGeometry[] {
  return [
    ...base.sand.map((poly) => drapePolygon(poly, (p) => groundLevel(p, 0.3, heightAt, inlandAt))),
    ...base.paths.map((path, i) => ribbon(path, (p) => groundLevel(p, 0.37 + i * 0.015, heightAt, inlandAt))),
  ];
}

/** Polygone découpé en petits triangles qui épousent le terrain. */
function drapePolygon(poly: readonly Vec2[], level: (p: Vec2) => number): THREE.BufferGeometry {
  const contour = poly.map((p) => new THREE.Vector2(p.x, p.y));
  let tris = THREE.ShapeUtils.triangulateShape(contour, []).map((t) => t.map((i) => ({ ...poly[i!]! })));
  // Coupe le plus long côté tant qu'il dépasse 4 m.
  for (let changed = true; changed; ) {
    changed = false;
    const next: Vec2[][] = [];
    for (const [a, b, c] of tris as [Vec2, Vec2, Vec2][]) {
      const l = [dist(a, b), dist(b, c), dist(c, a)];
      const k = l.indexOf(Math.max(...l));
      if (l[k]! <= 4) {
        next.push([a, b, c]);
        continue;
      }
      changed = true;
      const [p, q, r] = k === 0 ? [a, b, c] : k === 1 ? [b, c, a] : [c, a, b];
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      next.push([p, m, r], [m, q, r]);
    }
    tris = next;
  }
  const pos: number[] = [];
  for (const [a, b, c] of tris as [Vec2, Vec2, Vec2][]) {
    const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
    for (const p of ccw ? [a, b, c] : [a, c, b]) pos.push(p.x, level(p), -p.y);
  }
  return flatGeometry(pos, SAND);
}

function ribbon(path: BasePath, level: (p: Vec2) => number): THREE.BufferGeometry {
  // Points tous les 3 m au plus, avec la normale moyenne aux angles.
  const line: Vec2[] = [];
  path.line.forEach((b, i) => {
    const a = path.line[i - 1];
    if (a) {
      const n = Math.ceil(dist(a, b) / 3);
      for (let k = 1; k < n; k++) line.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
    line.push(b);
  });
  const edge = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)]!;
    const b = line[Math.min(line.length - 1, i + 1)]!;
    const l = dist(a, b);
    const n = { x: (-(b.y - a.y) / l) * (path.width / 2), y: ((b.x - a.x) / l) * (path.width / 2) };
    return [{ x: p.x + n.x, y: p.y + n.y }, { x: p.x - n.x, y: p.y - n.y }] as const;
  });
  const pos: number[] = [];
  for (let i = 0; i + 1 < edge.length; i++) {
    const [l0, r0] = edge[i]!;
    const [l1, r1] = edge[i + 1]!;
    for (const p of [r0, r1, l1, r0, l1, l0]) pos.push(p.x, level(p), -p.y);
  }
  return flatGeometry(pos, PATH[path.surface]);
}

const dist = (a: Vec2, b: Vec2): number => Math.hypot(b.x - a.x, b.y - a.y);

function flatGeometry(pos: number[], color: THREE.Color): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return paint(geo, color);
}
