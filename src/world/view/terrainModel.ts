/**
 * Relief et couverture du sol pour le RENDU (pas pour la physique) : altitude
 * du sol, hauteur de la canopée, nature du terrain. Partagé par le terrain,
 * les arbres, les maisons et le port pour que tout repose au même niveau.
 */
import type { Vec2 } from '@/core/frame';
import type { ForetOrientLake } from '../foretOrientLake';
import { Cover } from '../landcover';
import { BEACHES } from '../features';
import { closestOnSegment, fbm, pointInPolygon } from '../geometry';
import { QUAY_NORMAL, quayPoint } from '../port';

export type Ground = 'eau' | 'sable' | 'berge' | 'champ' | 'foret' | 'quai';

/** Altitude des quais et terre-pleins du port (m au-dessus de l'eau). */
export const QUAY_LEVEL = 1.2;

/** Terre-plein du port, derrière le quai (pour aplanir et bétonner). */
const PORT_PLATFORM: Vec2[] = (() => {
  const a = quayPoint(-10);
  const b = quayPoint(275);
  const back = (p: Vec2, k: number): Vec2 => ({ x: p.x - QUAY_NORMAL.x * k, y: p.y - QUAY_NORMAL.y * k });
  return [back(a, -2), back(b, -2), back(b, 110), back(a, 110)];
})();

export class TerrainModel {
  constructor(readonly lake: ForetOrientLake) {}

  /** Distance à l'eau (> 0 à terre), sans tenir compte des ouvrages. */
  inland(p: Vec2): number {
    return -this.lake.naturalShoreDistance(p);
  }

  /** Part de sable (0..1) : plages. */
  beachFactor(p: Vec2, inland: number): number {
    let f = 0;
    for (const b of BEACHES) {
      const c = closestOnSegment(p, b.from, b.to);
      const along = 1 - smoothstep(60, 140, c.d);
      const across = 1 - smoothstep(b.width * 0.7, b.width * 1.3, inland);
      f = Math.max(f, along * across);
    }
    return f;
  }

  inPortPlatform(p: Vec2): boolean {
    return pointInPolygon(p, PORT_PLATFORM);
  }

  /** Altitude du sol (m) ; négative sous l'eau (fond du lac). */
  groundHeight(p: Vec2, inland = this.inland(p)): number {
    if (inland <= 0) {
      const depth = this.lake.depthFromShoreDistance(p, -inland);
      return -Math.min(depth, 14) - 0.05;
    }
    if (this.inPortPlatform(p)) return QUAY_LEVEL;
    const beach = this.beachFactor(p, inland);
    const bank = 0.25 + 5.5 * (1 - Math.exp(-inland / 260));
    const hills = (fbm(p.x / 2200, p.y / 2200, 4, 3) - 0.45) * 34 * smoothstep(120, 1600, inland);
    const ripple = (fbm(p.x / 140, p.y / 140, 2, 9) - 0.5) * 1.2 * smoothstep(10, 80, inland);
    const h = bank + hills + ripple;
    const sand = 0.15 + inland * 0.035;
    return Math.max(0.15, lerp(h, sand, beach));
  }

  /** Proportion de forêt (0..1) autour de p (lissée sur une maille). */
  forestFactor(p: Vec2): number {
    const g = this.lake.landcover;
    const fx = (p.x - g.originX) / g.cell - 0.5;
    const fy = (p.y - g.originY) / g.cell - 0.5;
    if (fx < 0 || fy < 0 || fx >= g.width - 1 || fy >= g.height - 1) return this.proceduralForest(p);
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const v = (ii: number, jj: number): number => (g.data[jj * g.width + ii] === Cover.Forest ? 1 : 0);
    const f = (v(i, j) * (1 - tx) + v(i + 1, j) * tx) * (1 - ty) + (v(i, j + 1) * (1 - tx) + v(i + 1, j + 1) * tx) * ty;
    // Fondu vers le décor procédural près du bord de la carte.
    const edge = Math.min(fx, fy, g.width - 1 - fx, g.height - 1 - fy);
    return edge < 30 ? lerp(this.proceduralForest(p), f, edge / 30) : f;
  }

  /** Forêt hors carte : massif de la Forêt d'Orient à l'est, bocage ailleurs. */
  proceduralForest(p: Vec2): number {
    const east = smoothstep(1500, 5000, p.x) * 0.35;
    const n = fbm(p.x / 1300, p.y / 1300, 4, 21) + east;
    return smoothstep(0.52, 0.6, n);
  }

  /** Hauteur de la canopée au-dessus du sol (m), 0 hors forêt. */
  canopyHeight(p: Vec2, inland: number, forest = this.forestFactor(p)): number {
    if (inland < 4 || this.inPortPlatform(p)) return 0;
    const k = smoothstep(0.3, 0.7, forest) * smoothstep(4, 14, inland) * (1 - smoothstep(0.1, 0.4, this.beachFactor(p, inland)));
    if (k <= 0) return 0;
    return k * (15 + 7 * fbm(p.x / 45, p.y / 45, 3, 5));
  }

  /** Nature du sol (pour la couleur). */
  groundType(p: Vec2, inland: number, canopy: number): Ground {
    if (inland <= 0) return 'eau';
    if (this.inPortPlatform(p)) return 'quai';
    if (canopy > 2) return 'foret';
    if (this.beachFactor(p, inland) > 0.5) return 'sable';
    if (inland < 18) return 'berge';
    return 'champ';
  }
}

export function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
