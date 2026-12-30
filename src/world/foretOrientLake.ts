/**
 * Lac de la Forêt d'Orient : implémentation de WorldQuery (lot « Univers »).
 *
 * - Contour réel (23 km²) extrait de la vue satellite → distance signée à la
 *   rive : grille de 10 m (transformée de distance) affinée près du bord par
 *   un calcul exact sur les segments du contour.
 * - Ouvrages du port (digue, pontons, bateaux amarrés) ajoutés comme obstacles.
 * - Profondeur modélisée (pas de bathymétrie publique) : 0 m au bord, environ
 *   18 m en plein centre (valeurs confirmées par fab) ; bassin du port à 3 m ;
 *   plages en pente très douce.
 * - Abri du vent derrière les berges boisées, d'après la carte d'occupation du sol.
 *
 * Aucune dépendance à Three.js : utilisable par la physique et dans les tests.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import type { Meters, Radians, Ratio } from '@/core/units';
import type { Buoy, LakeZone, SpawnPoint, WorldBounds, WorldQuery } from '@/contracts';
import { LAKE_RINGS } from './data/lakeOutline';
import { Cover, decodeLandcover, type LandcoverGrid } from './landcover';
import { closestOnPolyline, closestOnSegment, distanceTransform, pointInPolygon, ringToPoints, ScalarGrid, SegmentIndex } from './geometry';
import { BEACHES, MOORING_FIELD, REGATTA_MARKS, REGATTA_MARK_SIZE, RESERVE_BUOY_LINE, RESERVE_POLYGON, VILLAGES } from './features';
import { NAUTICAL_BASES } from './bases';
import { BERTHS, DOCKS } from './harbour';
import { BREAKWATER_AXIS, BREAKWATER_HALF_WIDTH, CLUB_BASIN, CLUB_PORT, ENTRANCE_MARKS, PIER_BASINS, PONTOONS, PORT_BASIN, PORT_SPAWN, SMALL_PIERS, WAVE_BREAKER, type PontoonDef } from './port';

/** Obstacle « gélule » : polyligne épaissie. */
const CLASSIC_BUOYS: readonly Vec2[] = REGATTA_MARKS.map((m) => m.position);

interface Capsule {
  line: Vec2[];
  halfWidth: number;
  /** Ponton (avec ses catways et ses bateaux), par opposition à la digue. */
  dock?: boolean;
}

const SDF_CELL = 10;
const SDF_MARGIN = 400;
/** En deçà de cette distance (m) à la rive, on calcule la distance exacte. */
const EXACT_BAND = 40;
/** Hauteur typique des arbres des berges (m) et portée de l'abri en hauteurs. */
const TREE_HEIGHT = 20;
const SHELTER_REACH = 14;
const MAX_SHELTER = 0.65;

export class ForetOrientLake implements WorldQuery {
  readonly bounds: WorldBounds;
  readonly spawn: SpawnPoint = PORT_SPAWN;
  readonly zones: LakeZone[];
  readonly buoys: Buoy[];
  readonly landcover: LandcoverGrid;
  /**
   * Mailles boisées (même grille que `landcover`) : la forêt, plus le liseré de
   * berge entre la forêt et l'eau, que fab décrit comme un rideau d'arbres dense
   * et continu (sauf côté port, plages et villages). Sert au rendu des arbres ET
   * à l'abri du vent, pour que les deux restent cohérents.
   */
  readonly wooded: Uint8Array;
  /** Contour du lac (premier anneau = rive extérieure). */
  readonly rings: Vec2[][];

  private readonly index: SegmentIndex;
  private readonly sdf: ScalarGrid;
  private readonly obstacles: Capsule[];
  /** Bouées roses de régate sur l'eau en ce moment. */
  raceBuoys: readonly Vec2[] = CLASSIC_BUOYS;
  readonly docks = DOCKS;
  readonly berths = BERTHS;
  /** Emprises des groupes d'ouvrages, élargies (au-delà, la distance aux ouvrages n'importe plus). */
  private readonly structureBoxes: { x0: number; y0: number; x1: number; y1: number }[];
  private readonly beachLines: { from: Vec2; to: Vec2; width: number }[];

  constructor() {
    this.rings = LAKE_RINGS.map(ringToPoints);
    this.index = new SegmentIndex(this.rings);
    this.sdf = buildSdf(this.rings);
    this.landcover = decodeLandcover();
    this.obstacles = buildObstacles();
    this.structureBoxes = [
      { x0: -600, y0: -600, x1: 600, y1: 600 },
      { x0: CLUB_PORT.pontoon.root.x - 400, y0: CLUB_PORT.pontoon.root.y - 400, x1: CLUB_PORT.pontoon.root.x + 500, y1: CLUB_PORT.pontoon.root.y + 600 },
      ...SMALL_PIERS.map((s) => s.segments[0]!.from).map((p) => ({ x0: p.x - 300, y0: p.y - 300, x1: p.x + 300, y1: p.y + 300 })),
    ];
    this.beachLines = BEACHES.map((b) => ({ from: b.from, to: b.to, width: b.width }));
    this.wooded = this.buildWooded();
    const g = this.landcover;
    this.bounds = {
      min: { x: g.originX, y: g.originY },
      max: { x: g.originX + g.width * g.cell, y: g.originY + g.height * g.cell },
    };
    this.zones = this.buildZones();
    this.buoys = this.buildBuoys();
  }

  /** Vrai si p est dans une maille boisée (voir `wooded`). */
  woodedAt(p: Vec2): boolean {
    const g = this.landcover;
    const ci = Math.floor((p.x - g.originX) / g.cell);
    const cj = Math.floor((p.y - g.originY) / g.cell);
    if (ci < 0 || cj < 0 || ci >= g.width || cj >= g.height) return false;
    return this.wooded[cj * g.width + ci] === 1;
  }

  /** Rive dégagée : port, plages, villages (pas de rideau d'arbres). */
  isOpenShore(p: Vec2): boolean {
    if (Math.hypot(p.x - 150, p.y) < 450) return true;
    if (Math.hypot(p.x - CLUB_PORT.clubHouse.center.x, p.y - CLUB_PORT.clubHouse.center.y) < 160) return true;
    if (NAUTICAL_BASES.some((b) => b.clear.some((poly) => pointInPolygon(p, poly)))) return true;
    for (const s of SMALL_PIERS) if (Math.hypot(p.x - s.segments[0]!.from.x, p.y - s.segments[0]!.from.y) < s.clearing) return true;
    for (const b of this.beachLines) if (closestOnSegment(p, b.from, b.to).d < 160) return true;
    return VILLAGES.some((v) => pointInPolygon(p, v.polygon));
  }

  private buildWooded(): Uint8Array {
    const g = this.landcover;
    const { width: w, height: h } = g;
    const out = new Uint8Array(w * h);
    // Proximité de la forêt : dilatation de 4 mailles (40 m), séparable.
    const forest = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) forest[i] = g.data[i] === Cover.Forest ? 1 : 0;
    const R = 4;
    const tmp = new Uint8Array(w * h);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        let v = 0;
        for (let k = Math.max(0, i - R); k <= Math.min(w - 1, i + R) && !v; k++) v = forest[j * w + k]!;
        tmp[j * w + i] = v;
      }
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const idx = j * w + i;
        if (forest[idx]) {
          out[idx] = 1;
          continue;
        }
        if (g.data[idx] !== Cover.Open) continue;
        let near = 0;
        for (let k = Math.max(0, j - R); k <= Math.min(h - 1, j + R) && !near; k++) near = tmp[k * w + i]!;
        if (!near) continue;
        const p = { x: g.originX + (i + 0.5) * g.cell, y: g.originY + (j + 0.5) * g.cell };
        const d = this.sdf.contains(p) ? this.sdf.sample(p) : -1e3;
        // Liseré entre l'eau et la forêt seulement (pas les lisières des champs).
        if (d > 0 || d < -50) continue;
        if (this.isOpenShore(p)) continue;
        out[idx] = 1;
      }
    return out;
  }

  // ---------------------------------------------------------------- rive

  /** Distance signée à la rive naturelle seule (sans les ouvrages). */
  naturalShoreDistance(p: Vec2): Meters {
    if (!this.sdf.contains(p)) return -SDF_MARGIN;
    const coarse = this.sdf.sample(p);
    const ac = Math.abs(coarse);
    if (ac >= EXACT_BAND) return coarse;
    const near = this.index.nearest(p, EXACT_BAND * 2);
    if (!near) return coarse;
    const exact = this.index.contains(p) ? near.d : -near.d;
    // Raccord progressif entre calcul exact (près du bord) et grille (au large).
    const t = Math.max(0, (ac - EXACT_BAND / 2) / (EXACT_BAND / 2));
    return exact * (1 - t) + coarse * t;
  }

  /** Distance signée aux ouvrages (> 0 hors ouvrage). */
  structureDistance(p: Vec2, docks = true): Meters {
    let best = Infinity;
    for (const o of this.obstacles) {
      if (o.dock && !docks) continue;
      best = Math.min(best, closestOnPolyline(p, o.line).d - o.halfWidth);
    }
    return best;
  }

  setRaceBuoys(positions: readonly Vec2[] | null): void {
    this.raceBuoys = positions ?? CLASSIC_BUOYS;
  }

  shoreDistance(p: Vec2, docks = true): Meters {
    let n = this.naturalShoreDistance(p);
    for (const b of this.raceBuoys) n = Math.min(n, Math.hypot(p.x - b.x, p.y - b.y) - REGATTA_MARK_SIZE.obstacleRadius);
    // Test rapide : les ouvrages sont regroupés (port de Mesnil, club des Grands Sillons, petits pontons).
    if (!this.structureBoxes.some((b) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1)) return n;
    return Math.min(n, this.structureDistance(p, docks));
  }

  shoreNormal(p: Vec2): Vec2 {
    const h = 1;
    const gx = this.shoreDistance({ x: p.x + h, y: p.y }) - this.shoreDistance({ x: p.x - h, y: p.y });
    const gy = this.shoreDistance({ x: p.x, y: p.y + h }) - this.shoreDistance({ x: p.x, y: p.y - h });
    const len = Math.hypot(gx, gy);
    return len > 1e-9 ? { x: gx / len, y: gy / len } : { x: 0, y: 1 };
  }

  // ---------------------------------------------------------------- fond

  depthAt(p: Vec2, docks = true): Meters {
    const d = this.shoreDistance(p, docks);
    if (d <= 0) return d;
    // Les ouvrages (digue, pontons, quai) bloquent, mais ne font pas remonter
    // le fond autour d'eux : la profondeur ne dépend que de la rive naturelle.
    return this.depthFromShoreDistance(p, this.naturalShoreDistance(p));
  }

  /** Profondeur (m) en un point d'eau situé à `d` m de la rive. */
  depthFromShoreDistance(p: Vec2, d: Meters): Meters {
    // Confirmé par fab : 0 m au bord, environ 18 m en plein centre du lac.
    const dMax = 18;
    let slope = 330;
    for (const b of this.beachLines) {
      if (closestOnSegment(p, b.from, b.to).d < 350) slope = 650;
    }
    let depth = dMax * (1 - Math.exp(-d / slope)) + Math.min(d, 2) * 0.15;
    // Bassins dragués (port de Mesnil, ponton du club) : on y navigue et on y
    // accoste avec 1,50 m de tirant d'eau, jusqu'au pied du quai.
    if (pointInPolygon(p, PORT_BASIN)) depth = Math.min(Math.max(depth, 2.8), 3.5);
    else if (pointInPolygon(p, CLUB_BASIN) || PIER_BASINS.some((b) => pointInPolygon(p, b))) depth = Math.max(depth, 2.5);
    return depth;
  }

  isNavigable(p: Vec2, draft: Meters): boolean {
    return this.depthAt(p) > draft;
  }

  withoutDocks(): WorldQuery {
    // Vue sur ce même lac (les bouées de régate restent partagées) : seuls les fonds changent.
    const open = Object.create(this) as ForetOrientLake;
    open.depthAt = (p) => this.depthAt(p, false);
    open.shoreDistance = (p) => this.shoreDistance(p, false);
    return open;
  }

  // ---------------------------------------------------------------- vent

  windShelter(p: Vec2, windFrom: Radians): Ratio {
    const u = bearingToUnit(windFrom);
    const step = 20;
    const reach = TREE_HEIGHT * SHELTER_REACH;
    let shelter = 0;
    for (let s = step; s <= reach; s += step) {
      const q = { x: p.x + u.x * s, y: p.y + u.y * s };
      const cover = this.landcover.at(q);
      if (cover === Cover.Water) continue;
      if (this.naturalShoreDistance(q) > 0) continue; // la carte et le contour peuvent différer de quelques mètres
      const trees = this.woodedAt(q);
      const height = trees ? TREE_HEIGHT : 2.5;
      const k = 1 - s / (height * SHELTER_REACH);
      if (k > 0) shelter = Math.max(shelter, MAX_SHELTER * k * (trees ? 1 : 0.5));
    }
    return shelter;
  }

  // ---------------------------------------------------------------- zones

  zoneAt(p: Vec2): LakeZone | null {
    for (const z of this.zones) if (pointInPolygon(p, z.polygon)) return z;
    return null;
  }

  private buildZones(): LakeZone[] {
    const zones: LakeZone[] = [
      { id: 'reserve-nord-est', kind: 'reserve', label: 'Réserve naturelle (anse des Oiseaux) : navigation interdite', polygon: RESERVE_POLYGON },
      { id: 'port-mesnil', kind: 'port', label: 'Port de Mesnil-Saint-Père : allure réduite', polygon: PORT_BASIN },
    ];
    for (const b of BEACHES) {
      if (!b.swimZone) continue;
      const poly = this.swimZonePolygon(b.from, b.to, b.swimZone.length, b.swimZone.depth);
      if (poly) zones.push({ id: `baignade-${b.id}`, kind: 'baignade', label: `Zone de baignade (${b.label}) : interdite aux voiliers`, polygon: poly });
    }
    return zones;
  }

  /** Rectangle de baignade posé sur la rive la plus proche du milieu de la plage. */
  private swimZonePolygon(from: Vec2, to: Vec2, length: number, depth: number): Vec2[] | null {
    const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
    const s = this.index.nearest(mid, 600);
    if (!s) return null;
    const tl = Math.hypot(to.x - from.x, to.y - from.y);
    const t = { x: (to.x - from.x) / tl, y: (to.y - from.y) / tl };
    let n = { x: -t.y, y: t.x };
    if (this.naturalShoreDistance({ x: s.x + n.x * 30, y: s.y + n.y * 30 }) < 0) n = { x: -n.x, y: -n.y };
    const at = (a: number, b: number): Vec2 => ({ x: s.x + t.x * a + n.x * b, y: s.y + t.y * a + n.y * b });
    return [at(-length / 2, -10), at(length / 2, -10), at(length / 2, depth), at(-length / 2, depth)];
  }

  private buildBuoys(): Buoy[] {
    const buoys: Buoy[] = [];
    const water = (p: Vec2, min = 1): boolean => this.depthAt(p) > min;
    // Entrée de la réserve.
    for (const p of sampleLine(RESERVE_BUOY_LINE, 70)) if (water(p, 1.5)) buoys.push({ position: p, kind: 'jaune', zoneId: 'reserve-nord-est' });
    // Zones de baignade : les trois côtés au large.
    for (const z of this.zones) {
      if (z.kind !== 'baignade') continue;
      const [a, b, c, d] = z.polygon as [Vec2, Vec2, Vec2, Vec2];
      for (const p of sampleLine([b, c, d, a], 25)) if (water(p, 0.6)) buoys.push({ position: p, kind: 'jaune', zoneId: z.id });
    }
    // Corps-morts de l'école de voile.
    const m = MOORING_FIELD;
    for (let r = 0; r < m.rows; r++) {
      for (let c = 0; c < m.cols; c++) {
        const p = { x: m.center.x + (c - (m.cols - 1) / 2) * m.spacing, y: m.center.y + (r - (m.rows - 1) / 2) * m.spacing };
        if (water(p, 1.5)) buoys.push({ position: p, kind: 'mouillage' });
      }
    }
    for (const e of ENTRANCE_MARKS) if (e.side === 'babord' && water(e.position, 0.8)) buoys.push({ position: e.position, kind: 'babord' });
    // Parcours de régate.
    for (const m of REGATTA_MARKS) buoys.push({ position: m.position, kind: 'regate' });
    return buoys;
  }
}

/** Points régulièrement espacés le long d'une polyligne (extrémités comprises). */
export function sampleLine(line: readonly Vec2[], spacing: number): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(len / spacing));
    for (let k = 0; k < n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  out.push(line[line.length - 1]!);
  return out;
}

function buildSdf(rings: Vec2[][]): ScalarGrid {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of rings)
    for (const p of r) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  const ox = Math.floor((minX - SDF_MARGIN) / SDF_CELL) * SDF_CELL;
  const oy = Math.floor((minY - SDF_MARGIN) / SDF_CELL) * SDF_CELL;
  const w = Math.ceil((maxX + SDF_MARGIN - ox) / SDF_CELL);
  const h = Math.ceil((maxY + SDF_MARGIN - oy) / SDF_CELL);
  const grid = new ScalarGrid(ox, oy, SDF_CELL, w, h);

  // Remplissage par balayage (pair-impair) au centre des mailles.
  const inside = new Uint8Array(w * h);
  const xs: number[] = [];
  for (let j = 0; j < h; j++) {
    const y = grid.cellY(j);
    xs.length = 0;
    for (const r of rings) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!;
        const b = r[(i + 1) % r.length]!;
        if (a.y > y !== b.y > y) xs.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k]! - ox) / SDF_CELL - 0.5));
      const i1 = Math.min(w - 1, Math.floor((xs[k + 1]! - ox) / SDF_CELL - 0.5));
      for (let i = i0; i <= i1; i++) inside[j * w + i] = 1;
    }
  }
  const outside = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) outside[i] = inside[i] ? 0 : 1;
  const dToLand = distanceTransform(outside, w, h);
  const dToWater = distanceTransform(inside, w, h);
  for (let i = 0; i < w * h; i++) {
    // Le bord passe à mi-chemin entre deux mailles de nature différente.
    grid.data[i] = inside[i] ? (dToLand[i]! - 0.5) * SDF_CELL : -(dToWater[i]! - 0.5) * SDF_CELL;
  }
  return grid;
}

function buildObstacles(): Capsule[] {
  const caps: Capsule[] = [{ line: [...BREAKWATER_AXIS], halfWidth: BREAKWATER_HALF_WIDTH }];
  const at = (p: PontoonDef, s: number): Vec2 => ({ x: p.root.x + p.dir.x * s, y: p.root.y + p.dir.y * s });
  const pontoon = (p: PontoonDef): void => {
    const bare = { line: [p.root, at(p, p.length)], halfWidth: p.width / 2 + 0.3, dock: true };
    if (p.fingerSpacing === 0) {
      caps.push(bare);
      return;
    }
    // Ponton + catways + bateaux amarrés : on ne passe pas au travers.
    const from = p.boatsFrom ?? 0;
    if (from > 0) caps.push({ line: [p.root, at(p, from)], halfWidth: bare.halfWidth, dock: true });
    caps.push({ line: [at(p, from), at(p, p.length)], halfWidth: p.width / 2 + p.fingerLength + 2, dock: true });
  };
  for (const p of PONTOONS) pontoon(p);
  pontoon(WAVE_BREAKER);
  pontoon(CLUB_PORT.pontoon);
  for (const s of SMALL_PIERS) for (const g of s.segments) caps.push({ line: [g.from, g.to], halfWidth: g.width / 2 + 0.3, dock: true });
  return caps;
}

let shared: ForetOrientLake | undefined;

/** Instance partagée (le calcul de la grille prend quelques dizaines de ms). */
export function getForetOrientLake(): ForetOrientLake {
  shared ??= new ForetOrientLake();
  return shared;
}
