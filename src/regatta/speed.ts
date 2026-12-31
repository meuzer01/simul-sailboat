/**
 * VITESSE DE LA RÉGATE (demande de fab, 2026-12-31) : on court normalement en ×2 ; les puristes
 * peuvent choisir le déplacement réel, ×1, avant le départ. La vitesse est bloquée ensuite.
 *
 * Pour comparer, un temps couru en ×1 est converti : divisé par 2, plus un handicap de 3,5 %
 * (à ×1, virements et erreurs coûtent moitié moins). Tous les tableaux sont en temps ×2.
 * Le serveur refait la conversion (server/regattaStore.mjs : mêmes nombres).
 */
import type { Seconds } from '@/core/units';

export type RaceSpeed = 1 | 2;

export const DEFAULT_RACE_SPEED: RaceSpeed = 2;
export const SLOW_HANDICAP = 0.035;

/** Temps équivalent en ×2 d'un temps couru à la vitesse `speed`. */
export const equivalentTime = (timeS: Seconds, speed: RaceSpeed): Seconds =>
  speed === 2 ? timeS : (timeS / 2) * (1 + SLOW_HANDICAP);
