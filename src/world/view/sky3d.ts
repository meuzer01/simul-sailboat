/**
 * Ciel (modèle de Preetham), soleil, lumières, brume et carte d'environnement
 * (reflets du ciel sur les matériaux PBR du voilier).
 */
import * as THREE from 'three';
import { Sky } from 'three/addons/objects/Sky.js';
import type { RenderContext } from '@/contracts';
import type { Ambiance, Weather } from '@/settings/gameSettings';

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
  /** Densité de la brume (FogExp2) : plus elle est forte, moins on voit loin. */
  fogDensity: number;
  /** Eau sous un ciel couvert : couleur du fond et éclat du ciel reflété (absent = plein soleil). */
  water?: { deep: number; glow: number };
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
    fogDensity: 0.00013,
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
    fogDensity: 0.00013,
  },
};

/** Ce que la météo change à l'ambiance : ciel couvert, soleil voilé (sans ombres), brume plus dense. */
const WEATHER_MOODS: Readonly<Record<Exclude<Weather, 'normal'>, Record<Ambiance, Omit<SkyMood, 'sunAzimuthDeg' | 'sunElevationDeg'>>>> = {
  // On devine à 200 m, on ne voit plus rien au-delà de 300 m environ.
  brouillard: {
    jour: {
      zenith: srgb(0xb9c4ca), horizon: srgb(0xc2cbd0),
      hemi: { sky: 0xe6edf2, ground: 0x8b949a, intensity: 2.9 }, sun: { color: 0xfff4e6, intensity: 1.1 },
      envIntensity: 0.25, fogDensity: 0.0066, water: { deep: 0x3c5460, glow: 1.9 },
    },
    couchant: {
      zenith: srgb(0xa98f8c), horizon: srgb(0xcba48c),
      hemi: { sky: 0xe8c4b0, ground: 0x7d6660, intensity: 2.4 }, sun: { color: 0xffa468, intensity: 1.2 },
      envIntensity: 0.25, fogDensity: 0.0066, water: { deep: 0x3c5460, glow: 1.9 },
    },
  },
  // Rideau de pluie : la rive s'estompe vers 1 km.
  pluie: {
    jour: {
      zenith: srgb(0x566069), horizon: srgb(0x7b868d),
      hemi: { sky: 0xb4c2cd, ground: 0x4a5250, intensity: 2.3 }, sun: { color: 0xdfe8f0, intensity: 0.7 },
      envIntensity: 0.16, fogDensity: 0.0013, water: { deep: 0x1c3c49, glow: 1.6 },
    },
    couchant: {
      zenith: srgb(0x443f50), horizon: srgb(0x7d6666),
      hemi: { sky: 0xa594a6, ground: 0x473c3c, intensity: 1.7 }, sun: { color: 0xff9a66, intensity: 0.8 },
      envIntensity: 0.16, fogDensity: 0.0013, water: { deep: 0x1c3c49, glow: 1.6 },
    },
  },
};

export function skyMood(ambiance: Ambiance, weather: Weather = 'normal'): SkyMood {
  const base = SKY_MOODS[ambiance];
  return weather === 'normal' ? base : { ...base, ...WEATHER_MOODS[weather][ambiance] };
}

/** Couleur de la brume pendant un éclair (affichée telle quelle, sRGB). */
const FLASH_FOG = srgb(0xdfe6f5);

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

/**
 * Ciel bouché. La brume de Three est mélangée APRÈS la conversion de couleur : le
 * ciel est donc peint à la fin du shader, dans la même couleur affichée (uMist),
 * pour que la rive se fonde dans le ciel sans ligne visible.
 */
function paintOvercast(mat: THREE.ShaderMaterial, weather: Exclude<Weather, 'normal'>, cover = false): void {
  Object.assign(mat.uniforms, {
    ...(cover ? { uCover: { value: 0 }, uFront: { value: new THREE.Vector2(0, -1) } } : {}),
    uMist: { value: new THREE.Vector3() },
    uFlash: { value: 0 },
    uFlashDir: { value: new THREE.Vector3(0, 0, -1) },
  });
  const paint = weather === 'brouillard'
    ? /* glsl */ `
      // Brouillard : voile uni, un peu plus lumineux en hauteur et autour du soleil deviné.
      float up = max( direction.y, 0.0 );
      vec3 c = uMist * ( 1.0 + 0.10 * smoothstep( 0.0, 0.8, up ) );
      c += vec3( 0.10, 0.09, 0.07 ) * pow( max( cosTheta, 0.0 ), 8.0 ) * smoothstep( 0.0, 0.25, up );`
    : /* glsl */ `
      // Orage : plafond de nuages bas et sombres qui défile, voilé par la pluie à l'horizon.
      float up = max( direction.y, 0.0 );
      vec2 cp = direction.xz / ( up + 0.16 ) + time * vec2( 0.008, 0.012 );
      float f = fbm( cp * 0.9 + 3.7, 1.3 ) * 0.6 + fbm( cp * 2.7 + 11.0, 0.7 ) * 0.25;
      float dark = mix( 0.88, 0.50, smoothstep( -0.45, 0.5, f ) ) - 0.10 * smoothstep( 0.3, 1.0, up );
      vec3 c = uMist * mix( 1.0, dark, smoothstep( 0.02, 0.24, up ) );
      // Éclair : les nuages s'allument de l'intérieur, surtout du côté de la foudre.
      float toward = pow( max( dot( direction, uFlashDir ), 0.0 ), 10.0 );
      c += vec3( 0.62, 0.68, 0.86 ) * uFlash * ( 0.10 + 0.75 * toward ) * ( 0.75 - 0.5 * f ) * smoothstep( 0.0, 0.2, up );`;
  mat.fragmentShader = mat.fragmentShader
    .replace('void main() {', (cover ? 'uniform float uCover;\nuniform vec2 uFront;\n' : '') + 'uniform vec3 uMist;\nuniform float uFlash;\nuniform vec3 uFlashDir;\nvoid main() {')
    .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>\n${paint}\ngl_FragColor = vec4( min( c, vec3( 1.0 ) ), ${cover ? COVER_GLSL : '1.0'} );`);
}

/** Le banc de nuages monte du côté d'où vient le vent, puis couvre tout le ciel. */
const COVER_GLSL = 'smoothstep( 0.0, 1.0, uCover * 1.7 - 0.7 * ( 0.5 - 0.5 * dot( direction.xz, uFront ) ) )';

export class SkyAndLight {
  readonly mood: SkyMood;
  readonly sunDir: THREE.Vector3;
  readonly sun: THREE.DirectionalLight;
  private readonly sky: Sky;
  private readonly hemi: THREE.HemisphereLight;
  private fog: THREE.FogExp2 | null = null;
  private envTarget: THREE.WebGLRenderTarget | null = null;
  private scene: THREE.Scene | null = null;
  /** Course « tempête » : plafond d'orage qui couvre peu à peu ce ciel, et son niveau (0..1). */
  private dome: Sky | null = null;
  private stormMood: SkyMood | null = null;
  private cover = 0;

  /**
   * `shadowPass` : garder la passe d'ombres même sous un ciel couvert (ombres d'intensité nulle).
   * Utile quand ce ciel en remplace un autre en cours de partie : le même jeu de lumières
   * évite à three de recompiler tous les matériaux du lac.
   */
  constructor(private readonly ambiance: Ambiance = 'jour', private readonly weather: Weather = 'normal', shadowPass = weather === 'normal') {
    this.mood = skyMood(ambiance, weather);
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

    if (weather !== 'normal') paintOvercast(this.sky.material, weather);
    else if (ambiance === 'couchant') paintSunset(this.sky.material);

    const { hemi, sun } = this.mood;
    this.hemi = new THREE.HemisphereLight(hemi.sky, hemi.ground, hemi.intensity);
    this.sun = new THREE.DirectionalLight(sun.color, sun.intensity);
    this.sun.castShadow = shadowPass;
    const s = this.sun.shadow;
    s.intensity = weather === 'normal' ? 1 : 0; // pas d'ombre nette sous un ciel couvert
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

  /** Prépare ce ciel et le met en place ; renvoie les objets à ajouter à la scène. */
  attach(ctx: RenderContext): THREE.Object3D[] {
    const { renderer } = ctx;
    renderer.toneMappingExposure = 0.62;
    this.fog = new THREE.FogExp2(this.mood.horizon.clone(), this.mood.fogDensity);
    this.syncMist();

    // Carte d'environnement calculée une fois depuis le ciel (sans disque solaire).
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    const envSky = new Sky();
    envSky.scale.setScalar(1000);
    const eu = envSky.material.uniforms;
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG'] as const) eu[k]!.value = this.sky.material.uniforms[k]!.value;
    (eu.sunPosition!.value as THREE.Vector3).copy(this.sunDir);
    if (eu.showSunDisc) eu.showSunDisc.value = false;
    if (this.weather === 'normal') envScene.add(envSky);
    else envScene.background = this.mood.horizon.clone(); // reflets gris d'un ciel couvert
    this.envTarget = pmrem.fromScene(envScene, 0, 1, 2000);
    pmrem.dispose();
    envSky.geometry.dispose();
    envSky.material.dispose();

    this.apply(ctx.scene);
    return this.objects;
  }

  get objects(): THREE.Object3D[] {
    return [this.sky, this.hemi, this.sun, this.sun.target];
  }

  /** Fond, brume et reflets de la scène (à refaire quand ce ciel revient à la place d'un autre). */
  apply(scene: THREE.Scene): void {
    this.scene = scene;
    scene.background = this.mood.horizon.clone();
    scene.fog = this.fog;
    scene.environment = this.envTarget?.texture ?? null;
    // Éclairage d'ambiance et reflets du ciel. Attention : three l'applique aussi aux
    // matériaux Lambert (éclairement diffus) ; une intensité forte délave le décor.
    scene.environmentIntensity = this.mood.envIntensity;
  }

  /** Le brouillard s'épaissit et s'éclaircit lentement (nappes) ; les nuages d'orage défilent. */
  private updateWeather(dt: number): void {
    const time = this.sky.material.uniforms.time!;
    time.value += dt;
    if (this.weather === 'brouillard' && this.fog) {
      const t = time.value as number;
      this.fog.density = this.mood.fogDensity * (1 + 0.14 * Math.sin(t * 0.11) + 0.08 * Math.sin(t * 0.047 + 1.3));
    }
  }

  /** Lumière et couleurs de l'orage qui arrive (course « tempête »). */
  get storm(): SkyMood {
    return (this.stormMood ??= skyMood(this.ambiance, 'pluie'));
  }

  /** Couvre ce ciel : `level` 0 = beau temps, 1 = orage ; `front` = relèvement d'où viennent les nuages (rad). */
  setCover(level: number, front: number): void {
    if (this.weather !== 'normal' || !this.fog || (level === this.cover && this.dome)) return;
    this.cover = level;
    if (!this.dome) {
      this.dome = new Sky();
      this.dome.name = 'ciel-orage';
      paintOvercast(this.dome.material, 'pluie', true);
      this.dome.material.transparent = true;
      this.dome.renderOrder = -10; // derrière la foudre, la pluie et l'écume
      this.sky.add(this.dome); // suit la caméra avec le ciel
    }
    this.dome.visible = level > 0;
    this.dome.material.uniforms.uCover!.value = level;
    (this.dome.material.uniforms.uFront!.value as THREE.Vector2).set(Math.sin(front), -Math.cos(front));
    const a = this.mood;
    const b = this.storm;
    const mix = (x: number, y: number): number => x + (y - x) * level;
    this.hemi.color.set(a.hemi.sky).lerp(new THREE.Color(b.hemi.sky), level);
    this.hemi.groundColor.set(a.hemi.ground).lerp(new THREE.Color(b.hemi.ground), level);
    this.hemi.intensity = mix(a.hemi.intensity, b.hemi.intensity);
    this.sun.color.set(a.sun.color).lerp(new THREE.Color(b.sun.color), level);
    this.sun.intensity = mix(a.sun.intensity, b.sun.intensity);
    this.sun.shadow.intensity = 1 - Math.min(1, 1.3 * level); // plus d'ombre nette sous les nuages
    this.fog.density = a.fogDensity * (b.fogDensity / a.fogDensity) ** level;
    this.fog.color.copy(a.horizon).lerp(b.horizon, level);
    if (this.scene) this.scene.environmentIntensity = mix(a.envIntensity, 0.08); // le reflet du ciel bleu s'éteint
    this.syncMist();
  }

  /** Éclair : `level` 0..1 (0 = éteint), `azimuth` = relèvement compas de la foudre (rad). */
  setLightning(level: number, azimuth: number): void {
    const covered = this.cover > 0 && this.dome !== null;
    if ((this.weather !== 'pluie' && !covered) || !this.fog) return;
    const u = (covered ? this.dome! : this.sky).material.uniforms;
    u.uFlash!.value = level;
    (u.uFlashDir!.value as THREE.Vector3).set(Math.sin(azimuth), 0.35, -Math.cos(azimuth)).normalize();
    const k = covered ? this.cover : 1;
    const mood = covered ? this.storm : this.mood;
    this.hemi.intensity = (this.mood.hemi.intensity + (mood.hemi.intensity - this.mood.hemi.intensity) * k) * (1 + 1.3 * level);
    this.fog.color.copy(this.mood.horizon).lerp(mood.horizon, k).lerp(FLASH_FOG, 0.4 * level);
    this.syncMist();
  }

  /** Couleur affichée de la brume → ciel. */
  private syncMist(): void {
    const mist = (this.dome ?? this.sky).material.uniforms.uMist;
    if (!mist || !this.fog) return;
    const c = this.fog.color.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    (mist.value as THREE.Vector3).set(c.r, c.g, c.b);
  }

  /** Le ciel et l'ombre portée suivent la caméra. */
  update(camera: THREE.Camera, dt = 0): void {
    this.sky.position.copy(camera.position);
    if (this.weather !== 'normal') this.updateWeather(dt);
    if (this.dome && this.cover > 0) this.dome.material.uniforms.time!.value += dt;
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
    this.dome?.geometry.dispose();
    this.dome?.material.dispose();
    this.sky.geometry.dispose();
    this.sky.material.dispose();
    this.envTarget?.dispose();
    this.sun.shadow.map?.dispose();
  }
}
