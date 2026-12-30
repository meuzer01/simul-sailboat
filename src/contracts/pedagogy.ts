/**
 * Contrat de la PÉDAGOGIE (lot « Pédagogie/UI ») : à partir d'un instantané de
 * la simulation, produire des conseils contextuels en français.
 */
import type { Seconds } from '@/core/units';
import type { BoatControls, BoatState, BoatTelemetry } from './boat';
import type { WindSample } from './wind';
import type { SimOptions } from '@/sim/state';

export type AdviceSeverity = 'info' | 'conseil' | 'alerte';
export type AdviceTopic = 'gv' | 'genois' | 'spi' | 'barre' | 'allure' | 'vent' | 'securite' | 'general' | 'moteur';

export interface Advice {
  /** Identifiant stable (permet à l'UI d'éviter le clignotement et de mémoriser « déjà vu »). */
  id: string;
  severity: AdviceSeverity;
  topic: AdviceTopic;
  /** Texte court, en français, destiné à un débutant. */
  message: string;
  /** Explication facultative plus longue (« pourquoi ? »). */
  detail?: string;
}

export interface PedagogySnapshot {
  simTime: Seconds;
  boat: Readonly<BoatState>;
  telemetry: Readonly<BoatTelemetry>;
  controls: Readonly<BoatControls>;
  wind: Readonly<WindSample>;
  options: Readonly<SimOptions>;
}

export interface Pedagogy {
  /** Appelé à basse fréquence (PEDAGOGY_RATE_HZ), jamais à chaque image. */
  evaluate(snapshot: PedagogySnapshot): Advice[];
}

export const PEDAGOGY_RATE_HZ = 4;
