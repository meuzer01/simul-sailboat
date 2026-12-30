/**
 * La houle du réglage « forte pluie » (demande de fab, 2026-12-30) : la mer formée de la
 * course « tempête », sans toucher au vent. Elle vient d'où vient le vent ; si le joueur
 * fait tourner celui-ci, elle retombe puis se relève dans la nouvelle direction (faire
 * pivoter les vagues en place ferait glisser l'eau au loin). Logique pure, testée.
 */
import { degToRad, wrapAnglePi, type Radians, type Seconds } from '@/core/units';
import type { SeaState } from './stormSea';

/** Temps pour se lever ou retomber. */
export const SWELL_TIME: Seconds = 8;
/** Écart de vent au-delà duquel la houle change de direction. */
const TURN = degToRad(35);

export class Swell {
  /** Déjà levée quand la partie commence. */
  private linear = 1;
  private from: Radians | null = null;

  step(dt: Seconds, windFrom: Radians): SeaState {
    this.from ??= windFrom;
    const turned = Math.abs(wrapAnglePi(windFrom - this.from)) > TURN;
    this.linear = Math.min(1, Math.max(0, this.linear + ((turned ? -1 : 1) * Math.max(0, dt)) / SWELL_TIME));
    if (this.linear === 0) this.from = windFrom;
    const t = this.linear;
    return { sea: t * t * (3 - 2 * t), seaFrom: this.from };
  }

  /** Eau plate (course qui impose son propre temps) : la houle se relèvera ensuite. */
  flatten(): void {
    this.linear = 0;
    this.from = null;
  }
}
