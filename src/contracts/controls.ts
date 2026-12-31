/**
 * Contrat des ENTRÉES et de l'INTERFACE (lot « Pédagogie/UI »).
 *
 * Les entrées modifient `state.controls` (commandes du bateau) une fois par
 * image ; les actions ponctuelles (pause, vent, réinitialisation) passent par
 * des commandes `SimCommand`, exécutées par la simulation au début du pas suivant.
 */
import type { Seconds } from '@/core/units';
import type { BoatControls } from './boat';
import type { WindSettings } from './wind';
import type { CourseId } from '@/regatta/gates';
import type { RaceSpeed } from '@/regatta/speed';
import type { SimOptions } from '@/sim/state';

export type SimCommand =
  /** Sans `paused` : bascule pause / lecture. */
  | { type: 'pause'; paused?: boolean }
  | { type: 'step' }
  /**
   * Ris de GV : `value` = niveau voulu (0 = GV haute … MAIN_REEF_COUNT ris, MAIN_LOWERED = GV affalée), ou
   * `delta` = +1 (prendre un ris) / -1 (larguer un ris). Effet immédiat.
   */
  | { type: 'reef'; value?: number; delta?: number }
  /** Spi : l'envoyer (`up: true`), l'affaler (`false`) ; sans `up`, bascule. Effet immédiat, l'équipage fait la manœuvre. */
  | { type: 'spinnaker'; up?: boolean }
  /** Moteur : démarrer / arrêter ; sans `on`, bascule. Interdit en régate, et refusé tant qu'une voile est sortie (voir SimState.engineNotice). Effet immédiat, il démarre au point mort. */
  | { type: 'engine'; on?: boolean }
  | { type: 'timeScale'; value: number }
  /** Manœuvre automatique pour sortir du face au vent : la lancer, ou reprendre la main avant la fin. Effet immédiat. */
  | { type: 'rescue'; action: 'start' | 'stop' }
  | { type: 'reset' }
  | { type: 'wind'; patch: Partial<WindSettings> }
  | { type: 'randomizeWind' }
  /**
   * Régate du lac : `start` verrouille le vent (REGATTA_WIND, ou le vent de la
   * semaine du challenge s'il est donné) et le déplacement (`speed` : ×2 par défaut, ou ×1), puis suit le
   * parcours (`course` : type de régate, classique par défaut) ; `stop` (abandon ou fermeture du résultat) rend le vent et le déplacement d'avant.
   * `stormAt` : début de la tempête, pour un essai (course « tempete »). Effet immédiat, même en pause.
   */
  | { type: 'regatta'; action: 'start' | 'stop'; wind?: RegattaWind; course?: CourseId; speed?: RaceSpeed; stormAt?: Seconds }
  | { type: 'options'; patch: Partial<SimOptions> }
  /** Bascule une option booléenne ; pour `speedFactor`, alterne entre 1 et FAST_SPEED_FACTOR. */
  | { type: 'toggleOption'; option: keyof SimOptions };

export interface CommandSink {
  dispatch(cmd: SimCommand): void;
}

/** Source d'entrée (clavier, souris, curseurs à l'écran…). */
export interface ControlInput {
  attach(target: HTMLElement, commands: CommandSink): void;
  /** Ajuste les commandes en fonction des touches maintenues, etc. */
  update(frameDt: Seconds, controls: BoatControls): void;
  dispose(): void;
}

/** Interface utilisateur (HUD, panneaux, conseils). */
export interface UiLayer {
  attach(root: HTMLElement, commands: CommandSink): void;
  /** Appelé à chaque image avec l'état courant, en lecture seule. */
  update(state: Readonly<import('@/sim/state').SimState>): void;
  dispose?(): void;
}

/** Vent d'une régate : direction d'où il vient (°, 0 = Nord, sens horaire) et force moyenne (km/h). */
export interface RegattaWind {
  fromDeg: number;
  speedKmh: number;
}
