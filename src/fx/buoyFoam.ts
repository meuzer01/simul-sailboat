/**
 * Écume au pied des grosses bouées de régate (demande de fab : sans elle, la
 * bouée semble flotter en l'air). Un seul petit carré d'eau par bouée, dessiné
 * en une passe instanciée : ombre douce contre la bouée, liseré d'écume
 * blanche brisée qui « respire » avec le clapot, et quelques rides.
 * Coût : 4 quads et un bruit de valeur, rien d'autre.
 */
import * as THREE from 'three';
import { SEA_GLSL, stormSea } from '@/sea/stormSea';
import { FOAM_NOISE_GLSL, FOAM_WHITE } from './wakeFoam';

const vertexShader = /* glsl */ `
  varying vec2 vLocal;   // repère de la bouée (m), x/z dans le plan de l'eau
  varying float vPhase;
  ${SEA_GLSL}
  void main() {
    vLocal = position.xz;
    vPhase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.07;
    vec4 world = modelMatrix * instanceMatrix * vec4(position, 1.0);
    world.y += seaHeight(world.xz);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uRadius;   // rayon des coins de la base (m)
  varying vec2 vLocal;
  varying float vPhase;
  ${FOAM_NOISE_GLSL}
  void main() {
    // Base carrée (pyramide à 4 faces, coins sur les axes), arrondie aux coins.
    vec2 a = abs(vLocal);
    float diamond = (a.x + a.y) * 0.70710678 - uRadius * 0.70710678;
    float circle = length(vLocal) - uRadius;
    float d = max(mix(diamond, circle, 0.2 + 0.5 * smoothstep(0.0, 1.5, diamond)), -0.3);   // distance à la flottaison (m)
    if (d > 2.2) discard;

    float t = uTime + vPhase * 7.0;
    // La flottaison monte et descend un peu avec le clapot.
    float breathe = 0.12 * sin(t * 1.7);
    float ang = atan(vLocal.y, vLocal.x);
    vec2 np = vec2(ang * 4.0, d * 1.6 - t * 0.35);
    float n = fFbm(np) * 0.7 + fNoise(vLocal * 3.0 + t * 0.4) * 0.3;

    // Liseré d'écume serré contre la bouée, effiloché vers l'extérieur.
    float band = 1.0 - smoothstep(0.1 + breathe, 1.3 + breathe, d);
    float foam = smoothstep(0.42, 0.62, n * (0.55 + 0.6 * band)) * band;
    float rim = (1.0 - smoothstep(0.0, 0.25 + 0.15 * n, abs(d - 0.05))) * (0.2 + 0.4 * n);
    // Petites rides qui s'éloignent.
    float rip = pow(0.5 + 0.5 * sin(d * 5.0 - t * 2.0 + n * 2.0), 8.0) * (1.0 - smoothstep(0.3, 2.0, d)) * 0.15;
    // Ombre de contact.
    float ao = (1.0 - smoothstep(-0.1, 1.6, d)) * 0.35;

    float light = max(foam, rim) + rip;
    vec3 dark = vec3(0.01, 0.035, 0.06);
    vec3 white = ${FOAM_WHITE};
    float alpha = clamp(ao * (1.0 - foam) + light, 0.0, 0.92);
    if (alpha < 0.005) discard;
    vec3 col = mix(dark, white, clamp(light / (ao + light + 1e-4), 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Anneaux d'écume pour `count` bouées de rayon de base `radius` (m). */
export function createBuoyFoam(count: number, radius: number): { mesh: THREE.InstancedMesh; material: THREE.ShaderMaterial } {
  const size = (radius + 2.2) * 2;
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { uTime: { value: 0 }, uRadius: { value: radius }, ...stormSea.uniforms },
  });
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(size, size, 8, 8).rotateX(-Math.PI / 2), material, count);
  mesh.name = 'ecume-bouees';
  mesh.renderOrder = 0;
  mesh.frustumCulled = false;
  return { mesh, material };
}
