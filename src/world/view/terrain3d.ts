/**
 * Maillage du terrain : relief, fond du lac, plages, champs, canopée des
 * berges boisées. Découpé en dalles pour profiter du « frustum culling ».
 * Un anneau grossier prolonge la campagne jusqu'à l'horizon.
 */
import * as THREE from 'three';
import type { Vec2 } from '@/core/frame';
import { fbm, hash2 } from '../geometry';
import { pointInPolygon } from '../geometry';
import { VILLAGES } from '../features';
import { NAUTICAL_BASES } from '../bases';
import { lerp, smoothstep, type TerrainModel } from './terrainModel';

const STEP = 12;
const CHUNK = 96;

const C = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
const PALETTE = {
  fond: C(0x5f6148),
  sable: C(0xb9a67c),
  berge: C(0x6f7f46),
  quai: C(0x8e8a82),
  pelouse: C(0x6e9142),
  /** Herbe rase et terre battue des parkings à bateaux. */
  prairie: C(0x788a52),
  foret: [C(0x2d4622), C(0x3a5a2a), C(0x445f2b), C(0x34502a)],
  lisiere: C(0x1d2b16),
  village: C(0x7d8a5c),
  champs: [C(0xb59d5c), C(0x7a9a44), C(0x8bab4c), C(0x7d6446), C(0xa39466), C(0x668a3d), C(0xbfae72), C(0x5f7f38)],
};

export interface TerrainBuild {
  group: THREE.Group;
  /** Altitude du sol rendu (bilinéaire sur la grille du terrain), pour poser les objets. */
  heightAt(p: Vec2): number;
}

export function buildTerrain(model: TerrainModel): TerrainBuild {
  const g = model.lake.landcover;
  const x0 = g.originX;
  const y0 = g.originY;
  const nx = Math.floor((g.width * g.cell) / STEP) + 1;
  const ny = Math.floor((g.height * g.cell) / STEP) + 1;

  const ground = new Float32Array(nx * ny);
  const height = new Float32Array(nx * ny);
  const colors = new Float32Array(nx * ny * 3);
  const tmp = new THREE.Color();
  const villages = VILLAGES.map((v) => v.polygon);
  const lawns = NAUTICAL_BASES.flatMap((b) => b.clear);

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const p = { x: x0 + i * STEP, y: y0 + j * STEP };
      const inland = model.inland(p);
      const forest = inland > 0 ? model.forestFactor(p) : 0;
      const h = model.groundHeight(p, inland);
      const k = j * nx + i;
      ground[k] = h;
      height[k] = h;
      groundColor(model, p, inland, forest, villages, lawns, tmp);
      colors.set([tmp.r, tmp.g, tmp.b], k * 3);
    }
  }

  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  const group = new THREE.Group();
  group.name = 'terrain';

  for (let cj = 0; cj < ny - 1; cj += CHUNK) {
    for (let ci = 0; ci < nx - 1; ci += CHUNK) {
      const w = Math.min(CHUNK, nx - 1 - ci) + 1;
      const h = Math.min(CHUNK, ny - 1 - cj) + 1;
      const pos = new Float32Array(w * h * 3);
      const nor = new Float32Array(w * h * 3);
      const col = new Float32Array(w * h * 3);
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const gi = ci + i;
          const gj = cj + j;
          const k = gj * nx + gi;
          const o = (j * w + i) * 3;
          pos[o] = x0 + gi * STEP;
          pos[o + 1] = height[k]!;
          pos[o + 2] = -(y0 + gj * STEP);
          // Normale par différences centrées sur la grille complète (pas de couture entre dalles).
          const hl = height[gj * nx + Math.max(0, gi - 1)]!;
          const hr = height[gj * nx + Math.min(nx - 1, gi + 1)]!;
          const hd = height[Math.max(0, gj - 1) * nx + gi]!;
          const hu = height[Math.min(ny - 1, gj + 1) * nx + gi]!;
          // Three : x = Est, z = −Nord ⇒ dh/dz = −dh/dNord.
          const n = new THREE.Vector3(-(hr - hl) / (2 * STEP), 1, (hu - hd) / (2 * STEP)).normalize();
          nor[o] = n.x;
          nor[o + 1] = n.y;
          nor[o + 2] = n.z;
          col[o] = colors[k * 3]!;
          col[o + 1] = colors[k * 3 + 1]!;
          col[o + 2] = colors[k * 3 + 2]!;
        }
      }
      const idx: number[] = [];
      for (let j = 0; j < h - 1; j++) {
        for (let i = 0; i < w - 1; i++) {
          const a = j * w + i;
          const b = a + 1;
          const c = a + w;
          const d = c + 1;
          // Ordre anti-horaire vu du dessus (z = −Nord).
          idx.push(a, b, c, b, d, c);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, material);
      mesh.receiveShadow = true;
      group.add(mesh);
    }
  }

  group.add(buildOuterRing(model, { x0, y0, x1: x0 + (nx - 1) * STEP, y1: y0 + (ny - 1) * STEP }, material));

  const heightAt = (p: Vec2): number => {
    const fx = (p.x - x0) / STEP;
    const fy = (p.y - y0) / STEP;
    const i = Math.min(nx - 2, Math.max(0, Math.floor(fx)));
    const j = Math.min(ny - 2, Math.max(0, Math.floor(fy)));
    const tx = Math.min(1, Math.max(0, fx - i));
    const ty = Math.min(1, Math.max(0, fy - j));
    const v = (ii: number, jj: number): number => ground[jj * nx + ii]!;
    return lerp(lerp(v(i, j), v(i + 1, j), tx), lerp(v(i, j + 1), v(i + 1, j + 1), tx), ty);
  };
  return { group, heightAt };
}

function groundColor(
  model: TerrainModel,
  p: Vec2,
  inland: number,
  forest: number,
  villages: readonly (readonly Vec2[])[],
  lawns: readonly (readonly Vec2[])[],
  out: THREE.Color,
): void {
  const n = fbm(p.x / 35, p.y / 35, 3, 1);
  if (inland > 0 && lawns.some((v) => pointInPolygon(p, v))) {
    out.copy(PALETTE.prairie).multiplyScalar(0.9 + 0.2 * n);
    return;
  }
  const type = model.groundType(p, inland, forest);
  switch (type) {
    case 'eau':
      out.copy(PALETTE.fond).lerp(PALETTE.sable, smoothstep(-6, 0, inland) * 0.6);
      break;
    case 'sable':
      out.copy(PALETTE.sable);
      break;
    case 'quai':
      // Quai et parkings bétonnés près de l'eau, pelouses et arbres derrière.
      out.copy(inland < 45 || fbm(p.x / 40, p.y / 40, 2, 8) > 0.55 ? PALETTE.quai : PALETTE.pelouse);
      break;
    case 'foret': {
      const pick = PALETTE.foret[Math.floor(fbm(p.x / 90, p.y / 90, 2, 4) * 7) % PALETTE.foret.length]!;
      out.copy(pick);
      // Lisière : la paroi de la canopée est plus sombre (ombre sous les arbres).
      // Sous-bois sombre à la lisière, là où les arbres ne couvrent pas tout le sol.
      if (forest < 0.85) out.lerp(PALETTE.lisiere, 0.5);
      break;
    }
    case 'berge':
      out.copy(PALETTE.berge).lerp(PALETTE.sable, (1 - inland / 18) * 0.2);
      break;
    case 'champ': {
      if (villages.some((v) => pointInPolygon(p, v))) {
        out.copy(PALETTE.village);
        break;
      }
      // Parcellaire : grandes parcelles orientées, cultures variées.
      const a = 0.42;
      const u = p.x * Math.cos(a) - p.y * Math.sin(a);
      const v = p.x * Math.sin(a) + p.y * Math.cos(a);
      const pu = Math.floor(u / 230);
      const pv = Math.floor(v / (150 + 120 * hash2(pu, 7)));
      const crop = PALETTE.champs[Math.floor(hash2(pu, pv, 11) * PALETTE.champs.length)]!;
      out.copy(crop);
      break;
    }
  }
  out.multiplyScalar(0.9 + 0.2 * n);
}

/** Campagne lointaine : grille grossière jusqu'à 25 km, cachée sous le terrain détaillé à l'intérieur. */
function buildOuterRing(model: TerrainModel, inner: { x0: number; y0: number; x1: number; y1: number }, material: THREE.Material): THREE.Mesh {
  const R = 25000;
  const step = 240;
  const cx = (inner.x0 + inner.x1) / 2;
  const cy = (inner.y0 + inner.y1) / 2;
  const n = Math.ceil((2 * R) / step) + 1;
  const pos: number[] = [];
  const col: number[] = [];
  const tmp = new THREE.Color();
  const isInner = (x: number, y: number): boolean => x > inner.x0 && x < inner.x1 && y > inner.y0 && y < inner.y1;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = cx - R + i * step;
      const y = cy - R + j * step;
      const p = { x, y };
      const forest = model.proceduralForest(p);
      // Campagne plate ; la forêt lointaine est un léger relief sombre (silhouette des arbres).
      const hills = (fbm(x / 2600, y / 2600, 3, 3) - 0.45) * 5;
      let h = 2.2 + hills + forest * 14;
      if (isInner(x, y)) h = Math.min(h, 0) - 5;
      pos.push(x, h, -y);
      if (forest > 0.5) tmp.copy(PALETTE.foret[1]!);
      else tmp.copy(PALETTE.champs[Math.floor(hash2(Math.floor(x / 600), Math.floor(y / 400), 5) * PALETTE.champs.length)]!);
      tmp.multiplyScalar(0.85);
      col.push(tmp.r, tmp.g, tmp.b);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < n - 1; i++) {
      const xa = cx - R + i * step;
      const ya = cy - R + j * step;
      // Maille entièrement sous le terrain détaillé : inutile.
      if (isInner(xa, ya) && isInner(xa + step, ya + step)) continue;
      const a = j * n + i;
      idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'campagne-lointaine';
  return mesh;
}
