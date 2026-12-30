/**
 * « Affaler toutes les voiles » (demande de fab) : une seule commande descend la
 * grand-voile et enroule le génois, puis une autre les remet comme elles étaient.
 * Le spi est affalé par son équipage (SpinnakerCrew), appelé par la simulation.
 */
import type { BoatControls, SailControls } from '@/contracts';
import { MAIN_LOWERED } from '@/contracts';
import type { Ratio, Seconds } from '@/core/units';
import { clamp } from '@/core/units';

/** Génois presque entièrement enroulé. */
const FURLED = 0.95;
/** Vitesse de l'enrouleur (fraction par seconde). */
const FURL_RATE = 0.35;

/** Plus aucune toile : GV affalée, génois enroulé, spi dans son sac. */
export const allSailsDown = (s: Readonly<SailControls>): boolean =>
  s.mainReef >= MAIN_LOWERED && s.jibFurl > FURLED && !s.spinnaker?.up;

export class SailStowing {
  /** Voilure à retrouver ; null = tout en haut. */
  private before: { mainReef: number; jibFurl: Ratio } | null = null;
  /** Enroulement visé tant que l'enrouleur tourne. */
  private furlGoal: Ratio | null = null;

  /** Vrai si les voiles sont affalées, ou en train de l'être. */
  isDown(c: Readonly<BoatControls>): boolean {
    return this.furlGoal === null ? allSailsDown(c.sails) : this.furlGoal === 1;
  }

  /** `jibFurl` : enroulement à retrouver plus tard (sous spi, celui d'avant l'envoi). */
  lower(c: BoatControls, jibFurl: Ratio = c.sails.jibFurl): void {
    this.before = { mainReef: c.sails.mainReef, jibFurl };
    c.sails.mainReef = MAIN_LOWERED;
    this.furlGoal = 1;
  }

  raise(c: BoatControls): void {
    if (!this.isDown(c)) return;
    const b = this.before;
    this.before = null;
    c.sails.mainReef = b?.mainReef ?? 0;
    this.furlGoal = b?.jibFurl ?? 0;
  }

  step(c: BoatControls, dt: Seconds): void {
    if (this.furlGoal === null) return;
    c.sails.jibFurl += clamp(this.furlGoal - c.sails.jibFurl, -FURL_RATE * dt, FURL_RATE * dt);
    if (Math.abs(this.furlGoal - c.sails.jibFurl) < 1e-6) this.furlGoal = null;
  }

  /** Rehisse d'un coup (départ de régate). */
  raiseNow(c: BoatControls): void {
    this.raise(c);
    if (this.furlGoal !== null) c.sails.jibFurl = this.furlGoal;
    this.furlGoal = null;
  }

  /** Nouvelle partie, ou manœuvre automatique qui prend les voiles en main. */
  clear(): void {
    this.before = null;
    this.furlGoal = null;
  }
}
