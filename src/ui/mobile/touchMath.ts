/**
 * Calculs purs de l'interface TÉLÉPHONE (sans DOM, testés sous Node) :
 * course des curseurs d'écoute, barre au doigt, consigne de réglage affichée.
 */
import type { BoatSpecs, SailId } from '@/contracts';
import { FIRST_265, MAIN_LOWERED } from '@/contracts';
import { clamp, degToRad } from '@/core/units';
import { idealSailAngles, NO_GO_HALF_ANGLE_TRUE } from '@/physics/trimGuide';
import { allSailsDown } from '@/sim/sailStowing';
import type { SimState } from '@/sim/state';

/** Écart (rad) entre voile réelle et idéale en dessous duquel on la dit bien réglée (comme le panneau vent). */
export const TRIM_TOLERANCE = degToRad(5);
/** Génois considéré comme enroulé au-delà. */
const FURLED = 0.95;

/**
 * Écoute (0 = bordée, 1 = choquée) → position du curseur (0 = bas, 1 = haut).
 * Racine carrée : la course est plus fine près du bordé, là où 2 ou 3 degrés
 * comptent (au près), et plus rapide au portant.
 */
export const sheetToPos = (sheet: number): number => Math.sqrt(clamp(sheet, 0, 1));
export const posToSheet = (pos: number): number => clamp(pos, 0, 1) ** 2;

/** Zone morte au centre de la barre (fraction de la demi-course). */
const DEAD_ZONE = 0.08;
const NEUTRAL_ZONE = 0.15;
/** Doigt sur la barre (-1 = à gauche, +1 = à droite) → commande de barre, plus douce près du centre. */
export function rudderFromTouch(x: number): number {
  const a = Math.min(1, Math.abs(x));
  if (a <= DEAD_ZONE) return 0;
  return Math.sign(x) * ((a - DEAD_ZONE) / (1 - DEAD_ZONE)) ** 1.5;
}

/** Doigt sur la manette du moteur (-1 = arrière à fond, +1 = avant à fond) : cran large au point mort. */
export function throttleFromTouch(x: number): number {
  const a = Math.min(1, Math.abs(x));
  return a <= NEUTRAL_ZONE ? 0 : Math.sign(x) * ((a - NEUTRAL_ZONE) / (1 - NEUTRAL_ZONE));
}
/** Position du curseur pour une manette donnée (inverse de `throttleFromTouch`). */
export const throttleToPos = (v: number): number => (v === 0 ? 0 : Math.sign(v) * (NEUTRAL_ZONE + Math.abs(v) * (1 - NEUTRAL_ZONE)));

/** Écoute qui donnerait l'angle de voile voulu (inverse de la course d'écoute du bateau). */
export function sheetForAngle(id: SailId, angle: number, specs: BoatSpecs = FIRST_265): number {
  const s = specs.sails[id];
  return clamp((Math.abs(angle) - s.minSheetAngle) / (s.maxSheetAngle - s.minSheetAngle), 0, 1);
}

export type TrimAction = 'border' | 'choquer' | 'ok' | 'aucune';

export interface TrimReading {
  noGo: boolean;
  ideal: Record<SailId, number>;
  action: Record<SailId, TrimAction>;
}

/** Réglage idéal et action à faire pour chaque voile (mêmes règles que le panneau vent de l'ordinateur). */
export function readTrim(s: Readonly<SimState>): TrimReading {
  const guide = idealSailAngles(s.specs, s.boat, s.telemetry);
  const noGo = Math.abs(s.telemetry.trueWindAngle) < NO_GO_HALF_ANGLE_TRUE;
  const down: Record<SailId, boolean> = {
    main: (s.controls.sails.mainReef ?? 0) >= MAIN_LOWERED,
    jib: s.controls.sails.jibFurl > FURLED,
  };
  const action = {} as Record<SailId, TrimAction>;
  for (const id of ['main', 'jib'] as const) {
    const d = Math.abs(guide[id].ideal) - Math.abs(s.boat.sailAngles[id]);
    action[id] = down[id] || noGo ? 'aucune' : Math.abs(d) < TRIM_TOLERANCE ? 'ok' : d < 0 ? 'border' : 'choquer';
  }
  return { noGo, ideal: { main: guide.main.ideal, jib: guide.jib.ideal }, action };
}

export interface Hint {
  text: string;
  /** Fin de phrase en bleu, comme le repère à viser. */
  mark?: string;
  tone: 'normal' | 'ok' | 'alerte';
}

/** Conseils de ris, sans parler des touches du clavier (identifiants de pedagogy/reefAdvice.ts). */
const REEF_HINTS: Record<string, Hint> = {
  'ris-prendre': { text: 'Trop de gîte : prends un ris', tone: 'alerte' },
  'ris-max': { text: 'Encore trop de gîte : choque ou enroule', tone: 'alerte' },
  'gv-rehisser': { text: 'GV affalée : tu peux la rehisser', tone: 'normal' },
  'ris-larguer': { text: 'Vent plus faible : largue un ris', tone: 'normal' },
};

/** Conseils de spi, sans parler des touches du clavier (identifiants de pedagogy/spinnakerAdvice.ts). */
const SPI_HINTS: Record<string, Hint> = {
  'spi-envoyer': { text: 'Bon vent de portant : envoie le spi', tone: 'normal' },
  'spi-vent-fort': { text: 'Trop de vent pour le spi : affale-le', tone: 'alerte' },
  'spi-monte': { text: 'L’équipage envoie le spi', tone: 'normal' },
  'spi-trop-pres': { text: 'Trop près du vent : abats ou affale le spi', tone: 'alerte' },
  'spi-gite': { text: 'Le spi couche le bateau : abats', tone: 'alerte' },
  'spi-degonfle': { text: 'Spi dégonflé : tire son écoute vers le bas', tone: 'alerte' },
  'spi-border': { text: 'Spi trop choqué : tire vers le', mark: 'trait bleu', tone: 'normal' },
  'spi-choquer': { text: 'Spi trop bordé : pousse vers le', mark: 'trait bleu', tone: 'normal' },
  'spi-tangon-reculer': { text: 'Recule le tangon vers le', mark: 'trait bleu', tone: 'normal' },
  'spi-tangon-avancer': { text: 'Avance le tangon vers le', mark: 'trait bleu', tone: 'normal' },
};

/** Conseils de moteur (identifiants de pedagogy/engineAdvice.ts). */
const ENGINE_HINTS: Record<string, Hint> = {
  'moteur-demarrer': { text: 'Voiles affalées : démarre le moteur', tone: 'normal' },
  'moteur-point-mort': { text: 'Point mort : glisse la manette', tone: 'normal' },
};

/** La ligne de conseil du pupitre. Rien en régate (demande de fab : pas de conseil de réglage). */
export function pickHint(s: Readonly<SimState>, trim: TrimReading): Hint | null {
  if (s.regatta) return null;
  const engine = s.advice.find((a) => a.id in ENGINE_HINTS);
  if (engine) return ENGINE_HINTS[engine.id]!;
  // Voiles affalées, ou moteur en marche : les consignes de voile n'aident plus.
  if (s.controls.engine?.on || allSailsDown(s.controls.sails)) return null;
  if (trim.noGo) return { text: 'Face au vent : tourne pour t’en écarter', tone: 'alerte' };
  const spi = s.advice.find((a) => a.id in SPI_HINTS);
  if (spi && spi.id !== 'spi-envoyer') return SPI_HINTS[spi.id]!;
  const reef = s.advice.find((a) => a.id in REEF_HINTS);
  if (reef?.severity === 'alerte') return REEF_HINTS[reef.id]!;
  for (const id of ['main', 'jib'] as const) {
    const a = trim.action[id];
    if (a !== 'border' && a !== 'choquer') continue;
    const e = id === 'main' ? 'e' : '';
    const name = id === 'main' ? 'GV' : 'Génois';
    return a === 'border'
      ? { text: `${name} trop choqué${e} : tire vers le`, mark: 'trait bleu', tone: 'normal' }
      : { text: `${name} trop bordé${e} : pousse vers le`, mark: 'trait bleu', tone: 'normal' };
  }
  if (reef) return REEF_HINTS[reef.id]!;
  if (spi) return SPI_HINTS[spi.id]!;
  if (trim.action.main === 'aucune' && trim.action.jib === 'aucune') return null;
  return { text: 'Voiles bien réglées', tone: 'ok' };
}
