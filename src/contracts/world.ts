/**
 * Contrat de l'UNIVERS (lot « Univers ») côté simulation : ce que la physique
 * a le droit de demander au monde. Aucune dépendance à Three.js ici.
 */
import type { Vec2 } from '@/core/frame';
import type { Meters, Radians } from '@/core/units';

export interface WorldBounds {
  min: Vec2;
  max: Vec2;
}

export interface SpawnPoint {
  position: Vec2;
  heading: Radians;
  label: string;
}

export interface WorldQuery {
  readonly bounds: WorldBounds;
  /** Point de départ par défaut (ex. sortie du port de Mesnil-Saint-Père). */
  readonly spawn: SpawnPoint;
  /** Profondeur d'eau (m) ; ≤ 0 = terre ou plage. */
  depthAt(p: Vec2): Meters;
  /** Vrai si un bateau de tirant d'eau `draft` peut se trouver en p. */
  isNavigable(p: Vec2, draft: Meters): boolean;
}
