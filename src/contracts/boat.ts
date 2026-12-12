/**
 * Contrat du VOILIER : caractéristiques, commandes, état, télémétrie.
 * Unités SI et radians. Conventions d'angles : voir core/frame.ts.
 */
import type { Vec2 } from '@/core/frame';
import type {
  Kilograms,
  Meters,
  MetersPerSecond,
  Newtons,
  Radians,
  RadiansPerSecond,
  Ratio,
  SquareMeters,
} from '@/core/units';
import { degToRad } from '@/core/units';

export type SailId = 'main' | 'jib';

/** Caractéristiques fixes du bateau. */
export interface BoatSpecs {
  name: string;
  lengthOverall: Meters;
  waterlineLength: Meters;
  beam: Meters;
  draft: Meters;
  /** Déplacement en charge (kg). */
  displacement: Kilograms;
  /** Hauteur du mât au-dessus de la flottaison. */
  mastHeightAboveWater: Meters;
  sails: Record<SailId, SailSpecs>;
  /** Angle de barre max (rad, de chaque côté). */
  maxRudderAngle: Radians;
}

export interface SailSpecs {
  /** Surface à plein (génois entièrement déroulé). */
  area: SquareMeters;
  /** Angle max de la voile par rapport à l'axe quand l'écoute est entièrement choquée. */
  maxSheetAngle: Radians;
  /** Angle min (écoute bordée à bloc). */
  minSheetAngle: Radians;
}

/**
 * Bénéteau First 265 (dériveur lesté/quillard de ~8 m).
 * VALEURS APPROXIMATIVES posées par le socle : le lot « Voilier » les vérifie et les corrige.
 */
export const FIRST_265: BoatSpecs = {
  name: 'Bénéteau First 265',
  lengthOverall: 7.95,
  waterlineLength: 6.6,
  beam: 2.95,
  draft: 1.6,
  displacement: 2200,
  mastHeightAboveWater: 11,
  sails: {
    main: { area: 17, maxSheetAngle: degToRad(80), minSheetAngle: degToRad(0) },
    jib: { area: 20, maxSheetAngle: degToRad(80), minSheetAngle: degToRad(10) },
  },
  maxRudderAngle: degToRad(35),
};

/**
 * Commandes de l'utilisateur. Valeurs normalisées : c'est la physique qui les
 * traduit en angles grâce à BoatSpecs.
 */
export interface SailControls {
  /** Écoute de GV : 0 = bordée à bloc, 1 = choquée à fond. */
  mainSheet: Ratio;
  /** Écoute de génois : 0 = bordée à bloc, 1 = choquée à fond. */
  jibSheet: Ratio;
  /** Enrouleur de génois : 0 = entièrement déroulé, 1 = entièrement enroulé. */
  jibFurl: Ratio;
  /**
   * Réglages avancés, absents tant que l'option n'est pas activée
   * (SimOptions.advancedControls). Les modules doivent fonctionner sans.
   */
  advanced?: AdvancedSailControls;
}

export interface AdvancedSailControls {
  /** Chariot de GV : -1 = tout à bâbord, 0 = centré, +1 = tout à tribord. */
  traveller: number;
  /** Hale-bas : 0 = choqué, 1 = étarqué. */
  vang: Ratio;
  /** Cunningham : 0 = choqué, 1 = étarqué. */
  cunningham: Ratio;
}

export const DEFAULT_ADVANCED_CONTROLS: AdvancedSailControls = { traveller: 0, vang: 0.3, cunningham: 0 };

export interface BoatControls {
  /** Barre : -1..+1, +1 = le bateau tourne vers tribord (cap qui augmente). */
  rudder: number;
  sails: SailControls;
}

export function defaultControls(): BoatControls {
  return { rudder: 0, sails: { mainSheet: 0.5, jibSheet: 0.5, jibFurl: 0 } };
}

/** État dynamique, intégré par la physique à chaque pas fixe. */
export interface BoatState {
  /** Position du centre de dérive dans le repère monde (m). */
  position: Vec2;
  /** Vitesse fond dans le repère monde (m/s). Pas de courant sur le lac : vitesse fond = vitesse surface. */
  velocity: Vec2;
  /** Cap (rad, relèvement de l'axe avant). */
  heading: Radians;
  yawRate: RadiansPerSecond;
  /** Gîte (rad, + = sur tribord). */
  heel: Radians;
  heelRate: RadiansPerSecond;
  /** Angle réel de chaque voile par rapport à l'axe (rad, + = voile à tribord). */
  sailAngles: Record<SailId, Radians>;
  /** Angle de barre effectif (rad), après inertie de la barre éventuelle. */
  rudderAngle: Radians;
}

export function cloneBoatState(s: BoatState): BoatState {
  return {
    position: { ...s.position },
    velocity: { ...s.velocity },
    heading: s.heading,
    yawRate: s.yawRate,
    heel: s.heel,
    heelRate: s.heelRate,
    sailAngles: { ...s.sailAngles },
    rudderAngle: s.rudderAngle,
  };
}

/**
 * Lecture des penons d'une voile : 0 = le penon file bien à l'horizontale,
 * 1 = complètement perturbé.
 * - windward (au vent) se lève quand la voile est trop choquée / le bateau trop lofé ;
 * - leeward (sous le vent) décroche quand la voile est trop bordée / le bateau trop abattu.
 */
export interface TelltaleReading {
  windward: Ratio;
  leeward: Ratio;
}

export interface SailTelemetry {
  /** Incidence du vent apparent sur la voile (rad). */
  angleOfAttack: Radians;
  /** Faseyement : 0 = voile pleine, 1 = faseye complètement. */
  luffing: Ratio;
  telltales: TelltaleReading;
  lift: Newtons;
  drag: Newtons;
  /** Surface effectivement établie (génois partiellement enroulé…). */
  effectiveArea: number;
}

/** Allures, du vent debout au vent arrière. */
export type PointOfSail =
  | 'vent-debout'
  | 'pres'
  | 'bon-plein'
  | 'travers'
  | 'largue'
  | 'grand-largue'
  | 'vent-arriere';

/** Grandeurs dérivées publiées par la physique à chaque pas (lecture seule pour les autres). */
export interface BoatTelemetry {
  trueWindSpeed: MetersPerSecond;
  /** Angle du vent réel par rapport à l'axe (rad, ]-π, π], + = vient de tribord). */
  trueWindAngle: Radians;
  apparentWindSpeed: MetersPerSecond;
  /** Angle du vent apparent par rapport à l'axe (rad, ]-π, π], + = vient de tribord). */
  apparentWindAngle: Radians;
  /** Vitesse surface projetée sur l'axe du bateau (m/s). */
  speedThroughWater: MetersPerSecond;
  /** Dérive : angle entre l'axe et la route surface (rad, + = route à tribord de l'axe). */
  leeway: Radians;
  /** Vitesse de rapprochement du vent (m/s, < 0 si on s'en éloigne). */
  vmg: MetersPerSecond;
  pointOfSail: PointOfSail;
  /** Amure : 'tribord' si le vent vient de tribord. */
  tack: 'babord' | 'tribord';
  sails: Record<SailId, SailTelemetry>;
}

export function emptySailTelemetry(): SailTelemetry {
  return { angleOfAttack: 0, luffing: 0, telltales: { windward: 0, leeward: 0 }, lift: 0, drag: 0, effectiveArea: 0 };
}

export function emptyTelemetry(): BoatTelemetry {
  return {
    trueWindSpeed: 0,
    trueWindAngle: 0,
    apparentWindSpeed: 0,
    apparentWindAngle: 0,
    speedThroughWater: 0,
    leeway: 0,
    vmg: 0,
    pointOfSail: 'vent-debout',
    tack: 'tribord',
    sails: { main: emptySailTelemetry(), jib: emptySailTelemetry() },
  };
}

/**
 * Allure à partir de l'angle du vent réel (valeur absolue).
 * Seuils usuels en école de voile ; partagés par la physique, l'UI et la pédagogie.
 */
export function pointOfSailFromTwa(trueWindAngle: Radians): PointOfSail {
  const a = Math.abs(trueWindAngle);
  if (a < degToRad(35)) return 'vent-debout';
  if (a < degToRad(55)) return 'pres';
  if (a < degToRad(75)) return 'bon-plein';
  if (a < degToRad(105)) return 'travers';
  if (a < degToRad(135)) return 'largue';
  if (a < degToRad(165)) return 'grand-largue';
  return 'vent-arriere';
}

export const POINT_OF_SAIL_LABEL: Record<PointOfSail, string> = {
  'vent-debout': 'Vent debout',
  pres: 'Près',
  'bon-plein': 'Bon plein',
  travers: 'Travers',
  largue: 'Largue',
  'grand-largue': 'Grand largue',
  'vent-arriere': 'Vent arrière',
};
