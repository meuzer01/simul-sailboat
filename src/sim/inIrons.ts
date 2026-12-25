/**
 * FACE AU VENT ET SANS VITESSE (demande de fab) : détection, et manœuvre automatique.
 *
 * Voiles en ralingue et sans vitesse, le safran n'agit plus et le vent fait reculer le
 * bateau. Pour repartir : génois bordé (il écarte l'étrave du vent), GV choquée à moitié
 * (bordée, elle ramène face au vent) et barre inversée tant que le bateau recule.
 * La manœuvre n'agit que sur les commandes du joueur, à des vitesses de main humaine :
 * la physique n'est pas truquée.
 */
import type { BoatControls, BoatState, BoatTelemetry, WorldQuery } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import type { MetersPerSecond, Radians, Seconds } from '@/core/units';
import { clamp, degToRad, kmhToMs, knotsToMs, msToKmh } from '@/core/units';
import { NO_GO_HALF_ANGLE_TRUE } from '@/physics/trimGuide';

/** Côté où l'étrave s'écarte du vent : -1 = vers bâbord (gauche), +1 = vers tribord (droite). */
export type TurnSide = -1 | 1;

/** Le bateau vient de commencer à reculer face au vent. */
export interface InIronsState {
  simTime: Seconds;
  /** Côté où l'étrave est déjà partie : le plus facile pour repartir. */
  side: TurnSide;
}

/** `ecarter` = on recule, l'étrave s'écarte du vent ; `relancer` = voiles pleines, le bateau reprend de la vitesse. */
export type RescuePhase = 'ecarter' | 'relancer';

export interface RescueState {
  phase: RescuePhase;
  side: TurnSide;
  /** Accélération du temps, pour que la manœuvre reste courte par petit temps. */
  timeFactor: number;
}

/** Recul (vitesse sur l'axe) et durée à partir desquels on prévient. */
const BACKWARD_SPEED = knotsToMs(0.3);
const BACKWARD_TIME: Seconds = 0.5;
/** Vitesse avant à partir de laquelle l'incident est clos (on pourra prévenir de nouveau). */
const RECOVERED_SPEED = knotsToMs(0.5);
/** En dessous, il n'y a pas assez de vent pour repartir : rien à proposer. */
const MIN_WIND = kmhToMs(4);

/** Génois presque entièrement enroulé. */
const FURLED = 0.95;

export class InIronsDetector {
  private backingFor: Seconds = 0;
  private current: InIronsState | null = null;

  /** `hasSails` = faux quand le joueur a tout rentré : il s'est arrêté exprès. */
  step(t: Readonly<BoatTelemetry>, hasSails: boolean, simTime: Seconds, dt: Seconds): InIronsState | null {
    if (this.current) {
      if (t.speedThroughWater > RECOVERED_SPEED) this.clear();
      return this.current;
    }
    const backing =
      hasSails &&
      t.speedThroughWater < -BACKWARD_SPEED &&
      Math.abs(t.trueWindAngle) < NO_GO_HALF_ANGLE_TRUE &&
      t.trueWindSpeed > MIN_WIND;
    this.backingFor = backing ? this.backingFor + dt : 0;
    if (this.backingFor >= BACKWARD_TIME) this.current = { simTime, side: leaningSide(t.trueWindAngle) };
    return this.current;
  }

  clear(): void {
    this.backingFor = 0;
    this.current = null;
  }
}

export const leaningSide = (trueWindAngle: Radians): TurnSide => (trueWindAngle > 0 ? -1 : 1);

export const jibFurled = (controls: Readonly<BoatControls>): boolean => controls.sails.jibFurl > FURLED;

/** Écart au vent visé pour repartir (bon plein), et écart à partir duquel les voiles portent. */
const TARGET_ANGLE = degToRad(60);
const FILLED_ANGLE = degToRad(50);
/** Écoutes : 0 = bordée, 1 = choquée. */
const TRIM = { ecarter: { main: 0.5, jib: 0 }, relancer: { main: 0.35, jib: 0.2 } } as const;
/** Gîte à partir de laquelle on choque la GV en grand. */
const EASE_HEEL = degToRad(25);
/** Vitesses de manœuvre, en fraction de course par seconde (voisines de celles du clavier). */
const SHEET_RATE = 0.35;
const FURL_RATE = 0.3;
const RUDDER_RATE = 1.5;
/** La main est rendue après ce temps de route à bonne vitesse, ou au plus tard après MAX_DURATION. */
const HOLD_TIME: Seconds = 1;
const MAX_DURATION: Seconds = 150;
/** Durée ressentie visée par fab (s), et accélération maximale du temps. */
const WANTED_DURATION: Seconds = 15;
const MAX_TIME_FACTOR = 4;

/** Vitesse à retrouver avant de rendre la main : 3 nœuds, moins par petit temps. */
export const recoverySpeed = (windSpeed: MetersPerSecond): MetersPerSecond => Math.min(knotsToMs(3), windSpeed * 0.35);

export class InIronsRescue {
  readonly state: RescueState;
  private elapsed: Seconds = 0;
  private sailingFor: Seconds = 0;

  constructor(side: TurnSide, windSpeed: MetersPerSecond) {
    // La durée de la manœuvre est à peu près inversement proportionnelle à la force du vent.
    const expected = 600 / Math.max(1, msToKmh(windSpeed));
    this.state = { phase: 'ecarter', side, timeFactor: clamp(Math.round(expected / WANTED_DURATION), 1, MAX_TIME_FACTOR) };
  }

  /** Règle barre et écoutes pour le pas à venir. Renvoie vrai quand le joueur peut reprendre la main. */
  step(c: BoatControls, boat: Readonly<BoatState>, t: Readonly<BoatTelemetry>, dt: Seconds): boolean {
    const s = this.state;
    const u = t.speedThroughWater;
    /** Écart au vent, compté positif du côté voulu. */
    const off = -t.trueWindAngle * s.side;
    if (off > FILLED_ANGLE) s.phase = 'relancer';
    else if (off < NO_GO_HALF_ANGLE_TRUE) s.phase = 'ecarter';

    // En marche arrière, la barre agit à l'envers.
    const way = u < 0 ? -1 : 1;
    const turn = s.phase === 'ecarter' ? 1 : clamp(3 * (TARGET_ANGLE - off) - 1.5 * boat.yawRate * s.side, -1, 1);
    c.rudder = toward(c.rudder, turn * s.side * way, RUDDER_RATE * dt);

    const trim = TRIM[u > 0 ? s.phase : 'ecarter'];
    const jib = s.phase === 'relancer' ? TRIM.relancer.jib : trim.jib;
    c.sails.mainSheet = toward(c.sails.mainSheet, Math.abs(boat.heel) > EASE_HEEL ? 1 : trim.main, SHEET_RATE * dt);
    c.sails.jibSheet = toward(c.sails.jibSheet, jib, SHEET_RATE * dt);
    // Sans génois, l'étrave ne s'écarte pas : on le déroule.
    c.sails.jibFurl = toward(c.sails.jibFurl, 0, FURL_RATE * dt);

    this.elapsed += dt;
    const sailing = s.phase === 'relancer' && u > recoverySpeed(t.trueWindSpeed) && Math.abs(off - TARGET_ANGLE) < degToRad(12);
    this.sailingFor = sailing ? this.sailingFor + dt : 0;
    return this.sailingFor >= HOLD_TIME || this.elapsed >= MAX_DURATION;
  }
}

/** Distance (m) sur laquelle on vérifie que la voie est libre, pas de sonde, et marge autour des bateaux. */
const LOOK_AHEAD = 250;
const PROBE_STEP = 10;
const BOAT_CLEARANCE = 20;

/** Distance libre (m) devant le bateau dans une direction : ni terre, ni haut-fond, ni autre bateau. */
function freeDistance(from: Vec2, bearing: Radians, world: WorldQuery, draft: number, boats: readonly Vec2[]): number {
  const d = bearingToUnit(bearing);
  for (let r = PROBE_STEP; r <= LOOK_AHEAD; r += PROBE_STEP) {
    const p = { x: from.x + d.x * r, y: from.y + d.y * r };
    if (!world.isNavigable(p, draft)) return r;
    if (boats.some((b) => Math.hypot(b.x - p.x, b.y - p.y) < BOAT_CLEARANCE)) return r;
  }
  return LOOK_AHEAD;
}

/** Côté où repartir : celui où l'étrave penche déjà, sauf si la voie y est moins dégagée que de l'autre. */
export function chooseSide(
  lean: TurnSide,
  position: Vec2,
  windFrom: Radians,
  world: WorldQuery,
  draft: number,
  boats: readonly Vec2[],
): TurnSide {
  const free = (side: TurnSide): number => freeDistance(position, windFrom + side * TARGET_ANGLE, world, draft, boats);
  const other: TurnSide = lean === 1 ? -1 : 1;
  return free(lean) >= free(other) ? lean : other;
}

function toward(v: number, goal: number, step: number): number {
  return Math.abs(goal - v) <= step ? goal : v + Math.sign(goal - v) * step;
}
