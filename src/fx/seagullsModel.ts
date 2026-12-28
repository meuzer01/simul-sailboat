/**
 * Mouettes du lac (demande de fab), partie logique sans Three.js (testable sous Node).
 *
 *  - Mouettes POSÉES : ~100 (fab : doublé le 2026-12-15), en petits groupes éparpillés sur tout le lac, tête
 *    au vent. Quand un bateau (joueur ou trafic) passe à moins de 50 m, elles
 *    s'envolent et vont se reposer sur l'eau ≈ 500 m plus loin, à l'opposé du
 *    bateau, toujours sur l'eau libre (loin des rives, hors zones réglementées).
 *  - VOLS EN GROUPE : 8 groupes (doublé le 2026-12-15) de 5 à 10 oiseaux en V lâche qui
 *    traversent le lac en ligne droite, à 16-24 m (au-dessus du mât, dans le champ de la caméra), au-dessus d'un bateau.
 *
 * Coût : une poignée d'additions par oiseau en vol et par image ; les mouettes
 * posées ne regardent les bateaux que 5 fois par seconde (distance au carré).
 * Ni physique ni collisions.
 */
import type { WorldQuery } from '@/contracts';
import { bearingToUnit, unitToBearing, type Vec2 } from '@/core/frame';
import type { Rng } from '@/core/rng';

/** Distance d'envol (m). */
export const FLEE_DISTANCE = 50;
/** Distance de vol avant de se reposer (m). */
export const FLIGHT_DISTANCE = 500;
/** Vitesse de croisière d'une mouette (m/s). */
const GULL_SPEED = 10;
/** Eau libre : distance minimale à la rive (m). */
const SHORE_MARGIN = 35;
/** Délai entre deux regards vers les bateaux (s). */
const CHECK_PERIOD = 0.2;
/** Durée pour déplier les ailes au décollage / les replier à l'amerrissage (s). */
const UNFOLD_S = 0.5;
const FOLD_S = 0.9;

/** Ce que la vue lit pour chaque oiseau (posé ou en vol). */
export interface GullPose {
  /** Position monde (m). */
  x: number;
  y: number;
  /** Altitude au-dessus de l'eau (m). */
  alt: number;
  /** Cap (rad, 0 = Nord). */
  heading: number;
  /** Assiette (rad, + = bec vers le haut). */
  pitch: number;
  /** Amplitude du battement d'ailes (rad) ; 0 = plané. */
  flap: number;
  /** 0 = ailes déployées, 1 = repliées (posée). */
  fold: number;
  /** Phase propre du battement et du clapot. */
  phase: number;
  /** 1 = sur l'eau (elle se balance avec le clapot). */
  onWater: number;
  /** Faux = caché (oiseau d'un groupe qui n'est pas en vol). */
  visible: boolean;
  /** Vrai si la pose a changé depuis la dernière lecture (matrice à recalculer). */
  moved: boolean;
}

interface Flight {
  a: Vec2;
  c: Vec2;
  b: Vec2;
  t0: number;
  dur: number;
  height: number;
}

interface RestingGull {
  pose: GullPose;
  /** Écart de cap par rapport au lit du vent (rad). */
  windOffset: number;
  flight: Flight | null;
  /** Temps de l'amerrissage (repli des ailes). */
  landedAt: number;
  nextCheck: number;
}

interface FlockBird {
  pose: GullPose;
  /** Place dans le V : en arrière, de côté, en hauteur (m). */
  back: number;
  side: number;
  up: number;
}

interface Flock {
  birds: FlockBird[];
  /** Début du prochain passage (s). */
  nextAt: number;
  pass: { a: Vec2; dir: Vec2; len: number; t0: number; speed: number; height: number; wiggle: number } | null;
}

export interface GullsOptions {
  /** Nombre de mouettes posées. */
  resting?: number;
  /** Nombre de groupes en vol. */
  flocks?: number;
  /** Points à éviter au départ (bateaux de pêche, point de départ du joueur). */
  avoid?: readonly Vec2[];
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function newPose(phase: number): GullPose {
  return { x: 0, y: 0, alt: 0, heading: 0, pitch: 0, flap: 0, fold: 1, phase, onWater: 1, visible: true, moved: true };
}

export class SeagullsModel {
  readonly resting: RestingGull[] = [];
  readonly flocks: Flock[] = [];
  /** Toutes les poses, mouettes posées d'abord puis oiseaux des groupes (ordre fixe = ordre des instances). */
  readonly poses: GullPose[] = [];
  /** Appelé quand une mouette posée s'envole (pour le son). */
  onTakeOff: ((pose: Readonly<GullPose>) => void) | null = null;
  private lastWindFrom = NaN;
  private lastT = 0;
  /** Positions des bateaux à l'image précédente, pour estimer leur vitesse. */
  private prevBoats: Vec2[] = [];
  private boatVel: Vec2[] = [];
  private lastStepT = 0;

  constructor(
    private readonly lake: WorldQuery,
    private readonly rng: Rng,
    opts: GullsOptions = {},
  ) {
    const avoid = [...(opts.avoid ?? []), lake.spawn.position];
    this.placeResting(opts.resting ?? 100, avoid);
    const nFlocks = opts.flocks ?? 8;
    for (let f = 0; f < nFlocks; f++) {
      const n = 5 + Math.floor(rng.next() * 6);
      const birds: FlockBird[] = [];
      for (let i = 0; i < n; i++) {
        // V lâche : la tête devant, puis deux branches en arrière.
        const rank = Math.ceil(i / 2);
        const side = i === 0 ? 0 : i % 2 ? 1 : -1;
        const pose = newPose(rng.range(0, Math.PI * 2));
        pose.visible = false;
        pose.fold = 0;
        pose.onWater = 0;
        birds.push({ pose, back: rank * rng.range(2.2, 3.4), side: side * rank * rng.range(1.8, 2.8), up: rng.range(-0.8, 0.8) });
        this.poses.push(pose);
      }
      // Le premier groupe passe vite (on le voit dès le début), les autres s'étalent.
      this.flocks.push({ birds, nextAt: f === 0 ? 6 : f === 1 ? 40 : rng.range(20, 120), pass: null });
    }
  }

  /** Eau libre où une mouette peut se poser. */
  isOpenWater(p: Vec2): boolean {
    const L = this.lake;
    const b = L.bounds;
    if (p.x < b.min.x || p.x > b.max.x || p.y < b.min.y || p.y > b.max.y) return false;
    if (!L.isNavigable(p, 0.3)) return false;
    if (L.shoreDistance && L.shoreDistance(p) < SHORE_MARGIN) return false;
    if (L.zoneAt && L.zoneAt(p)) return false;
    return true;
  }

  private placeResting(count: number, avoid: readonly Vec2[]): void {
    const { rng } = this;
    const b = this.lake.bounds;
    const far = (p: Vec2): boolean => avoid.every((a) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 > 120 * 120);
    let guard = 0;
    while (this.resting.length < count && guard++ < 20000) {
      // Petits groupes de 1 à 5 mouettes, éparpillés sur tout le lac.
      const c = { x: rng.range(b.min.x, b.max.x), y: rng.range(b.min.y, b.max.y) };
      if (!this.isOpenWater(c) || !far(c)) continue;
      const n = Math.min(count - this.resting.length, 1 + Math.floor(rng.next() * 5));
      for (let i = 0; i < n; i++) {
        const p = i === 0 ? c : { x: c.x + rng.range(-12, 12), y: c.y + rng.range(-12, 12) };
        if (!this.isOpenWater(p)) continue;
        const pose = newPose(rng.range(0, Math.PI * 2));
        pose.x = p.x;
        pose.y = p.y;
        this.resting.push({ pose, windOffset: rng.range(-0.45, 0.45), flight: null, landedAt: -10, nextCheck: rng.range(0, CHECK_PERIOD) });
        this.poses.push(pose);
      }
    }
  }

  /**
   * Avance d'une image. `t` = temps simulé (s) ; `boats` = positions des bateaux
   * qui font fuir les mouettes ; `windFrom` = d'où vient le vent (rad).
   */
  update(t: number, boats: readonly Vec2[], windFrom: number): void {
    if (t < this.lastT) this.rebase(t - this.lastT);
    this.lastT = t;
    const windTurned = !(Math.abs(windFrom - this.lastWindFrom) < 0.035);
    if (windTurned) this.lastWindFrom = windFrom;
    const dt = t - this.lastStepT;
    this.lastStepT = t;
    if (dt > 0) {
      this.boatVel = boats.map((b, i) => {
        const q = this.prevBoats[i];
        if (!q) return { x: 0, y: 0 };
        const v = { x: (b.x - q.x) / dt, y: (b.y - q.y) / dt };
        const n = Math.hypot(v.x, v.y);
        return n > 12 ? { x: 0, y: 0 } : v; // saut (réinitialisation) : ignoré
      });
      this.prevBoats = boats.map((b) => ({ x: b.x, y: b.y }));
    }
    for (const g of this.resting) this.updateResting(g, t, boats, windFrom, windTurned);
    for (const f of this.flocks) this.updateFlock(f, t, boats);
  }

  /** Le temps simulé est reparti en arrière (réinitialisation) : on décale les horloges. */
  private rebase(dt: number): void {
    for (const g of this.resting) {
      g.nextCheck += dt;
      g.landedAt += dt;
      if (g.flight) g.flight.t0 += dt;
    }
    for (const f of this.flocks) {
      f.nextAt += dt;
      if (f.pass) f.pass.t0 += dt;
    }
  }

  private updateResting(g: RestingGull, t: number, boats: readonly Vec2[], windFrom: number, windTurned: boolean): void {
    const p = g.pose;
    if (!g.flight) {
      // Repli des ailes juste après l'amerrissage.
      const sinceLanding = t - g.landedAt;
      if (sinceLanding < FOLD_S + 0.1) {
        p.fold = smooth(0, FOLD_S, sinceLanding);
        p.flap = 0.5 * (1 - p.fold);
        p.moved = true;
      }
      // Tête au vent.
      if (windTurned || p.moved) {
        p.heading = windFrom + g.windOffset;
        p.moved = true;
      }
      if (t < g.nextCheck) return;
      g.nextCheck = t + CHECK_PERIOD;
      let threat: Vec2 | null = null;
      for (const b of boats) {
        if ((b.x - p.x) ** 2 + (b.y - p.y) ** 2 < FLEE_DISTANCE * FLEE_DISTANCE) {
          threat = b;
          break;
        }
      }
      if (threat) this.takeOff(g, t, threat, boats);
      return;
    }
    const f = g.flight;
    const u = (t - f.t0) / f.dur;
    if (u >= 1) {
      p.x = f.b.x;
      p.y = f.b.y;
      p.alt = 0;
      p.pitch = 0;
      p.onWater = 1;
      g.flight = null;
      g.landedAt = t;
      g.nextCheck = t + 1.5; // le temps de se poser
      p.moved = true;
      return;
    }
    // Courbe de Bézier quadratique A → C → B, altitude en cloche.
    const v = 1 - u;
    p.x = v * v * f.a.x + 2 * v * u * f.c.x + u * u * f.b.x;
    p.y = v * v * f.a.y + 2 * v * u * f.c.y + u * u * f.b.y;
    const dx = 2 * v * (f.c.x - f.a.x) + 2 * u * (f.b.x - f.c.x);
    const dy = 2 * v * (f.c.y - f.a.y) + 2 * u * (f.b.y - f.c.y);
    p.heading = unitToBearing({ x: dx, y: dy });
    const s = Math.sin(Math.PI * u);
    p.alt = f.height * Math.pow(s, 0.55);
    p.pitch = (u < 0.25 ? 0.35 : u > 0.85 ? -0.15 : 0) * (1 - Math.abs(u - 0.5));
    p.onWater = u < 0.02 || u > 0.98 ? 1 : 0;
    const flying = t - f.t0;
    p.fold = 1 - smooth(0, UNFOLD_S, flying);
    // Battements puissants au décollage, plané entrecoupé de quelques coups d'ailes, freinage à l'arrivée.
    const burst = smooth(0.3, 0.9, Math.sin(t * 0.8 + p.phase));
    p.flap = u < 0.18 ? 0.8 : u > 0.9 ? 0.6 : 0.06 + 0.5 * burst;
    p.moved = true;
  }

  private takeOff(g: RestingGull, t: number, threat: Vec2, boats: readonly Vec2[]): void {
    const p = g.pose;
    const a = { x: p.x, y: p.y };
    const away = unitToBearing({ x: p.x - threat.x || 1e-3, y: p.y - threat.y });
    const b = this.landingPoint(a, away, boats);
    const d = Math.hypot(b.x - a.x, b.y - a.y);
    // Point de contrôle décalé sur le côté : trajectoire un peu courbe.
    const n = { x: -(b.y - a.y) / d, y: (b.x - a.x) / d };
    const k = this.rng.range(-0.18, 0.18) * d;
    const c = { x: (a.x + b.x) / 2 + n.x * k, y: (a.y + b.y) / 2 + n.y * k };
    g.flight = { a, b, c, t0: t, dur: (d * (1 + Math.abs(k) / d)) / GULL_SPEED, height: this.rng.range(8, 16) };
    this.onTakeOff?.(p);
  }

  /** Point d'eau libre ≈ 500 m plus loin, plutôt à l'opposé du bateau, loin de tous les bateaux. */
  landingPoint(from: Vec2, away: number, boats: readonly Vec2[]): Vec2 {
    const { rng } = this;
    const clear = (p: Vec2): boolean => this.isOpenWater(p) && boats.every((b) => (b.x - p.x) ** 2 + (b.y - p.y) ** 2 > 150 * 150);
    const dists = [FLIGHT_DISTANCE, 430, 570, 360, 650, 280];
    for (const dist of dists) {
      for (let k = 0; k < 14; k++) {
        const ang = away + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.33 + rng.range(-0.12, 0.12);
        const u = bearingToUnit(ang);
        const r = dist * rng.range(0.94, 1.06);
        const p = { x: from.x + u.x * r, y: from.y + u.y * r };
        if (clear(p)) return p;
      }
    }
    // Lac étroit à cet endroit : n'importe quelle autre mouette posée loin des bateaux.
    for (const o of this.resting) if (!o.flight && clear(o.pose)) return { x: o.pose.x + rng.range(-10, 10), y: o.pose.y + rng.range(-10, 10) };
    return { ...from };
  }

  private updateFlock(f: Flock, t: number, boats: readonly Vec2[]): void {
    if (!f.pass) {
      if (t < f.nextAt) return;
      // Passage au-dessus d'un bateau : le joueur une fois sur deux, sinon un voilier du trafic.
      const k = boats.length > 1 && this.rng.next() >= 0.5 ? 1 + Math.floor(this.rng.next() * (boats.length - 1)) : 0;
      const now = boats[k] ?? this.lake.spawn.position;
      const dir = bearingToUnit(this.rng.range(0, Math.PI * 2));
      const half = 700;
      const speed = this.rng.range(11, 14);
      // Vise l'endroit où sera le bateau quand le groupe arrivera au-dessus.
      const vel = this.boatVel[k] ?? { x: 0, y: 0 };
      const eta = half / speed;
      const target = { x: now.x + vel.x * eta, y: now.y + vel.y * eta };
      f.pass = {
        a: { x: target.x - dir.x * half, y: target.y - dir.y * half },
        dir,
        len: half * 2,
        t0: t,
        speed,
        height: this.rng.range(16, 24),
        wiggle: this.rng.range(0, Math.PI * 2),
      };
      for (const b of f.birds) b.pose.visible = true;
    }
    const ps = f.pass;
    const along = (t - ps.t0) * ps.speed;
    if (along > ps.len + 40) {
      f.pass = null;
      f.nextAt = t + this.rng.range(25, 75);
      for (const b of f.birds) {
        b.pose.visible = false;
        b.pose.moved = true;
      }
      return;
    }
    const heading = unitToBearing(ps.dir);
    const nx = ps.dir.y;
    const ny = -ps.dir.x; // vers la droite du cap
    // Légère ondulation de la route, commune au groupe.
    const sway = 25 * Math.sin((along / ps.len) * Math.PI * 1.4 + ps.wiggle);
    for (const b of f.birds) {
      const p = b.pose;
      const wob = Math.sin(t * 0.7 + p.phase);
      const s = along - b.back + 0.6 * wob;
      const lat = sway + b.side + 0.5 * Math.sin(t * 0.5 + p.phase * 2);
      p.x = ps.a.x + ps.dir.x * s + nx * lat;
      p.y = ps.a.y + ps.dir.y * s + ny * lat;
      p.alt = ps.height + b.up + 0.4 * wob;
      p.heading = heading;
      p.pitch = 0;
      p.flap = 0.06 + 0.55 * smooth(-0.1, 0.6, Math.sin(t * 0.9 + p.phase));
      p.moved = true;
    }
  }
}
