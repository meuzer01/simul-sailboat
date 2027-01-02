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
import { FIRST_265_GEOMETRY, type BoatGeometry } from './boatGeometry';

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
  /** Géométrie détaillée (coque, gréement, voiles, appendices) : voir boatGeometry.ts. */
  geometry: BoatGeometry;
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
 * Bénéteau First 265 (1989-1995), croiseur côtier de 7,93 m, quille fonte, barre franche.
 * Sources : fiche constructeur (boat-specs.com) et Wikipédia. Détail : boatGeometry.ts.
 * Les surfaces sont celles du constructeur : GV lattée 17,5 m², génois ~140 % 21 m².
 */
export const FIRST_265: BoatSpecs = {
  name: 'Bénéteau First 265',
  lengthOverall: 7.93,
  waterlineLength: 7.4,
  beam: 2.87,
  draft: 1.5,
  // 2 000 kg lège (constructeur) + équipage de 3 et armement.
  displacement: 2400,
  mastHeightAboveWater: FIRST_265_GEOMETRY.mast.top.z,
  sails: {
    main: { area: 17.5, maxSheetAngle: degToRad(80), minSheetAngle: degToRad(0) },
    jib: { area: 21, maxSheetAngle: degToRad(80), minSheetAngle: degToRad(10) },
  },
  maxRudderAngle: degToRad(35),
  geometry: FIRST_265_GEOMETRY,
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
   * Prise de ris de la GV : 0 = GV haute (pleine), 1, 2 ou 3 = nombre de ris pris,
   * MAIN_LOWERED (4) = GV affalée (entièrement descendue sur la bôme).
   * Entier entre 0 et MAIN_LOWERED ; la géométrie des bandes est dans
   * BoatGeometry.mainReefs.
   */
  mainReef: number;
  /**
   * Réglages avancés, absents tant que l'option n'est pas activée
   * (SimOptions.advancedControls). Les modules doivent fonctionner sans.
   */
  advanced?: AdvancedSailControls;
  /** Spi (absent tant qu'on ne l'a jamais envoyé) : voir SimCommand « spinnaker ». */
  spinnaker?: SpinnakerControls;
}

/** Commandes du spi : deux réglages, plus envoyer / affaler. */
export interface SpinnakerControls {
  /** Vrai = envoyé (ou en train de monter), faux = affalé (ou en train de descendre). */
  up: boolean;
  /** Écoute de spi : 0 = bordée à bloc, 1 = choquée à fond. */
  sheet: Ratio;
  /** Bras : 0 = tangon près de l'étai, 1 = tangon repris vers l'arrière. */
  guy: Ratio;
}

/** Nombre de ris de la GV du First 265 (demande de fab : 3 ris). */
export const MAIN_REEF_COUNT = 3;

/**
 * Cran au-delà du dernier ris : GV affalée (demande de fab : P continue après le
 * 3e ris jusqu'à affaler la voile, M la rehisse cran par cran).
 */
export const MAIN_LOWERED = MAIN_REEF_COUNT + 1;

export type SailName = SailId | 'spinnaker';

/** Voiles encore sorties, même un peu (`hoist` : spi qui n'a pas fini de descendre). */
export function sailsOut(s: Readonly<SailControls>, hoist: Ratio = 0): SailName[] {
  const out: SailName[] = [];
  if (s.mainReef < MAIN_LOWERED) out.push('main');
  if (s.jibFurl < 0.995) out.push('jib');
  if (s.spinnaker?.up || hoist > 0) out.push('spinnaker');
  return out;
}

/** Plus aucune toile : GV affalée, génois enroulé, spi dans son sac. */
export const allSailsDown = (s: Readonly<SailControls>): boolean => sailsOut(s).length === 0;

/** Libellé d'un niveau de ris, pour l'affichage. */
export function reefLabel(reef: number): string {
  if (reef <= 0) return 'GV haute (pleine)';
  if (reef >= MAIN_LOWERED) return 'GV affalée';
  return reef === 1 ? '1er ris' : `${reef}e ris`;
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

/** Moteur : absent tant qu'on ne l'a jamais démarré (voir SimCommand « engine »). */
export interface EngineControls {
  on: boolean;
  /** Manette : -1 = arrière à fond, 0 = point mort, +1 = avant à fond. */
  throttle: number;
}

export interface BoatControls {
  /** Barre : -1..+1, +1 = le bateau tourne vers tribord (cap qui augmente). */
  rudder: number;
  sails: SailControls;
  engine?: EngineControls;
}

export function defaultControls(): BoatControls {
  return { rudder: 0, sails: { mainSheet: 0.5, jibSheet: 0.5, jibFurl: 0, mainReef: 0 } };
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
  /** Spi : absent tant qu'il n'a pas été envoyé. */
  spinnaker?: SpinnakerState;
  /** Voiles déchirées par la tempête : elles ne tirent presque plus, jusqu'à la fin de la course. */
  tornSails?: Partial<Record<SailId, boolean>>;
  /** Moteur : absent tant qu'il est arrêté. */
  engine?: EngineState;
}

export interface EngineState {
  /** Démarreur : 0 → 1, le moteur prend à 1. */
  crank: Ratio;
  running: boolean;
  /** Régime réel, signé comme la manette (-1..+1) : il la suit avec retard. */
  power: number;
}

/** Spi symétrique sur tangon : position et état de la toile. */
export interface SpinnakerState {
  /** 0 = dans son sac, 1 = envoyé à bloc. */
  hoist: Ratio;
  /** Bord du tangon : +1 = à tribord, -1 = à bâbord ; entre les deux, l'équipage le passe (empannage). */
  side: number;
  /** Angle du tangon par rapport à l'étrave, vers son bord (rad, ≥ 0). */
  poleAngle: Radians;
  /** Angle de la bordure par rapport à l'arrière du bateau, vers le côté sous le vent (rad, ≥ 0). */
  clewAngle: Radians;
  /** Bord au vent qui se replie : 0 = net, 1 = replié (écoute trop choquée). */
  curl: Ratio;
  /** 0 = gonflé, 1 = dégonflé. */
  collapse: Ratio;
  /** Déchiré par la tempête : il ne pousse plus, jusqu'à la fin de la course. */
  torn?: boolean;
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
    ...(s.spinnaker ? { spinnaker: { ...s.spinnaker } } : {}),
    ...(s.tornSails ? { tornSails: { ...s.tornSails } } : {}),
    ...(s.engine ? { engine: { ...s.engine } } : {}),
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
  /** Présent quand le spi est en l'air. */
  spinnaker?: SpinnakerTelemetry;
}

export interface SpinnakerTelemetry {
  /** Réglages idéaux pour le vent apparent du moment, en positions de commande. */
  idealSheet: Ratio;
  idealGuy: Ratio;
  /** Écart d'écoute (rad) : > 0 = trop choquée, < 0 = trop bordée. */
  sheetError: Radians;
  /** Écart de tangon (rad) : > 0 = trop en arrière, < 0 = trop en avant. */
  poleError: Radians;
  /** Vent apparent trop de l'avant pour porter le spi. */
  tooClose: boolean;
  /** Spi en tête mais dégonflé. */
  collapsed: boolean;
  /** Effort total (N). */
  force: Newtons;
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
