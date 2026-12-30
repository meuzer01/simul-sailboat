/**
 * Écume au pied de la digue (demande de fab : comme pour les bouées de régate, elle
 * pose l'ouvrage sur l'eau). Un seul ruban plat le long de la ligne d'eau, qui passe
 * un peu sous les rochers : ombre de contact, liseré blanc brisé qui respire avec le
 * clapot, plus ou moins fourni selon l'endroit. Même aspect que buoyFoam.ts.
 */
import * as THREE from 'three';
import type { Vec2 } from '@/core/frame';
import { SEA_GLSL, stormSea } from '@/sea/stormSea';
import { FOAM_NOISE_GLSL, FOAM_WHITE } from './wakeFoam';

/** Largeur du ruban sous les rochers et vers le large (m). */
const INNER = 1.5;
const OUTER = 3.2;
/** Pas des points du ruban (m). */
const STEP = 1.5;

const vertexShader = /* glsl */ `
  attribute vec2 aShore;   // distance le long de la ligne d'eau, distance vers le large (m)
  varying vec2 vShore;
  varying vec2 vPos;
  ${SEA_GLSL}
  void main() {
    vShore = aShore;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPos = world.xz;
    world.y += seaHeight(world.xz) + 0.03;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  varying vec2 vShore;
  varying vec2 vPos;
  ${FOAM_NOISE_GLSL}
  void main() {
    float s = vShore.x;
    float d = vShore.y;
    float t = uTime;
    // Le clapot monte et descend contre les rochers, pas partout en même temps.
    float breathe = 0.18 * sin(t * 1.5 + s * 0.35) + 0.1 * sin(t * 2.3 - s * 0.8);
    float amount = 0.6 + 0.8 * fNoise(vec2(s * 0.09, 3.7));   // endroits plus ou moins fournis
    float n = fFbm(vec2(s * 1.1, d * 1.6 - t * 0.35)) * 0.7 + fNoise(vPos * 3.0 + t * 0.4) * 0.3;
    // De loin, le détail est plus fin qu'un pixel : on garde sa moyenne, sans scintillement.
    float px = max(length(dFdx(vPos)), length(dFdy(vPos)));
    float detail = 1.0 - smoothstep(0.4, 1.6, px);

    float reach = 1.7 * amount + breathe;
    float band = 1.0 - smoothstep(0.1, reach, d);
    float foam = mix(0.45, smoothstep(0.42, 0.62, n * (0.55 + 0.6 * band)), detail) * band;
    float rim = (1.0 - smoothstep(0.0, 0.3 + 0.2 * n, abs(d - 0.05 - 0.5 * breathe))) * (0.25 + 0.45 * n);
    float rip = pow(0.5 + 0.5 * sin(d * 4.0 - t * 2.0 + n * 2.0), 8.0) * (1.0 - smoothstep(0.3, 2.8, d)) * 0.12 * detail;
    float ao = (1.0 - smoothstep(-0.1, 2.0, d)) * 0.35;

    float light = max(foam, rim) + rip;
    float alpha = clamp(ao * (1.0 - foam) + light, 0.0, 0.92) * (1.0 - smoothstep(2.6, ${OUTER.toFixed(1)}, d));
    if (alpha < 0.005) discard;
    vec3 col = mix(vec3(0.01, 0.035, 0.06), ${FOAM_WHITE}, clamp(light / (ao + light + 1e-4), 0.0, 1.0));
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** Points régulièrement espacés le long de la ligne. */
function resample(line: readonly Vec2[], step: number): Vec2[] {
  const out: Vec2[] = [line[0]!];
  let left = step;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    let at = left;
    for (; at <= l; at += step) out.push({ x: a.x + ((b.x - a.x) * at) / l, y: a.y + ((b.y - a.y) * at) / l });
    left = at - l;
  }
  return out;
}

/** Ruban d'écume le long de `waterline` (repère monde), l'eau à droite du sens de parcours. */
export function createShoreFoam(waterline: readonly Vec2[]): { mesh: THREE.Mesh; material: THREE.ShaderMaterial } {
  const pts = resample(waterline, STEP);
  const pos: number[] = [];
  const shore: number[] = [];
  const index: number[] = [];
  pts.forEach((p, i) => {
    // Direction lissée sur quelques mètres : le ruban ne se replie pas dans les creux.
    const a = pts[Math.max(0, i - 2)]!;
    const b = pts[Math.min(pts.length - 1, i + 2)]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    const out = { x: (b.y - a.y) / l, y: -(b.x - a.x) / l };
    for (const d of [-INNER, OUTER]) {
      pos.push(p.x + out.x * d, 0, -(p.y + out.y * d));
      shore.push(i * STEP, d);
    }
    const v = i * 2;
    if (i + 1 < pts.length) index.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aShore', new THREE.Float32BufferAttribute(shore, 2));
  geo.setIndex(index);
  const material = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
    uniforms: { uTime: { value: 0 }, ...stormSea.uniforms },
  });
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = 'ecume-digue';
  return { mesh, material };
}
