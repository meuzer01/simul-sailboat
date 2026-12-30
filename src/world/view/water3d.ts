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
import { SEA_GLSL, SEA_HALF, SEA_TRAINS, stormSea, type ShoreSampler } from '@/sea/stormSea';
import { waveExposure } from '../shelter';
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
  #ifdef SEA_PATCH
  ${SEA_GLSL}
  #endif
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    #ifdef SEA_PATCH
    world.y += seaHeight(world.xz);
    #endif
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
  uniform float uRainLevel;  // 0..1
  #endif

  #ifdef SEA
  ${SEA_GLSL}
  uniform vec2 uSeaDir;      // sens de propagation (x, z)
  // Pente des grandes vagues (xy) et hauteur relative de -1 à 1 (z), là même où le relief n'est plus creusé.
  vec3 seaSurface(vec2 p, float fp) {
    vec3 o = vec3(0.0);
    float total = 0.0;
    for (int i = 0; i < ${SEA_TRAINS.length}; i++) {
      vec2 k = uSeaWaves[i].xy;
      float a = uSeaWaves[i].z;
      float ph = dot(k, p - uSeaPivot) + uSeaWaves[i].w;
      float lambda = 6.2832 / length(k);
      float keep = 1.0 - smoothstep(lambda / 14.0, lambda / 5.0, fp);
      float e = 2.313 * exp(sin(ph) - 1.0);
      o.xy += k * (a * cos(ph) * e * keep);
      o.z += a * (e - 1.0774) * keep;
      total += a;
    }
    o.z /= total;
    return o * uSeaLevel * seaShore(p);
  }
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
    #ifdef SEA
    if (uSeaLevel > 0.0) {
      #ifndef SEA_PATCH
      // Le carré d'eau creusé (SEA_PATCH) prend la place du grand plan autour du bateau.
      vec2 hole = abs(p - uSeaPivot);
      if (max(hole.x, hole.y) < ${(SEA_HALF - 0.5).toFixed(1)}) discard;
      #endif
      // Pas d'eau DANS le bateau : une crête ne traverse pas le cockpit.
      vec2 hb = p - uBoat.xy;
      float hc = cos(uBoat.z), hs = sin(uBoat.z);
      vec2 hq = vec2(dot(hb, vec2(-hs, -hc)) - uBoatHull.w, dot(hb, vec2(hc, -hs))) / (uBoatHull.xy * vec2(0.9, 0.82));
      if (uBoat.w > 0.5 && pow(abs(hq.x), 2.6) + hq.y * hq.y < 1.0) discard;
    }
    #endif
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
    if (ringKeep * uRainLevel > 0.0) s += (rainRings(p, 0.62, 0.0) + rainRings(p, 0.41, 17.3) * 0.8) * 1.9 * ringKeep * uRainLevel;
    #endif
    #ifdef SEA
    vec3 sea = seaSurface(p, fp);
    s += sea.xy;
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
    #ifdef SEA
    // Crête éclairée par transparence, creux sombre.
    body = body * (1.0 + 0.45 * sea.z) + vec3(0.010, 0.050, 0.046) * max(sea.z, 0.0);
    #endif

    // Reflet du voilier : remplace le ciel reflété et masque le reflet du soleil.
    vec4 boat = boatReflection(vWorld, r);
    #ifdef SEA
    boat.a *= 1.0 - 0.75 * uSeaLevel; // une mer hachée ne reflète plus rien de net
    #endif
    boat.rgb = mix(boat.rgb, vec3(0.16, 0.10, 0.13), uSunset); // à contre-jour, reflet sombre
    sky = mix(sky, boat.rgb, boat.a);
    vec3 col = mix(body, sky, fres);
    // Reflet du soleil : là où les petites vagues sont filtrées, le point brillant
    // s'élargit et s'atténue (même énergie, plus de pixels isolés qui clignotent).
    float sharp = mix(260.0, 24.0, lost);
    float rs = max(dot(r, uSunDir), 0.0);
    float spec = pow(rs, sharp) * 3.0 * (sharp / 260.0) + pow(rs, 30.0) * 0.18;
    col += uSunColor * spec * (1.0 - boat.a);
    #ifdef SEA
    if (uSeaLevel > 0.0) {
      // Moutons sur les crêtes, et traînées d'écume étirées dans le lit du vent.
      vec2 fq = p - uRippleDrift;
      vec2 fl = vec2(dot(fq, uSeaDir), dot(fq, vec2(-uSeaDir.y, uSeaDir.x)));
      float foamKeep = 1.0 - smoothstep(0.05, 0.35, fp);
      float lump = noise(fl * vec2(0.055, 0.10) + 31.7);
      // Dentelle : bulles fines, amas et trous.
      vec2 fw = fl + 0.35 * vec2(noise(fl * 0.9), noise(fl * 0.9 + 7.7));
      float fine = noise(fw * vec2(0.8, 1.3)) * 0.42 + noise(fw * vec2(2.1, 3.0) + 5.1) * 0.32 + noise(fw * vec2(5.7, 7.1) + 2.3) * 0.26;
      float crest = sea.z + (lump - 0.5) * 1.3;
      float core = smoothstep(0.50, 1.05, crest);
      float cap = mix(core * 0.62, smoothstep(0.60 - 0.36 * core, 0.80 - 0.30 * core, fine) * smoothstep(0.44, 0.66, crest), foamKeep);
      float streak = smoothstep(0.62, 0.9, noise(fw * vec2(0.22, 1.1) + 9.3)) * mix(0.3, smoothstep(0.42, 0.72, fine), foamKeep) * 0.2;
      float white = clamp(cap * 0.86 + streak, 0.0, 0.88) * uSeaLevel * seaShore(p);
      col = mix(col, uSkyHorizon * 0.75 + vec3(0.62, 0.66, 0.70), white);
    }
    #endif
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
  /** Météo « forte pluie » : la mer est formée toute la partie. */
  private swell = false;
  /** Carré d'eau creusé de la mer formée (créé à la première). */
  private patch: { mesh: THREE.Mesh; material: THREE.ShaderMaterial } | null = null;
  private storm: Sea3dColors | null = null;
  private base: Sea3dColors | null = null;
  private readonly depth: ReturnType<typeof buildDepthTexture>;

  constructor(lake: ForetOrientLake, sunDir: THREE.Vector3, sky: Pick<SkyMood, 'zenith' | 'horizon' | 'water'>, ambiance: Ambiance = 'jour', weather: Weather = 'normal', private readonly cells = 160) {
    const b = lake.bounds;
    const margin = 200;
    const x0 = b.min.x - margin;
    const x1 = b.max.x + margin;
    const y0 = b.min.y - margin;
    const y1 = b.max.y + margin;

    this.depth = buildDepthTexture(lake, x0, y0, x1, y1);
    const depthTex = this.depth.texture;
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
          uRainLevel: { value: 1 },
          uSeaDir: { value: new THREE.Vector2(0, 1) },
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
    Object.assign(this.material.uniforms, stormSea.uniforms);
    stormSea.setShore(depthTex, this.material.uniforms.uDepthRect!.value as THREE.Vector4, this.depth.shore);

    // Plan subdivisé (mailles de ≈ 40 m) : sur deux triangles de 8 km, la position
    // interpolée au pixel perdait quelques centimètres de précision et « tremblait »
    // quand la caméra avance, ce qui faisait vibrer les vaguelettes.
    const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0, Math.ceil((x1 - x0) / 40), Math.ceil((y1 - y0) / 40)).rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.position.set((x0 + x1) / 2, 0, -(y0 + y1) / 2);
    this.mesh.name = 'lac';
    this.mesh.receiveShadow = false;
    this.setWeather(sky, ambiance, weather);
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
    if (this.patch) {
      this.patch.mesh.visible = this.swell || stormSea.level > 0;
      const pivot = stormSea.uniforms.uSeaPivot.value;
      this.patch.mesh.position.set(pivot.x - this.mesh.position.x, 0, pivot.y - this.mesh.position.z);
      const w = stormSea.uniforms.uSeaWaves.value[0]!;
      if (w.x !== 0 || w.y !== 0) (u.uSeaDir!.value as THREE.Vector2).set(w.x, w.y).normalize();
    }
    if (this.rain) u.uRainTime!.value = (u.uRainTime!.value + dt) % 600;
  }

  /** Couleurs de l'eau sous ce ciel ; ronds de pluie et houle seulement s'il pleut. */
  setWeather(sky: Pick<SkyMood, 'zenith' | 'horizon' | 'water'>, ambiance: Ambiance, weather: Weather): void {
    // Sous la brume ou la pluie, pas de soleil dans l'eau : ni reflet doré, ni point brillant.
    this.base = waterColors(sky, ambiance, weather);
    this.storm = null;
    this.paint(this.base, this.base, 0);
    this.material.uniforms.uRainLevel!.value = 1;
    this.swell = weather === 'pluie';
    this.setShader(this.swell, this.swell);
    if (this.swell) this.ensurePatch().visible = true;
  }

  /**
   * Course « tempête » : `level` 0..1 du temps affiché vers `sky` (l'orage). Le premier appel
   * prépare l'eau creusée ; `setWeather` ou `endStorm` rend l'eau habituelle.
   */
  setStorm(level: number, sky: SkyMood, ambiance: Ambiance): void {
    if (!this.base) return;
    this.storm ??= waterColors(sky, ambiance, 'pluie');
    this.ensurePatch();
    this.setShader(true, true);
    this.paint(this.base, this.storm, level);
    this.material.uniforms.uRainLevel!.value = rainLevel(level);
  }

  private ensurePatch(): THREE.Mesh {
    if (!this.patch) {
      const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, fog: true, defines: { RAIN: '', SEA: '', SEA_PATCH: '' } });
      material.uniforms = this.material.uniforms; // mêmes valeurs, au même objet
      const mesh = new THREE.Mesh(seaPatchGeometry(this.cells), material);
      mesh.name = 'lac-creuse';
      mesh.frustumCulled = false;
      mesh.visible = false;
      this.mesh.add(mesh);
      this.patch = { mesh, material };
    }
    return this.patch.mesh;
  }

  endStorm(): void {
    if (!this.storm || !this.base) return;
    this.storm = null;
    this.paint(this.base, this.base, 0);
    this.setShader(false, false);
    if (this.patch) this.patch.mesh.visible = false;
  }

  private setShader(rain: boolean, sea: boolean): void {
    if (rain === this.rain && sea === 'SEA' in this.material.defines) return;
    this.rain = rain;
    this.material.defines = { ...(rain ? { RAIN: '' } : {}), ...(sea ? { SEA: '' } : {}) };
    this.material.needsUpdate = true;
  }

  private paint(a: Sea3dColors, b: Sea3dColors, t: number): void {
    const u = this.material.uniforms;
    this.zenith.lerpColors(a.zenith, b.zenith, t);
    this.horizon.lerpColors(a.horizon, b.horizon, t);
    // Le soleil disparaît dès que les nuages le couvrent.
    (u.uSunColor!.value as THREE.Color).lerpColors(a.sun, b.sun, Math.min(1, 1.6 * t));
    (u.uDeep!.value as THREE.Color).lerpColors(a.deep, b.deep, t);
    u.uSunset!.value = a.sunset + (b.sunset - a.sunset) * t;
    this.setLightning(0);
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
    this.patch?.mesh.geometry.dispose();
    this.patch?.material.dispose();
  }
}

/** Couleurs de l'eau sous un ciel donné. */
interface Sea3dColors {
  zenith: THREE.Color;
  horizon: THREE.Color;
  sun: THREE.Color;
  deep: THREE.Color;
  sunset: number;
}

function waterColors(sky: Pick<SkyMood, 'zenith' | 'horizon' | 'water'>, ambiance: Ambiance, weather: Weather): Sea3dColors {
  const sunset = ambiance === 'couchant' && weather === 'normal';
  const glow = sky.water?.glow ?? 1;
  const sun = weather !== 'normal' ? new THREE.Color(0, 0, 0) : sunset ? new THREE.Color(2.4, 0.8, 0.16) : new THREE.Color(1, 0.95, 0.85);
  return {
    zenith: sky.zenith.clone().multiplyScalar(glow),
    horizon: sky.horizon.clone().multiplyScalar(glow),
    sun,
    deep: new THREE.Color().setHex(sky.water?.deep ?? 0x0c3346, THREE.SRGBColorSpace),
    sunset: sunset ? 1 : 0,
  };
}

/** La pluie ne tombe qu'une fois le ciel bien couvert. */
export const rainLevel = (storm: number): number => THREE.MathUtils.smoothstep(storm, 0.55, 1);

/** Carré d'eau à creuser : mailles fines au centre (≈ 0,5 m à 160 mailles), larges au bord où le relief s'efface. */
function seaPatchGeometry(cells: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(2, 2, cells, cells).rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const warp = (u: number): number => SEA_HALF * (0.27 * u + 0.73 * u * u * u);
  for (let i = 0; i < pos.count; i++) pos.setXYZ(i, warp(pos.getX(i)), 0, warp(pos.getZ(i)));
  return geo;
}

/** Texture profondeur / distance à la rive, échantillonnée tous les 20 m. */
function buildDepthTexture(lake: ForetOrientLake, x0: number, y0: number, x1: number, y1: number): { texture: THREE.DataTexture; shore: ShoreSampler } {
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
      data[o + 2] = d > 0 ? Math.round(waveExposure(p) * 255) : 0;
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  // Même lecture bilinéaire que la carte graphique, pour poser les bateaux sur l'eau.
  const at = (i: number, j: number, c: number): number => data[(Math.min(h - 1, Math.max(0, j)) * w + Math.min(w - 1, Math.max(0, i))) * 4 + c]! / 255;
  const shore: ShoreSampler = (x, z) => {
    const u = ((x - x0) / (x1 - x0)) * w - 0.5;
    const v = ((z + y1) / (y1 - y0)) * h - 0.5;
    const i = Math.floor(u);
    const j = Math.floor(v);
    const fu = u - i;
    const fv = v - j;
    const read = (c: number): number => (at(i, j, c) * (1 - fu) + at(i + 1, j, c) * fu) * (1 - fv) + (at(i, j + 1, c) * (1 - fu) + at(i + 1, j + 1, c) * fu) * fv;
    return { shore: read(1), open: read(2) };
  };
  return { texture: tex, shore };
}
