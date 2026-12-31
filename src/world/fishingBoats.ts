/**
 * Bateaux de pêche au mouillage : placés au hasard (Rng à graine) sur le lac,
 * immobiles, et comptés comme obstacles par les collisions.
 *
 * Placement : eau d'au moins 3 m, à plus de 60 m des rives, hors des zones
 * réglementées (réserve, baignades, bassin du port), loin des bouées, et en
 * dehors du chenal de sortie du port (couloir de 900 m vers l'ouest depuis le
 * point de départ). Pas de Three.js ici : utilisable par la physique sous Node.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import type { Meters, Radians } from '@/core/units';
import type { Rng } from '@/core/rng';
import type { WorldQuery } from '@/contracts';

export interface FishingBoat {
  position: Vec2;
  /** Cap de l'étrave (rad, compas). */
  heading: Radians;
  /** Longueur hors tout (m). */
  length: Meters;
  /** Variante de couleur de coque (0..3), ou 4 : bateau comité, sans pêcheurs. */
  variant: number;
  /** Rayon d'obstacle (m) : demi-longueur + demi-largeur de notre voilier. */
  radius: Meters;
}

export interface FishingPlacementOptions {
  count?: number;
  minDepth?: Meters;
  minShoreDistance?: Meters;
  /** Espacement minimal entre deux bateaux de pêche. */
  minSpacing?: Meters;
}

/** Demi-largeur du First 265 : un contact se produit avant que les centres se touchent. */
const SAILBOAT_HALF_BEAM = 1.45;

export function placeFishingBoats(world: WorldQuery, rng: Rng, opts: FishingPlacementOptions = {}): FishingBoat[] {
  const count = opts.count ?? 14;
  const minDepth = opts.minDepth ?? 3;
  const minShore = opts.minShoreDistance ?? 60;
  const minSpacing = opts.minSpacing ?? 180;
  const spawn = world.spawn;
  const channelDir = bearingToUnit(spawn.heading);
  const boats: FishingBoat[] = [];

  const ok = (p: Vec2): boolean => {
    if (world.depthAt(p) < minDepth) return false;
    if (world.shoreDistance && world.shoreDistance(p) < minShore) return false;
    // Hors des zones, avec une marge de 60 m autour.
    if (world.zoneAt) {
      for (const [dx, dy] of [[0, 0], [60, 0], [-60, 0], [0, 60], [0, -60]] as const) {
        if (world.zoneAt({ x: p.x + dx, y: p.y + dy })) return false;
      }
    }
    // Chenal de sortie du port : couloir de ±150 m sur 900 m, plus 350 m autour du départ.
    const rx = p.x - spawn.position.x;
    const ry = p.y - spawn.position.y;
    if (Math.hypot(rx, ry) < 350) return false;
    const along = rx * channelDir.x + ry * channelDir.y;
    const across = Math.abs(rx * channelDir.y - ry * channelDir.x);
    if (along > -100 && along < 900 && across < 150) return false;
    for (const b of world.buoys ?? []) if (dist(b.position, p) < 80) return false;
    for (const b of boats) if (dist(b.position, p) < minSpacing) return false;
    return true;
  };

  const { min, max } = world.bounds;
  for (let tries = 0; boats.length < count && tries < count * 400; tries++) {
    const p = { x: rng.range(min.x, max.x), y: rng.range(min.y, max.y) };
    if (!ok(p)) continue;
    const length = rng.range(4.2, 5.6);
    boats.push({
      position: p,
      heading: rng.range(0, Math.PI * 2),
      length,
      variant: Math.floor(rng.range(0, 4)),
      radius: length / 2 + SAILBOAT_HALF_BEAM,
    });
  }
  return boats;
}

/**
 * Monde augmenté des bateaux de pêche : leurs disques comptent comme « terre »
 * (profondeur 0, non navigable, distance de rive négative). Tout le reste est
 * délégué au monde d'origine.
 */
export function withFishingBoats(base: WorldQuery, boats: readonly FishingBoat[]): WorldQuery {
  /** Distance signée au bateau de pêche le plus proche (> 0 hors obstacle). */
  const nearest = (p: Vec2): { d: number; b: FishingBoat | null } => {
    let d = Infinity;
    let best: FishingBoat | null = null;
    for (const b of boats) {
      const di = dist(b.position, p) - b.radius;
      if (di < d) {
        d = di;
        best = b;
      }
    }
    return { d, b: best };
  };
  const shoreDistance = base.shoreDistance?.bind(base);
  const shoreNormal = base.shoreNormal?.bind(base);

  const world: WorldQuery = {
    bounds: base.bounds,
    spawn: base.spawn,
    zones: base.zones,
    buoys: base.buoys,
    depthAt: (p) => (nearest(p).d <= 0 ? 0 : base.depthAt(p)),
    isNavigable: (p, draft) => nearest(p).d > 0 && base.isNavigable(p, draft),
    windShelter: base.windShelter?.bind(base),
    zoneAt: base.zoneAt?.bind(base),
  };
  if (shoreDistance) world.shoreDistance = (p) => Math.min(shoreDistance(p), nearest(p).d);
  if (shoreNormal && shoreDistance) {
    world.shoreNormal = (p) => {
      const n = nearest(p);
      if (!n.b || n.d >= shoreDistance(p)) return shoreNormal(p);
      const dx = p.x - n.b.position.x;
      const dy = p.y - n.b.position.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };
  }
  return world;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
