/**
 * Contrat du TRAFIC : les autres voiliers qui naviguent sur le lac (issue #6).
 * Côté simulation, sans Three.js : le modèle avance à pas fixe avec le reste,
 * la vue (src/traffic/view/) ne fait que lire.
 */
import type { Vec2 } from '@/core/frame';
import type { Radians, Seconds } from '@/core/units';
import type { CourseId } from '@/regatta/gates';
import type { BoatControls, BoatState, BoatTelemetry } from './boat';
import type { WindSample } from './wind';

/** Circuit suivi par un voilier du trafic. */
export type TrafficPattern =
  /** Allers-retours au vent de travers, en virant de bord ou en empannant au bout de chaque bord. */
  | 'travers'
  /** Remonte un peu au vent (au près, un virement), puis redescend au vent arrière et empanne. */
  | 'remontee'
  /** Voilier fantôme : louvoie autour de la route du joueur et la coupe de temps en temps. */
  | 'fantome'
  /** Voilier gêneur : va et vient devant une porte de la régate « portes », sans éviter le joueur. */
  | 'porte';

/** Manœuvre en cours, lisible par l'UI et la pédagogie. */
export type TrafficManeuver = 'route' | 'virement' | 'empannage' | 'abattee' | 'aulofee' | 'evitement';

export interface TrafficBoat {
  readonly id: number;
  readonly pattern: TrafficPattern;
  /** Variante de couleur de coque. */
  readonly variant: number;
  /**
   * État au format du voilier du joueur (position, cap, gîte, angles de voile,
   * barre) : la vue réutilise le modèle 3D du First 265.
   */
  readonly state: BoatState;
  /** État au pas précédent, pour interpoler le rendu. */
  readonly prevState: BoatState;
  /** Vent apparent, faseyement… (seuls les champs utiles à l'affichage sont tenus à jour). */
  readonly telemetry: BoatTelemetry;
  /** Écoutes équivalentes, pour la forme des voiles à l'écran. */
  readonly controls: BoatControls;
  readonly maneuver: TrafficManeuver;
}

export interface TrafficStepInput {
  dt: Seconds;
  simTime: Seconds;
  /** Vent réel au point p (abri des rives compris). */
  windAt(p: Vec2): WindSample;
  /** Voilier du joueur, à éviter. */
  player: Readonly<BoatState>;
  /** Facteur de déplacement (SimOptions.speedFactor), le même que pour le joueur. */
  advanceFactor: number;
  /** Vrai pendant une régate (le voilier fantôme s'active séparément dans chaque mode). */
  regatta?: boolean;
  /** Type de la régate en cours (les voiliers gêneurs ne sortent qu'en « portes »). */
  course?: CourseId;
  /** Direction moyenne du vent réglé, sans les bascules. */
  meanWindFrom?: Radians;
}

export interface TrafficModel {
  readonly boats: readonly TrafficBoat[];
  step(input: TrafficStepInput): void;
  /** Naufrage (collision) : le bateau s'arrête net et ne bouge plus. */
  sink?(id: number): void;
  /** Nouvelle partie : les bateaux coulés repartent. */
  refloat?(): void;
}
