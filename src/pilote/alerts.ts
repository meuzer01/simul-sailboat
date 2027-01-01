/**
 * AVERTISSEMENTS de l'application « pilote » : les dangers qu'un débutant ne voit pas venir.
 * - risque-empannage : vent presque dans l'axe arrière, cap à peu près stable : on propose un cap
 *   plus sûr, toujours vent arrière ;
 * - empannage : le cap dérive vers l'empannage (ou l'a déjà dépassé) : il faut s'y préparer ;
 * - gite : bateau trop couché, mesuré par l'inclinaison du téléphone posé à plat ;
 * - arrete : près du bout au vent ET presque sans vitesse (GPS), la barre ne répond bientôt plus ;
 * - serre : trop près du bout au vent, le bateau va ralentir.
 * Chaque alerte s'éteint plus loin qu'elle ne s'allume, pour ne pas clignoter dans les vagues.
 */
import { degToRad, knotsToMs, wrapAngle2Pi, type MetersPerSecond, type Radians } from '@/core/units';

export type Alert = 'risque-empannage' | 'empannage' | 'gite' | 'arrete' | 'serre' | null;

/** Cap conseillé au vent arrière : 15° de marge avant que la bôme ne risque de passer. */
export const SAFE_RUN = degToRad(165);
/** Marge (angle restant avant le plein vent arrière) où le risque apparaît, puis disparaît. */
const RISK_ON = degToRad(10);
const RISK_OFF = degToRad(13);
/** Dérive vers l'empannage : mesurée sur 3 s, pour ne pas réagir à une vague. */
const DRIFT_WINDOW = 3;
const DRIFT_ON = degToRad(2);
/** On prévient si, à cette allure, le plein vent arrière est atteint dans ce délai (s). */
const GYBE_ETA = 7;
/** Plein vent arrière dépassé de tant : la bôme ne tient plus que par chance. */
const BY_THE_LEE = degToRad(3);
/** Le bandeau « préparez » reste au moins ce temps (s), le temps d'être lu. */
const GYBE_HOLD = 4;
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
  /** Bord d'où vient le vent pour la voilure actuelle : +1 = tribord, -1 = bâbord. */
  side: 1 | -1;
  heel: Radians;
  /** Vitesse GPS, null si elle est inconnue. */
  speed: MetersPerSecond | null;
}

export class AlertWatch {
  current: Alert = null;
  private pinchedSince: number | null = null;
  private stoppedSince: number | null = null;
  private margins: Array<{ time: number; margin: Radians }> = [];
  private side: 1 | -1 = 1;
  private gybeUntil = -Infinity;

  reset(): void {
    this.current = null;
    this.margins = [];
    this.gybeUntil = -Infinity;
    this.pinchedSince = this.stoppedSince = null;
  }

  update({ time, twa, side, heel, speed }: AlertInput): Alert {
    const a = Math.abs(twa);
    const was = this.current;
    const pinched = a < (was === 'serre' || was === 'arrete' ? PINCH_OFF : PINCH_ON);
    const stopped = speed !== null && a < STOPPED_ZONE && speed < (was === 'arrete' ? STOPPED_OFF : STOPPED_ON);
    this.pinchedSince = pinched ? (this.pinchedSince ?? time) : null;
    this.stoppedSince = stopped ? (this.stoppedSince ?? time) : null;

    // La bôme d'abord : elle peut blesser.
    const gybe = this.gybeRisk(time, twa, side);
    if (gybe) this.current = gybe;
    else if (Math.abs(heel) >= (was === 'gite' ? HEEL_OFF : HEEL_ON)) this.current = 'gite';
    else if (this.stoppedSince !== null && time - this.stoppedSince >= STOPPED_DELAY) this.current = 'arrete';
    else if (this.pinchedSince !== null && time - this.pinchedSince >= PINCH_DELAY) this.current = 'serre';
    else this.current = null;
    return this.current;
  }

  private gybeRisk(time: number, twa: Radians, side: 1 | -1): Alert {
    if (side !== this.side) {
      // La voile est passée : l'empannage est fait.
      this.side = side;
      this.margins = [];
      this.gybeUntil = -Infinity;
    }
    // Angle restant avant le plein vent arrière ; négatif quand on l'a dépassé.
    const margin = Math.PI - wrapAngle2Pi(twa * side);
    this.margins.push({ time, margin });
    while (this.margins.length > 1 && time - this.margins[1]!.time >= DRIFT_WINDOW) this.margins.shift();
    const old = this.margins[0]!;
    const span = time - old.time;
    const drift = span >= DRIFT_WINDOW * 0.9 ? (old.margin - margin) / span : 0;
    const passed = margin < -BY_THE_LEE && margin > -Math.PI / 4;
    const coming = drift > DRIFT_ON && margin > -Math.PI / 4 && margin < drift * GYBE_ETA;
    if (passed || coming) this.gybeUntil = time + GYBE_HOLD;
    // Le bateau s'est nettement écarté du danger : inutile d'attendre.
    if (margin > degToRad(30) && !coming) this.gybeUntil = -Infinity;
    if (time < this.gybeUntil) return 'empannage';
    const limit = this.current === 'risque-empannage' || this.current === 'empannage' ? RISK_OFF : RISK_ON;
    return Math.abs(margin) <= limit ? 'risque-empannage' : null;
  }
}
