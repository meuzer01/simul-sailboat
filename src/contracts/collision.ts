/**
 * Contrat des COLLISIONS entre le voilier du joueur et les autres bateaux
 * (voiliers du trafic, barques de pêche), traités de la même façon.
 *
 * Protocole fixé par fab (2026-12-16) — angle = écart entre les CAPS des deux
 * bateaux au moment du choc (0° = même direction, 180° = face à face) :
 *   - angle > 25° ET vitesse du joueur > 3 nœuds : NAUFRAGE. Les deux bateaux
 *     s'arrêtent et coulent (gerbes d'eau, débris), puis une fenêtre annonce
 *     que le voilier est perdu et que la partie est finie.
 *   - sinon (angle ≤ 25° à toute vitesse, ou vitesse ≤ 3 nœuds à tout angle,
 *     au-delà de 90° compris) : CALAGE. Le voilier se cale contre l'autre bateau,
 *     s'aligne sur lui et reprend sa route le long de lui.
 * Valable aussi en régate et pendant la Frenchy Sailor Cup.
 */
import type { Vec2 } from '@/core/frame';
import type { Meters, Radians, Seconds } from '@/core/units';

/** Au-delà de cet angle entre les caps (°), un choc rapide est un naufrage. */
export const WRECK_MIN_ANGLE_DEG = 25;
/** Au-delà de cette vitesse du joueur (nœuds), un choc sous un angle franc est un naufrage. */
export const WRECK_MIN_SPEED_KNOTS = 3;

/** 'ponton', 'catway' et 'amarre' (bateau à quai) : obstacles fixes, seuils dans mooring.ts. */
export type HullKind = 'voilier' | 'peche' | DockKind;
export type DockKind = 'ponton' | 'catway' | 'amarre';
export const isDock = (kind: HullKind): kind is DockKind => kind !== 'voilier' && kind !== 'peche';

/** Coque d'un autre bateau, vue de dessus comme une « gélule » : segment le long de l'axe + rayon. */
export interface HullObstacle {
  kind: HullKind;
  /** Voilier : id du bateau du trafic ; barque : rang dans la flotte de pêche ; à quai : rang parmi les obstacles. */
  index: number;
  position: Vec2;
  heading: Radians;
  /** Demi-longueur du segment central (m). */
  halfLength: Meters;
  /** Rayon de la gélule ≈ demi-largeur (m). */
  radius: Meters;
}

/** 'choc' : contre un ponton, un catway ou un bateau à quai, sans naufrage. */
export type CollisionOutcome = 'calage' | 'naufrage' | 'choc';

/** Un choc (début de contact) : ce qu'on a mesuré et ce qu'on en a conclu. */
export interface CollisionEvent {
  outcome: CollisionOutcome;
  kind: HullKind;
  index: number;
  /** Écart entre les caps (°, 0..180). */
  angleDeg: number;
  /** Vitesse du joueur au choc (nœuds réels, ceux du HUD). */
  speedKnots: number;
  /** Point de contact (repère monde). */
  point: Vec2;
  simTime: Seconds;
}

/** Naufrage en cours : la partie est finie. */
export interface WreckState extends CollisionEvent {
  outcome: 'naufrage';
  /** Cap et position du voilier du joueur au choc (il ne bouge plus). */
  playerHeading: Radians;
  playerPosition: Vec2;
  /** Cap et position de l'autre bateau au choc. */
  otherHeading: Radians;
  otherPosition: Vec2;
}

/** Règle du protocole, isolée pour les tests et le schéma. */
export function collisionOutcome(angleDeg: number, speedKnots: number): CollisionOutcome {
  return angleDeg > WRECK_MIN_ANGLE_DEG && speedKnots > WRECK_MIN_SPEED_KNOTS ? 'naufrage' : 'calage';
}
