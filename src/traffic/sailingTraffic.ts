/**
 * Les autres voiliers du lac (issue #6) : une dizaine de croiseurs qui
 * naviguent seuls, avec des circuits simples et lisibles pour un débutant.
 *
 *  - « travers » (la moitié) : allers-retours au vent de travers ; au bout de
 *    chaque bord, demi-tour en alternant virement de bord (on passe par le lit
 *    du vent) et empannage (on passe par le vent arrière).
 *  - « remontee » (l'autre moitié) : remonte un peu au vent au près (deux bords,
 *    un virement), abat jusqu'au vent arrière, redescend à peu près d'autant,
 *    empanne puis lofe pour repartir au près.
 *
 * Modèle CINÉMATIQUE volontairement simple (pas la physique complète du joueur) :
 * le cap suit l'allure visée par rapport au vent courant (que l'utilisateur peut
 * changer), la vitesse tend vers la polaire du First 265 et retombe face au
 * vent pendant un virement. Voiles bordées selon le vent apparent, gîte selon
 * l'allure et la force du vent. Les bateaux anticipent rives, zones interdites,
 * port, bateaux de pêche, le voilier du joueur et les autres voiliers.
 *
 * Aucune dépendance à Three.js : tourne au pas fixe de la simulation et se teste sous Node.
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit, worldToBoat } from '@/core/frame';
import type { Meters, Radians } from '@/core/units';
import { clamp, degToRad, knotsToMs, msToKnots, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import type { Rng } from '@/core/rng';
import type {
  BoatControls,
  BoatState,
  BoatTelemetry,
  TrafficBoat,
  TrafficManeuver,
  TrafficModel,
  TrafficPattern,
  TrafficStepInput,
  WindSample,
  WorldQuery,
} from '@/contracts';
import { cloneBoatState, defaultControls, emptyTelemetry, pointOfSailFromTwa } from '@/contracts';
import { polarSpeedKnots } from '@/physics/polars';

/** Allures visées (angle du vent réel). */
const TWA_CLOSE = degToRad(45);
const TWA_RUN = degToRad(165);
/** Jamais plus près que ça du lit du vent en route (évitement compris). */
const TWA_MIN = degToRad(40);

/** Vitesses de rotation (rad/s). */
const RATE_TACK = degToRad(10);
const RATE_JIBE = degToRad(8);
const RATE_BEAR = degToRad(6);
const RATE_STEER = degToRad(4);

/** Distances (m, repère monde : facteur de déplacement compris). */
const PROBE_SHORE = 35;
const PROBE_DEPTH = 2.5;
/** Rayon de contact autour de la coque d'un voilier du trafic, pour le joueur. */
export const TRAFFIC_HULL_HALF_LENGTH = 3.6;
export const TRAFFIC_CONTACT_RADIUS = 2.45;

interface Turn {
  kind: TrafficManeuver;
  /** +1 = le cap augmente (on tourne vers tribord). */
  dir: 1 | -1;
  targetTack: 1 | -1;
  targetTwa: Radians;
  rate: number;
  turned: Radians;
}

/** Voilier simulé : les champs de TrafficBoat, modifiables. */
export interface SimBoat extends TrafficBoat {
  state: BoatState;
  prevState: BoatState;
  telemetry: BoatTelemetry;
  controls: BoatControls;
  maneuver: TrafficManeuver;
}

interface Brain {
  boat: SimBoat;
  /** +1 = tribord amures (vent venant de tribord), −1 = bâbord amures. */
  tack: 1 | -1;
  legTwa: Radians;
  turn: Turn | null;
  initialized: boolean;
  /** Rendement par rapport à la polaire (équipage plus ou moins affûté). */
  efficiency: number;
  speed: number;
  wind: WindSample | null;
  windTimer: number;
  checkTimer: number;
  avoidOffset: Radians;
  avoidUntil: number;
  // « travers »
  reachTwa: Radians;
  legLength: Meters;
  legDone: Meters;
  nextIsJibe: boolean;
  // « remontee »
  upwindPart: boolean;
  boardsLeft: number;
  upGain: Meters;
  downDone: Meters;
}

export interface TrafficPlacementOptions {
  count?: number;
  /** Obstacles fixes à éviter dès le placement (bateaux de pêche). */
  avoid?: readonly Vec2[];
  /** Zone où regrouper les voiliers (plan d'eau de la régate, demande de fab). */
  area?: TrafficArea;
}

/** Rectangle (repère monde) dans lequel les voiliers restent naviguer. */
export interface TrafficArea {
  min: Vec2;
  max: Vec2;
}


export interface TrafficSeed {
  position: Vec2;
  pattern: TrafficPattern;
  variant: number;
  tack: 1 | -1;
  efficiency: number;
}

/**
 * Tire les positions de départ : eau profonde, loin des rives et des zones,
 * hors du chenal du port, bien espacés. Les premiers sont placés à moins de
 * 2 km du port pour qu'on les croise dès la sortie.
 */
export function placeTraffic(world: WorldQuery, rng: Rng, opts: TrafficPlacementOptions = {}): TrafficSeed[] {
  const count = opts.count ?? 10;
  const spawn = world.spawn;
  const channel = bearingToUnit(spawn.heading);
  const seeds: TrafficSeed[] = [];
  const ok = (p: Vec2): boolean => {
    if (world.depthAt(p) < 4) return false;
    if (world.shoreDistance && world.shoreDistance(p) < 280) return false;
    if (world.zoneAt) {
      for (const [dx, dy] of [[0, 0], [200, 0], [-200, 0], [0, 200], [0, -200]] as const) {
        if (world.zoneAt({ x: p.x + dx, y: p.y + dy })) return false;
      }
    }
    const rx = p.x - spawn.position.x;
    const ry = p.y - spawn.position.y;
    if (Math.hypot(rx, ry) < 450) return false;
    const along = rx * channel.x + ry * channel.y;
    const across = Math.abs(rx * channel.y - ry * channel.x);
    if (along > -100 && along < 900 && across < 180) return false;
    for (const q of opts.avoid ?? []) if (dist(p, q) < 120) return false;
    for (const s of seeds) if (dist(p, s.position) < 380) return false;
    return true;
  };
  const { min, max } = world.bounds;
  const area = opts.area;
  const near = area ? 0 : Math.min(4, Math.floor(count / 2));
  for (let tries = 0; seeds.length < count && tries < count * 2000; tries++) {
    // Zone donnée : on y tire tout (le reste du lac seulement si elle est trop petite).
    const inArea = area && tries < count * 1500;
    const p = inArea
      ? { x: rng.range(area.min.x, area.max.x), y: rng.range(area.min.y, area.max.y) }
      : seeds.length < near && tries < 4000
        ? { x: spawn.position.x + rng.range(-2000, 2000), y: spawn.position.y + rng.range(-2000, 2000) }
        : { x: rng.range(min.x, max.x), y: rng.range(min.y, max.y) };
    if (!ok(p)) continue;
    seeds.push({
      position: p,
      pattern: seeds.length % 2 === 0 ? 'travers' : 'remontee',
      variant: seeds.length,
      tack: rng.next() < 0.5 ? 1 : -1,
      efficiency: rng.range(0.82, 0.97),
    });
  }
  return seeds;
}

export class SailingTraffic implements TrafficModel {
  readonly boats: SimBoat[] = [];
  private readonly brains: Brain[] = [];
  private time = 0;

  constructor(
    private readonly world: WorldQuery,
    seeds: readonly TrafficSeed[],
    private readonly rng: Rng,
    /** Zone à ne pas quitter : en sortant, le voilier fait demi-tour comme devant une rive. */
    private readonly area?: TrafficArea,
  ) {
    seeds.forEach((s, i) => {
      const state: BoatState = {
        position: { ...s.position },
        velocity: { x: 0, y: 0 },
        heading: 0,
        yawRate: 0,
        heel: 0,
        heelRate: 0,
        sailAngles: { main: 0, jib: 0 },
        rudderAngle: 0,
      };
      const boat: SimBoat = {
        id: i,
        pattern: s.pattern,
        variant: s.variant,
        state,
        prevState: cloneBoatState(state),
        telemetry: emptyTelemetry(),
        controls: defaultControls(),
        maneuver: 'route',
      };
      this.boats.push(boat);
      const reach = s.pattern === 'travers';
      this.brains.push({
        boat,
        tack: s.tack,
        legTwa: reach ? degToRad(rng.range(80, 100)) : TWA_CLOSE,
        turn: null,
        initialized: false,
        efficiency: s.efficiency,
        speed: 0,
        wind: null,
        windTimer: i * 0.023,
        checkTimer: i * 0.047,
        avoidOffset: 0,
        avoidUntil: 0,
        reachTwa: 0,
        legLength: reach ? rng.range(350, 650) : rng.range(180, 300),
        legDone: rng.range(0, reach ? 300 : 120),
        nextIsJibe: rng.next() < 0.5,
        upwindPart: true,
        boardsLeft: 2,
        upGain: 0,
        downDone: 0,
      });
      const b = this.brains[i]!;
      b.reachTwa = b.legTwa;
    });
  }

  /** Bateaux coulés (collision avec le joueur) : immobiles jusqu'à la nouvelle partie. */
  private readonly sunk = new Set<number>();

  step(input: TrafficStepInput): void {
    const { dt } = input;
    this.time += dt;
    for (const b of this.brains) {
      if (this.sunk.has(b.boat.id)) copyState(b.boat.state, b.boat.prevState);
      else this.stepBoat(b, input);
    }
  }

  sink(id: number): void {
    const b = this.brains.find((x) => x.boat.id === id);
    if (!b) return;
    this.sunk.add(id);
    b.speed = 0;
    b.turn = null;
    const st = b.boat.state;
    st.velocity = { x: 0, y: 0 };
    st.yawRate = 0;
    copyState(st, b.boat.prevState);
  }

  refloat(): void {
    this.sunk.clear();
  }

  private stepBoat(b: Brain, input: TrafficStepInput): void {
    const { dt } = input;
    const st = b.boat.state;
    copyState(st, b.boat.prevState);

    // Vent échantillonné 4 fois par seconde (décalé d'un bateau à l'autre).
    b.windTimer -= dt;
    if (!b.wind || b.windTimer <= 0) {
      b.wind = input.windAt(st.position);
      b.windTimer = 0.25;
    }
    const wind = b.wind;
    const wf = wind.from;

    if (!b.initialized) {
      b.initialized = true;
      st.heading = wrapAngle2Pi(wf - b.tack * b.legTwa);
      b.speed = this.targetSpeed(b, wind, b.legTwa);
      copyState(st, b.boat.prevState);
    }

    // --- Cap ---
    let yawRate = 0;
    if (b.turn) {
      const t = b.turn;
      const target = wf - t.targetTack * t.targetTwa;
      const remaining = wrapAngle2Pi((target - st.heading) * t.dir);
      if (t.turned > 0.3 && (remaining < 0.005 || remaining > 1.8 * Math.PI)) {
        b.tack = t.targetTack;
        b.legTwa = t.targetTwa;
        b.turn = null;
        b.boat.maneuver = 'route';
      } else {
        const d = Math.min(t.rate * dt, remaining);
        st.heading = wrapAngle2Pi(st.heading + t.dir * d);
        t.turned += d;
        yawRate = (t.dir * d) / dt;
      }
    }
    if (!b.turn) {
      const avoiding = this.time < b.avoidUntil;
      if (!avoiding && b.boat.maneuver === 'evitement') b.boat.maneuver = 'route';
      const desired = wf - b.tack * b.legTwa + (avoiding ? b.avoidOffset : 0);
      const err = wrapAnglePi(desired - st.heading);
      const rate = clamp(err * 0.8, -RATE_STEER, RATE_STEER);
      st.heading = wrapAngle2Pi(st.heading + rate * dt);
      yawRate = rate;
    }

    // --- Vitesse et déplacement ---
    const twa = wrapAnglePi(wf - st.heading); // + = vent de tribord
    const target = this.targetSpeed(b, wind, Math.abs(twa));
    const tau = target > b.speed ? 5 : 9;
    b.speed += (target - b.speed) * (1 - Math.exp(-dt / tau));
    const u = bearingToUnit(st.heading);
    const adv = input.advanceFactor;
    const dx = u.x * b.speed * dt * adv;
    const dy = u.y * b.speed * dt * adv;
    st.position.x += dx;
    st.position.y += dy;
    st.velocity.x = u.x * b.speed;
    st.velocity.y = u.y * b.speed;
    st.yawRate = yawRate;

    // Progression du circuit.
    const step = Math.hypot(dx, dy);
    const up = bearingToUnit(wf);
    b.legDone += step;
    if (b.boat.pattern === 'remontee') {
      const gain = dx * up.x + dy * up.y;
      if (b.upwindPart) b.upGain += Math.max(0, gain);
      else b.downDone += Math.max(0, -gain);
    }

    // --- Décisions (2 fois par seconde) ---
    b.checkTimer -= dt;
    if (b.checkTimer <= 0) {
      b.checkTimer = 0.5;
      if (!b.turn) this.decide(b, input);
    }

    updateLook(b, wind, twa, yawRate, dt);
  }

  /** Fin de bord, obstacle devant, autre bateau à éviter. */
  private decide(b: Brain, input: TrafficStepInput): void {
    const st = b.boat.state;
    const blocked = routeBlocked(this.world, st.position, st.heading, b.speed * input.advanceFactor) || this.leavingArea(st.position, st.heading);

    if (b.boat.pattern === 'travers') {
      if (b.legDone >= b.legLength || blocked) {
        const jibe = b.nextIsJibe;
        this.startTurn(b, jibe ? 'empannage' : 'virement', (-b.tack) as 1 | -1, b.reachTwa);
        b.nextIsJibe = !jibe;
        b.legDone = 0;
        b.legLength = this.rng.range(350, 650);
        return;
      }
    } else if (b.upwindPart) {
      if (b.legDone >= b.legLength || blocked) {
        if (b.boardsLeft > 1 && !(blocked && b.legDone < 40)) {
          this.startTurn(b, 'virement', (-b.tack) as 1 | -1, TWA_CLOSE);
          b.boardsLeft--;
          b.legDone = 0;
        } else {
          // Assez remonté : on abat jusqu'au vent arrière, même amure.
          this.startTurn(b, 'abattee', b.tack, TWA_RUN);
          b.upwindPart = false;
          b.downDone = 0;
        }
        return;
      }
    } else if (b.downDone >= Math.max(150, b.upGain * 0.9) || blocked) {
      // Assez redescendu : empannage puis aulofée jusqu'au près sur l'autre amure.
      this.startTurn(b, 'empannage', (-b.tack) as 1 | -1, TWA_CLOSE);
      b.upwindPart = true;
      b.boardsLeft = 2;
      b.upGain = 0;
      b.legDone = 0;
      b.legLength = this.rng.range(180, 300);
      return;
    }

    this.avoidTraffic(b, input);
  }

  private startTurn(b: Brain, kind: TrafficManeuver, targetTack: 1 | -1, targetTwa: Radians): void {
    let dir: 1 | -1;
    let rate = RATE_BEAR;
    switch (kind) {
      case 'virement':
        dir = b.tack; // on lofe à travers le lit du vent
        rate = RATE_TACK;
        break;
      case 'empannage':
        dir = (-b.tack) as 1 | -1; // on abat à travers le vent arrière
        rate = RATE_JIBE;
        break;
      case 'abattee':
        dir = (-b.tack) as 1 | -1;
        break;
      default:
        dir = b.tack;
    }
    b.turn = { kind, dir, targetTack, targetTwa, rate, turned: 0 };
    b.boat.maneuver = kind;
    b.avoidUntil = 0;
  }

  /** Vrai si le voilier est sorti de sa zone et s'en éloigne encore. */
  private leavingArea(p: Vec2, heading: Radians): boolean {
    const a = this.area;
    if (!a) return false;
    if (p.x >= a.min.x && p.x <= a.max.x && p.y >= a.min.y && p.y <= a.max.y) return false;
    const u = bearingToUnit(heading);
    const cx = (a.min.x + a.max.x) / 2 - p.x;
    const cy = (a.min.y + a.max.y) / 2 - p.y;
    return u.x * cx + u.y * cy < 0;
  }

  /** Le joueur ou un autre voilier droit devant et proche : on s'écarte un moment. */
  private avoidTraffic(b: Brain, input: TrafficStepInput): void {
    const st = b.boat.state;
    let threat: { fwd: number; stbd: number } | null = null;
    const consider = (q: Vec2): void => {
      const rel = worldToBoat({ x: q.x - st.position.x, y: q.y - st.position.y }, st.heading);
      if (rel.fwd < -8 || rel.fwd > 110 || Math.abs(rel.stbd) > 35) return;
      if (!threat || rel.fwd < threat.fwd) threat = rel;
    };
    consider(input.player.position);
    for (const o of this.boats) if (o !== b.boat) consider(o.state.position);
    if (!threat) return;
    const t: { fwd: number; stbd: number } = threat;
    // On passe du côté opposé à l'obstacle… sauf si cela fait remonter dans le lit du vent : alors on abat.
    let offset = (t.stbd >= 0 ? -1 : 1) * degToRad(35);
    const towardWind = Math.sign(offset) === b.tack; // tourner vers tribord avec le vent de tribord = lofer
    if (towardWind && b.legTwa - Math.abs(offset) < TWA_MIN) offset = -offset;
    b.avoidOffset = offset;
    b.avoidUntil = this.time + 5;
    b.boat.maneuver = 'evitement';
  }

  private targetSpeed(b: Brain, wind: WindSample, twa: Radians): number {
    const kn = polarSpeedKnots(msToKnots(wind.speed), Math.abs(twa) * (180 / Math.PI));
    return knotsToMs(kn) * b.efficiency;
  }
}

/** Vrai si la route devant croise une rive, un haut-fond, une zone ou un bateau de pêche. */
export function routeBlocked(w: WorldQuery, p: Vec2, heading: Radians, groundSpeed: number): boolean {
  const u = bearingToUnit(heading);
  const reach = clamp(groundSpeed * 25, 70, 180);
  for (const f of [0.35, 0.7, 1]) {
    const q = { x: p.x + u.x * reach * f, y: p.y + u.y * reach * f };
    if (w.depthAt(q) < PROBE_DEPTH) return true;
    if (w.shoreDistance && w.shoreDistance(q) < PROBE_SHORE) return true;
    if (w.zoneAt?.(q)) return true;
  }
  return false;
}

/** Vent apparent, voiles, gîte et barre : tout ce que la vue 3D a besoin de lire. */
export function updateLook(b: { boat: SimBoat; speed: number }, wind: WindSample, twa: Radians, yawRate: number, dt: number): void {
  const st = b.boat.state;
  const tel = b.boat.telemetry;
  const ax = wind.velocity.x - st.velocity.x;
  const ay = wind.velocity.y - st.velocity.y;
  const aws = Math.hypot(ax, ay);
  const awFrom = Math.atan2(-ax, -ay);
  const awa = aws > 1e-3 ? wrapAnglePi(awFrom - st.heading) : twa;
  const absAwa = Math.abs(awa);

  tel.trueWindSpeed = wind.speed;
  tel.trueWindAngle = twa;
  tel.apparentWindSpeed = aws;
  tel.apparentWindAngle = awa;
  tel.speedThroughWater = b.speed;
  tel.pointOfSail = pointOfSailFromTwa(twa);
  tel.tack = twa >= 0 ? 'tribord' : 'babord';

  // Écoutes : plus le vent apparent vient de l'arrière, plus on choque.
  const side = awa >= 0 ? -1 : 1; // voiles sous le vent
  const mainTarget = side * clamp((absAwa - degToRad(20)) * 0.6, degToRad(3), degToRad(85));
  const jibTarget = side * clamp((absAwa - degToRad(18)) * 0.55, degToRad(6), degToRad(55));
  const k = 1 - Math.exp(-dt / 0.35);
  st.sailAngles.main += (mainTarget - st.sailAngles.main) * k;
  st.sailAngles.jib += (jibTarget - st.sailAngles.jib) * k;
  b.boat.controls.sails.mainSheet = clamp(Math.abs(st.sailAngles.main) / degToRad(85), 0, 1);
  b.boat.controls.sails.jibSheet = clamp(Math.abs(st.sailAngles.jib) / degToRad(55), 0, 1);

  // Faseyement face au vent ; génois déventé par la GV au vent arrière.
  const luff = smoothstep(degToRad(32), degToRad(16), absAwa);
  tel.sails.main.luffing = luff;
  tel.sails.jib.luffing = Math.max(luff, 0.55 * smoothstep(degToRad(140), degToRad(165), absAwa));

  // Gîte : maximale au près, nulle au vent arrière, croît avec le carré du vent.
  const twaDeg = Math.abs(twa) * (180 / Math.PI);
  const power = Math.pow(clamp((170 - twaDeg) / 122, 0, 1), 1.3) * smoothstep(25, 45, twaDeg);
  const heelTarget = -Math.sign(twa) * degToRad(20) * clamp((wind.speed / 9) ** 2, 0, 1) * power;
  const kh = 1 - Math.exp(-dt / 1.8);
  const heel = st.heel + (heelTarget - st.heel) * kh;
  st.heelRate = (heel - st.heel) / dt;
  st.heel = heel;

  st.rudderAngle = clamp((yawRate / degToRad(10)) * degToRad(25), -degToRad(30), degToRad(30));
}

/**
 * Monde vu par le joueur : les voiliers du trafic sont des obstacles mobiles
 * (une capsule autour de chaque coque). Délègue tout le reste au monde de base.
 */
export function withTraffic(base: WorldQuery, traffic: TrafficModel): WorldQuery {
  const nearest = (p: Vec2): { d: number; n: Vec2 | null } => {
    let d = Infinity;
    let n: Vec2 | null = null;
    for (const b of traffic.boats) {
      const c = b.state.position;
      const u = bearingToUnit(b.state.heading);
      const rx = p.x - c.x;
      const ry = p.y - c.y;
      if (Math.abs(rx) > 50 || Math.abs(ry) > 50) continue;
      const t = clamp(rx * u.x + ry * u.y, -TRAFFIC_HULL_HALF_LENGTH, TRAFFIC_HULL_HALF_LENGTH);
      const ox = rx - u.x * t;
      const oy = ry - u.y * t;
      const len = Math.hypot(ox, oy);
      const di = len - TRAFFIC_CONTACT_RADIUS;
      if (di < d) {
        d = di;
        n = len > 1e-6 ? { x: ox / len, y: oy / len } : { x: -u.y, y: u.x };
      }
    }
    return { d, n };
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
      if (!n.n || n.d >= shoreDistance(p)) return shoreNormal(p);
      return n.n;
    };
  }
  return world;
}

export function copyState(from: BoatState, to: BoatState): void {
  to.position.x = from.position.x;
  to.position.y = from.position.y;
  to.velocity.x = from.velocity.x;
  to.velocity.y = from.velocity.y;
  to.heading = from.heading;
  to.yawRate = from.yawRate;
  to.heel = from.heel;
  to.heelRate = from.heelRate;
  to.sailAngles.main = from.sailAngles.main;
  to.sailAngles.jib = from.sailAngles.jib;
  to.rudderAngle = from.rudderAngle;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
