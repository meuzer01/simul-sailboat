/**
 * Voiles déchirées par la tempête (demande de fab, 2027-01-02). Quand le vent est au maximum :
 *   - une voile qui faseye plus de 15 s se déchire ;
 *   - le génois laissé entièrement déroulé plus de 15 s se déchire.
 * Une voile déchirée le reste jusqu'à la fin de la course. Logique pure, testée.
 */
import type { SailId } from '@/contracts';
import type { Ratio, Seconds } from '@/core/units';

export const FLOG_LIMIT: Seconds = 15;
/** Temps que tient le génois entièrement déroulé. */
export const FULL_JIB_LIMIT: Seconds = 15;
/** Génois « à 100 % » : enroulé de moins que cela. */
const FULL_JIB: Ratio = 0.05;
/** Faseyement à partir duquel la voile s'abîme. */
const FLOGGING: Ratio = 0.5;
/** Une voile qui reporte se repose, mais moins d'une seconde pleine n'efface pas tout (rafales). */
const REST = 4;
/** Part de la force qui reste à une voile en lambeaux : de quoi se traîner jusqu'à l'arrivée. */
export const TORN_POWER: Ratio = 0.25;

export type TearCause = 'faseyement' | 'toile';

export interface SailWear {
  luffing: Ratio;
  /** Toile sortie (m²) : 0 = voile affalée ou enroulée. */
  area: number;
  /** Enrouleur (génois seulement) : 0 = entièrement déroulé. */
  furl?: Ratio;
}

export class StormDamage {
  readonly flogged: Record<SailId, Seconds> = { main: 0, jib: 0 };
  /** Depuis quand le génois est entièrement déroulé dans le vent maximum. */
  private overfull: Seconds = 0;

  /** Avance d'un pas ; renvoie pourquoi la voile se déchire à cet instant, ou null. */
  step(id: SailId, full: boolean, sail: SailWear, dt: Seconds): TearCause | null {
    if (id === 'jib') this.overfull = full && (sail.furl ?? 1) < FULL_JIB ? this.overfull + dt : 0;
    if (!full || sail.area <= 0.5) {
      this.flogged[id] = 0;
      return null;
    }
    this.flogged[id] = sail.luffing > FLOGGING ? this.flogged[id] + dt : Math.max(0, this.flogged[id] - REST * dt);
    if (this.flogged[id] > FLOG_LIMIT) return 'faseyement';
    return id === 'jib' && this.overfull > FULL_JIB_LIMIT ? 'toile' : null;
  }
}
