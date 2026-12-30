/**
 * Contact entre le voilier et l'eau, pour qu'il ait l'air DANS l'eau et non posé dessus :
 *  - ombre portée de la coque et des voiles sur l'eau (plan qui ne reçoit que l'ombre,
 *    centré sur le bateau ; la lumière du soleil projette déjà des ombres) ;
 *  - assombrissement autour de la coque (occlusion), ligne d'eau claire contre le
 *    bordé et petites rides qui partent de la coque, même à l'arrêt ;
 *  - en marche : moustache d'écume à l'étrave et bande d'écume blanche qui file
 *    le long de la coque, proportionnelles à la vitesse ;
 *  - reflet du bateau dans l'eau, qui masque aussi le reflet du soleil derrière lui
 *    (uniformes du shader de l'eau `lac`, s'il est présent).
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { bearingToThreeYaw, worldToThree } from '@/core/frame';
import { SEA_GLSL, stormSea } from '@/sea/stormSea';
import { clamp } from '@/core/units';
import type { SimState } from '@/sim/state';
import { FOAM_NOISE_GLSL, FOAM_WHITE } from './wakeFoam';

const vertexShader = /* glsl */ `
  varying vec2 vLocal; // x = vers l'avant, y = vers tribord (m)
  ${SEA_GLSL}
  void main() {
    vLocal = vec2(-position.z, position.x);
    vec4 world = modelMatrix * vec4(position, 1.0);
    world.y += seaHeight(world.xz) + 0.03 * uSeaLevel;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform float uSpeed;     // 0..1 (vitesse réelle)
  uniform float uFlow;      // vitesse de défilement de l'eau le long de la coque, à l'écran (m/s)
  uniform vec4 uHull;       // demi-longueur, demi-largeur, centre (avant), gîte (rad, + tribord)
  varying vec2 vLocal;
  ${FOAM_NOISE_GLSL}
  void main() {
    float a = uHull.x;
    float b = uHull.y;
    vec2 q = vec2(vLocal.x - uHull.z, vLocal.y);
    // La gîte enfonce le flanc sous le vent : la flottaison s'élargit de ce côté.
    float heelShift = sin(uHull.w) * 1.2;
    q.y -= heelShift * 0.5;
    float bb = b + abs(heelShift) * 0.25;
    // Flottaison en « capsule » effilée vers l'étrave.
    float taper = 1.0 - 0.45 * smoothstep(0.0, a, q.x);
    float d = length(vec2(max(abs(q.x) - (a - bb), 0.0), q.y / taper)) * taper - bb * taper;
    if (d < -0.15) discard;
    float fore = clamp(q.x / a, -1.0, 1.0);          // −1 arrière, +1 étrave

    // Occlusion : l'eau plus sombre contre la coque.
    float ao = (1.0 - smoothstep(-0.05, 2.4, d)) * 0.4;

    // Écume qui défile le long du bordé (l'eau file vers l'arrière).
    vec2 fp = vec2(vLocal.x + uTime * uFlow, vLocal.y * 1.6);
    float n = fFbm(fp * 1.3) * 0.7 + fNoise(fp * 5.0) * 0.3;
    // Bande le long de la coque : fine à l'avant, plus large vers l'arrière.
    float bandW = (0.18 + 0.4 * (1.0 - fore) * 0.5) * (0.3 + 0.9 * uSpeed);
    float band = 1.0 - smoothstep(bandW * 0.4, bandW, d);
    // Moustache d'étrave : gerbe blanche de part et d'autre de l'étrave.
    float bow = smoothstep(0.45, 0.9, fore) * (1.0 - smoothstep(0.0, 0.35 + 0.6 * uSpeed, d));
    float foamMask = max(band * uSpeed, bow * smoothstep(0.08, 0.6, uSpeed) * 1.2);
    float foam = smoothstep(0.6 - 0.25 * foamMask, 0.72 - 0.22 * foamMask, n) * clamp(foamMask * 1.4, 0.0, 1.0);

    // Ligne d'eau (ménisque clair qui ondule contre le bordé), visible même à l'arrêt.
    float m = fNoise(vec2(vLocal.x * 1.7, uTime * 0.9));
    float wet = (1.0 - smoothstep(0.0, 0.12 + 0.1 * m, abs(d - 0.03))) * 0.45;
    // Petites rides qui s'éloignent de la coque (surtout à l'arrêt).
    float ph = d * 6.0 - uTime * 2.2 + fNoise(vLocal * 0.8) * 2.5;
    float rip = pow(0.5 + 0.5 * sin(ph), 10.0) * (1.0 - smoothstep(0.1, 1.8, d)) * 0.12 * (1.0 - uSpeed);

    float light = max(foam, wet) + rip;
    vec3 dark = vec3(0.01, 0.035, 0.06);
    vec3 white = ${FOAM_WHITE};
    float alpha = clamp(ao * (1.0 - foam) + light, 0.0, 0.95);
    vec3 col = mix(dark, white, clamp(light / (ao + light + 1e-4), 0.0, 1.0));
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class WaterContact implements SceneOverlay {
  private readonly shadow: THREE.Mesh;
  private readonly contact: THREE.Mesh;
  private readonly contactMat: THREE.ShaderMaterial;
  private water: THREE.ShaderMaterial | null = null;
  private time = 0;

  constructor() {
    const shadowMat = new THREE.ShadowMaterial({ opacity: 0.42, transparent: true, depthWrite: false });
    shadowMat.polygonOffset = true;
    shadowMat.polygonOffsetFactor = -1;
    shadowMat.polygonOffsetUnits = -1;
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(160, 160).rotateX(-Math.PI / 2), shadowMat);
    this.shadow.receiveShadow = true;
    this.shadow.name = 'ombre-sur-l-eau';
    this.shadow.renderOrder = 0;

    this.contactMat = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: {
        uTime: { value: 0 },
        uSpeed: { value: 0 },
        uFlow: { value: 0 },
        uHull: { value: new THREE.Vector4(3.7, 1.25, 0, 0) },
        ...stormSea.uniforms,
      },
    });
    this.contact = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), this.contactMat);
    this.contact.name = 'contact-coque-eau';
    this.contact.renderOrder = 0;
    this.contact.frustumCulled = false;
  }

  attach(ctx: RenderContext, specs: BoatSpecs): void {
    const g = specs.geometry;
    // Flottaison : longueur à la flottaison, centrée un peu en arrière du milieu hors tout.
    const halfLen = specs.waterlineLength / 2;
    const centre = (g.bowX + g.sternX) / 2 - (specs.lengthOverall - specs.waterlineLength) / 4;
    const halfBeam = specs.beam / 2 * 0.88;
    (this.contactMat.uniforms.uHull!.value as THREE.Vector4).set(halfLen, halfBeam, centre, 0);
    this.contact.geometry.dispose();
    this.contact.geometry = new THREE.PlaneGeometry(specs.beam + 7, specs.lengthOverall + 8, 16, 26)
      .rotateX(-Math.PI / 2)
      .translate(0, 0, -centre);
    this.shadow.position.y = 0.012;
    this.contact.position.y = 0.02;
    ctx.scene.add(this.shadow, this.contact);

    // Reflet dans l'eau : on renseigne le shader du lac s'il expose les uniformes.
    const lake = ctx.scene.getObjectByName('lac') as THREE.Mesh | undefined;
    const mat = lake?.material as THREE.ShaderMaterial | undefined;
    if (mat?.uniforms?.uBoat) {
      this.water = mat;
      const mast = g.mast;
      const sailBottom = g.boom.gooseneck.z;
      (mat.uniforms.uBoatHull!.value as THREE.Vector4).set(specs.lengthOverall / 2 - 0.3, specs.beam / 2 - 0.2, g.freeboard.mid, (g.bowX + g.sternX) / 2);
      (mat.uniforms.uBoatSail!.value as THREE.Vector4).set(mast.step.x - g.boom.length, g.bowX - 0.3, sailBottom, mast.top.z);
    }
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo): void {
    this.time += frame.frameDt;
    const p = worldToThree(boat.position, 0);
    const yaw = bearingToThreeYaw(boat.heading);
    // Plan d'ombre calé sur une grille de 1 m (évite de faire glisser le grain de l'ombre).
    this.shadow.position.x = Math.round(p.x);
    this.shadow.position.z = Math.round(p.z);
    this.contact.position.x = p.x;
    this.contact.position.z = p.z;
    this.contact.rotation.y = yaw;
    const u = this.contactMat.uniforms;
    u.uTime!.value = this.time;
    const v = Math.abs(state.telemetry.speedThroughWater);
    u.uSpeed!.value = clamp((v - 0.3) / 3.2, 0, 1);
    u.uFlow!.value = v * state.options.speedFactor;
    (u.uHull!.value as THREE.Vector4).w = boat.heel;
    // Naufrage : la coque passe sous l'eau, plus d'ombre ni de contact.
    const sunk = state.wreck !== null && state.simTime - state.wreck.simTime > 1.5;
    // Mer formée : le plan d'ombre est plat, il s'efface (il n'y a plus de soleil).
    const calm = 1 - clamp(stormSea.level / 0.15, 0, 1);
    (this.shadow.material as THREE.ShadowMaterial).opacity = 0.42 * calm;
    this.shadow.visible = !sunk && calm > 0;
    this.contact.visible = !sunk;
    if (this.water) (this.water.uniforms.uBoat!.value as THREE.Vector4).set(p.x, p.z, yaw, sunk ? 0 : 1);
  }

  dispose(): void {
    this.shadow.removeFromParent();
    this.contact.removeFromParent();
    this.shadow.geometry.dispose();
    (this.shadow.material as THREE.Material).dispose();
    this.contact.geometry.dispose();
    this.contactMat.dispose();
  }
}
