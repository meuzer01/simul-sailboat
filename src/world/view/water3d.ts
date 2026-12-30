/**
 * Surface du lac : petites vagues procédurales poussées par le vent (direction
 * et force lues dans le WindSample), risées plus sombres qui défilent, reflet
 * du ciel (Fresnel), reflet du soleil, eau turquoise sur les hauts-fonds.
 *
 * Pédagogie : l'aspect de l'eau suit le vent réel, comme sur un vrai plan
 * d'eau où l'on « lit » les risées. Le mouvement est calculé dans waterMotion.ts,
 * l'aspect choisi dans WATER_LOOKS.
 */
import * as THREE from 'three';
import type { WindSample } from '@/contracts';
import type { Ambiance, Weather } from '@/settings/gameSettings';
import type { SkyMood } from './sky3d';
import type { ForetOrientLake } from '../foretOrientLake';
import { FAN_ANGLE, FIRST_WAVENUMBER, OCTAVES, WAVENUMBER_RATIO, WaterMotion } from './waterMotion';

/** Aspect de l'eau : coefficients appliqués aux vagues, aux micro-rides et aux risées. */
interface WaterLook {
  /** Amplitude des micro-rides. */
  ripples: number;
  /** Contraste des risées : vagues plus creusées et eau plus sombre sous la risée. */
  gusts: number;
  /** Amplitude des vagues courtes par rapport aux longues. */
  shortWaves: number;
}

export const WATER_LOOKS = {
  /** Choisi par fab : rides nettes et risées sombres, le vent se lit bien sur l'eau. */
  risees: { ripples: 1.9, gusts: 2.6, shortWaves: 1.08 },
  /** Gardé de côté à la demande de fab : l'aspect d'origine, plus uniforme. */
  stable: { ripples: 1, gusts: 1, shortWaves: 1 },
} as const satisfies Record<string, WaterLook>;

const LOOK: WaterLook = WATER_LOOKS.risees;

const glslFloat = (v: number): string => v.toFixed(4);

const vertexShader = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  #include <logdepthbuf_pars_vertex>
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vec4 mvPosition = viewMatrix * world;
    gl_Position = projectionMatrix * mvPosition;
    #include <logdepthbuf_vertex>
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  #include <logdepthbuf_pars_fragment>
  uniform float uWindSpeed;  // m/s
  // Mouvement de l'eau, avancé pas à pas par WaterMotion (plan x, z Three).
  uniform vec2 uPivot;
  uniform vec2 uGustDrift;
  uniform vec2 uRippleDrift;
  uniform vec2 uWaveDir;
  uniform float uWavePhases[${OCTAVES}];
  uniform vec2 uNextWaveDir;
  uniform float uNextWavePhases[${OCTAVES}];
  uniform float uWaveFade;   // 0 = train actuel seul, 0..1 = fondu vers le suivant
  uniform vec3 uLook;        // micro-rides, contraste des risées, vagues courtes (WATER_LOOKS)
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunset;     // 1 = coucher de soleil
  uniform vec3 uSkyZenith;
  uniform vec3 uSkyHorizon;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform sampler2D uDepthTex;
  uniform vec4 uDepthRect;   // x0, z0, largeur, profondeur (repère Three)
  // Voilier à refléter (fourni par src/fx/waterContact.ts) : x, z (Three), lacet, actif (0/1).
  uniform vec4 uBoat;
  uniform vec4 uBoatHull;    // demi-longueur, demi-largeur, hauteur, décalage avant du centre
  uniform vec4 uBoatSail;    // x avant min, x avant max, hauteur basse, hauteur haute (repère bateau)
  varying vec3 vWorld;

  #ifdef RAIN
  uniform float uRainTime;
  #endif

  // Intersection rayon / boîte alignée (slab). Renvoie la distance d'entrée, ou -1.
  float hitBox(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
    vec3 inv = 1.0 / rd;
    vec3 t0 = (bmin - ro) * inv;
    vec3 t1 = (bmax - ro) * inv;
    vec3 tmin = min(t0, t1);
    vec3 tmax = max(t0, t1);
    float tn = max(max(tmin.x, tmin.y), tmin.z);
    float tf = min(min(tmax.x, tmax.y), tmax.z);
    return (tf > max(tn, 0.0)) ? tn : -1.0;
  }

  // Reflet du voilier : 0 = rien, sinon couleur dans rgb et couverture dans a.
  vec4 boatReflection(vec3 p, vec3 r) {
    if (uBoat.w < 0.5) return vec4(0.0);
    vec2 d = p.xz - uBoat.xy;
    if (dot(d, d) > 3600.0) return vec4(0.0);
    // Repère bateau : avant = (−sin yaw, −cos yaw) en (x, z) Three, tribord = (cos yaw, −sin yaw).
    float c = cos(uBoat.z), s = sin(uBoat.z);
    vec2 fwd = vec2(-s, -c);
    vec2 stb = vec2(c, -s);
    vec3 ro = vec3(dot(d, fwd), 0.0, dot(d, stb));
    vec3 rd = vec3(dot(r.xz, fwd), r.y, dot(r.xz, stb));
    float h = hitBox(ro, rd, vec3(uBoatHull.w - uBoatHull.x, 0.0, -uBoatHull.y), vec3(uBoatHull.w + uBoatHull.x, uBoatHull.z, uBoatHull.y));
    if (h >= 0.0) return vec4(0.62, 0.66, 0.70, 1.0);
    float sl = hitBox(ro, rd, vec3(uBoatSail.x, uBoatSail.z, -0.6), vec3(uBoatSail.y, uBoatSail.w, 0.6));
    if (sl >= 0.0) {
      // Voilure triangulaire : plus étroite vers le haut.
      vec3 q = ro + rd * sl;
      float k = (q.y - uBoatSail.z) / (uBoatSail.w - uBoatSail.z);
      float front = mix(uBoatSail.x, uBoatSail.y - 0.6, k);
      if (q.x > front - 0.3) return vec4(0.7, 0.72, 0.75, 0.8);
    }
    return vec4(0.0);
  }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  // Somme de vagues courtes en éventail autour de la direction dir : renvoie la pente (dh/dx, dh/dz).
  // Anti-moirage : chaque octave s'efface quand sa longueur d'onde devient plus petite que
  // quelques pixels à l'écran (fp = taille du pixel au sol, en m). La part de pente perdue
  // est renvoyée dans lost pour élargir le reflet du soleil (rugosité équivalente).
  vec2 waves(vec2 p, vec2 dir, float phases[${OCTAVES}], float amp, float fp, out float lost) {
    vec2 slope = vec2(0.0);
    float a = amp;
    float k = ${glslFloat(FIRST_WAVENUMBER)};
    float total = 0.0;
    float kept = 0.0;
    for (int i = 0; i < ${OCTAVES}; i++) {
      float ang = (float(i) - ${glslFloat((OCTAVES - 1) / 2)}) * ${glslFloat(FAN_ANGLE)};
      vec2 d = vec2(dir.x * cos(ang) - dir.y * sin(ang), dir.x * sin(ang) + dir.y * cos(ang));
      float ph = dot(d, p - uPivot) * k + phases[i];
      float lambda = 6.2832 / k;
      float keep = 1.0 - smoothstep(lambda / 16.0, lambda / 6.0, fp);
      slope += d * (a * k * cos(ph) * keep);
      total += a * k;
      kept += a * k * keep;
      a *= 0.72 * uLook.z;
      k *= ${glslFloat(WAVENUMBER_RATIO)};
    }
    lost = total > 0.0 ? 1.0 - kept / total : 0.0;
    return slope;
  }

  #ifdef RAIN
  // Impacts de gouttes : un rond qui s'élargit et s'efface par case, chaque fois ailleurs dans la case.
  vec2 rainRings(vec2 p, float cell, float seed) {
    vec2 q = p / cell + seed;
    vec2 id = floor(q);
    float h = hash(id + seed);
    float t = uRainTime * (1.3 + 0.5 * h) + h * 7.0;
    float age = fract(t);
    vec2 k = id + floor(t) * 1.37;
    vec2 d = q - id - 0.5 - (vec2(hash(k), hash(k + 5.2)) - 0.5) * 0.45;
    float r = length(d) + 1e-4;
    float x = (r - age * 0.27) / 0.045;
    return d / r * x * exp(-x * x) * (1.0 - age) * (1.0 - age);
  }
  #endif

  void main() {
    #include <logdepthbuf_fragment>
    vec2 p = vWorld.xz;
    float wind = clamp(uWindSpeed / 8.0, 0.05, 1.6);
    // Risées : taches de vent plus fort qui glissent lentement sous le vent.
    vec2 g = p - uGustDrift;
    float gust = smoothstep(0.45, 0.8, noise(g / 90.0) * 0.65 + noise(g / 23.0) * 0.35);
    float amp = 0.035 * wind * (0.7 + 0.8 * gust * uLook.y);
    // Taille au sol d'un pixel (m) : grande au loin et en angle rasant.
    float fp = max(length(dFdx(p)), length(dFdy(p)));
    float lost;
    vec2 s = waves(p, uWaveDir, uWavePhases, amp, fp, lost);
    if (uWaveFade > 0.0) {
      // Le vent a tourné : fondu à énergie constante vers le nouveau train de vagues.
      s = s * sqrt(1.0 - uWaveFade) + waves(p, uNextWaveDir, uNextWavePhases, amp, fp, lost) * sqrt(uWaveFade);
    }
    // Micro-rides de bruit (période ≈ 1,1 m), effacées dès qu'elles passent sous ~4 pixels.
    vec2 q = (p - uRippleDrift) * 0.9;
    float microKeep = 1.0 - smoothstep(0.07, 0.2, fp);
    s += (vec2(noise(q + 13.1), noise(q - 7.3)) - 0.5) * 0.09 * wind * uLook.x * microKeep;
    lost = mix(lost, 1.0, (1.0 - microKeep) * 0.3);
    #ifdef RAIN
    // Ronds de pluie près de la caméra ; au loin, l'eau criblée perd seulement ses reflets nets.
    float ringKeep = 1.0 - smoothstep(0.03, 0.14, fp);
    if (ringKeep > 0.0) s += (rainRings(p, 0.62, 0.0) + rainRings(p, 0.41, 17.3) * 0.8) * 1.9 * ringKeep;
    #endif
    vec3 n = normalize(vec3(-s.x, 1.0, -s.y));

    vec3 v = normalize(cameraPosition - vWorld);

    vec3 r = reflect(-v, n);
    r.y = abs(r.y);
    vec3 sky = mix(uSkyHorizon, uSkyZenith, pow(clamp(r.y, 0.0, 1.0), 0.45));
    // Couchant : le ciel reflété est doré du côté du soleil, plus sombre à l'opposé.
    float toSun = max(dot(normalize(r.xz + 1e-5), normalize(uSunDir.xz)), 0.0);
    sky = mix(sky, sky * vec3(1.0, 0.72, 0.55) + vec3(0.85, 0.26, 0.02) * pow(toSun, 6.0) * exp(-r.y * 3.5), uSunset);
    float fres = 0.02 + 0.98 * pow(1.0 - max(dot(n, v), 0.0), 5.0);

    vec2 uv = (p - uDepthRect.xy) / uDepthRect.zw;
    vec2 dt = texture2D(uDepthTex, uv).rg; // r = profondeur/8 m, g = distance à la rive/120 m
    float shallow = 1.0 - smoothstep(0.0, 0.55, dt.r);
    vec3 body = mix(uDeep, uShallow, shallow * 0.8);
    body *= 0.85 + 0.25 * (1.0 - gust) - 0.32 * gust * (uLook.y - 1.0);  // les risées assombrissent l'eau

    // Reflet du voilier : remplace le ciel reflété et masque le reflet du soleil.
    vec4 boat = boatReflection(vWorld, r);
    boat.rgb = mix(boat.rgb, vec3(0.16, 0.10, 0.13), uSunset); // à contre-jour, reflet sombre
    sky = mix(sky, boat.rgb, boat.a);
    vec3 col = mix(body, sky, fres);
    // Reflet du soleil : là où les petites vagues sont filtrées, le point brillant
    // s'élargit et s'atténue (même énergie, plus de pixels isolés qui clignotent).
    float sharp = mix(260.0, 24.0, lost);
    float rs = max(dot(r, uSunDir), 0.0);
    float spec = pow(rs, sharp) * 3.0 * (sharp / 260.0) + pow(rs, 30.0) * 0.18;
    col += uSunColor * spec * (1.0 - boat.a);
    // Liseré clair au ras de la rive.
    col = mix(col, vec3(0.75, 0.78, 0.7), (1.0 - smoothstep(0.0, 0.025, dt.g)) * 0.35);

    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class LakeWater {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly motion = new WaterMotion();
  private readonly zenith = new THREE.Color();
  private readonly horizon = new THREE.Color();
  private rain = false;

  constructor(lake: ForetOrientLake, sunDir: THREE.Vector3, sky: Pick<SkyMood, 'zenith' | 'horizon' | 'water'>, ambiance: Ambiance = 'jour', weather: Weather = 'normal') {
    const b = lake.bounds;
    const margin = 200;
    const x0 = b.min.x - margin;
    const x1 = b.max.x + margin;
    const y0 = b.min.y - margin;
    const y1 = b.max.y + margin;

    const depthTex = buildDepthTexture(lake, x0, y0, x1, y1);
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      fog: true,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        {
          uWindSpeed: { value: 3 },
          uPivot: { value: new THREE.Vector2() },
          uGustDrift: { value: new THREE.Vector2() },
          uRippleDrift: { value: new THREE.Vector2() },
          uWaveDir: { value: new THREE.Vector2(0, 1) },
          uWavePhases: { value: new Array<number>(OCTAVES).fill(0) },
          uNextWaveDir: { value: new THREE.Vector2(0, 1) },
          uNextWavePhases: { value: new Array<number>(OCTAVES).fill(0) },
          uWaveFade: { value: 0 },
          uLook: { value: new THREE.Vector3(LOOK.ripples, LOOK.gusts, LOOK.shortWaves) },
          uSunDir: { value: sunDir.clone() },
          uSunColor: { value: new THREE.Color() }, // couleurs du temps qu'il fait : setWeather
          uRainTime: { value: 0 },
          uSunset: { value: 0 },
          uSkyZenith: { value: new THREE.Color() },
          uSkyHorizon: { value: new THREE.Color() },
          uDeep: { value: new THREE.Color() },
          uShallow: { value: new THREE.Color().setHex(0x3f8f86, THREE.SRGBColorSpace) },
          uDepthTex: { value: depthTex },
          // Rectangle en coordonnées Three (x, z = −Nord) : z0 = −y1.
          uDepthRect: { value: new THREE.Vector4(x0, -y1, x1 - x0, y1 - y0) },
          uBoat: { value: new THREE.Vector4(0, 0, 0, 0) },
          uBoatHull: { value: new THREE.Vector4(3.9, 1.3, 0.9, 0) },
          uBoatSail: { value: new THREE.Vector4(-3, 2, 1, 11) },
        },
      ]),
    });
    // Les uniformes fusionnés clonent la texture : on remet l'original.
    this.material.uniforms.uDepthTex!.value = depthTex;
    this.setWeather(sky, ambiance, weather);

    // Plan subdivisé (mailles de ≈ 40 m) : sur deux triangles de 8 km, la position
    // interpolée au pixel perdait quelques centimètres de précision et « tremblait »
    // quand la caméra avance, ce qui faisait vibrer les vaguelettes.
    const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0, Math.ceil((x1 - x0) / 40), Math.ceil((y1 - y0) / 40)).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
    this.mesh.name = 'lac';
    this.mesh.receiveShadow = false;
  }

  /** Avance l'eau de `dt` secondes ; `eye` = position de la caméra (Three). */
  update(dt: number, wind: Readonly<WindSample>, eye: Readonly<THREE.Vector3>): void {
    const m = this.motion;
    // Vecteur vent monde (x Est, y Nord) → plan Three (x, z = −Nord).
    m.step(dt, { x: wind.velocity.x, y: -wind.velocity.y }, { x: eye.x, y: eye.z });
    const u = this.material.uniforms;
    u.uWindSpeed!.value = m.windSpeed;
    (u.uPivot!.value as THREE.Vector2).copy(m.pivot);
    (u.uGustDrift!.value as THREE.Vector2).copy(m.gustDrift);
    (u.uRippleDrift!.value as THREE.Vector2).copy(m.rippleDrift);
    (u.uWaveDir!.value as THREE.Vector2).copy(m.current.dir);
    u.uWavePhases!.value = m.current.phases;
    (u.uNextWaveDir!.value as THREE.Vector2).copy(m.next.dir);
    u.uNextWavePhases!.value = m.next.phases;
    u.uWaveFade!.value = m.fade;
    if (this.rain) u.uRainTime!.value = (u.uRainTime!.value + dt) % 600;
  }

  /** Couleurs de l'eau sous ce ciel ; ronds de pluie seulement s'il pleut. */
  setWeather(sky: Pick<SkyMood, 'zenith' | 'horizon' | 'water'>, ambiance: Ambiance, weather: Weather): void {
    // Sous la brume ou la pluie, pas de soleil dans l'eau : ni reflet doré, ni point brillant.
    const sunset = ambiance === 'couchant' && weather === 'normal';
    const glow = sky.water?.glow ?? 1;
    this.zenith.copy(sky.zenith).multiplyScalar(glow);
    this.horizon.copy(sky.horizon).multiplyScalar(glow);
    const u = this.material.uniforms;
    const sun = u.uSunColor!.value as THREE.Color;
    if (weather !== 'normal') sun.setRGB(0, 0, 0);
    else if (sunset) sun.setRGB(2.4, 0.8, 0.16);
    else sun.setRGB(1, 0.95, 0.85);
    u.uSunset!.value = sunset ? 1 : 0;
    (u.uDeep!.value as THREE.Color).setHex(sky.water?.deep ?? 0x0c3346, THREE.SRGBColorSpace);
    this.setLightning(0);
    const rain = weather === 'pluie';
    if (rain === this.rain) return;
    this.rain = rain;
    this.material.defines = rain ? { RAIN: '' } : {};
    this.material.needsUpdate = true;
  }

  /** Éclair : le ciel reflété s'illumine (level 0..1). */
  setLightning(level: number): void {
    const u = this.material.uniforms;
    (u.uSkyZenith!.value as THREE.Color).copy(this.zenith).multiplyScalar(1 + 2.2 * level);
    (u.uSkyHorizon!.value as THREE.Color).copy(this.horizon).multiplyScalar(1 + 1.4 * level);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Texture profondeur / distance à la rive, échantillonnée tous les 20 m. */
function buildDepthTexture(lake: ForetOrientLake, x0: number, y0: number, x1: number, y1: number): THREE.DataTexture {
  const cell = 20;
  const w = Math.ceil((x1 - x0) / cell);
  const h = Math.ceil((y1 - y0) / cell);
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    // Ligne 0 de la texture = v = 0 = z0 = −y1 (Nord) : on parcourt du Nord au Sud.
    const y = y1 - (j + 0.5) * cell;
    for (let i = 0; i < w; i++) {
      const p = { x: x0 + (i + 0.5) * cell, y };
      const d = lake.naturalShoreDistance(p);
      const depth = d > 0 ? lake.depthFromShoreDistance(p, d) : 0;
      const o = (j * w + i) * 4;
      data[o] = Math.round(Math.min(1, depth / 8) * 255);
      data[o + 1] = Math.round(Math.min(1, Math.max(0, d) / 120) * 255);
      data[o + 2] = 0;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}
