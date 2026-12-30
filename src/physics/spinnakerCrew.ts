/**
 * L'ÉQUIPAGE du spi : ce que le joueur ne fait pas lui-même. À l'envoi, il
 * prérègle bras et écoute pour le vent du moment, puis enroule le génois une
 * fois le spi presque en tête. À l'affalage, il déroule d'abord le génois comme
 * il était, pour que le bateau garde de la puissance à l'avant.
 */
import type { BoatControls, BoatState } from '@/contracts';
import type { Radians, Ratio, Seconds } from '@/core/units';
import { clamp } from '@/core/units';
import { idealSpinnakerControls } from './spinnaker';

/** Vitesse de l'enrouleur (fraction par seconde). */
const FURL_RATE = 0.35;

/** Marge d'écoute à l'envoi, pour que le spi ne se dégonfle pas aussitôt. */
const SAFETY = 0.08;

export class SpinnakerCrew {
  /** Enroulement du génois à retrouver après l'affalage ; null = rien à faire. */
  private furlBefore: Ratio | null = null;

  /** Envoie (`up`) ou affale le spi. */
  set(c: BoatControls, up: boolean, awa: Radians): void {
    const spi = c.sails.spinnaker;
    if ((spi?.up ?? false) === up) return;
    if (up) {
      // Renvoyé pendant un affalage : le réglage du génois à retrouver ne change pas.
      this.furlBefore ??= c.sails.jibFurl;
      const { sheet, guy } = idealSpinnakerControls(awa);
      // Un peu trop bordé : le bateau accélère, le vent apparent vient plus de l'avant.
      c.sails.spinnaker = { up, sheet: Math.max(0, sheet - SAFETY), guy };
    } else c.sails.spinnaker!.up = false;
  }

  /** Affale tout : le spi descend et le génois ne sera pas redéroulé. Renvoie l'enroulement d'avant l'envoi du spi. */
  lowerForGood(c: BoatControls): Ratio {
    const before = this.furlBefore ?? c.sails.jibFurl;
    if (c.sails.spinnaker) c.sails.spinnaker.up = false;
    this.clear();
    return before;
  }

  step(c: BoatControls, boat: Readonly<BoatState>, dt: Seconds): void {
    if (this.furlBefore === null) return;
    const up = c.sails.spinnaker?.up ?? false;
    if (up && (boat.spinnaker?.hoist ?? 0) < 0.8) return;
    const goal = up ? 1 : this.furlBefore;
    c.sails.jibFurl += clamp(goal - c.sails.jibFurl, -FURL_RATE * dt, FURL_RATE * dt);
    if (!up && Math.abs(goal - c.sails.jibFurl) < 1e-6 && !boat.spinnaker) this.clear();
  }

  /** Range le spi d'un coup et rend le génois comme avant l'envoi. */
  stow(c: BoatControls): void {
    if (this.furlBefore !== null) c.sails.jibFurl = this.furlBefore;
    delete c.sails.spinnaker;
    this.clear();
  }

  clear(): void {
    this.furlBefore = null;
  }
}
