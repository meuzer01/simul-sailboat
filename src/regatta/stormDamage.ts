/**
 * Voiles déchirées par la tempête (demande de fab, 2027-01-02). Quand le vent est au maximum :
 *   - le génois entièrement déroulé se déchire ;
 *   - une voile qui faseye plus de 15 s se déchire.
 * Une voile déchirée le reste jusqu'à la fin de la course. Logique pure, testée.
 */
import type { SailId } from '@/contracts';
import type { Ratio, Seconds } from '@/core/units';

export const FLOG_LIMIT: Seconds = 15;
/** Faseyement à partir duquel la voile s'abîme. */
const FLOGGING: Ratio = 0.5;
/** Génois « à 100 % » : enroulé de moins que cela. */
const FULL_JIB: Ratio = 0.05;
/** Une voile qui reporte se repose, mais moins d'une seconde pleine n'efface pas tout (rafales). */
const REST = 4;
/** Part de la force qui reste à une voile en lambeaux : de quoi se traîner jusqu'à l'arrivée. */
export const TORN_POWER: Ratio = 0.25;

export type TearCause = 'faseyement' | 'toile';

export interface SailWear {
  luffing: Ratio;
  /** Toile sortie (m²) : 0 = voile affalée ou enroulée. */
  area: number;
}

export class StormDamage {
  readonly flogged: Record<SailId, Seconds> = { main: 0, jib: 0 };

  /** Avance d'un pas ; renvoie pourquoi la voile se déchire à cet instant, ou null. */
  step(id: SailId, full: boolean, sail: SailWear, furl: Ratio, dt: Seconds): TearCause | null {
    if (!full || sail.area <= 0.5) {
      this.flogged[id] = 0;
      return null;
    }
    if (id === 'jib' && furl < FULL_JIB) return 'toile';
    this.flogged[id] = sail.luffing > FLOGGING ? this.flogged[id] + dt : Math.max(0, this.flogged[id] - REST * dt);
    return this.flogged[id] > FLOG_LIMIT ? 'faseyement' : null;
  }
}
