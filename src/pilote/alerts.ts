/**
 * AVERTISSEMENTS de l'application « pilote » : les deux dangers qu'un débutant ne voit pas venir.
 * - empannage : vent presque dans l'axe arrière, la bôme peut traverser le pont d'un coup ;
 * - gite : bateau trop couché, mesuré par l'inclinaison du téléphone posé à plat.
 * Chaque alerte s'éteint plus bas qu'elle ne s'allume, pour ne pas clignoter dans les vagues.
 */
import { degToRad, type Radians } from '@/core/units';

export type Alert = 'empannage' | 'gite' | null;

/** Angle au vent réel : à moins de 10° du plein vent arrière. */
const GYBE_ON = degToRad(170);
const GYBE_OFF = degToRad(166);
const HEEL_ON = degToRad(25);
const HEEL_OFF = degToRad(20);

/** L'empannage passe d'abord : la bôme peut blesser. */
export function nextAlert(previous: Alert, twa: Radians, heel: Radians): Alert {
  if (Math.abs(twa) >= (previous === 'empannage' ? GYBE_OFF : GYBE_ON)) return 'empannage';
  if (Math.abs(heel) >= (previous === 'gite' ? HEEL_OFF : HEEL_ON)) return 'gite';
  return null;
}
