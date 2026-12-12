/**
 * Contrats de RENDU (Three.js). Séparés des contrats de simulation pour que la
 * physique reste testable sans DOM ni WebGL.
 *
 * Règle : une vue LIT l'état, elle ne le modifie jamais.
 */
import type * as THREE from 'three';
import type { Seconds } from '@/core/units';
import type { BoatControls, BoatSpecs, BoatState, BoatTelemetry } from './boat';
import type { WindSample } from './wind';
import type { SimOptions } from '@/sim/state';

export interface FrameInfo {
  /** Fraction de pas fixe en attente, pour interpoler (0..1). */
  alpha: number;
  /** Durée réelle de l'image (s). */
  frameDt: Seconds;
  simTime: Seconds;
}

export interface RenderContext {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
}

/** Vue du lac, du port, du ciel… (lot « Univers »). */
export interface WorldView {
  /** Ajoute ses objets à la scène. Peut charger des ressources (asynchrone). */
  attach(ctx: RenderContext): Promise<void> | void;
  update?(frame: FrameInfo, ctx: RenderContext, wind: Readonly<WindSample>): void;
  dispose?(): void;
}

/** Vue 3D du voilier, voiles et penons compris (lot « Voilier »). */
export interface BoatView {
  /** Racine du modèle : son origine = centre de dérive, avant vers -Z, à la flottaison. */
  readonly object: THREE.Object3D;
  attach(ctx: RenderContext, specs: BoatSpecs): Promise<void> | void;
  /** `boat` est l'état INTERPOLÉ pour l'image courante. */
  update(
    boat: Readonly<BoatState>,
    telemetry: Readonly<BoatTelemetry>,
    controls: Readonly<BoatControls>,
    frame: FrameInfo,
  ): void;
  /** Options d'affichage (penons visibles, réglages avancés). Appelé à chaque image, avant `update`. */
  setOptions?(options: Readonly<SimOptions>): void;
  dispose?(): void;
}
