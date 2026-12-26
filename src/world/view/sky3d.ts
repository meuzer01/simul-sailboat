/**
 * Ciel (modèle de Preetham), soleil, lumières, brume et carte d'environnement
 * (reflets du ciel sur les matériaux PBR du voilier).
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import type { RenderContext } from '@/contracts';
import type { Ambiance } from '@/settings/gameSettings';

const srgb = (hex: number): THREE.Color => new THREE.Color().setHex(hex, THREE.SRGBColorSpace);

/** Lumière d'une ambiance : position du soleil, couleurs du ciel (reflets, brume) et des lumières. */
export interface SkyMood {
  sunAzimuthDeg: number;
  sunElevationDeg: number;
  zenith: THREE.Color;
  horizon: THREE.Color;
  hemi: { sky: number; ground: number; intensity: number };
  sun: { color: number; intensity: number };
  envIntensity: number;
}

export const SKY_MOODS: Readonly<Record<Ambiance, SkyMood>> = {
  // Après-midi d'été : soleil au sud-ouest, 40° au-dessus de l'horizon.
  jour: {
    sunAzimuthDeg: 215,
    sunElevationDeg: 40,
    zenith: srgb(0x4f86c6),
    horizon: srgb(0xc9dbe8),
    hemi: { sky: 0xcfe2ff, ground: 0x55633f, intensity: 0.6 },
    sun: { color: 0xfff0dc, intensity: 2.3 },
    envIntensity: 0.12,
  },
  // Coucher de soleil : à l'ouest, juste au-dessus des arbres.
  couchant: {
    sunAzimuthDeg: 268,
    sunElevationDeg: 3.4,
    zenith: srgb(0x4a5f8c),
    horizon: srgb(0xd9a184),
    hemi: { sky: 0xb9a6c4, ground: 0x5a4538, intensity: 1.35 },
    sun: { color: 0xff9a4d, intensity: 2.6 },
    envIntensity: 0.2,
  },
};

/** Direction VERS le soleil, repère Three (x Est, y haut, z = −Nord). */
export function sunDirection(ambiance: Ambiance = 'jour'): THREE.Vector3 {
  const a = THREE.MathUtils.degToRad(SKY_MOODS[ambiance].sunAzimuthDeg);
  const e = THREE.MathUtils.degToRad(SKY_MOODS[ambiance].sunElevationDeg);
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e));
}

/** Remplace la couleur finale du ciel par un couchant (dégradé, disque solaire, bancs de nuages éclairés par-dessous). */
function paintSunset(mat: THREE.ShaderMaterial): void {
  mat.fragmentShader = mat.fragmentShader.replace(
    'gl_FragColor = vec4( texColor, 1.0 );',
    /* glsl */ `
      float h = max( direction.y, 0.0 );
      float az = max( dot( normalize( direction.xz ), normalize( vSunDirection.xz ) ), -1.0 );
      float near = pow( az * 0.5 + 0.5, 5.0 );
      vec3 low = mix( vec3( 0.50, 0.30, 0.40 ), vec3( 1.70, 0.52, 0.10 ), near );
      vec3 mid = mix( vec3( 0.34, 0.27, 0.46 ), vec3( 1.05, 0.44, 0.27 ), near );
      vec3 up = mix( vec3( 0.16, 0.20, 0.42 ), vec3( 0.36, 0.30, 0.46 ), near );
      vec3 top = vec3( 0.06, 0.11, 0.29 );
      vec3 c = mix( low, mid, smoothstep( 0.0, 0.16, h ) );
      c = mix( c, up, smoothstep( 0.12, 0.36, h ) );
      c = mix( c, top, smoothstep( 0.32, 0.85, h ) );
      float ang = acos( clamp( cosTheta, -1.0, 1.0 ) );
      // Nuages en bancs allongés (projection sur un plafond plat), liseré doré vers le soleil.
      vec2 cp = direction.xz / ( h + 0.10 );
      vec2 q = vec2( dot( cp, normalize( vSunDirection.xz ) ) * 1.5, dot( cp, vec2( -vSunDirection.z, vSunDirection.x ) ) * 0.55 );
      float f = fbm( q + 4.2, 1.7 ) * 0.6 + fbm( q * 3.1 + 9.0, 0.6 ) * 0.22;
      float dens = smoothstep( 0.05, 0.62, f ) * smoothstep( 0.05, 0.14, h ) * ( 1.0 - smoothstep( 0.55, 0.9, h ) );
      float rim = dens * ( 1.0 - dens ) * 4.0;
      vec3 lit = mix( vec3( 0.62, 0.30, 0.40 ), vec3( 1.9, 0.62, 0.20 ), pow( az * 0.5 + 0.5, 3.0 ) * ( 1.0 - 0.6 * smoothstep( 0.1, 0.6, h ) ) );
      vec3 shade2 = mix( vec3( 0.20, 0.17, 0.30 ), vec3( 0.46, 0.22, 0.27 ), near );
      c = mix( c, mix( shade2, lit, clamp( rim * 0.75 + 0.2, 0.0, 1.0 ) ), dens * 0.8 );
      c += vec3( 1.6, 0.62, 0.14 ) * exp( -ang * 9.0 ) + vec3( 2.4, 1.2, 0.35 ) * exp( -ang * 34.0 );
      c = mix( c, vec3( 9.0, 4.6, 1.1 ), 1.0 - smoothstep( 0.0155, 0.0175, ang ) );
      gl_FragColor = vec4( c, 1.0 );`,
  );
}

export class SkyAndLight {
  readonly mood: SkyMood;
  readonly sunDir: THREE.Vector3;
  readonly sun: THREE.DirectionalLight;
  private readonly sky: Sky;
  private readonly hemi: THREE.HemisphereLight;
  private envTarget: THREE.WebGLRenderTarget | null = null;

  constructor(ambiance: Ambiance = 'jour') {
    this.mood = SKY_MOODS[ambiance];
    this.sunDir = sunDirection(ambiance);
    this.sky = new Sky();
    this.sky.scale.setScalar(9000);
    this.sky.name = 'ciel';
    const u = this.sky.material.uniforms;
    u.turbidity!.value = 3.2;
    u.rayleigh!.value = 1.4;
    u.mieCoefficient!.value = 0.004;
    u.mieDirectionalG!.value = 0.8;
    (u.sunPosition!.value as THREE.Vector3).copy(this.sunDir);

    if (ambiance === 'couchant') paintSunset(this.sky.material);

    const { hemi, sun } = this.mood;
    this.hemi = new THREE.HemisphereLight(hemi.sky, hemi.ground, hemi.intensity);
    this.sun = new THREE.DirectionalLight(sun.color, sun.intensity);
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
    scene.background = this.mood.horizon.clone();
    scene.fog = new THREE.FogExp2(this.mood.horizon.clone(), 0.00013);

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
    scene.environmentIntensity = this.mood.envIntensity;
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
