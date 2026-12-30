/**
 * Contrat de l'UNIVERS (lot « Univers ») côté simulation : ce que la physique
 * a le droit de demander au monde. Aucune dépendance à Three.js ici.
 *
 * Les méthodes marquées optionnelles (?) sont fournies par le lac de la Forêt
 * d'Orient (`src/world/`) ; un module qui les utilise doit prévoir leur absence
 * (bouchons, faux mondes de test).
 */
import type { Vec2 } from '@/core/frame';
import type { Meters, Radians, Ratio } from '@/core/units';
import type { HullObstacle } from './collision';
import type { Berth } from './mooring';

export interface WorldBounds {
  min: Vec2;
  max: Vec2;
}

export interface SpawnPoint {
  position: Vec2;
  heading: Radians;
  label: string;
}

/** Nature d'une zone réglementée du plan d'eau. */
export type LakeZoneKind =
  /** Réserve naturelle : toute activité interdite (balisée par bouées jaunes). */
  | 'reserve'
  /** Zone de baignade : interdite aux voiliers (bouées jaunes). */
  | 'baignade'
  /** Bassin du port : vitesse réduite, pas de virement de bord à la volée. */
  | 'port';

export interface LakeZone {
  /** Identifiant stable (ex. 'reserve-nord-est'). */
  id: string;
  kind: LakeZoneKind;
  /** Libellé français, affichable tel quel. */
  label: string;
  /** Polygone (repère monde). */
  polygon: readonly Vec2[];
}

export type BuoyKind =
  /** Bouée jaune de balisage de zone. */
  | 'jaune'
  /** Bouée blanche de corps-mort (mouillage). */
  | 'mouillage'
  /** Marque latérale bâbord (rouge) / tribord (verte). */
  | 'babord'
  | 'tribord'
  /** Bouée de parcours de régate : pyramide gonflable rose « Mesnil », 6 m de haut. */
  | 'regate';

export interface Buoy {
  position: Vec2;
  kind: BuoyKind;
  /** Zone que la bouée balise, s'il y en a une. */
  zoneId?: string;
}

export interface WorldQuery {
  readonly bounds: WorldBounds;
  /** Point de départ par défaut (ex. sortie du port de Mesnil-Saint-Père). */
  readonly spawn: SpawnPoint;
  /** Profondeur d'eau (m) ; ≤ 0 = terre, plage ou ouvrage (digue, ponton). */
  depthAt(p: Vec2): Meters;
  /** Vrai si un bateau de tirant d'eau `draft` peut se trouver en p. */
  isNavigable(p: Vec2, draft: Meters): boolean;

  /**
   * Distance signée au bord du plan d'eau (m) : > 0 dans l'eau, < 0 à terre.
   * Les ouvrages (digue, pontons et bateaux amarrés) comptent comme bord.
   * Sert aux collisions : il y a contact quand la distance passe sous la
   * demi-largeur du bateau.
   */
  shoreDistance?(p: Vec2): Meters;
  /** Normale unitaire du bord le plus proche, orientée vers le large (pour faire rebondir/glisser le bateau). */
  shoreNormal?(p: Vec2): Vec2;
  /**
   * Part du vent retirée par l'abri des rives en p, pour un vent venant de
   * `windFrom` : 0 = vent plein, 1 = calme total. Les berges boisées abritent
   * sur une dizaine de fois la hauteur des arbres (≈ 200-300 m), les champs
   * presque pas. Le modèle de vent multiplie sa vitesse par (1 − abri).
   */
  windShelter?(p: Vec2, windFrom: Radians): Ratio;
  /** Zone réglementée contenant p, ou null. */
  zoneAt?(p: Vec2): LakeZone | null;
  readonly zones?: readonly LakeZone[];
  readonly buoys?: readonly Buoy[];
  /** Le même plan d'eau sans les pontons : ils sont alors traités un par un (`docks`), au contact de la coque. */
  withoutDocks?(): WorldQuery;
  /** Pontons, catways et bateaux à quai. */
  readonly docks?: readonly HullObstacle[];
  /** Places où le joueur peut s'amarrer. */
  readonly berths?: readonly Berth[];
  /** Remplace les bouées roses de régate présentes sur l'eau (rendu et obstacles) ; null = celles du parcours classique. */
  setRaceBuoys?(positions: readonly Vec2[] | null): void;
}
