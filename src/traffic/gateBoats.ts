/**
 * Voiliers GÊNEURS de la régate « portes » (demande de fab, 2027-01-01) : quatre voiliers
 * vont et viennent juste avant la porte B (à l'Est), en travers de la route du joueur.
 * Un cinquième fait de même à la sortie, juste derrière la porte.
 * Ils ne s'écartent PAS de lui : c'est au joueur d'anticiper et de manœuvrer.
 *
 * Pilotage sur rails. Devant la porte, deux boucles allongées (deux bords parallèles et deux demi-tours),
 * l'une derrière l'autre sur l'axe d'arrivée, deux voiliers par boucle à une demi-boucle
 * d'écart ; derrière elle, une boucle avec un seul voilier. Ils ne peuvent donc pas se gêner entre eux. Les bords sont perpendiculaires à
 * l'axe, ou tournés du strict nécessaire pour que les deux sens restent hors du lit du
 * vent ; un demi-tour est un virement de bord, l'autre un empannage.
 *
 * GateTraffic enveloppe les autres voiliers : ceux-ci n'apparaissent dans `boats` que
 * pendant une régate « portes ».
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import type { Meters, Radians } from '@/core/units';
import { clamp, degToRad, knotsToMs, msToKnots, radToDeg, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import type { TrafficBoat, TrafficModel, TrafficStepInput, WindSample } from '@/contracts';
import { cloneBoatState, defaultControls, emptyTelemetry } from '@/contracts';
import { polarSpeedKnots } from '@/physics/polars';
import { GATES, type Gate } from '@/regatta/gates';
import { copyState, updateLook, type SimBoat } from './sailingTraffic';

export const GATE_BOAT_ID = 101;
/** Couleurs de coque (TRAFFIC_HULL_COLORS) des voiliers ; le dernier est celui de la sortie. */
const VARIANTS = [1, 4, 6, 8, 3] as const;

/** Demi-longueur d'un bord droit, et rayon des demi-tours. */
const HALF_LEG: Meters = 100;
const TURN_RADIUS: Meters = 25;
const LEG: Meters = 2 * HALF_LEG;
const ARC: Meters = Math.PI * TURN_RADIUS;
export const LOOP_LENGTH: Meters = 2 * (LEG + ARC);
/** Écart entre les axes des deux boucles : 30 m au moins entre leurs bords voisins. */
const LOOP_GAP: Meters = 80;

/** Écart gardé entre les bords et l'axe du vent (les bascules de ±8° comprises, on reste navigable). */
const WIND_MARGIN = degToRad(50);
/** Rendement par rapport à la polaire, et allure minimale (m/s) pour passer le lit du vent en virant. */
const EFFICIENCY = 0.85;
const MIN_SPEED = 1;
/** Le suiveur s'arrête à cette distance d'un voilier coulé sur sa boucle. */
const STOP_GAP: Meters = 30;

/** Cap des bords : au plus près de la perpendiculaire à l'axe d'arrivée, sans s'approcher du lit du vent. */
export function legHeading(approach: Radians, windFrom: Radians): Radians {
  const across = approach + Math.PI / 2;
  // Écart (modulo 180°) entre la perpendiculaire et l'axe du vent, dans ]−90°, 90°].
  let off = wrapAnglePi(across - windFrom);
  if (off > Math.PI / 2) off -= Math.PI;
  else if (off <= -Math.PI / 2) off += Math.PI;
  if (Math.abs(off) >= WIND_MARGIN) return wrapAngle2Pi(across);
  return wrapAngle2Pi(across - off + (off >= 0 ? WIND_MARGIN : -WIND_MARGIN));
}

/** Une boucle : centre, cap du premier bord. On la parcourt en tournant à droite. */
export interface Loop {
  centre: Vec2;
  heading: Radians;
}

/** Deux boucles devant la porte, puis une à la sortie ; les plus proches laissent toujours le passage entre les bouées dégagé. */
export function gateLoops(gate: Gate, windFrom: Radians): Loop[] {
  const approach = degToRad(gate.headingDeg);
  const heading = legHeading(approach, windFrom);
  const u = bearingToUnit(approach);
  const slant = Math.abs(Math.sin(heading - approach)); // 1 = bords bien en travers
  const first = 88 + 62 * (1 - slant);
  const gap = Math.max(100, LOOP_GAP / slant);
  return [first, first + gap, -first].map((d) => ({ centre: { x: gate.centre.x - u.x * d, y: gate.centre.y - u.y * d }, heading }));
}

/** Position, cap et sens de giration à l'abscisse `s` (m) de la boucle. */
export function onLoop(loop: Loop, s: Meters): { position: Vec2; heading: Radians; turning: boolean } {
  s = ((s % LOOP_LENGTH) + LOOP_LENGTH) % LOOP_LENGTH;
  // Repère de la boucle : `along` dans le cap du premier bord, `right` à sa droite.
  const back = s >= LEG + ARC;
  const q = back ? s - LEG - ARC : s;
  const sign = back ? -1 : 1;
  const a = q > LEG ? (q - LEG) / TURN_RADIUS : 0;
  const along = sign * (a > 0 ? HALF_LEG + TURN_RADIUS * Math.sin(a) : q - HALF_LEG);
  const right = sign * -TURN_RADIUS * Math.cos(a);
  const u = bearingToUnit(loop.heading);
  return {
    position: { x: loop.centre.x + u.x * along + u.y * right, y: loop.centre.y + u.y * along - u.x * right },
    heading: wrapAngle2Pi(loop.heading + a + (back ? Math.PI : 0)),
    turning: a > 0,
  };
}

interface Sailor {
  boat: SimBoat;
  loop: Loop;
  /** Abscisse sur la boucle (m), toujours croissante. */
  s: Meters;
  speed: number;
  wind: WindSample | null;
  windTimer: number;
  sunk: boolean;
}

export class GateTraffic implements TrafficModel {
  readonly boats: TrafficBoat[];
  private sailors: Sailor[] = [];

  constructor(
    private readonly others: TrafficModel,
    private readonly gate: Gate = GATES[1]!,
  ) {
    this.boats = [...others.boats];
  }

  step(input: TrafficStepInput): void {
    this.others.step(input);
    const wanted = input.course === 'portes';
    if (wanted && this.sailors.length === 0) this.place(input);
    else if (!wanted && this.sailors.length > 0) this.clear();
    // Deux voiliers par boucle : chacun suit l'autre (celui de la sortie est seul).
    this.sailors.forEach((b, i) => this.sail(b, this.sailors[i ^ 1], input));
  }

  sink(id: number): void {
    const b = this.sailors.find((x) => x.boat.id === id);
    if (!b) return this.others.sink?.(id);
    b.sunk = true;
    b.speed = 0;
    b.boat.state.velocity = { x: 0, y: 0 };
    b.boat.state.yawRate = 0;
    copyState(b.boat.state, b.boat.prevState);
  }

  refloat(): void {
    this.others.refloat?.();
    for (const b of this.sailors) b.sunk = false;
  }

  private clear(): void {
    this.sailors = [];
    this.boats.splice(0, this.boats.length, ...this.others.boats);
  }

  private place(input: TrafficStepInput): void {
    const loops = gateLoops(this.gate, input.meanWindFrom ?? input.windAt(this.gate.centre).from);
    this.sailors = VARIANTS.map((variant, i) => {
      const loop = loops[i >> 1]!;
      // Demi-boucle d'écart sur chaque boucle, et un quart de boucle de décalage entre les deux.
      const s = ((i & 1) / 2 + (i >> 1) / 4) * LOOP_LENGTH + LEG / 4;
      const at = onLoop(loop, s);
      const state = {
        position: at.position, velocity: { x: 0, y: 0 }, heading: at.heading, yawRate: 0, heel: 0, heelRate: 0,
        sailAngles: { main: 0, jib: 0 }, rudderAngle: 0,
      };
      const boat: SimBoat = {
        id: GATE_BOAT_ID + i, pattern: 'porte', variant, state, prevState: cloneBoatState(state),
        telemetry: emptyTelemetry(), controls: defaultControls(), maneuver: 'route',
      };
      const wind = input.windAt(at.position);
      return { boat, loop, s, speed: targetSpeed(wind, at.heading), wind, windTimer: i * 0.05, sunk: false };
    });
    this.boats.push(...this.sailors.map((b) => b.boat));
  }

  private sail(b: Sailor, ahead: Sailor | undefined, input: TrafficStepInput): void {
    const { dt } = input;
    const st = b.boat.state;
    copyState(st, b.boat.prevState);
    if (b.sunk) return;
    b.windTimer -= dt;
    if (!b.wind || b.windTimer <= 0) {
      b.wind = input.windAt(st.position);
      b.windTimer = 0.25;
    }
    // Allure réglée pour garder une demi-boucle d'écart avec l'autre voilier.
    const gap = ahead ? (((ahead.s - b.s) % LOOP_LENGTH) + LOOP_LENGTH) % LOOP_LENGTH : LOOP_LENGTH / 2;
    const effort = clamp(1 + (gap / LOOP_LENGTH - 0.5), 0.6, 1.15);
    const target = ahead?.sunk && gap < STOP_GAP ? 0 : targetSpeed(b.wind, st.heading) * effort;
    b.speed += (target - b.speed) * (1 - Math.exp(-dt / (target > b.speed || target === 0 ? 5 : 9)));
    b.s += b.speed * dt * input.advanceFactor;

    const at = onLoop(b.loop, b.s);
    const yawRate = wrapAnglePi(at.heading - st.heading) / dt;
    st.position.x = at.position.x;
    st.position.y = at.position.y;
    st.heading = at.heading;
    const u = bearingToUnit(at.heading);
    st.velocity.x = u.x * b.speed;
    st.velocity.y = u.y * b.speed;
    // La barre va et vient en douceur ; la trajectoire, elle, est un arc de cercle.
    st.yawRate += (yawRate - st.yawRate) * (1 - Math.exp(-dt / 0.5));
    const twa = wrapAnglePi(b.wind.from - at.heading);
    b.boat.maneuver = !at.turning ? 'route' : Math.abs(twa) < Math.PI / 2 ? 'virement' : 'empannage';
    updateLook(b, b.wind, twa, st.yawRate, dt);
  }
}

function targetSpeed(wind: WindSample, heading: Radians): number {
  const twa = Math.abs(radToDeg(wrapAnglePi(wind.from - heading)));
  return Math.max(MIN_SPEED, knotsToMs(polarSpeedKnots(msToKnots(wind.speed), twa)) * EFFICIENCY);
}
