/**
 * Ciel (modèle de Preetham), soleil, lumières, brume et carte d'environnement
 * (reflets du ciel sur les matériaux PBR du voilier).
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import type { RenderContext } from '@/contracts';

/** Soleil d'après-midi d'été : au sud-ouest, 40° au-dessus de l'horizon. */
export const SUN_AZIMUTH_DEG = 215;
export const SUN_ELEVATION_DEG = 40;

export const SKY_COLORS = {
  zenith: new THREE.Color().setHex(0x4f86c6, THREE.SRGBColorSpace),
  horizon: new THREE.Color().setHex(0xc9dbe8, THREE.SRGBColorSpace),
};

/** Direction VERS le soleil, repère Three (x Est, y haut, z = −Nord). */
export function sunDirection(azimuthDeg = SUN_AZIMUTH_DEG, elevationDeg = SUN_ELEVATION_DEG): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(azimuthDeg);
  const e = THREE.MathUtils.degToRad(elevationDeg);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

export class SkyAndLight {
  readonly sunDir = sunDirection();
  readonly sun: THREE.DirectionalLight;
  private readonly sky: Sky;
  private readonly hemi: THREE.HemisphereLight;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  constructor() {
    this.sky = new Sky();
    this.sky.scale.setScalar(9000);
    this.sky.name = 'ciel';
    const u = this.sky.material.uniforms;
    u.turbidity!.value = 3.2;
    u.rayleigh!.value = 1.4;
    u.mieCoefficient!.value = 0.004;
    u.mieDirectionalG!.value = 0.8;
    (u.sunPosition!.value as THREE.Vector3).copy(this.sunDir);

    this.hemi = new THREE.HemisphereLight(0xcfe2ff, 0x55633f, 0.6);
    this.sun = new THREE.DirectionalLight(0xfff0dc, 2.3);
    this.sun.castShadow = true;
    const s = this.sun.shadow;
    s.mapSize.set(2048, 2048);
    s.camera.left = -110;
    s.camera.right = 110;
    s.camera.top = 110;
    s.camera.bottom = -110;
    s.camera.near = 10;
    s.camera.far = 900;
    s.bias = -0.0004;
    s.normalBias = 0.4;
  }

  attach(ctx: RenderContext): THREE.Object3D[] {
    const { scene, renderer } = ctx;
    renderer.toneMappingExposure = 0.62;
    scene.background = SKY_COLORS.horizon.clone();
    scene.fog = new THREE.FogExp2(SKY_COLORS.horizon.clone(), 0.00013);

    // Carte d'environnement calculée une fois depuis le ciel (sans disque solaire).
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(1000);
    const eu = envSky.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'] as const) eu[k]!.value = this.sky.material.uniforms[k]!.value;
    (eu.sunPosition!.value as THREE.Vector3).copy(this.sunDir);
    if (eu.showSunDisc) eu.showSunDisc.value = false;
    envScene.add(envSky);
    this.envTarget = pmrem.fromScene(envScene, 0, 1, 2000);
    scene.environment = this.envTarget.texture;
    // Éclairage d'ambiance et reflets du ciel. Attention : three l'applique aussi aux
    // matériaux Lambert (éclairement diffus) ; une intensité forte délave le décor.
    scene.environmentIntensity = 0.12;
    pmrem.dispose();
    envSky.geometry.dispose();
    envSky.material.dispose();

    return [this.sky, this.hemi, this.sun, this.sun.target];
  }

  /** Le ciel et l'ombre portée suivent la caméra. */
  update(camera: THREE.Camera): void {
    this.sky.position.copy(camera.position);
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    if (fwd.lengthSq() > 1e-6) fwd.normalize();
    const center = new THREE.Vector3(camera.position.x, 0, camera.position.z).addScaledVector(fwd, 50);
    // Aligne le centre de l'ombre sur la grille de texels pour éviter le scintillement.
    const texel = 220 / 2048;
    center.x = Math.round(center.x / texel) * texel;
    center.z = Math.round(center.z / texel) * texel;
    this.sun.target.position.copy(center);
    this.sun.position.copy(center).addScaledVector(this.sunDir, 400);
  }

  dispose(): void {
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.envTarget?.dispose();
    this.sun.shadow.map?.dispose();
  }
}
