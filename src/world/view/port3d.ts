/**
 * Port de Mesnil-Saint-Père en 3D : digue en enrochement, quai, trois pontons
 * avec leurs bateaux, brise-vague d'entrée, cale de mise à l'eau,
 * bâtiments, feux d'entrée et parc à dériveurs. Plus le mini-port du Club
 * Nautique Haute Seine (Grands Sillons) : ponton, bateaux, cale, parking à
 * dériveurs et club-house, posés sur le terrain. Et les petits pontons isolés
 * (embarcadère de Lusigny, base nautique de la Picarde).
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from '@/core/frame';
import { fbm, hash2 } from '../geometry';
import {
  BREAKWATER_AXIS,
  BREAKWATER_CREST,
  CLUB_PORT,
  DINGHY_PARK,
  ENTRANCE_MARKS,
  PONTOONS,
  PORT_BUILDINGS,
  QUAY_DIR,
  QUAY_LENGTH,
  QUAY_NORMAL,
  SLIPWAY,
  SMALL_PIERS,
  WAVE_BREAKER,
  quayPoint,
  type PontoonDef,
  type SmallPierDef,
} from '../port';
import { QUAY_LEVEL } from './terrainModel';

const srgb = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
const v3 = (p: Vec2, y: number): THREE.Vector3 => new THREE.Vector3(p.x, y, -p.y);
/** Rotation Y Three pour qu'un objet modélisé le long de +X pointe selon `dir` (monde). */
const yawAlongX = (dir: Vec2): number => Math.atan2(dir.y, dir.x);

/** `heightAt` : altitude du terrain rendu (pour poser le mini-port du club). */
export function buildPort(heightAt: (p: Vec2) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = 'port-mesnil-saint-pere';
  group.add(buildBreakwater());
  group.add(buildQuay());
  for (const p of PONTOONS) group.add(buildPontoon(p));
  group.add(buildPontoon(WAVE_BREAKER));
  group.add(buildMooredBoats([...PONTOONS, CLUB_PORT.pontoon]));
  group.add(buildSlipway(SLIPWAY, QUAY_LEVEL));
  group.add(buildBuildings());
  group.add(buildEntranceMarks());
  group.add(buildDinghyPark(DINGHY_PARK, () => QUAY_LEVEL));
  group.add(buildClubPort(heightAt));
  for (const s of SMALL_PIERS) group.add(buildSmallPier(s, heightAt));
  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return group;
}

/** Digue : profil trapézoïdal extrudé le long de l'axe, enrochement bosselé, musoir arrondi. */
function buildBreakwater(): THREE.Mesh {
  // Profil (décalage latéral, altitude) de gauche à droite.
  const profile: [number, number][] = [
    [-9, -3],
    [-6, 0],
    [-3.6, 1.7],
    [-1.8, BREAKWATER_CREST],
    [1.8, BREAKWATER_CREST],
    [3.6, 1.7],
    [6, 0],
    [9, -3],
  ];
  const axis = [...BREAKWATER_AXIS];
  // Musoir : on prolonge l'axe en rétrécissant le profil.
  const last = axis[axis.length - 1]!;
  const prev = axis[axis.length - 2]!;
  const dl = Math.hypot(last.x - prev.x, last.y - prev.y);
  const t = { x: (last.x - prev.x) / dl, y: (last.y - prev.y) / dl };
  const head: { p: Vec2; s: number }[] = [];
  for (let k = 1; k <= 5; k++) {
    const a = (k / 5) * (Math.PI / 2);
    head.push({ p: { x: last.x + t.x * 9 * Math.sin(a), y: last.y + t.y * 9 * Math.sin(a) }, s: Math.cos(a) });
  }
  const rows: { p: Vec2; n: Vec2; s: number }[] = [];
  for (let i = 0; i < axis.length; i++) {
    const a = axis[Math.max(0, i - 1)]!;
    const b = axis[Math.min(axis.length - 1, i + 1)]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    rows.push({ p: axis[i]!, n: { x: -(b.y - a.y) / l, y: (b.x - a.x) / l }, s: 1 });
  }
  const nEnd = rows[rows.length - 1]!.n;
  for (const h of head) rows.push({ p: h.p, n: nEnd, s: Math.max(0.08, h.s) });

  const pos: number[] = [];
  const col: number[] = [];
  const rock = srgb(0x9a8a69);
  const rockDark = srgb(0x6e6552);
  const path = srgb(0x9c968a);
  const c = new THREE.Color();
  rows.forEach((r, ri) => {
    profile.forEach(([off, y], k) => {
      const crest = k === 3 || k === 4;
      const bump = crest ? 0 : (fbm(ri * 1.7, k * 2.1, 2, 31) - 0.5) * 2.2;
      const o = off * (r.s < 1 ? Math.max(r.s, 0.35) : 1) + bump * 0.6;
      const yy = (y + (crest ? 0 : bump * 0.5)) * (r.s < 1 ? 0.4 + 0.6 * r.s : 1);
      pos.push(r.p.x + r.n.x * o, yy, -(r.p.y + r.n.y * o));
      if (crest) c.copy(path);
      else c.copy(rock).lerp(rockDark, hash2(ri, k, 33) * 0.6 + (y < 0.5 ? 0.3 : 0));
      col.push(c.r, c.g, c.b);
    });
  });
  const np = profile.length;
  const idx: number[] = [];
  for (let ri = 0; ri < rows.length - 1; ri++) {
    for (let k = 0; k < np - 1; k++) {
      const a = ri * np + k;
      const b = a + 1;
      const cc = a + np;
      const d = cc + 1;
      idx.push(a, cc, b, b, cc, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  const flat = geo.toNonIndexed();
  flat.computeVertexNormals(); // facettes : aspect d'enrochement
  const mesh = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
  mesh.name = 'digue';
  return mesh;
}

function boxAt(len: number, h: number, w: number, center: Vec2, y: number, dir: Vec2, material: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, h, w), material);
  m.position.copy(v3(center, y));
  m.rotation.y = yawAlongX(dir);
  return m;
}

function buildQuay(): THREE.Mesh {
  const a = quayPoint(-25);
  const b = quayPoint(QUAY_LENGTH);
  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const mid = { x: (a.x + b.x) / 2 + QUAY_NORMAL.x * -1, y: (a.y + b.y) / 2 + QUAY_NORMAL.y * -1 };
  const mesh = boxAt(len, QUAY_LEVEL + 2.5, 4, mid, (QUAY_LEVEL - 2.5) / 2, QUAY_DIR, new THREE.MeshStandardMaterial({ color: srgb(0xa8a399), roughness: 0.9 }));
  mesh.name = 'quai';
  return mesh;
}

const deckMat = new THREE.MeshStandardMaterial({ color: srgb(0x9d8f7a), roughness: 0.85 });
const pileMat = new THREE.MeshStandardMaterial({ color: srgb(0x5d5245), roughness: 0.9 });
const floatMat = new THREE.MeshStandardMaterial({ color: srgb(0xd8d8d2), roughness: 0.7 });

function buildPontoon(p: PontoonDef): THREE.Group {
  const g = new THREE.Group();
  g.name = p.id;
  const fixedPier = p.fingerSpacing === 0;
  const deckY = fixedPier ? 0.9 : 0.35;
  const mid = { x: p.root.x + (p.dir.x * p.length) / 2, y: p.root.y + (p.dir.y * p.length) / 2 };
  g.add(boxAt(p.length, 0.25, p.width, mid, deckY, p.dir, deckMat));
  if (!fixedPier) g.add(boxAt(p.length, 0.45, p.width * 0.9, mid, deckY - 0.3, p.dir, floatMat));
  const side = { x: -p.dir.y, y: p.dir.x };
  if (fixedPier) {
    // Pieux.
    const pile = new THREE.CylinderGeometry(0.15, 0.15, 4, 6);
    const piles: THREE.BufferGeometry[] = [];
    for (let s = 4; s < p.length; s += 6) {
      for (const k of [-1, 1]) {
        const q = { x: p.root.x + p.dir.x * s + side.x * k * (p.width / 2), y: p.root.y + p.dir.y * s + side.y * k * (p.width / 2) };
        piles.push(pile.clone().translate(q.x, -1.2, -q.y));
      }
    }
    g.add(new THREE.Mesh(mergeGeometries(piles)!, pileMat));
  } else {
    // Catways de part et d'autre.
    const fingers: THREE.BufferGeometry[] = [];
    for (let s = (p.boatsFrom ?? 0) + p.fingerSpacing; s < p.length - 1; s += p.fingerSpacing * 2) {
      for (const k of [-1, 1]) {
        const off = p.width / 2 + p.fingerLength / 2;
        const q = { x: p.root.x + p.dir.x * s + side.x * k * off, y: p.root.y + p.dir.y * s + side.y * k * off };
        const f = new THREE.BoxGeometry(0.7, 0.3, p.fingerLength).rotateY(yawAlongX(p.dir)).translate(q.x, deckY, -q.y);
        fingers.push(f);
      }
    }
    g.add(new THREE.Mesh(mergeGeometries(fingers)!, deckMat));
  }
  return g;
}

const PIER_DECK = 0.9;
const FLOAT_DECK = 0.35;

/** Petit ponton isolé : tablier sur pieux, ou passerelle inclinée puis flottant. */
function buildSmallPier(pier: SmallPierDef, heightAt: (p: Vec2) => number): THREE.Group {
  const g = new THREE.Group();
  g.name = pier.id;
  const piles: THREE.BufferGeometry[] = [];
  const pile = new THREE.CylinderGeometry(0.13, 0.13, 4, 6);
  pier.segments.forEach((s, i) => {
    const len = Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y);
    const dir = { x: (s.to.x - s.from.x) / len, y: (s.to.y - s.from.y) / len };
    const mid = { x: (s.from.x + s.to.x) / 2, y: (s.from.y + s.to.y) / 2 };
    if (s.kind === 'passerelle') {
      const a = Math.max(0.3, heightAt(s.from)) + 0.1;
      const m = boxAt(Math.hypot(len, a - FLOAT_DECK), 0.15, s.width, mid, (a + FLOAT_DECK) / 2 + 0.08, dir, deckMat);
      m.rotateZ(Math.atan2(FLOAT_DECK - a, len));
      g.add(m);
      return;
    }
    if (s.kind === 'flottant') {
      g.add(boxAt(len, 0.25, s.width, mid, FLOAT_DECK, dir, deckMat));
      g.add(boxAt(len, 0.45, s.width * 0.9, mid, FLOAT_DECK - 0.3, dir, floatMat));
      return;
    }
    // Les tabliers se recouvrent aux angles : 1 cm d'écart évite le scintillement.
    g.add(boxAt(len, 0.25, s.width, mid, PIER_DECK + i * 0.01, dir, deckMat));
    const n = Math.max(1, Math.round((len - 1) / 4));
    for (let k = 0; k <= n; k++) {
      const t = 0.5 + ((len - 1) * k) / n;
      for (const side of [-1, 1]) {
        const off = side * (s.width / 2 - 0.15);
        piles.push(pile.clone().translate(s.from.x + dir.x * t - dir.y * off, -1.2, -(s.from.y + dir.y * t + dir.x * off)));
      }
    }
  });
  if (piles.length) g.add(new THREE.Mesh(mergeGeometries(piles)!, pileMat));
  return g;
}

/** Voilier au mouillage, simplifié : coque, roof, mât, bôme avec housse. Avant vers +X, longueur 1. */
function boatParts(): { hull: THREE.BufferGeometry; cabin: THREE.BufferGeometry; mast: THREE.BufferGeometry; cover: THREE.BufferGeometry } {
  const shape = new THREE.Shape();
  shape.moveTo(-0.5, -0.15);
  shape.lineTo(0.12, -0.17);
  shape.quadraticCurveTo(0.42, -0.15, 0.5, 0);
  shape.quadraticCurveTo(0.42, 0.15, 0.12, 0.17);
  shape.lineTo(-0.5, 0.15);
  shape.lineTo(-0.5, -0.15);
  const hull = new THREE.ExtrudeGeometry(shape, { depth: 0.11, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.015, bevelSegments: 1, curveSegments: 6 });
  hull.rotateX(-Math.PI / 2).translate(0, -0.03, 0);
  const cabin = new THREE.BoxGeometry(0.32, 0.06, 0.2).translate(-0.02, 0.11, 0);
  const mast = new THREE.CylinderGeometry(0.007, 0.009, 1.25, 5).translate(0.08, 0.7, 0);
  const cover = new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6).rotateZ(Math.PI / 2).translate(-0.1, 0.24, 0);
  return { hull, cabin, mast, cover };
}

function buildMooredBoats(pontoons: readonly PontoonDef[]): THREE.Group {
  const placements: { p: Vec2; yaw: number; len: number; seed: number }[] = [];
  let seed = 0;
  for (const pt of pontoons) {
    const side = { x: -pt.dir.y, y: pt.dir.x };
    for (let s = (pt.boatsFrom ?? 0) + pt.fingerSpacing * 2; s < pt.length - 2; s += pt.fingerSpacing * 2) {
      for (const k of [-1, 1]) {
        seed++;
        if (hash2(seed, 3, 41) > pt.occupancy) continue;
        const len = (pt.boatLength ?? 7) + hash2(seed, 3, 42) * 3.5;
        const off = pt.width / 2 + len / 2 + 0.4;
        const p = { x: pt.root.x + pt.dir.x * s + side.x * k * off, y: pt.root.y + pt.dir.y * s + side.y * k * off };
        // Étrave vers le ponton.
        const bow = { x: -side.x * k, y: -side.y * k };
        placements.push({ p, yaw: yawAlongX(bow), len, seed });
      }
    }
  }
  const parts = boatParts();
  const mats = {
    hull: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }),
    cabin: new THREE.MeshStandardMaterial({ color: srgb(0xe9e6df), roughness: 0.5 }),
    mast: new THREE.MeshStandardMaterial({ color: srgb(0xc7ccd1), roughness: 0.3, metalness: 0.6 }),
    cover: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
  };
  const hullColors = [0xffffff, 0xf4f4f0, 0xffffff, 0x1d3557, 0xe9edf0, 0x9b2226].map(srgb);
  const coverColors = [0x1f3b70, 0x274472, 0x6b2737, 0x2b2b2b, 0x3c6e71].map(srgb);
  const group = new THREE.Group();
  group.name = 'bateaux-amarres';
  const meshes = (Object.keys(parts) as (keyof typeof parts)[]).map((k) => {
    const m = new THREE.InstancedMesh(parts[k], mats[k], placements.length);
    m.name = `bateaux-${k}`;
    group.add(m);
    return [k, m] as const;
  });
  const mtx = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  placements.forEach((b, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.yaw + (hash2(b.seed, 1, 43) - 0.5) * 0.06);
    mtx.compose(v3(b.p, 0.1), q, new THREE.Vector3(b.len, b.len, b.len));
    for (const [k, m] of meshes) {
      m.setMatrixAt(i, mtx);
      if (k === 'hull') m.setColorAt(i, hullColors[Math.floor(hash2(b.seed, 2, 44) * hullColors.length)]!);
      if (k === 'cover') m.setColorAt(i, coverColors[Math.floor(hash2(b.seed, 2, 45) * coverColors.length)]!);
    }
  });
  for (const [, m] of meshes) m.computeBoundingSphere();
  return group;
}

function buildSlipway(s: { top: Vec2; dir: Vec2; length: number; width: number }, topLevel: number): THREE.Mesh {
  const mid = { x: s.top.x + (s.dir.x * s.length) / 2, y: s.top.y + (s.dir.y * s.length) / 2 };
  const drop = topLevel + 1.6;
  const m = boxAt(Math.hypot(s.length, drop), 0.4, s.width, mid, topLevel - drop / 2 - 0.15, s.dir, new THREE.MeshStandardMaterial({ color: srgb(0xb3ada2), roughness: 0.95 }));
  // Inclinaison de la rampe vers l'eau (rotation autour de l'axe transversal local).
  m.rotateZ(-Math.atan2(drop, s.length));
  m.name = 'cale-de-mise-a-l-eau';
  return m;
}

function buildBuildings(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'batiments-du-port';
  const wall = new THREE.MeshStandardMaterial({ color: srgb(0xd9d2c3), roughness: 0.85 });
  const roofFlat = new THREE.MeshStandardMaterial({ color: srgb(0x6f7275), roughness: 0.8 });
  const roofTile = new THREE.MeshStandardMaterial({ color: srgb(0x9c4a33), roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: srgb(0x405a6a), roughness: 0.15, metalness: 0.4 });
  for (const b of PORT_BUILDINGS) {
    const [len, wid, h] = b.size;
    const dir = { x: Math.sin(b.bearing), y: Math.cos(b.bearing) };
    g.add(boxAt(len, h, wid, b.center, QUAY_LEVEL + h / 2, dir, wall));
    // Bandeau vitré côté lac.
    const front = { x: b.center.x + QUAY_NORMAL.x * (wid / 2 + 0.05), y: b.center.y + QUAY_NORMAL.y * (wid / 2 + 0.05) };
    g.add(boxAt(len * 0.9, h * 0.35, 0.1, front, QUAY_LEVEL + h * 0.45, dir, glass));
    if (b.roof === 'plat') {
      g.add(boxAt(len + 0.6, 0.5, wid + 0.6, b.center, QUAY_LEVEL + h + 0.25, dir, roofFlat));
    } else {
      const shape = new THREE.Shape([new THREE.Vector2(-wid / 2 - 0.4, 0), new THREE.Vector2(wid / 2 + 0.4, 0), new THREE.Vector2(0, wid * 0.38)]);
      const roof = new THREE.ExtrudeGeometry(shape, { depth: len + 0.8, bevelEnabled: false }).translate(0, 0, -(len + 0.8) / 2).rotateY(Math.PI / 2);
      const m = new THREE.Mesh(roof, roofTile);
      m.position.copy(v3(b.center, QUAY_LEVEL + h));
      m.rotation.y = yawAlongX(dir);
      g.add(m);
    }
  }
  return g;
}

function buildEntranceMarks(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'feux-d-entree';
  for (const e of ENTRANCE_MARKS) {
    if (e.side !== 'tribord') continue; // le rouge est une bouée (voir buoys3d)
    const color = srgb(0x1f8a3b);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 5, 10), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
    tower.position.copy(v3(e.position, BREAKWATER_CREST * 0.4 + 2.5));
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 8), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: color, emissiveIntensity: 0.6 }));
    lamp.position.copy(v3(e.position, BREAKWATER_CREST * 0.4 + 5.3));
    g.add(tower, lamp);
  }
  return g;
}

/** Parc à dériveurs et catamarans, en rangées sur un terre-plein. */
function buildDinghyPark(
  park: { center: Vec2; bearing: number; rows: number; cols: number; spacing: number },
  groundAt: (p: Vec2) => number,
): THREE.InstancedMesh {
  const hull = new THREE.CapsuleGeometry(0.7, 2.6, 2, 6).rotateZ(Math.PI / 2).scale(1, 0.35, 1);
  const along = { x: Math.sin(park.bearing), y: Math.cos(park.bearing) };
  const across = { x: along.y, y: -along.x };
  const items: Vec2[] = [];
  for (let a = 0; a < park.cols; a++) {
    for (let r = 0; r < park.rows; r++) {
      const u = (a - (park.cols - 1) / 2) * park.spacing * 0.55;
      const v = (r - (park.rows - 1) / 2) * park.spacing;
      items.push({ x: park.center.x + along.x * u + across.x * v, y: park.center.y + along.y * u + across.y * v });
    }
  }
  const mesh = new THREE.InstancedMesh(hull, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }), items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawAlongX(across));
  const colors = [0xffffff, 0xf2f2f2, 0xd62828, 0x1d4e89, 0xf4a261].map(srgb);
  items.forEach((p, i) => {
    m.compose(v3(p, groundAt(p) + 0.35), q, new THREE.Vector3(1, 1, 1));
    mesh.setMatrixAt(i, m);
    mesh.setColorAt(i, colors[Math.floor(hash2(i, 5, 50) * colors.length)]!);
  });
  mesh.computeBoundingSphere();
  mesh.name = 'parc-a-deriveurs';
  return mesh;
}

/** Mini-port du Club Nautique Haute Seine : ponton, cale, parking à dériveurs, club-house. */
function buildClubPort(heightAt: (p: Vec2) => number): THREE.Group {
  const g = new THREE.Group();
  g.name = 'club-nautique-haute-seine';
  g.add(buildPontoon(CLUB_PORT.pontoon));
  const s = CLUB_PORT.slipway;
  g.add(buildSlipway(s, Math.max(0.3, heightAt(s.top))));
  g.add(buildDinghyPark(CLUB_PORT.dinghyPark, (p) => Math.max(0.2, heightAt(p))));
  const h = CLUB_PORT.clubHouse;
  const [len, wid, ht] = h.size;
  const base = Math.max(0.2, heightAt(h.center));
  const dir = { x: Math.sin(h.bearing), y: Math.cos(h.bearing) };
  g.add(boxAt(len, ht + 1, wid, h.center, base + (ht - 1) / 2, dir, new THREE.MeshStandardMaterial({ color: srgb(0xd9d2c3), roughness: 0.85 })));
  const shape = new THREE.Shape([new THREE.Vector2(-wid / 2 - 0.4, 0), new THREE.Vector2(wid / 2 + 0.4, 0), new THREE.Vector2(0, wid * 0.38)]);
  const roof = new THREE.ExtrudeGeometry(shape, { depth: len + 0.8, bevelEnabled: false }).translate(0, 0, -(len + 0.8) / 2).rotateY(Math.PI / 2);
  const rm = new THREE.Mesh(roof, new THREE.MeshStandardMaterial({ color: srgb(0x9c4a33), roughness: 0.8 }));
  rm.position.copy(v3(h.center, base + ht));
  rm.rotation.y = yawAlongX(dir);
  g.add(rm);
  return g;
}
