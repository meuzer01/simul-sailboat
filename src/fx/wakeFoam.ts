/**
 * Écume du voilier : particules d'écume posées à plat sur l'eau, émises
 *  - à l'arrière (sillage qui s'élargit et persiste),
 *  - à l'étrave (vague d'étrave qui s'écarte des deux côtés, en V),
 *  - le long de la coque (bouillonnement contre les flancs).
 * La quantité et la persistance suivent la vitesse surface réelle du bateau :
 * rien à l'arrêt, un sillage marqué vers 6-7 nœuds. Les particules restent
 * fixes dans le repère monde : c'est le bateau qui s'en éloigne, d'où la
 * sensation de vitesse. Un seul appel de dessin (géométrie instanciée).
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { boatToWorld } from '@/core/frame';
import { clamp } from '@/core/units';
import type { SimState } from '@/sim/state';

const MAX = 5000;
const HEIGHT = 0.04;

const vertexShader = /* glsl */ `
  attribute vec3 iPos;   // x, z (Three), taille (m)
  attribute vec2 iData;  // opacité, graine
  varying vec2 vUv;
  varying vec2 vData;
  uniform float uHeight;
  void main() {
    float ang = iData.y * 6.2831853;
    vec2 q = vec2(cos(ang) * position.x - sin(ang) * position.z, sin(ang) * position.x + cos(ang) * position.z);
    vec3 p = vec3(iPos.x + q.x * iPos.z, uHeight, iPos.y + q.y * iPos.z);
    vUv = position.xz + 0.5;
    vData = iData;
    gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vUv;
  varying vec2 vData;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float d = length(c);
    if (d > 1.0) discard;
    vec2 o = vec2(vData.y * 37.0, vData.y * 11.0);
    float n = noise(vUv * 5.0 + o) * 0.6 + noise(vUv * 12.0 - o) * 0.4;
    // Écume « en dentelle » : des bulles plus nettes au centre, effilochées au bord.
    float body = smoothstep(1.0, 0.35, d);
    float lace = smoothstep(0.35, 0.7, n + body * 0.35);
    float a = body * lace * vData.x;
    if (a < 0.01) discard;
    gl_FragColor = vec4(0.93, 0.96, 1.0, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class WakeFoam implements SceneOverlay {
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly iPos = new Float32Array(MAX * 3);
  private readonly iData = new Float32Array(MAX * 2);

  // Particules (structure de tableaux).
  private readonly px = new Float32Array(MAX);
  private readonly py = new Float32Array(MAX);
  private readonly vx = new Float32Array(MAX);
  private readonly vy = new Float32Array(MAX);
  private readonly age = new Float32Array(MAX);
  private readonly life = new Float32Array(MAX);
  private readonly s0 = new Float32Array(MAX);
  private readonly s1 = new Float32Array(MAX);
  private readonly a0 = new Float32Array(MAX);
  private readonly seed = new Float32Array(MAX);
  private count = 0;

  private bowX = 4;
  private sternX = -3.9;
  private halfBeam = 1.43;
  private lastTime: number | null = null;
  private lastPos = { x: 0, y: 0 };
  private carry = { stern: 0, bow: 0, side: 0 };
  /** Aléa décoratif local (sans incidence sur la simulation). */
  private rnd = 0x2545f491;

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.getAttribute('position'));
    const ip = new THREE.InstancedBufferAttribute(this.iPos, 3);
    const id = new THREE.InstancedBufferAttribute(this.iData, 2);
    ip.setUsage(THREE.DynamicDrawUsage);
    id.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('iPos', ip);
    this.geo.setAttribute('iData', id);
    this.geo.instanceCount = 0;
    this.material = new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      uniforms: { uHeight: { value: HEIGHT } },
    });
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.name = 'ecume';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  attach(ctx: RenderContext, specs: BoatSpecs): void {
    this.bowX = specs.geometry.bowX;
    this.sternX = specs.geometry.sternX;
    this.halfBeam = specs.beam / 2;
    ctx.scene.add(this.mesh);
  }

  reset(): void {
    this.count = 0;
    this.lastTime = null;
    this.geo.instanceCount = 0;
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, _frame: FrameInfo): void {
    const now = state.simTime;
    if (this.lastTime === null) {
      this.lastTime = now;
      this.lastPos = { ...boat.position };
    }
    const dt = clamp(now - this.lastTime, 0, 0.25);
    const moved = Math.hypot(boat.position.x - this.lastPos.x, boat.position.y - this.lastPos.y);
    this.lastTime = now;
    this.lastPos = { ...boat.position };

    this.mesh.visible = state.options.showWake;
    if (dt <= 0) return; // pause : l'écume reste figée

    this.simulate(dt);
    if (state.options.showWake && moved < 20) this.emit(boat, state, moved);
    this.upload();
  }

  private simulate(dt: number): void {
    const damp = Math.exp(-dt / 2.5);
    let w = 0;
    for (let i = 0; i < this.count; i++) {
      const a = this.age[i]! + dt;
      if (a >= this.life[i]!) continue;
      this.px[w] = this.px[i]! + this.vx[i]! * dt;
      this.py[w] = this.py[i]! + this.vy[i]! * dt;
      this.vx[w] = this.vx[i]! * damp;
      this.vy[w] = this.vy[i]! * damp;
      this.age[w] = a;
      this.life[w] = this.life[i]!;
      this.s0[w] = this.s0[i]!;
      this.s1[w] = this.s1[i]!;
      this.a0[w] = this.a0[i]!;
      this.seed[w] = this.seed[i]!;
      w++;
    }
    this.count = w;
  }

  private emit(boat: Readonly<BoatState>, state: Readonly<SimState>, moved: number): void {
    const v = Math.abs(state.telemetry.speedThroughWater);
    // 0 sous 0,6 nd, plein vers 7 nd.
    const k = clamp((v - 0.3) / 3.3, 0, 1);
    if (k <= 0) return;
    const ease = k * k * (3 - 2 * k);
    // Étalement latéral calé sur la vitesse À L'ÉCRAN (facteur de déplacement compris),
    // pour garder l'angle du V de sillage (≈ 19,5°, angle de Kelvin) quel que soit le facteur.
    const vs = v * state.options.speedFactor;
    const h = boat.heading;
    const vel = boat.velocity;
    const bx = boat.position.x;
    const by = boat.position.y;

    // Sillage arrière : large, persistant.
    this.carry.stern += moved * 1.6 * ease;
    while (this.carry.stern >= 1) {
      this.carry.stern -= 1;
      const off = boatToWorld(this.sternX + 0.3 - this.r() * 0.6, (this.r() - 0.5) * this.halfBeam * 1.1, h);
      const spread = boatToWorld(0, (this.r() - 0.5) * 0.18 * vs, h);
      this.spawn(bx + off.x, by + off.y, vel.x * 0.12 + spread.x, vel.y * 0.12 + spread.y, (6 + this.r() * 6) * (0.5 + 0.5 * ease), 0.7, 2.2 + 1.2 * ease, 0.25 + 0.3 * ease);
    }
    // Vague d'étrave : deux bras qui s'écartent (angle de Kelvin ≈ 19,5°).
    this.carry.bow += moved * 3 * ease;
    while (this.carry.bow >= 1) {
      this.carry.bow -= 1;
      for (const side of [-1, 1]) {
        const off = boatToWorld(this.bowX - 0.8 - this.r() * 0.8, side * (0.35 + this.r() * 0.3), h);
        const out = boatToWorld(-0.05 * vs, side * vs * (0.3 + this.r() * 0.08), h);
        this.spawn(bx + off.x, by + off.y, out.x, out.y, 4 + this.r() * 3, 0.5, 1.8, 0.4 + 0.45 * ease);
      }
    }
    // Bouillonnement le long des flancs.
    this.carry.side += moved * 2.5 * ease;
    while (this.carry.side >= 1) {
      this.carry.side -= 1;
      const side = this.r() < 0.5 ? -1 : 1;
      const t = this.r();
      const x = this.sternX + 0.6 + t * (this.bowX - this.sternX - 2);
      const hb = this.halfBeam * Math.sqrt(Math.max(0.05, 1 - ((t - 0.4) / 0.65) ** 2)) * 0.95;
      const off = boatToWorld(x, side * hb, h);
      const out = boatToWorld(0, side * vs * 0.12, h);
      this.spawn(bx + off.x, by + off.y, out.x, out.y, 1.8 + this.r() * 1.5, 0.35, 1.2, 0.3 + 0.3 * ease);
    }
  }

  private spawn(x: number, y: number, vx: number, vy: number, life: number, s0: number, s1: number, a0: number): void {
    if (this.count >= MAX) return;
    const i = this.count++;
    this.px[i] = x;
    this.py[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.age[i] = 0;
    this.life[i] = life;
    this.s0[i] = s0 * (0.7 + this.r() * 0.6);
    this.s1[i] = s1 * (0.7 + this.r() * 0.6);
    this.a0[i] = a0;
    this.seed[i] = this.r();
  }

  private upload(): void {
    for (let i = 0; i < this.count; i++) {
      const t = this.age[i]! / this.life[i]!;
      const size = this.s0[i]! + (this.s1[i]! - this.s0[i]!) * Math.sqrt(t);
      const fadeIn = Math.min(1, t * 20);
      this.iPos[i * 3] = this.px[i]!;
      this.iPos[i * 3 + 1] = -this.py[i]!;
      this.iPos[i * 3 + 2] = size;
      this.iData[i * 2] = this.a0[i]! * fadeIn * (1 - t) ** 1.6;
      this.iData[i * 2 + 1] = this.seed[i]!;
    }
    for (const name of ['iPos', 'iData']) {
      const attr = this.geo.getAttribute(name) as THREE.InstancedBufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, this.count * attr.itemSize);
      attr.needsUpdate = true;
    }
    this.geo.instanceCount = this.count;
  }

  /** xorshift32 : aléa visuel, indépendant du Rng de la simulation. */
  private r(): number {
    let x = this.rnd;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rnd = x >>> 0;
    return this.rnd / 4294967296;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geo.dispose();
    this.material.dispose();
  }
}
