/**
 * Voiles déchirées par la tempête (demande de fab, 2027-01-02). Quand le vent est au maximum,
 * une voile qui faseye plus de 15 s se déchire ; un génois entier mais bien réglé tient. Une voile déchirée le reste jusqu'à la fin de la course. Logique pure, testée.
 */
import type { SailId } from '@/contracts';
import type { Ratio, Seconds } from '@/core/units';

export const FLOG_LIMIT: Seconds = 15;
/** Faseyement à partir duquel la voile s'abîme. */
const FLOGGING: Ratio = 0.5;
/** Une voile qui reporte se repose, mais moins d'une seconde pleine n'efface pas tout (rafales). */
const REST = 4;
/** Part de la force qui reste à une voile en lambeaux : de quoi se traîner jusqu'à l'arrivée. */
export const TORN_POWER: Ratio = 0.25;

export interface SailWear {
  luffing: Ratio;
  /** Toile sortie (m²) : 0 = voile affalée ou enroulée. */
  area: number;
}

export class StormDamage {
  readonly flogged: Record<SailId, Seconds> = { main: 0, jib: 0 };

  /** Avance d'un pas ; renvoie vrai quand la voile se déchire. */
  step(id: SailId, full: boolean, sail: SailWear, dt: Seconds): boolean {
    if (!full || sail.area <= 0.5) {
      this.flogged[id] = 0;
      return false;
    }
    this.flogged[id] = sail.luffing > FLOGGING ? this.flogged[id] + dt : Math.max(0, this.flogged[id] - REST * dt);
    return this.flogged[id] > FLOG_LIMIT;
  }
}
