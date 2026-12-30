/**
 * Physique du SPI symétrique (conception validée par fab, voir docs/PHYSIQUE.md).
 *
 * Deux réglages : le BRAS place le tangon (perpendiculaire au vent apparent),
 * l'ÉCOUTE place l'autre coin (choquée jusqu'à ce que le bord au vent commence
 * à se replier, puis un peu rebordée). L'effort vient des coefficients de l'ORC
 * pour un spi bien réglé, multipliés par un rendement qui dépend des réglages :
 *  - tangon mal placé : le spi se présente mal au vent, il pousse moins ;
 *  - écoute trop choquée : le bord au vent se replie, puis le spi se dégonfle, et
 *    il faut reborder nettement pour le regonfler ;
 *  - écoute trop bordée : le spi pousse moins, et davantage sur le côté (gîte).
 */
import type { BoatControls, BoatState, SpinnakerState, SpinnakerTelemetry } from '@/contracts';
import type { Radians, Seconds } from '@/core/units';
import { AIR_DENSITY, clamp, degToRad, lerp } from '@/core/units';

/** Surface du spi symétrique du First 265 (m², constructeur). */
export const SPINNAKER_AREA = 53.5;
/** Hauteur du centre de poussée au-dessus de l'eau (m). */
const CE_HEIGHT = 6;
/** Longueur du tangon = base J du triangle avant (m). */
export const POLE_LENGTH = 3.07;
/** Distance entre points d'amure et d'écoute, spi gonflé (m). */
export const FOOT_CHORD = 4.8;

/** Course du tangon (depuis l'étrave) : bras choqué = près de l'étai, bras repris = vers le travers. */
export const POLE_RANGE = { min: degToRad(8), max: degToRad(75) } as const;
/** Course du point d'écoute (angle de la bordure depuis l'arrière). */
export const CLEW_RANGE = { min: degToRad(5), max: degToRad(105) } as const;

/** Au-delà de cet angle, le tangon viendrait dans les haubans : on ne le conseille pas plus en arrière. */
const POLE_IDEAL_MAX = degToRad(65);

/** Durées d'envoi et d'affalage, passage du tangon à l'empannage (s). */
const HOIST_TIME: Seconds = 6;
const DROP_TIME: Seconds = 4;
const GYBE_TIME: Seconds = 3;
/** Vent arrière : on ne change le tangon de bord qu'au-delà de cet angle « sur la panne ». */
const GYBE_BY_THE_LEE = degToRad(12);
/** Vitesse des coins de la voile (rad/s). */
const CORNER_RATE = 0.9;

/** Vent apparent trop de l'avant : le bord au vent se replie, puis le spi se dégonfle quoi qu'on fasse. */
const TOO_CLOSE_CURL = degToRad(62);
const TOO_CLOSE_COLLAPSE = degToRad(50);

/** Écoute trop choquée : début du repli, dégonflage, et angle auquel il faut reborder pour regonfler. */
const CURL_START = degToRad(4);
const COLLAPSE_AT = degToRad(16);
const REFILL_AT = degToRad(2);

/** Tolérance de réglage : dans cet écart, on dit que c'est bon. */
export const SPINNAKER_TOLERANCE = degToRad(6);

/**
 * Coefficients d'un spi symétrique sur tangon selon l'angle du vent apparent (°).
 * Source : ORC VPP Documentation 2023, tableau 5.6.
 */
const ORC: ReadonlyArray<readonly [awa: number, cd: number, cl: number]> = [
  [0, 0.15, 0],
  [28, 0.18194, 0],
  [41, 0.26744, 0.65965],
  [50, 0.33721, 0.86143],
  [60, 0.41724, 0.9918],
  [67, 0.46512, 1.026],
  [75, 0.50616, 1.026],
  [100, 0.58824, 0.92],
  [115, 0.615, 0.805],
  [130, 0.636, 0.635],
  [150, 0.65, 0.36],
  [170, 0.65, 0.11],
  [180, 0.63954, 0],
];

export function spinnakerCoefficients(awa: Radians): { cl: number; cd: number } {
  const d = Math.min(180, (Math.abs(awa) * 180) / Math.PI);
  let i = 0;
  while (i < ORC.length - 2 && d > ORC[i + 1]![0]) i++;
  const a = ORC[i]!;
  const b = ORC[i + 1]!;
  const t = (d - a[0]) / (b[0] - a[0]);
  return { cd: lerp(a[1], b[1], t), cl: lerp(a[2], b[2], t) };
}

/** Réglage idéal (angles) pour un vent apparent donné. */
export function idealSpinnakerTrim(awa: Radians): { poleAngle: Radians; clewAngle: Radians } {
  const a = Math.abs(awa);
  const poleAngle = clamp(a - Math.PI / 2, POLE_RANGE.min, POLE_IDEAL_MAX);
  // Plus près que le travers apparent, le tangon est contre l'étai : c'est l'écoute seule qui suit le vent.
  const closer = Math.max(0, Math.PI / 2 + POLE_RANGE.min - a);
  return { poleAngle, clewAngle: poleAngle + degToRad(22) - 0.35 * closer };
}

const ratio = (v: number, r: { min: number; max: number }): number => clamp((v - r.min) / (r.max - r.min), 0, 1);
export const guyToAngle = (guy: number): Radians => lerp(POLE_RANGE.min, POLE_RANGE.max, clamp(guy, 0, 1));
export const sheetToAngle = (sheet: number): Radians => lerp(CLEW_RANGE.min, CLEW_RANGE.max, clamp(sheet, 0, 1));

/** Réglage idéal en positions de commande (0..1). */
export function idealSpinnakerControls(awa: Radians): { guy: number; sheet: number } {
  const t = idealSpinnakerTrim(awa);
  return { guy: ratio(t.poleAngle, POLE_RANGE), sheet: ratio(t.clewAngle, CLEW_RANGE) };
}

export interface SpinnakerForces {
  fx: number;
  fy: number;
  yawMoment: number;
  heelMoment: number;
  telemetry: SpinnakerTelemetry | undefined;
}

const NONE: SpinnakerForces = { fx: 0, fy: 0, yawMoment: 0, heelMoment: 0, telemetry: undefined };

/**
 * Avance le spi d'un pas (envoi, réglages, gonflage) et renvoie ses efforts.
 * `air` : vitesse de l'air par rapport au bateau (où l'air VA), repère bateau.
 */
export function stepSpinnaker(
  boat: BoatState,
  controls: Readonly<BoatControls>,
  air: { fwd: number; stbd: number },
  awa: Radians,
  mastX: number,
  dt: Seconds,
): SpinnakerForces {
  const c = controls.sails.spinnaker;
  const windward = awa >= 0 ? 1 : -1;
  let s = boat.spinnaker;
  if (!s) {
    if (!c?.up) return NONE;
    s = boat.spinnaker = { hoist: 0, side: windward, poleAngle: guyToAngle(c.guy), clewAngle: sheetToAngle(c.sheet), curl: 0, collapse: 1 };
  }
  s.hoist = clamp(s.hoist + (c?.up ? dt / HOIST_TIME : -dt / DROP_TIME), 0, 1);
  if (s.hoist <= 0 && !c?.up) {
    delete boat.spinnaker;
    return NONE;
  }

  // Coins de la voile : ils suivent les commandes.
  if (c) {
    const step = CORNER_RATE * dt;
    s.poleAngle += clamp(guyToAngle(c.guy) - s.poleAngle, -step, step);
    s.clewAngle += clamp(sheetToAngle(c.sheet) - s.clewAngle, -step, step);
  }
  // Empannage : l'équipage passe le tangon de l'autre bord.
  const onSide = s.side >= 0 ? 1 : -1;
  const wanted = windward !== onSide && Math.PI - Math.abs(awa) < GYBE_BY_THE_LEE ? onSide : windward;
  s.side = clamp(s.side + (wanted * 2 * dt) / GYBE_TIME, -1, 1);

  // Gonflage.
  const a = Math.abs(awa);
  const ideal = idealSpinnakerTrim(awa);
  const poleError = s.poleAngle - ideal.poleAngle;
  // Tangon trop en arrière : le bord au vent se présente trop tôt au vent, il se replie plus vite.
  const eased = s.clewAngle - ideal.clewAngle + 0.3 * Math.max(0, poleError);
  const speed = Math.hypot(air.fwd, air.stbd);
  const tooClose = a < TOO_CLOSE_CURL;
  const curlTarget = Math.max(smooth(CURL_START, COLLAPSE_AT, eased), 1 - smooth(TOO_CLOSE_COLLAPSE, TOO_CLOSE_CURL, a));
  const wasDown = s.collapse > 0.5;
  const mustCollapse = eased > COLLAPSE_AT || a < TOO_CLOSE_COLLAPSE || speed < 0.5;
  const canFill = eased < REFILL_AT && a > TOO_CLOSE_COLLAPSE + degToRad(4) && speed > 0.7;
  const opening = s.hoist > 0.9;
  // Un spi dégonflé le reste tant qu'on n'a pas rebordé ; à l'envoi, il s'ouvre une fois en tête.
  const down = !opening || mustCollapse || (wasDown && !canFill) || s.torn === true;
  s.collapse += ((down ? 1 : 0) - s.collapse) * (1 - Math.exp(-dt / (down ? 0.5 : 0.7)));
  s.curl += (curlTarget - s.curl) * (1 - Math.exp(-dt / 0.3));

  // Efforts.
  const over = Math.max(0, -eased);
  const passing = Math.abs(s.side);
  const efficiency =
    (1 - 0.7 * smooth(degToRad(5), degToRad(45), Math.abs(poleError))) *
    (1 - 0.25 * s.curl) *
    (0.3 + 0.7 * passing) *
    (1 - 0.92 * s.collapse) *
    (s.torn ? 0.5 : 1) * // des lambeaux : presque plus rien
    smooth(0.3, 1, s.hoist);
  const overtrim = smooth(degToRad(4), degToRad(40), over);
  const k = spinnakerCoefficients(awa);
  const q = 0.5 * AIR_DENSITY * speed * speed * SPINNAKER_AREA * Math.cos(boat.heel) ** 2 * efficiency;
  const lift = q * k.cl * (1 - 0.35 * overtrim);
  const drag = q * k.cd;
  const wx = speed > 1e-6 ? air.fwd / speed : 0;
  const wy = speed > 1e-6 ? air.stbd / speed : 0;
  // Portance perpendiculaire au vent apparent, du côté de l'avant ; traînée dans le sens du vent.
  const lee = -windward;
  let fx = lift * Math.abs(wy) + drag * wx;
  let fy = -lift * wx * Math.sign(wy || lee) + drag * wy;
  // Trop bordé : l'effort se couche vers le côté sous le vent.
  const turn = lee * 0.6 * overtrim;
  [fx, fy] = [fx * Math.cos(turn) - Math.abs(fy) * Math.sin(Math.abs(turn)), fy * Math.cos(turn) + lee * Math.abs(fx) * Math.sin(Math.abs(turn))];

  // Point d'application : milieu de la bordure, avancé par le creux, décalé par la gîte.
  const cos = Math.cos(s.clewAngle);
  const sin = Math.sin(s.clewAngle);
  const x = mastX + POLE_LENGTH * Math.cos(s.poleAngle) - (FOOT_CHORD / 2) * cos + 1.6 * sin;
  const y = s.side * (POLE_LENGTH * Math.sin(s.poleAngle) - (FOOT_CHORD / 2) * sin - 1.6 * cos) + CE_HEIGHT * Math.sin(boat.heel);
  const goal = idealSpinnakerControls(awa);
  return {
    fx,
    fy,
    yawMoment: x * fy - y * fx,
    heelMoment: fy * CE_HEIGHT * Math.cos(boat.heel),
    telemetry: {
      idealSheet: goal.sheet,
      idealGuy: goal.guy,
      sheetError: eased,
      poleError,
      tooClose,
      collapsed: s.hoist > 0.9 && s.collapse > 0.5,
      force: Math.hypot(fx, fy),
    },
  };
}

function smooth(e0: number, e1: number, x: number): number {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Vrai si le spi est en l'air (même en cours d'envoi ou d'affalage). */
export const spinnakerFlying = (s: SpinnakerState | undefined): boolean => s !== undefined && s.hoist > 0;

export interface SpinnakerActions {
  sheet: 'border' | 'choquer' | 'ok';
  /** Tangon : l'avancer vers l'étai, le reculer. */
  guy: 'avancer' | 'reculer' | 'ok';
}

/** Ce qu'il faut faire sur l'écoute et sur le tangon (même tolérance pour l'UI et les conseils). */
export function spinnakerActions(t: Readonly<SpinnakerTelemetry>): SpinnakerActions {
  // Écoute : la bonne zone est décalée vers « un peu bordé », car trop choqué le spi se dégonfle.
  const e = t.sheetError;
  const sheet = t.collapsed ? (e > REFILL_AT ? 'border' : 'ok') : e > CURL_START ? 'border' : e < -SPINNAKER_TOLERANCE * 1.5 ? 'choquer' : 'ok';
  const p = t.poleError;
  return { sheet, guy: p > SPINNAKER_TOLERANCE ? 'avancer' : p < -SPINNAKER_TOLERANCE ? 'reculer' : 'ok' };
}
