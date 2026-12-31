/**
 * Course « LE TOUR DES PONTS » (demande de fab, 2026-12-30) : s'amarrer à quatre
 * places imposées, une par ponton du lac, dans l'ORDRE QUE L'ON VEUT.
 *
 * Pas de ligne ni de compte à rebours : le chrono part quand on s'amarre au premier
 * ponton choisi, et s'arrête au troisième ponton suivant, quand les quatre sont faits.
 * Seule course où le moteur est permis : sans lui, on ne quitte pas une place.
 *
 * Tout est pur (pas de DOM ni de Three.js).
 */
import type { Berth } from '@/contracts';
import { BERTHS } from '@/world/harbour';

export interface RacePier {
  berth: Berth;
  /** Nom court : « Lusigny ». */
  name: string;
  /** Lieu, avec sa préposition : « à la plage de Lusigny ». */
  place: string;
}

const pier = (id: string, name: string, place: string): RacePier => {
  const berth = BERTHS.find((b) => b.id === id);
  if (!berth) throw new Error(`Place de course inconnue : ${id}`);
  return { berth, name, place };
};

/** Places imposées par fab. */
export const RACE_PIERS: readonly RacePier[] = [
  pier('E11', 'CNHS', 'au Club Nautique Haute Seine (CNHS)'),
  pier('C31', 'Mesnil', 'au port de Mesnil-Saint-Père'),
  pier('F2', 'Lusigny', 'à la plage de Lusigny'),
  pier('G1', 'Picarde', 'à la Picarde'),
];

/** Pontons à faire APRÈS celui du départ : le chrono s'arrête au dernier. */
export const PIERS_AFTER_START = 3;
/** Amarrages en tout, celui du départ compris. */
export const PIERS_TO_MOOR = PIERS_AFTER_START + 1;

export const isRaceBerth = (id: string): boolean => RACE_PIERS.some((p) => p.berth.id === id);

/** Le moteur, interdit en régate, est permis dans cette course (et hors régate). */
export const engineAllowed = (regatta: { readonly course: string } | null): boolean => regatta === null || regatta.course === 'ponts';
