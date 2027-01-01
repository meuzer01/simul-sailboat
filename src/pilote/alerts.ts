/**
 * AVERTISSEMENTS de l'application « pilote » : les dangers qu'un débutant ne voit pas venir.
 * - empannage : vent presque dans l'axe arrière, la bôme peut traverser le pont d'un coup ;
 * - gite : bateau trop couché, mesuré par l'inclinaison du téléphone posé à plat ;
 * - arrete : près du bout au vent ET presque sans vitesse (GPS), la barre ne répond bientôt plus ;
 * - serre : trop près du bout au vent, le bateau va ralentir.
 * Chaque alerte s'éteint plus loin qu'elle ne s'allume, pour ne pas clignoter dans les vagues.
 */
import { degToRad, knotsToMs, type MetersPerSecond, type Radians } from '@/core/units';

export type Alert = 'empannage' | 'gite' | 'arrete' | 'serre' | null;

/** Angle au vent réel : à moins de 10° du plein vent arrière. */
const GYBE_ON = degToRad(170);
const GYBE_OFF = degToRad(166);
const HEEL_ON = degToRad(25);
const HEEL_OFF = degToRad(20);
/** Le First 265 remonte à 42-45° du vent réel : en dessous de 38°, il perd sa vitesse. */
const PINCH_ON = degToRad(38);
const PINCH_OFF = degToRad(42);
/** Presque arrêté (demande de fab : 0,6 nœud), dans un secteur un peu plus large. */
const STOPPED_ZONE = degToRad(50);
const STOPPED_ON = knotsToMs(0.6);
const STOPPED_OFF = knotsToMs(0.9);
/** Délais (s) : un virement de bord normal passe dans cette zone sans déclencher d'alerte. */
const PINCH_DELAY = 5;
const STOPPED_DELAY = 2;

export interface AlertInput {
  /** Horloge (s). */
  time: number;
  twa: Radians;
  heel: Radians;
  /** Vitesse GPS, null si elle est inconnue. */
  speed: MetersPerSecond | null;
}

export class AlertWatch {
  current: Alert = null;
  private pinchedSince: number | null = null;
  private stoppedSince: number | null = null;

  reset(): void {
    this.current = null;
    this.pinchedSince = this.stoppedSince = null;
  }

  update({ time, twa, heel, speed }: AlertInput): Alert {
    const a = Math.abs(twa);
    const was = this.current;
    const pinched = a < (was === 'serre' || was === 'arrete' ? PINCH_OFF : PINCH_ON);
    const stopped = speed !== null && a < STOPPED_ZONE && speed < (was === 'arrete' ? STOPPED_OFF : STOPPED_ON);
    this.pinchedSince = pinched ? (this.pinchedSince ?? time) : null;
    this.stoppedSince = stopped ? (this.stoppedSince ?? time) : null;

    // La bôme d'abord : elle peut blesser.
    if (a >= (was === 'empannage' ? GYBE_OFF : GYBE_ON)) this.current = 'empannage';
    else if (Math.abs(heel) >= (was === 'gite' ? HEEL_OFF : HEEL_ON)) this.current = 'gite';
    else if (this.stoppedSince !== null && time - this.stoppedSince >= STOPPED_DELAY) this.current = 'arrete';
    else if (this.pinchedSince !== null && time - this.pinchedSince >= PINCH_DELAY) this.current = 'serre';
    else this.current = null;
    return this.current;
  }
}
