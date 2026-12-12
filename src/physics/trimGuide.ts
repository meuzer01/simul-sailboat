/**
 * GUIDE DE RÉGLAGE : où devraient être les voiles, et quelle est la zone où
 * l'on ne peut pas naviguer (vent debout). Fonctions pures, lues par l'UI et
 * la pédagogie ; elles reposent sur le même modèle que la physique.
 *
 * Réglage idéal = incidence juste en dessous du décrochage du penon sous le
 * vent : les deux penons filent, et le banc d'essai (harness.ts) montre que
 * c'est là que le bateau va le plus vite (à 1-2 % près du maximum, au-delà le
 * penon sous le vent décroche et la voile freine).
 */
import type { BoatSpecs, BoatState, BoatTelemetry, SailId } from '@/contracts';
import type { Radians } from '@/core/units';
import { clamp, degToRad } from '@/core/units';
import { FIRST_265_PHYSICS, type PhysicsParams } from './params';

/** Marge sous le seuil de décrochage du penon sous le vent. */
const IDEAL_MARGIN = degToRad(2);

/**
 * Demi-angle de la zone vent debout, mesuré depuis le VENT RÉEL.
 * Banc d'essai du modèle : meilleur cap au près (VMG max) vers 40-42° du vent
 * réel par vent faible, 35-38° par vent frais ; les polaires réelles du First 265
 * placent le près vers 40-45°. On retient 40° du vent réel, soit environ 25 à
 * 30° du vent apparent (le vent apparent est plus serré car le bateau avance).
 */
export const NO_GO_HALF_ANGLE_TRUE: Radians = degToRad(40);

/** Incidence visée pour chaque voile. */
export function idealAngleOfAttack(id: SailId, params: PhysicsParams = FIRST_265_PHYSICS): Radians {
  return params.sails[id].telltaleHigh - IDEAL_MARGIN;
}

export interface SailGuide {
  /** Angle idéal de la voile par rapport à l'axe (rad, signé : + = tribord). */
  ideal: Radians;
  /** Vrai si même bordée à bloc la voile ne peut pas porter (trop près du vent). */
  cannotFill: boolean;
}

/**
 * Angle idéal de chaque voile pour le vent apparent actuel.
 * Quand la voile porte, on corrige son angle de l'écart entre son incidence
 * réelle (dérive et déviation du génois comprises) et l'incidence visée ;
 * sinon (voile enroulée, à contre), on part de l'angle du vent apparent.
 */
export function idealSailAngles(
  specs: BoatSpecs,
  boat: Readonly<BoatState>,
  t: Readonly<BoatTelemetry>,
  params: PhysicsParams = FIRST_265_PHYSICS,
): Record<SailId, SailGuide> {
  const awa = t.apparentWindAngle;
  const leeSide = awa >= 0 ? -1 : 1;
  const out = {} as Record<SailId, SailGuide>;
  for (const id of ['main', 'jib'] as const) {
    const spec = specs.sails[id];
    const target = idealAngleOfAttack(id, params);
    const current = boat.sailAngles[id];
    const sail = t.sails[id];
    const onLee = Math.sign(current) === leeSide || current === 0;
    let abs: number;
    if (sail.effectiveArea > 0 && onLee && sail.angleOfAttack > 0) abs = Math.abs(current) + sail.angleOfAttack - target;
    else abs = Math.abs(awa) - target - (id === 'main' ? params.jibDownwash * 0.5 : 0);
    const cannotFill = abs < spec.minSheetAngle;
    abs = clamp(abs, spec.minSheetAngle, Math.min(spec.maxSheetAngle, Math.abs(awa)));
    out[id] = { ideal: leeSide * Math.max(abs, spec.minSheetAngle), cannotFill };
  }
  return out;
}
