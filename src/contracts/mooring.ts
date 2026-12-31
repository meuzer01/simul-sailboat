/**
 * Contrat de l'AMARRAGE et des chocs à quai. Règles de fab (2026-12-30, seuil bas relevé de 0,2 à 0,3 nœud après essai) :
 *  - à une place, sous 0,3 nœud, le voilier s'amarre tout seul ;
 *  - il repart dès que le moteur est en marche avant ou arrière ;
 *  - contre un ponton, un catway ou un bateau à quai : au-delà de 1,5 nœud le
 *    voilier coule ; de 0,3 à 1,5 nœud, gros bruit de choc et quelques débris,
 *    sans autre pénalité.
 */
import type { Vec2 } from '@/core/frame';
import type { Meters, Radians, Seconds } from '@/core/units';

/** Sous cette vitesse (nœuds), le voilier s'amarre, et un contact ne fait pas de bruit. */
export const MOOR_MAX_SPEED_KNOTS = 0.3;
/** Au-delà de cette vitesse (nœuds), un choc contre un ponton ou un bateau à quai fait couler le voilier. */
export const DOCK_WRECK_SPEED_KNOTS = 1.5;

export interface Berth {
  /** Numéro affiché, ex. « C24 ». */
  id: string;
  /** Lieu, en toutes lettres. */
  place: string;
  /** 'catway' : étrave (ou tableau) au ponton ; 'quai' : le long du ponton. */
  kind: 'catway' | 'quai';
  /** Centre et cap du voilier une fois amarré (étrave au ponton pour un catway). */
  position: Vec2;
  heading: Radians;
  /** Point du ponton devant la place, et hauteur du tablier au-dessus de l'eau (commissaire de course). */
  quay: { position: Vec2; level: Meters };
}

/** Voilier amarré : il ne bouge plus. */
export interface MooringState {
  berth: Berth;
  simTime: Seconds;
  /** Pose à l'arrivée, d'où l'équipage ramène le bateau à sa place. */
  from: { position: Vec2; heading: Radians };
  /** Cap une fois amarré (dans le sens où le joueur est arrivé). */
  heading: Radians;
}
