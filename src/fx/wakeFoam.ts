/**
 * Sillage d'écume du voilier, en bandes CONTINUES posées sur l'eau :
 *  - sillage central derrière le tableau arrière : large, turbulent, persistant ;
 *  - deux bras de la vague d'étrave, qui s'écartent en V (angle de Kelvin ≈ 19,5°).
 * (La moustache d'étrave et la bande d'écume le long de la coque sont dessinées
 * par src/fx/waterContact.ts, attachées au bateau.)
 *
 * Chaque bande est une suite d'échantillons fixes dans le repère monde (c'est le
 * bateau qui s'en éloigne, d'où la sensation de vitesse) ; ils s'élargissent et
 * se désagrègent en vieillissant. Texture d'écume procédurale (bruit fractal),
 * blanc éclatant compensé pour le tone mapping de la scène. Quantité, largeur
 * et persistance suivent la vitesse réelle du bateau : rien à l'arrêt.
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { boatToWorld } from '@/core/frame';
import { SEA_GLSL, stormSea } from '@/sea/stormSea';
import { clamp } from '@/core/units';
import type { SimState } from '@/sim/state';

/** Blanc de l'écume : > 1 pour rester blanc après le tone mapping ACES (exposition 0,62). */
export const FOAM_WHITE = 'vec3(3.1, 3.25, 3.4)';

/** Bruit de valeur + fbm, partagé par les shaders d'écume. */
export const FOAM_NOISE_GLSL = /* glsl */ `
  float fHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float fNoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(fHash(i), fHash(i + vec2(1, 0)), u.x), mix(fHash(i + vec2(0, 1)), fHash(i + vec2(1, 1)), u.x), u.y);
  }
  float fFbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 4; i++) { s += a * fNoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
    return s;
  }
`;

const vertexShader = /* glsl */ `
  attribute float aSide;
  attribute float aWidth;
  attribute float aAge;
  attribute float aAlpha;
  attribute vec2 aPerp;
  varying float vSide;
  varying float vAge;
  varying float vAlpha;
  varying vec2 vWorld;
  uniform float uHeight;
  ${SEA_GLSL}
  void main() {
    vec3 p = vec3(position.x, uHeight, position.z) + vec3(aPerp.x, 0.0, aPerp.y) * (aSide * 0.5 * aWidth);
    p.y += seaHeight(p.xz) + 0.05 * uSeaLevel;
    vSide = aSide;
    vAge = aAge;
    vAlpha = aAlpha;
    vWorld = p.xz;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  varying float vSide;
  varying float vAge;
  varying float vAlpha;
  varying vec2 vWorld;
  ${FOAM_NOISE_GLSL}
  void main() {
    // Bulles fines + amas : l'écume jeune est dense, elle se troue en vieillissant.
    float n = fFbm(vWorld * 0.7 + vec2(uTime * 0.03, 0.0)) * 0.6 + fFbm(vWorld * 3.1) * 0.4;
    float profile = 1.0 - abs(vSide);                 // 1 au centre de la bande, 0 au bord
    float thr = mix(0.36, 0.78, vAge);                // seuil qui monte avec l'âge : l'écume se troue
    float foam = smoothstep(thr, thr + 0.13, n * 0.9 + profile * 0.3 - 0.08);
    float a = foam * vAlpha * smoothstep(0.0, 0.35, profile);
    if (a < 0.01) discard;
    // Légère ombre bleutée dans les creux de l'écume vieillissante.
    vec3 col = mix(vec3(0.55, 0.7, 0.8), ${FOAM_WHITE}, clamp(foam * (1.0 - vAge * 0.5), 0.0, 1.0));
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface TrailParams {
  capacity: number;
  /** Largeur à la naissance et en fin de vie (m), à pleine vitesse. */
  w0: number;
  w1: number;
  /** Durée de vie à pleine vitesse (s). */
  life: number;
  /** Opacité max. */
  alpha: number;
}

/** Une bande d'écume continue : échantillons qui vieillissent, s'élargissent et dérivent. */
class FoamTrail {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly x: Float32Array;
  private readonly y: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly age: Float32Array;
  private readonly life: Float32Array;
  private readonly k: Float32Array; // intensité à l'émission (0..1)
  private n = 0;
  private readonly pos: Float32Array;
  private readonly perp: Float32Array;
  private readonly width: Float32Array;
  private readonly ageA: Float32Array;
  private readonly alphaA: Float32Array;

  constructor(private readonly p: TrailParams, material: THREE.ShaderMaterial) {
    const c = p.capacity;
    this.x = new Float32Array(c);
    this.y = new Float32Array(c);
    this.vx = new Float32Array(c);
    this.vy = new Float32Array(c);
    this.age = new Float32Array(c);
    this.life = new Float32Array(c);
    this.k = new Float32Array(c);
    this.pos = new Float32Array(c * 6);
    this.perp = new Float32Array(c * 4);
    this.width = new Float32Array(c * 2);
    this.ageA = new Float32Array(c * 2);
    this.alphaA = new Float32Array(c * 2);
    const side = new Float32Array(c * 2);
    const index: number[] = [];
    for (let i = 0; i < c; i++) {
      side[i * 2] = -1;
      side[i * 2 + 1] = 1;
      if (i < c - 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    this.geo.setIndex(index);
    const dyn = (a: Float32Array, s: number): THREE.BufferAttribute => new THREE.BufferAttribute(a, s).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', dyn(this.pos, 3));
    this.geo.setAttribute('aPerp', dyn(this.perp, 2));
    this.geo.setAttribute('aWidth', dyn(this.width, 1));
    this.geo.setAttribute('aAge', dyn(this.ageA, 1));
    this.geo.setAttribute('aAlpha', dyn(this.alphaA, 1));
    this.geo.setAttribute('aSide', new THREE.BufferAttribute(side, 1));
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  clear(): void {
    this.n = 0;
    this.geo.setDrawRange(0, 0);
  }

  get count(): number {
    return this.n;
  }

  /** Ajoute un échantillon en tête. `k` : intensité (vitesse) 0..1. */
  push(x: number, y: number, vx: number, vy: number, k: number): void {
    if (this.n >= this.p.capacity) this.dropOldest(1);
    const i = this.n++;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.age[i] = 0;
    this.life[i] = this.p.life * (0.35 + 0.65 * k);
    this.k[i] = k;
  }

  /** Retire l'échantillon le plus récent. */
  popHead(): void {
    if (this.n > 0) this.n--;
  }

  simulate(dt: number): void {
    const damp = Math.exp(-dt / 3);
    for (let i = 0; i < this.n; i++) {
      this.age[i]! += dt;
      this.x[i]! += this.vx[i]! * dt;
      this.y[i]! += this.vy[i]! * dt;
      this.vx[i]! *= damp;
      this.vy[i]! *= damp;
    }
    // Les plus vieux sont en tête de tableau.
    let dead = 0;
    while (dead < this.n && this.age[dead]! >= this.life[dead]!) dead++;
    if (dead > 0) this.dropOldest(dead);
  }

  upload(): void {
    const n = this.n;
    for (let i = 0; i < n; i++) {
      const ip = Math.max(0, i - 1);
      const inx = Math.min(n - 1, i + 1);
      let tx = this.x[inx]! - this.x[ip]!;
      let tz = -(this.y[inx]! - this.y[ip]!);
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const t = clamp(this.age[i]! / this.life[i]!, 0, 1);
      const k = this.k[i]!;
      const w = (this.p.w0 + (this.p.w1 - this.p.w0) * Math.sqrt(t)) * (0.45 + 0.55 * k);
      const a = this.p.alpha * k * (1 - t) ** 1.2;
      for (let s = 0; s < 2; s++) {
        const v = i * 2 + s;
        this.pos[v * 3] = this.x[i]!;
        this.pos[v * 3 + 1] = 0;
        this.pos[v * 3 + 2] = -this.y[i]!;
        this.perp[v * 2] = -tz;
        this.perp[v * 2 + 1] = tx;
        this.width[v] = w;
        this.ageA[v] = t;
        this.alphaA[v] = a;
      }
    }
    for (const name of ['position', 'aPerp', 'aWidth', 'aAge', 'aAlpha']) {
      const attr = this.geo.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * 2 * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.geo.setDrawRange(0, Math.max(0, n - 1) * 6);
  }

  private dropOldest(count: number): void {
    const c = Math.min(count, this.n);
    for (const arr of [this.x, this.y, this.vx, this.vy, this.age, this.life, this.k]) arr.copyWithin(0, c, this.n);
    this.n -= c;
  }

  dispose(): void {
    this.geo.dispose();
  }
}

/** Distance (m, parcours à l'écran) entre deux échantillons d'une bande. */
const SAMPLE_STEP = 0.7;

export class WakeFoam implements SceneOverlay {
  private readonly material: THREE.ShaderMaterial;
  private readonly stern: FoamTrail;
  private readonly arms: [FoamTrail, FoamTrail];
  private bowX = 4;
  private sternX = -3.9;
  private halfBeam = 1.43;
  private lastTime: number | null = null;
  private lastSample = { x: 0, y: 0 };
  private time = 0;

  constructor() {
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: { uHeight: { value: 0.035 }, uTime: { value: 0 }, ...stormSea.uniforms },
    });
    this.stern = new FoamTrail({ capacity: 600, w0: 1.6, w1: 7, life: 16, alpha: 0.95 }, this.material);
    this.arms = [
      new FoamTrail({ capacity: 400, w0: 0.7, w1: 2.6, life: 7, alpha: 0.85 }, this.material),
      new FoamTrail({ capacity: 400, w0: 0.7, w1: 2.6, life: 7, alpha: 0.85 }, this.material),
    ];
    this.stern.mesh.name = 'sillage';
    this.arms[0].mesh.name = 'vague-etrave-babord';
    this.arms[1].mesh.name = 'vague-etrave-tribord';
  }

  attach(ctx: RenderContext, specs: BoatSpecs): void {
    this.bowX = specs.geometry.bowX;
    this.sternX = specs.geometry.sternX;
    this.halfBeam = specs.beam / 2;
    ctx.scene.add(this.stern.mesh, this.arms[0].mesh, this.arms[1].mesh);
  }

  reset(): void {
    this.stern.clear();
    this.arms.forEach((a) => a.clear());
    this.lastTime = null;
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo): void {
    const visible = state.options.showWake;
    this.stern.mesh.visible = visible;
    this.arms.forEach((a) => (a.mesh.visible = visible));
    this.time += frame.frameDt;
    this.material.uniforms.uTime!.value = this.time;

    const now = state.simTime;
    const bx = boat.position.x;
    const by = boat.position.y;
    if (this.lastTime === null) {
      this.lastTime = now;
      this.lastSample = { x: bx, y: by };
    }
    const dt = clamp(now - this.lastTime, 0, 0.25);
    this.lastTime = now;
    if (dt <= 0) return; // pause : l'écume reste figée

    const moved = Math.hypot(bx - this.lastSample.x, by - this.lastSample.y);
    if (moved > 30) {
      // Saut (réinitialisation, téléportation) : on ne relie pas les bandes.
      this.stern.clear();
      this.arms.forEach((a) => a.clear());
      this.lastSample = { x: bx, y: by };
      return;
    }

    this.stern.simulate(dt);
    this.arms.forEach((a) => a.simulate(dt));

    const v = Math.abs(state.telemetry.speedThroughWater);
    const k0 = clamp((v - 0.35) / 3.0, 0, 1); // rien sous ~0,7 nd, plein vers 6,5 nd
    const k = k0 * k0 * (3 - 2 * k0);
    // Étalement latéral calé sur la vitesse À L'ÉCRAN (facteur de déplacement compris) :
    // l'angle du V reste ≈ 19,5° quel que soit le facteur.
    const vs = v * state.options.speedFactor;
    const h = boat.heading;
    const sternPt = boatToWorld(this.sternX + 0.2, 0, h);
    const bowPt = [-1, 1].map((side) => boatToWorld(this.bowX - 1.3, side * this.halfBeam * 0.55, h));
    const out = [-1, 1].map((side) => boatToWorld(-0.04 * vs, side * vs * 0.34, h));

    if (k > 0) {
      if (moved >= SAMPLE_STEP || this.stern.count === 0) {
        this.lastSample = { x: bx, y: by };
        this.stern.push(bx + sternPt.x, by + sternPt.y, boat.velocity.x * 0.08, boat.velocity.y * 0.08, k);
        for (let i = 0; i < 2; i++) this.arms[i]!.push(bx + bowPt[i]!.x, by + bowPt[i]!.y, out[i]!.x, out[i]!.y, k);
      }
      // Échantillon de tête toujours collé au bateau : la bande part bien du tableau et de l'étrave.
      this.stern.push(bx + sternPt.x, by + sternPt.y, 0, 0, k);
      for (let i = 0; i < 2; i++) this.arms[i]!.push(bx + bowPt[i]!.x, by + bowPt[i]!.y, 0, 0, k);
    }
    if (visible) {
      this.stern.upload();
      this.arms.forEach((a) => a.upload());
    }
    // On retire la tête provisoire (recréée à l'image suivante).
    if (k > 0) {
      this.stern.popHead();
      this.arms.forEach((a) => a.popHead());
    }
  }

  dispose(): void {
    this.stern.mesh.removeFromParent();
    this.arms.forEach((a) => a.mesh.removeFromParent());
    this.stern.dispose();
    this.arms.forEach((a) => a.dispose());
    this.material.dispose();
  }
}
