/**
 * MER FORMÉE de la course « tempête » et du réglage « forte pluie » (swell.ts) : quatre trains de vagues, dont la hauteur se
 * calcule en un point avec la MÊME formule dans les shaders (SEA_GLSL) et ici (`height`).
 * C'est ce qui permet de creuser l'eau, de faire tanguer le bateau et de poser l'écume
 * dessus sans rien simuler : le coût ne dépend que des points affichés.
 *
 * Comme dans waterMotion.ts, les vagues avancent PAS À PAS et leurs phases sont comptées
 * depuis un pivot qui suit le bateau : jamais « vitesse × temps total » (l'eau vacillerait).
 * Leur direction est fixée quand la mer se lève (celle du vent une fois installé).
 *
 * Le relief s'efface près des rives (rien ne déborde sur la plage), dans les ports et loin du bateau
 * (au-delà, les vagues ne sont plus que dessinées par l'éclairage).
 */
import * as THREE from 'three';
import type { Seconds } from '@/core/units';
import type { RaceStorm } from '@/regatta/storm';

/** Force de la mer et relèvement d'où elle vient. */
export type SeaState = Pick<RaceStorm, 'sea' | 'seaFrom'>;

/** Longueur (m), demi-hauteur (m), écart de direction (rad), phase de départ. Lac de 5 km sous 70 km/h : vagues d'un mètre environ. */
export const SEA_TRAINS = [
  { length: 24, amp: 0.34, turn: 0, phase: 0 },
  { length: 15.7, amp: 0.23, turn: 0.42, phase: 2.1 },
  { length: 10.1, amp: 0.13, turn: -0.5, phase: 4.4 },
  { length: 6.6, amp: 0.065, turn: 0.95, phase: 1.3 },
] as const;
const N = SEA_TRAINS.length;
/** Crêtes plus pointues que les creux : a·(K·e^(sin φ − 1) − C), entre −a et +a environ, moyenne nulle. */
const K = 2.313;
const C = 1.0774;
/** Vagues un peu ralenties : le bateau avance déjà deux fois plus vite que le vrai (déplacement ×2). */
const SLOWDOWN = 0.8;
/** Demi-côté du carré d'eau creusé autour du bateau (m). */
export const SEA_HALF = 150;
/** Sans tempête (abandon…), la mer retombe en quelques secondes. */
const DROP_TIME: Seconds = 3;
const TAU = Math.PI * 2;

/** Fonctions partagées par tous les shaders posés sur l'eau. À placer hors de main(). */
export const SEA_GLSL = /* glsl */ `
  uniform float uSeaLevel;          // 0 = eau plate
  uniform vec2 uSeaPivot;           // x, z du bateau (Three) : phases et centre du carré creusé
  uniform vec4 uSeaWaves[${N}];     // nombre d'onde x, z ; demi-hauteur ; phase au pivot
  uniform sampler2D uSeaShoreTex;   // distance à la rive (canal g, /120 m), exposition aux vagues (canal b)
  uniform vec4 uSeaShoreRect;
  float seaShore(vec2 p) {
    vec2 t = texture2D(uSeaShoreTex, (p - uSeaShoreRect.xy) / uSeaShoreRect.zw).gb;
    return smoothstep(0.08, 0.6, t.x) * t.y;
  }
  float seaRange(vec2 p) {
    vec2 d = abs(p - uSeaPivot) / ${SEA_HALF.toFixed(1)};
    return 1.0 - smoothstep(0.45, 0.95, max(d.x, d.y));
  }
  float seaHeight(vec2 p) {
    if (uSeaLevel <= 0.0) return 0.0;
    float h = 0.0;
    for (int i = 0; i < ${N}; i++) {
      float ph = dot(uSeaWaves[i].xy, p - uSeaPivot) + uSeaWaves[i].w;
      h += uSeaWaves[i].z * (${K.toFixed(4)} * exp(sin(ph) - 1.0) - ${C.toFixed(4)});
    }
    return h * uSeaLevel * seaShore(p) * seaRange(p);
  }
`;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Distance à la rive /120 m et exposition aux vagues (0..1) au point (x, z) Three. */
export type ShoreSampler = (x: number, z: number) => { shore: number; open: number };

export class StormSea {
  /** 0 = eau plate, 1 = mer formée. */
  level = 0;
  /** Valeurs communes à tous les matériaux : `Object.assign(material.uniforms, sea.uniforms)`. */
  readonly uniforms = {
    uSeaLevel: { value: 0 },
    uSeaPivot: { value: new THREE.Vector2() },
    uSeaWaves: { value: SEA_TRAINS.map((t) => new THREE.Vector4(0, 0, t.amp, t.phase)) },
    uSeaShoreTex: { value: null as THREE.Texture | null },
    uSeaShoreRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  private shore: ShoreSampler = () => ({ shore: 1, open: 1 });

  /** Le lac donne sa carte des rives (la même pour les shaders et pour `height`). */
  setShore(tex: THREE.Texture, rect: THREE.Vector4, sample: ShoreSampler): void {
    this.uniforms.uSeaShoreTex.value = tex;
    this.uniforms.uSeaShoreRect.value.copy(rect);
    this.shore = sample;
  }

  /** Avance de `dt` ; `storm` = la mer du moment (null : elle retombe) ; (x, z) = position du bateau (Three). */
  step(dt: Seconds, storm: Readonly<SeaState> | null, x: number, z: number): void {
    const h = Math.min(Math.max(dt, 0), 0.25);
    const was = this.level;
    this.level = storm ? storm.sea : Math.max(0, was - h / DROP_TIME);
    this.uniforms.uSeaLevel.value = this.level;
    const pivot = this.uniforms.uSeaPivot.value;
    const waves = this.uniforms.uSeaWaves.value;
    if (storm && was <= 0 && this.level > 0) {
      // Sens de propagation : du vent vers sous le vent (x Est, z = −Nord).
      SEA_TRAINS.forEach((t, i) => {
        const a = storm.seaFrom + t.turn;
        const k = TAU / t.length;
        waves[i]!.set(-Math.sin(a) * k, Math.cos(a) * k, t.amp, t.phase);
      });
    }
    if (this.level > 0) {
      for (const w of waves) {
        const omega = Math.sqrt(9.81 * Math.hypot(w.x, w.y)) * SLOWDOWN;
        w.w = (w.w + w.x * (x - pivot.x) + w.y * (z - pivot.y) - omega * h) % TAU;
      }
    }
    pivot.set(x, z);
  }

  /** Hauteur de l'eau (m) au point (x, z) Three : la même que dans les shaders. */
  height(x: number, z: number): number {
    if (this.level <= 0) return 0;
    const p = this.uniforms.uSeaPivot.value;
    const dx = x - p.x;
    const dz = z - p.y;
    const range = 1 - smooth(0.45, 0.95, Math.max(Math.abs(dx), Math.abs(dz)) / SEA_HALF);
    if (range <= 0) return 0;
    let h = 0;
    for (const w of this.uniforms.uSeaWaves.value) h += w.z * (K * Math.exp(Math.sin(w.x * dx + w.y * dz + w.w) - 1) - C);
    const s = this.shore(x, z);
    return h * this.level * range * smooth(0.08, 0.6, s.shore) * s.open;
  }
}

/** La mer du jeu : une seule surface d'eau, partagée par toutes les vues. */
export const stormSea = new StormSea();

/** Fait suivre les vagues à un matériau de Three posé à plat sur l'eau (marquages de régate). */
export function rideOnSea<M extends THREE.Material>(material: M, sea: StormSea = stormSea): M {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sea.uniforms);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SEA_GLSL}`).replace(
      '#include <project_vertex>',
      /* glsl */ `
      vec4 seaPos = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        seaPos = instanceMatrix * seaPos;
      #endif
      seaPos = modelMatrix * seaPos;
      seaPos.y += seaHeight(seaPos.xz);
      vec4 mvPosition = viewMatrix * seaPos;
      gl_Position = projectionMatrix * mvPosition;`,
    );
  };
  material.customProgramCacheKey = () => 'simulboat-mer';
  return material;
}
