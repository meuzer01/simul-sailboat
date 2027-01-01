/**
 * CONSEIL DE RÉGLAGE de l'application téléphone « pilote » (page /pilote).
 * À partir de l'angle entre l'étrave et le vent réel, donne l'allure, l'angle de
 * chaque voile et la position attendue des penons. Fonctions pures, sans écran.
 *
 * Mêmes incidences idéales que le jeu (physics/trimGuide.ts), mais avec les
 * polaires du VRAI First 265 : l'application sert à bord, pas dans le simulateur.
 */
import { FIRST_265, pointOfSailFromTwa, type PointOfSail, type SailId } from '@/contracts';
import { clamp, degToRad, radToDeg, wrapAnglePi, type Radians } from '@/core/units';
import { foilCoefficients } from '@/physics/foil';
import { FIRST_265_PHYSICS as P } from '@/physics/params';
import { FIRST_265_POLAR, polarSpeedKnots } from '@/physics/polars';
import { idealAngleOfAttack } from '@/physics/trimGuide';

export type WindForce = 'faible' | 'moyen' | 'fort';
/** Force du vent réel retenue pour chaque choix (nœuds) : environ 2, 4 et 5 Beaufort. */
export const WIND_KNOTS: Record<WindForce, number> = { faible: 6, moyen: 12, fort: 18 };

export type TelltaleState =
  /** Les penons filent : voile bien réglée. */
  | 'filent'
  /** Voile ouverte à fond mais vent trop de l'arrière : le penon sous le vent retombe, c'est normal. */
  | 'sous-le-vent-tombe'
  /** Voile dans le lit du vent : tout bat. */
  | 'battent'
  /** Voile trop choquée (mode école) : le penon au vent s'agite. */
  | 'au-vent-agite'
  /** Voile trop bordée (mode école) : le penon sous le vent s'agite. */
  | 'sous-le-vent-agite'
  /** Génois en ciseaux : les penons ne se lisent plus. */
  | 'illisibles';

export interface SailAdvice {
  /** Angle par rapport à l'axe (rad, + = voile à tribord). */
  angle: Radians;
  telltales: TelltaleState;
  /** Décollement de l'air derrière la voile : 0 = l'air glisse, 1 = tourbillons. */
  stall: number;
}

export interface Advice {
  /** Angle du vent réel par rapport à l'étrave (rad, + = vient de tribord). */
  twa: Radians;
  /** Angle du vent ressenti à bord. */
  awa: Radians;
  pointOfSail: PointOfSail;
  tack: 'babord' | 'tribord';
  /** Génois de l'autre côté de la GV, au vent arrière. */
  wingOnWing: boolean;
  sails: Record<SailId, SailAdvice>;
}

/** Ouverture du génois en ciseaux. */
const WING_ANGLE = degToRad(75);
/** Marges anti-clignotement : le cap tremble de quelques degrés sur l'eau. */
const POS_MARGIN = degToRad(2.5);
const TACK_MARGIN = degToRad(8);

/** Vitesse du vrai bateau (nœuds). Sous 52°, hors du tableau : 85 % à 42°, nulle à 30°. */
export function realBoatSpeed(twsKnots: number, twa: Radians): number {
  const a = Math.abs(radToDeg(twa));
  if (a >= 52) return polarSpeedKnots(twsKnots, a, FIRST_265_POLAR);
  const at52 = polarSpeedKnots(twsKnots, 52, FIRST_265_POLAR);
  return at52 * (a >= 42 ? 0.85 + (0.15 * (a - 42)) / 10 : (0.85 * Math.max(0, a - 30)) / 12);
}

/** Angle du vent ressenti (apparent) à bord d'un bateau qui avance normalement. */
export function apparentWindAngle(twsKnots: number, twa: Radians): Radians {
  return Math.atan2(twsKnots * Math.sin(twa), twsKnots * Math.cos(twa) + realBoatSpeed(twsKnots, twa));
}

/** Ouverture idéale (≥ 0) et incidence obtenue pour chaque voile, selon le vent ressenti. */
export function trimForApparentWind(awa: Radians): Record<SailId, { open: Radians; alpha: Radians }> {
  const a = Math.abs(awa);
  const trim = (id: SailId, shift: Radians) => {
    const { minSheetAngle, maxSheetAngle } = FIRST_265.sails[id];
    const open = Math.min(a, clamp(a - shift - idealAngleOfAttack(id), minSheetAngle, maxSheetAngle));
    return { open, alpha: Math.max(0, a - shift - open) };
  };
  const jib = trim('jib', 0);
  // Le génois dévie l'air qui arrive sur la GV : elle se borde un peu plus.
  const jibFoil = P.sails.jib.foil;
  const load = clamp(foilCoefficients(jib.alpha, jibFoil).cl / jibFoil.clMax, 0, 1);
  return { jib, main: trim('main', P.jibDownwash * load) };
}

/** Allure, en gardant la précédente tant que l'on n'a pas franchement passé la limite. */
function steadyPointOfSail(twa: Radians, previous?: PointOfSail): PointOfSail {
  const a = Math.abs(twa);
  const near = [pointOfSailFromTwa(Math.max(0, a - POS_MARGIN)), pointOfSailFromTwa(Math.min(Math.PI, a + POS_MARGIN))];
  return previous && near.includes(previous) ? previous : pointOfSailFromTwa(a);
}

/** Amure, sans changer de côté pour quelques degrés autour du vent debout ou arrière. */
function steadySide(twa: Radians, previous?: Advice): 1 | -1 {
  const side = twa >= 0 ? 1 : -1;
  const margin = Math.min(Math.abs(twa), Math.PI - Math.abs(twa));
  if (previous && margin < TACK_MARGIN) return previous.tack === 'tribord' ? 1 : -1;
  return side;
}

/**
 * @param boatToWind direction du vent moins cap du bateau (rad)
 * @param previous conseil précédent, pour éviter les hésitations d'affichage
 */
export function adviseTrim(boatToWind: Radians, force: WindForce, previous?: Advice): Advice {
  const twa = wrapAnglePi(boatToWind);
  const awa = apparentWindAngle(WIND_KNOTS[force], twa);
  const side = steadySide(twa, previous);
  const pointOfSail = steadyPointOfSail(twa, previous?.pointOfSail);
  const common = { twa, awa, pointOfSail, tack: side > 0 ? ('tribord' as const) : ('babord' as const) };

  if (pointOfSail === 'vent-debout') {
    // Voiles dans le lit du vent : elles battent.
    const flap: SailAdvice = { angle: -awa, telltales: 'battent', stall: 0 };
    return { ...common, wingOnWing: false, sails: { main: flap, jib: { ...flap } } };
  }

  const trim = trimForApparentWind(awa);
  const sails = {} as Record<SailId, SailAdvice>;
  for (const id of ['main', 'jib'] as const) {
    const { open, alpha } = trim[id];
    const sp = P.sails[id];
    sails[id] = {
      angle: -side * open,
      telltales: alpha > sp.telltaleHigh + sp.telltaleRange / 2 ? 'sous-le-vent-tombe' : 'filent',
      stall: foilCoefficients(alpha, sp.foil).stall,
    };
  }
  const wingOnWing = pointOfSail === 'vent-arriere';
  if (wingOnWing) sails.jib = { angle: side * WING_ANGLE, telltales: 'illisibles', stall: 1 };
  return { ...common, wingOnWing, sails };
}

/** Réglage d'écoute en mots de bord. */
export function sheetLabel(angle: Radians): string {
  const a = Math.abs(radToDeg(angle));
  if (a < 14) return 'Bordée à bloc';
  if (a < 27) return 'Presque bordée';
  if (a < 48) return 'Mi-choquée';
  if (a < 70) return 'Bien choquée';
  return 'Choquée à fond';
}
