/**
 * PROCÉDURE DE DÉPART des courses classique, brume et tempête (demande de fab, 2026-12-31) :
 * le protocole habituel (5 min, 4 min, 1 min, zéro), raccourci à 2 min, 1 min, 30 s, zéro.
 * Les signaux sont donnés par le commissaire debout sur le bateau comité (view/committeeView.ts),
 * chacun avec un coup de corne de brume. Les courses « portes » et « ponts » gardent leur départ.
 */
import type { Seconds } from '@/core/units';
import type { CourseId } from './gates';

/** Attente entre le lancement de la partie et le premier signal (s). */
export const FIRST_SIGNAL_DELAY: Seconds = 10;
/** Durée de la procédure, du premier signal au départ (s). */
export const PROCEDURE_COUNTDOWN: Seconds = 120;

/**
 * Suite d'un départ anticipé :
 *   'rappel'  le bateau revient derrière la ligne, puis la refranchit après le départ ;
 *   'perdue'  la régate est perdue tout de suite (règle des courses « portes »).
 */
export type EarlyStartRule = 'rappel' | 'perdue';
export const EARLY_START: EarlyStartRule = 'rappel';

/** Coups de corne : un coup, un long, et le rappel de 3 s. */
export type HornKind = 'corne' | 'corneLongue' | 'corneRappel';

export type StartSignalId = 'avertissement' | 'preparatoire' | 'minute' | 'depart';

export interface StartSignal {
  id: StartSignalId;
  /** Secondes avant le départ. */
  at: Seconds;
  horn: HornKind;
  /** Pavillons en l'air APRÈS ce signal. */
  flagL: boolean;
  flagP: boolean;
}

export const START_SIGNALS: readonly StartSignal[] = [
  { id: 'avertissement', at: PROCEDURE_COUNTDOWN, horn: 'corne', flagL: true, flagP: false },
  { id: 'preparatoire', at: 60, horn: 'corne', flagL: true, flagP: true },
  { id: 'minute', at: 30, horn: 'corneLongue', flagL: true, flagP: false },
  { id: 'depart', at: 0, horn: 'corne', flagL: false, flagP: false },
];

export const hasStartProcedure = (course: CourseId): boolean => course === 'classique' || course === 'brume' || course === 'tempete';
