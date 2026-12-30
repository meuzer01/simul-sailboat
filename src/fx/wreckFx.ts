/**
 * Naufrage après une collision (protocole de fab) : les deux bateaux coulent,
 * avec des gerbes d'eau, des bouillonnements d'air, une plaque d'écume et des
 * débris qui flottent.
 *
 * La simulation fige les deux bateaux (state.wreck) ; ici on ne fait que
 * l'animation : enfoncement, assiette et gîte de chaque coque en fonction du
 * temps écoulé depuis le choc (temps simulé : la pause fige aussi le naufrage).
 *
 *  - le voilier du joueur (étrave enfoncée) pique du nez et gîte ;
 *  - l'autre bateau (touché par le travers) se couche du côté du choc et coule un peu plus vite.
 *
 * Surimpression : passe APRÈS les vues des bateaux (elle corrige leur pose).
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay, WreckState } from '@/contracts';
import { bearingToUnit, worldToThree } from '@/core/frame';
import { clamp, degToRad } from '@/core/units';
import { isDock } from '@/contracts';
import type { SimState } from '@/sim/state';
import { FOAM_NOISE_GLSL, FOAM_WHITE } from './wakeFoam';

/** Ce qui permet de retrouver les objets 3D des bateaux en cause. */
export interface WreckTargets {
  player(): THREE.Object3D | null;
  sailboat(id: number): THREE.Object3D | null;
  /** Objets d'une barque de pêche : la coque, puis ce qui est posé sur l'eau (ombre/contact). */
  fishing(index: number): THREE.Object3D[];
  /** Couleur de coque de l'autre bateau (pour les débris). */
  hullColor(kind: WreckState['kind'], index: number): number;
}

export interface SinkPose {
  /** Enfoncement (m, négatif = sous l'eau). */
  depth: number;
  /** Assiette (rad, négatif = étrave qui plonge). */
  pitch: number;
  /** Gîte (rad, + = sur tribord). */
  roll: number;
  /** Complètement sous l'eau : on ne le dessine plus. */
  gone: boolean;
}

/** Durée du naufrage (s) : la fenêtre de fin s'ouvre à peu près à ce moment-là. */
export const SINK_DURATION = 9;

/**
 * Pose d'un bateau qui coule, `t` secondes après le choc.
 * `side` : +1 si le choc vient de tribord (il se couche sur tribord), −1 sinon.
 */
export function sinkPose(t: number, role: 'joueur' | 'autre', side: number): SinkPose {
  const jolt = Math.exp(-5 * t) * Math.sin(22 * t);
  if (role === 'joueur') {
    const p = clamp((t - 0.8) / (SINK_DURATION - 1.5), 0, 1);
    const depth = -13 * p ** 1.7;
    return {
      depth,
      pitch: -degToRad(26) * smooth(p / 0.7) - 0.06 * jolt,
      roll: side * degToRad(34) * smooth(p) + 0.04 * jolt,
      gone: depth < -12.5,
    };
  }
  const p = clamp((t - 0.3) / (SINK_DURATION - 2.5), 0, 1);
  const depth = -13 * p ** 1.5;
  return {
    depth,
    pitch: degToRad(8) * smooth(p),
    roll: side * (degToRad(48) * smooth(p / 0.8) + 0.12 * jolt),
    gone: depth < -12.5,
  };
}

const smooth = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

// ---------------------------------------------------------------- particules

const MAX_DROPS = 2200;
const GRAVITY = 9.81;

const dropVertex = /* glsl */ `
  attribute float aAlpha;
  attribute float aSize;
  uniform float uScale;
  varying float vAlpha;
  void main() {
    vAlpha = aAlpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(-mv.z, 0.1);
    gl_Position = projectionMatrix * mv;
  }
`;
const dropFragment = /* glsl */ `
  varying float vAlpha;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0) discard;
    float a = vAlpha * (1.0 - r) * (0.6 + 0.4 * (1.0 - r));
    gl_FragColor = vec4(${FOAM_WHITE} * (0.82 + 0.18 * (1.0 - r)), a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const foamVertex = /* glsl */ `
  varying vec2 vLocal;
  void main() {
    vLocal = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const foamFragment = /* glsl */ `
  uniform float uTime;
  uniform float uRadius;
  uniform float uFade;
  varying vec2 vLocal;
  ${FOAM_NOISE_GLSL}
  void main() {
    // Plan unité mis à l'échelle du rayon : vLocal ∈ [−1, 1], q en mètres.
    float d = length(vLocal);
    if (d > 1.0) discard;
    vec2 q = vLocal * uRadius;
    float n = fFbm(q * 0.8 + uTime * 0.05) * 0.6 + fFbm(q * 2.7 - uTime * 0.2) * 0.4;
    float edge = 1.0 - smoothstep(0.35, 1.0, d);
    float foam = smoothstep(0.5, 0.68, n * (0.75 + 0.45 * edge)) * edge;
    float lace = smoothstep(0.55, 0.6, fFbm(q * 1.6 + 3.1)) * (1.0 - smoothstep(0.6, 1.0, d)) * 0.35;
    float a = clamp((foam * 0.7 + lace) * uFade, 0.0, 0.7);
    if (a < 0.005) discard;
    gl_FragColor = vec4(${FOAM_WHITE}, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface Debris {
  p: THREE.Vector3;
  v: THREE.Vector3;
  rot: THREE.Euler;
  spin: THREE.Vector3;
  scale: THREE.Vector3;
  floating: boolean;
  phase: number;
}

export class WreckFx implements SceneOverlay {
  private readonly group = new THREE.Group();
  // Gouttes : positions, vitesses, âge, durée de vie.
  private readonly pos = new Float32Array(MAX_DROPS * 3);
  private readonly vel = new Float32Array(MAX_DROPS * 3);
  private readonly age = new Float32Array(MAX_DROPS);
  private readonly life = new Float32Array(MAX_DROPS);
  private readonly size = new Float32Array(MAX_DROPS);
  private readonly alpha = new Float32Array(MAX_DROPS);
  private readonly dropGeo = new THREE.BufferGeometry();
  private readonly dropMat: THREE.ShaderMaterial;
  private next = 0;

  private readonly foamGeo = new THREE.PlaneGeometry(2, 2, 1, 1).rotateX(-Math.PI / 2);
  private readonly foams: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = [];

  private readonly debrisMesh: THREE.InstancedMesh;
  private readonly debris: Debris[] = [];
  private readonly ring: THREE.Mesh;
  private readonly ringState: Debris;

  /** Naufrage en cours d'animation (référence de state.wreck). */
  private current: WreckState | null = null;
  private lastTime = 0;
  private emitClock = 0;
  private hidden: THREE.Object3D[] = [];
  private posed: THREE.Object3D[] = [];
  private readonly tmp = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(private readonly targets: WreckTargets) {
    this.group.name = 'naufrage';
    this.dropGeo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.dropGeo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.dropGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.dropMat = new THREE.ShaderMaterial({
      vertexShader: dropVertex,
      fragmentShader: dropFragment,
      transparent: true,
      depthWrite: false,
      uniforms: { uScale: { value: 600 } },
    });
    const drops = new THREE.Points(this.dropGeo, this.dropMat);
    drops.frustumCulled = false;
    drops.renderOrder = 5;
    this.group.add(drops);

    for (let i = 0; i < 2; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: foamVertex,
        fragmentShader: foamFragment,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        uniforms: { uTime: { value: 0 }, uRadius: { value: 1 }, uFade: { value: 0 } },
      });
      const mesh = new THREE.Mesh(this.foamGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 1;
      this.group.add(mesh);
      this.foams.push({ mesh, mat });
    }

    const box = new THREE.BoxGeometry(1, 1, 1);
    this.debrisMesh = new THREE.InstancedMesh(
      box,
      new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0 }),
      48,
    );
    this.debrisMesh.count = 0;
    this.debrisMesh.castShadow = true;
    this.debrisMesh.frustumCulled = false;
    this.group.add(this.debrisMesh);

    // Bouée couronne orange échappée du balcon.
    this.ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.32, 0.07, 8, 20).rotateX(Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xff6a1a, roughness: 0.6 }),
    );
    this.ring.visible = false;
    this.ring.castShadow = true;
    this.group.add(this.ring);
    this.ringState = newDebris();
  }

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    ctx.scene.add(this.group);
  }

  update(_boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo, ctx: RenderContext): void {
    const w = state.wreck;
    if (w !== this.current) {
      if (!w) this.clear();
      else this.start(w);
      this.current = w;
    }
    if (!w) return;
    const t = Math.max(0, state.simTime - w.simTime);
    const dt = clamp(t - this.lastTime, 0, 0.1);
    this.lastTime = t;

    // Taille des gouttes à l'écran (perspective).
    const h = ctx.renderer.domElement.height;
    this.dropMat.uniforms.uScale!.value = h / (2 * Math.tan(degToRad(ctx.camera.fov) / 2));

    this.poseBoats(w, t);
    if (dt > 0) {
      this.emit(w, t, dt);
      this.stepDrops(dt);
      this.stepDebris(t, dt);
    }
    this.foams.forEach((f, i) => {
      const grow = clamp(t / 4, 0, 1);
      f.mat.uniforms.uTime!.value = frame.simTime;
      f.mat.uniforms.uRadius!.value = (i === 0 ? 4 : 4.5) + 4 * grow;
      f.mat.uniforms.uFade!.value = clamp(t / 0.8, 0, 1) * (1 - clamp((t - 20) / 15, 0, 1));
      f.mesh.scale.setScalar(f.mat.uniforms.uRadius!.value as number);
    });
  }

  reset(): void {
    this.clear();
    this.current = null;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.foamGeo.dispose();
    this.foams.forEach((f) => f.mat.dispose());
    this.debrisMesh.geometry.dispose();
    (this.debrisMesh.material as THREE.Material).dispose();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
  }

  // ------------------------------------------------------------------------

  private start(w: WreckState): void {
    this.clear();
    this.lastTime = 0;
    this.emitClock = 0;
    const p = worldToThree(w.point, 0);
    const pp = worldToThree(w.playerPosition, 0);
    // À quai, seul le voilier coule : l'écume entoure la coque et le point de choc.
    const po = isDock(w.kind) ? p : worldToThree(w.otherPosition, 0);
    this.foams[0]!.mesh.position.set(pp.x, 0.03, pp.z);
    this.foams[1]!.mesh.position.set(po.x, 0.03, po.z);
    this.foams.forEach((f) => (f.mesh.visible = true));

    // Grande gerbe au point de choc : quelques grosses masses d'eau et beaucoup de gouttes.
    for (let i = 0; i < 700; i++) {
      const big = i < 60;
      const a = Math.random() * Math.PI * 2;
      const hs = (big ? 1.5 : 1) * (1 + Math.random() * 4.5);
      this.spawn(
        p.x + (Math.random() - 0.5) * 1.5,
        0.3 + Math.random() * 0.8,
        p.z + (Math.random() - 0.5) * 1.5,
        Math.cos(a) * hs,
        (big ? 4 : 3) + Math.random() * (big ? 5 : 7),
        Math.sin(a) * hs,
        big ? 0.9 + Math.random() * 0.9 : 0.12 + Math.random() * 0.4,
        1 + Math.random() * 1.4,
      );
    }

    // Débris : planches, éclats de coque (blanc et couleur de l'autre bateau), teck, coussins orange.
    const other = this.targets.hullColor(w.kind, w.index);
    const palette = [0x9a7350, 0xf2f2ee, other, 0x8a6a45, 0xe8742a, 0xf2f2ee, other, 0x2a2c30];
    const n = 46;
    for (let i = 0; i < n; i++) {
      const d = newDebris();
      const a = Math.random() * Math.PI * 2;
      const hs = 1 + Math.random() * 4;
      d.p.set(p.x + (Math.random() - 0.5) * 2, 0.6 + Math.random(), p.z + (Math.random() - 0.5) * 2);
      d.v.set(Math.cos(a) * hs, 2 + Math.random() * 5, Math.sin(a) * hs);
      d.spin.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 12);
      const kind = i % palette.length;
      if (kind === 0 || kind === 3) d.scale.set(0.12 + Math.random() * 0.1, 0.04, 0.7 + Math.random() * 0.9);
      else if (kind === 4) d.scale.set(0.45, 0.12, 0.35 + Math.random() * 0.2);
      else if (kind === 7) d.scale.set(0.15, 0.15, 0.15);
      else d.scale.set(0.2 + Math.random() * 0.5, 0.03, 0.2 + Math.random() * 0.4);
      this.debris.push(d);
      this.debrisMesh.setColorAt(i, this.color.setHex(palette[kind]!));
    }
    this.debrisMesh.count = n;
    if (this.debrisMesh.instanceColor) this.debrisMesh.instanceColor.needsUpdate = true;

    const r = this.ringState;
    Object.assign(r, newDebris());
    r.p.set(p.x, 1, p.z);
    r.v.set((Math.random() - 0.5) * 4, 4, (Math.random() - 0.5) * 4);
    r.spin.set(4, 2, 3);
    this.ring.visible = true;
  }

  private clear(): void {
    this.age.fill(0);
    this.life.fill(0);
    this.alpha.fill(0);
    (this.dropGeo.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    this.debris.length = 0;
    this.debrisMesh.count = 0;
    this.ring.visible = false;
    this.foams.forEach((f) => (f.mesh.visible = false));
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    for (const o of this.posed) {
      o.rotation.x = 0;
      o.rotation.z = 0;
      o.position.y = 0;
    }
    this.posed = [];
  }

  /** Côté du choc vu de chaque bateau (+1 tribord, −1 bâbord). */
  private sides(w: WreckState): { player: number; other: number } {
    const rel = (from: { x: number; y: number }, heading: number): number => {
      const u = bearingToUnit(heading);
      const dx = w.point.x - from.x;
      const dy = w.point.y - from.y;
      // Tribord = à droite du cap : produit vectoriel (cap × vers le point) négatif en repère Est/Nord.
      return u.x * dy - u.y * dx <= 0 ? 1 : -1;
    };
    return { player: rel(w.playerPosition, w.playerHeading), other: rel(w.otherPosition, w.otherHeading) };
  }

  private poseBoats(w: WreckState, t: number): void {
    const sides = this.sides(w);
    const apply = (objs: THREE.Object3D[], pose: SinkPose, waterSkins: THREE.Object3D[] = []): void => {
      for (const o of objs) {
        o.rotation.order = 'YXZ';
        o.position.y += pose.depth;
        o.rotation.x = pose.pitch;
        // Gîte : Three z positif = bâbord vers le bas pour un avant en −Z ; tribord vers le bas = z négatif.
        o.rotation.z = -pose.roll;
        if (!this.posed.includes(o)) this.posed.push(o);
        if (pose.gone) this.hide(o);
      }
      if (t > 1.5) waterSkins.forEach((o) => this.hide(o));
    };
    const player = this.targets.player();
    if (player) apply([player], sinkPose(t, 'joueur', sides.player));
    if (isDock(w.kind)) return;
    const pose = sinkPose(t, 'autre', sides.other);
    if (w.kind === 'voilier') {
      const o = this.targets.sailboat(w.index);
      if (o) apply([o], pose);
    } else {
      const [hull, ...skins] = this.targets.fishing(w.index);
      if (hull) apply([hull], pose, skins);
    }
  }

  private hide(o: THREE.Object3D): void {
    o.visible = false;
    if (!this.hidden.includes(o)) this.hidden.push(o);
  }

  /** Bouillonnements : l'air qui s'échappe des coques pendant qu'elles coulent. */
  private emit(w: WreckState, t: number, dt: number): void {
    const fade = 1 - clamp((t - 1) / (SINK_DURATION + 2), 0, 1);
    if (fade <= 0) return;
    this.emitClock += dt * 130 * fade;
    const hulls = [
      { c: worldToThree(w.playerPosition, 0), h: w.playerHeading, len: 3.6 },
      { c: worldToThree(w.otherPosition, 0), h: w.otherHeading, len: w.kind === 'voilier' ? 3.6 : 2.3 },
    ];
    if (isDock(w.kind)) hulls.pop();
    while (this.emitClock >= 1) {
      this.emitClock -= 1;
      const hb = hulls[Math.floor(Math.random() * hulls.length)]!;
      const u = bearingToUnit(hb.h);
      const along = (Math.random() * 2 - 1) * hb.len;
      const across = (Math.random() * 2 - 1) * 1.3;
      // Est/Nord → Three : x = Est, z = −Nord.
      const x = hb.c.x + u.x * along + u.y * across;
      const z = hb.c.z - (u.y * along - u.x * across);
      const burst = Math.random() < 0.12;
      this.spawn(
        x,
        0.05,
        z,
        (Math.random() - 0.5) * 1.2,
        (burst ? 3 : 1) + Math.random() * (burst ? 3 : 1.6),
        (Math.random() - 0.5) * 1.2,
        burst ? 0.5 + Math.random() * 0.6 : 0.15 + Math.random() * 0.35,
        0.6 + Math.random() * 0.8,
      );
    }
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number): void {
    const i = this.next;
    this.next = (this.next + 1) % MAX_DROPS;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.age[i] = 0;
    this.life[i] = life;
    this.size[i] = size;
  }

  private stepDrops(dt: number): void {
    const drag = Math.exp(-0.6 * dt);
    for (let i = 0; i < MAX_DROPS; i++) {
      const life = this.life[i]!;
      if (life <= 0) continue;
      const age = (this.age[i] = this.age[i]! + dt);
      const k = i * 3;
      this.vel[k + 1] = this.vel[k + 1]! - GRAVITY * dt;
      this.vel[k] = this.vel[k]! * drag;
      this.vel[k + 2] = this.vel[k + 2]! * drag;
      this.pos[k] = this.pos[k]! + this.vel[k]! * dt;
      this.pos[k + 1] = this.pos[k + 1]! + this.vel[k + 1]! * dt;
      this.pos[k + 2] = this.pos[k + 2]! + this.vel[k + 2]! * dt;
      if (age >= life || (this.pos[k + 1]! < 0 && this.vel[k + 1]! < 0)) {
        this.life[i] = 0;
        this.alpha[i] = 0;
        continue;
      }
      // Gouttes qui s'étalent et pâlissent en retombant.
      this.size[i] = this.size[i]! * (1 + 0.35 * dt);
      this.alpha[i] = 0.85 * Math.min(1, age / 0.06) * (1 - (age / life) ** 2);
    }
    this.dropGeo.getAttribute('position').needsUpdate = true;
    this.dropGeo.getAttribute('aSize').needsUpdate = true;
    this.dropGeo.getAttribute('aAlpha').needsUpdate = true;
  }

  private stepDebris(t: number, dt: number): void {
    const step = (d: Debris): void => {
      if (!d.floating) {
        d.v.y -= GRAVITY * dt;
        d.p.addScaledVector(d.v, dt);
        d.rot.x += d.spin.x * dt;
        d.rot.y += d.spin.y * dt;
        d.rot.z += d.spin.z * dt;
        if (d.p.y <= 0.02 && d.v.y < 0) {
          d.floating = true;
          d.v.y = 0;
          d.v.multiplyScalar(0.25);
          // Posé à plat sur l'eau.
          d.rot.x = 0;
          d.rot.z = 0;
        }
        return;
      }
      // Flotte : dérive lente qui s'amortit, petit roulis sur le clapot.
      d.v.multiplyScalar(Math.exp(-0.25 * dt));
      d.p.x += d.v.x * dt;
      d.p.z += d.v.z * dt;
      d.p.y = 0.02 + 0.035 * Math.sin(t * 1.4 + d.phase);
      d.rot.x = 0.08 * Math.sin(t * 1.1 + d.phase);
      d.rot.z = 0.08 * Math.sin(t * 0.9 + d.phase * 1.7);
      d.rot.y += d.spin.y * 0.02 * dt;
    };
    this.debris.forEach((d, i) => {
      step(d);
      this.tmp.position.copy(d.p);
      this.tmp.rotation.copy(d.rot);
      this.tmp.scale.copy(d.scale);
      this.tmp.updateMatrix();
      this.debrisMesh.setMatrixAt(i, this.tmp.matrix);
    });
    this.debrisMesh.instanceMatrix.needsUpdate = true;
    if (this.ring.visible) {
      step(this.ringState);
      this.ring.position.copy(this.ringState.p);
      this.ring.rotation.copy(this.ringState.rot);
    }
  }
}

function newDebris(): Debris {
  return {
    p: new THREE.Vector3(),
    v: new THREE.Vector3(),
    rot: new THREE.Euler(),
    spin: new THREE.Vector3(),
    scale: new THREE.Vector3(1, 1, 1),
    floating: false,
    phase: Math.random() * 10,
  };
}
