/**
 * Objets semés en grand nombre (instanciés, par dalles de 1 km) : arbres de
 * lisière qui dessinent les berges boisées, arbres isolés et haies, peupliers,
 * maisons des villages.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from '@/core/frame';
import { Cover } from '../landcover';
import { hash2, pointInPolygon } from '../geometry';
import { VILLAGES } from '../features';
import type { TerrainModel } from './terrainModel';

const TILE = 1000;

type Placement = { p: Vec2; base: number; height: number; width: number; yaw: number; color: THREE.Color };

/** Regroupe les placements par dalle et crée un InstancedMesh par dalle. */
function instancedByTile(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, items: Placement[], castShadow = false): THREE.Group {
  const tiles = new Map<string, Placement[]>();
  for (const it of items) {
    const k = `${Math.floor(it.p.x / TILE)},${Math.floor(it.p.y / TILE)}`;
    const l = tiles.get(k);
    if (l) l.push(it);
    else tiles.set(k, [it]);
  }
  const group = new THREE.Group();
  group.name = name;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  for (const list of tiles.values()) {
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    list.forEach((it, i) => {
      q.setFromAxisAngle(up, it.yaw);
      m.compose(new THREE.Vector3(it.p.x, it.base, -it.p.y), q, new THREE.Vector3(it.width, it.height, it.width));
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, it.color);
    });
    mesh.computeBoundingSphere();
    mesh.castShadow = castShadow;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}

/** Géométrie non indexée (mergeGeometries exige des géométries homogènes). */
function flat(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  return geo.index ? geo.toNonIndexed() : geo;
}

function colorize(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const n = geo.attributes.position!.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([c.r, c.g, c.b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Feuillu : tronc + houppier (hauteur 1, largeur 1). */
function broadleafGeometry(): THREE.BufferGeometry {
  const trunk = colorize(new THREE.CylinderGeometry(0.035, 0.05, 0.4, 5, 1, true).translate(0, 0.2, 0), 0x6b5a45);
  const crown = colorize(new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.75, 1).translate(0, 0.62, 0), 0xffffff);
  return mergeGeometries([flat(trunk), flat(crown)])!;
}

/** Peuplier / résineux : silhouette élancée. */
function slenderGeometry(): THREE.BufferGeometry {
  const trunk = colorize(new THREE.CylinderGeometry(0.03, 0.045, 0.2, 5, 1, true).translate(0, 0.1, 0), 0x6b5a45);
  const crown = colorize(new THREE.ConeGeometry(0.5, 0.88, 7, 1, true).translate(0, 0.56, 0), 0xffffff);
  return mergeGeometries([flat(trunk), flat(crown)])!;
}

/** Maison : murs + toit à deux pans (1 × 1 × 1 avant mise à l'échelle). */
function houseGeometry(): THREE.BufferGeometry {
  const walls = colorize(new THREE.BoxGeometry(1, 0.62, 0.7).translate(0, 0.31, 0), 0xffffff);
  const roofShape = new THREE.Shape([new THREE.Vector2(-0.42, 0), new THREE.Vector2(0.42, 0), new THREE.Vector2(0, 0.38)]);
  const roof = colorize(new THREE.ExtrudeGeometry(roofShape, { depth: 1.04, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.52, 0.62, 0), 0xb4553a);
  return mergeGeometries([flat(walls), flat(roof)])!;
}

export function buildScatter(model: TerrainModel, heightAt: (p: Vec2) => number): THREE.Group {
  const lake = model.lake;
  const g = lake.landcover;
  const greens = [0x3f5f2c, 0x4b6b30, 0x56753a, 0x37542a, 0x5f7d3a].map((h) => new THREE.Color().setHex(h, THREE.SRGBColorSpace));
  const broad: Placement[] = [];
  const slender: Placement[] = [];
  const isForest = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < g.width && j < g.height && g.data[j * g.width + i] === Cover.Forest;

  for (let j = 0; j < g.height; j++) {
    for (let i = 0; i < g.width; i++) {
      const cover = g.data[j * g.width + i];
      if (cover === Cover.Water) continue;
      const r = hash2(i, j, 1);
      const p = { x: g.originX + (i + hash2(i, j, 2)) * g.cell, y: g.originY + (j + hash2(i, j, 3)) * g.cell };
      let place = false;
      let height = 0;
      if (cover === Cover.Forest) {
        // Lisière : maille forestière voisine d'une maille non forestière.
        const edge = !isForest(i - 1, j) || !isForest(i + 1, j) || !isForest(i, j - 1) || !isForest(i, j + 1);
        if (!edge) continue;
        const inland = model.inland(p);
        if (inland < 3) continue;
        // Densité plus forte près du lac, là où on les voit de près.
        const prob = inland < 600 ? 0.95 : inland < 2000 ? 0.5 : 0.25;
        if (r > prob) continue;
        place = true;
        height = Math.max(9, model.canopyHeight(p, inland) + 1 + hash2(i, j, 4) * 3);
      } else {
        const inland = model.inland(p);
        if (inland < 4) continue;
        // Arbres isolés, haies et bosquets dans la campagne ; quelques arbres sur les berges.
        const prob = inland < 25 ? 0.05 : 0.012;
        if (r > prob) continue;
        place = true;
        height = 7 + hash2(i, j, 5) * 10;
      }
      if (!place) continue;
      const item: Placement = {
        p,
        base: heightAt(p) - 0.3,
        height,
        width: height * (0.5 + 0.25 * hash2(i, j, 6)),
        yaw: hash2(i, j, 7) * Math.PI * 2,
        color: greens[Math.floor(hash2(i, j, 8) * greens.length)]!.clone().multiplyScalar(0.85 + 0.3 * hash2(i, j, 9)),
      };
      if (hash2(i, j, 10) < 0.18) {
        item.width = height * 0.32;
        slender.push(item);
      } else broad.push(item);
    }
  }

  // Rideau de peupliers derrière la plage de Mesnil (visible sur la photo aérienne).
  for (let k = 0; k < 36; k++) {
    const p = { x: 230 + k * 9 * 0.743 - 60 * 0.669, y: 120 + k * 9 * 0.669 + 60 * 0.743 };
    if (model.inland(p) < 30) continue;
    const h = 20 + hash2(k, 0, 12) * 6;
    slender.push({ p, base: heightAt(p) - 0.3, height: h, width: h * 0.18, yaw: 0, color: greens[1]!.clone() });
  }

  const vegMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const group = new THREE.Group();
  group.name = 'vegetation-et-villages';
  group.add(instancedByTile('arbres-feuillus', broadleafGeometry(), vegMat, broad, true));
  group.add(instancedByTile('arbres-elances', slenderGeometry(), vegMat, slender, true));

  // Maisons.
  const houses: Placement[] = [];
  const walls = [0xf1e7d6, 0xe8dcc6, 0xf7f2ea, 0xdcd0bb].map((h) => new THREE.Color().setHex(h, THREE.SRGBColorSpace));
  VILLAGES.forEach((v, vi) => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const q of v.polygon) {
      minX = Math.min(minX, q.x);
      minY = Math.min(minY, q.y);
      maxX = Math.max(maxX, q.x);
      maxY = Math.max(maxY, q.y);
    }
    let placed = 0;
    for (let tries = 0; tries < v.houses * 8 && placed < v.houses; tries++) {
      const p = { x: minX + hash2(tries, vi, 20) * (maxX - minX), y: minY + hash2(tries, vi, 21) * (maxY - minY) };
      if (!pointInPolygon(p, v.polygon)) continue;
      if (model.inland(p) < 25 || model.inPortPlatform(p)) continue;
      if (houses.some((h) => Math.abs(h.p.x - p.x) < 16 && Math.abs(h.p.y - p.y) < 16)) continue;
      const s = 9 + hash2(tries, vi, 22) * 6;
      houses.push({
        p,
        base: heightAt(p) - 0.2,
        height: s * 0.75,
        width: s,
        yaw: Math.round(hash2(tries, vi, 23) * 4) * (Math.PI / 2) + (hash2(tries, vi, 24) - 0.5) * 0.3,
        color: walls[Math.floor(hash2(tries, vi, 25) * walls.length)]!,
      });
      placed++;
    }
  });
  group.add(instancedByTile('maisons', houseGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), houses, true));
  return group;
}
