/**
 * MODE ÉCOLE de l'application « pilote » : l'élève tient les trois écoutes, les voiles
 * et les penons réagissent. Fonctions pures, mêmes incidences que le conseil automatique.
 *
 * Écoutes : 0 = bordée à bloc, 1 = choquée à fond.
 * Le génois a deux écoutes : celle sous le vent le règle ; celle au vent doit être
 * choquée, sinon elle retient la voile et la met à contre (c'est tout l'exercice du virement).
 */
import { FIRST_265 } from '@/contracts';
import { clamp, degToRad, lerp, type Radians, type Ratio } from '@/core/units';
import { foilCoefficients } from '@/physics/foil';
import { FIRST_265_PHYSICS as P } from '@/physics/params';
import type { Advice, SailAdvice } from './advice';

export type SheetId = 'jibPort' | 'main' | 'jibStarboard';
export type Sheets = Record<SheetId, Ratio>;
export type Verdict = 'bon' | 'bordez' | 'choquez' | 'contre' | 'ciseaux' | 'devente';

export interface SchoolSail extends SailAdvice {
  verdict: Verdict;
  /** Côté du creux : +1 = tribord, -1 = bâbord. */
  belly: 1 | -1;
}
export interface SchoolTrim {
  main: SchoolSail;
  jib: SchoolSail;
  /** Écoute de génois au vent qui retient la voile, s'il y en a une. */
  holding: SheetId | null;
}

const JIB_MIN = FIRST_265.sails.jib.minSheetAngle;
const JIB_MAX = FIRST_265.sails.jib.maxSheetAngle;
const MAIN_MAX = FIRST_265.sails.main.maxSheetAngle;
/** Vent ressenti assez arrière pour tenir le génois en ciseaux avec l'écoute au vent. */
const WING_FROM = degToRad(135);
const WING_GOOD = degToRad(60);

/** Ouverture permise par l'écoute sous le vent. */
const openOf = (sheet: Ratio): Radians => lerp(JIB_MIN, JIB_MAX, sheet);

/** Écoutes qui reproduisent le réglage automatique du moment (écoute au vent libre). */
export function sheetsFromAdvice(a: Advice): Sheets {
  const main = clamp(Math.abs(a.sails.main.angle) / MAIN_MAX, 0, 1);
  const jib = clamp((Math.abs(a.sails.jib.angle) - JIB_MIN) / (JIB_MAX - JIB_MIN), 0, 1);
  // La voile est du côté de son écoute qui travaille, ciseaux compris.
  const port = a.sails.jib.angle < 0;
  return { main, jibPort: port ? jib : 1, jibStarboard: port ? 1 : jib };
}

/** Penons et jugement d'une voile selon l'incidence de l'air. */
function read(id: 'main' | 'jib', angle: Radians, alpha: Radians, wideOpen: boolean): SailAdvice & { verdict: Verdict } {
  const sp = P.sails[id];
  const stall = foilCoefficients(alpha, sp.foil).stall;
  if (alpha < sp.luffAlpha) return { angle, telltales: 'battent', stall: 0, verdict: 'bordez' };
  if (alpha < sp.telltaleLow) return { angle, telltales: id === 'jib' ? 'au-vent-agite' : 'filent', stall, verdict: 'bordez' };
  if (alpha <= sp.telltaleHigh + degToRad(1)) return { angle, telltales: 'filent', stall, verdict: 'bon' };
  // Vent trop de l'arrière pour faire mieux : penon tombé, mais voile bien réglée.
  return wideOpen ? { angle, telltales: 'sous-le-vent-tombe', stall, verdict: 'bon' } : { angle, telltales: 'sous-le-vent-agite', stall, verdict: 'choquez' };
}

/** @param side bord d'où vient le vent : +1 = tribord, -1 = bâbord. */
export function schoolTrim(awa: Radians, side: 1 | -1, sheets: Sheets): SchoolTrim {
  const wind = Math.abs(awa);
  const lee = -side as 1 | -1;
  const leeward = side > 0 ? sheets.jibPort : sheets.jibStarboard;
  const windwardId: SheetId = side > 0 ? 'jibStarboard' : 'jibPort';
  const windward = sheets[windwardId];

  // --- Génois. Ouverture comptée vers le côté sous le vent (négative = du côté du vent). ---
  let jib: SchoolSail;
  let holding: SheetId | null = null;
  let load = 0;
  if (wind > WING_FROM && windward < leeward - 0.05) {
    const open = openOf(windward);
    const good = open >= WING_GOOD;
    jib = { angle: side * open, telltales: 'illisibles', stall: 1, verdict: good ? 'ciseaux' : 'choquez', belly: side };
  } else {
    // L'écoute au vent limite aussi la voile ; les deux tendues, le point d'écoute reste au milieu.
    const byLee = openOf(leeward);
    const byWindward = lerp(-JIB_MIN, JIB_MAX, windward);
    const pulledBack = lerp(JIB_MIN, -JIB_MAX, leeward);
    let open = Math.min(wind, byLee, byWindward);
    if (byWindward < pulledBack) open = (byWindward + pulledBack) / 2;
    if (byWindward < Math.min(wind, byLee) - degToRad(1)) holding = windwardId;
    if (open < degToRad(5) && holding) {
      jib = { angle: lee * open, telltales: 'battent', stall: 1, verdict: 'contre', belly: lee };
    } else {
      const alpha = wind - open;
      load = clamp(foilCoefficients(alpha, P.sails.jib.foil).cl / P.sails.jib.foil.clMax, 0, 1);
      const r = read('jib', lee * open, alpha, open > JIB_MAX - degToRad(3));
      const devente = wind > degToRad(150) && r.verdict === 'bon';
      jib = { ...r, belly: lee, verdict: devente ? 'devente' : r.verdict };
    }
  }

  // --- Grand-voile : le génois chargé dévie un peu l'air qui lui arrive. ---
  const shift = P.jibDownwash * load;
  const mainOpen = Math.min(wind, lerp(0, MAIN_MAX, sheets.main));
  const main = { ...read('main', lee * mainOpen, Math.max(0, wind - shift - mainOpen), mainOpen > MAIN_MAX - degToRad(3)), belly: lee };
  return { main, jib, holding };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  bon: 'C’est bon',
  bordez: 'Bordez',
  choquez: 'Choquez',
  contre: 'À contre',
  ciseaux: 'En ciseaux',
  devente: 'Sans vent',
};

/** Pour les lecteurs d'écran : « 40 % choquée ». */
export const sheetPercent = (s: Ratio): string => `${Math.round(s * 100)} % choquée`;
