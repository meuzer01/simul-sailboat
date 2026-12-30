/**
 * Mouettes du lac (demande de fab) : rendu. La logique est dans seagullsModel.ts.
 *
 * Performances : toutes les mouettes (posées et en groupes) sont UNE seule
 * InstancedMesh (1 appel de dessin, ≈ 30 triangles par oiseau). Le battement
 * d'ailes, le repli des ailes et le balancement sur le clapot sont calculés
 * dans le shader ; le processeur ne recalcule la matrice que des oiseaux qui
 * bougent (en vol, ou quand le vent tourne pour les mouettes posées).
 *
 * Activées ou non depuis le BACK-OFFICE (/stats, « Réglages du jeu ») : le jeu
 * lit GET /api/reglages au démarrage. Sans réponse (serveur absent en local),
 * les mouettes sont affichées.
 */
import { SEA_GLSL, stormSea } from '@/sea/stormSea';
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay, WorldQuery } from '@/contracts';
import { bearingToThreeYaw, worldToThree, type Vec2 } from '@/core/frame';
import { Rng } from '@/core/rng';
import type { SimState } from '@/sim/state';
import { gameSettings } from '@/settings/gameSettings';
import { SeagullsModel, type GullPose, type GullsOptions } from './seagullsModel';

/** Agrandissement de la mouette (≈ 60 cm de long, 1,4 m d'envergure × ce facteur) pour qu'on la voie de loin. */
const GULL_SCALE = 2.2;

/**
 * Mouette « low poly », avant vers −Z, ailes le long de X. Corps blanc, dessus
 * des ailes gris perle, bouts d'ailes noirs, bec jaune.
 */
function gullGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const WHITE = [1.15, 1.15, 1.15];
  const GREY = [0.55, 0.6, 0.66];
  const BLACK = [0.06, 0.06, 0.07];
  const YELLOW = [1.0, 0.78, 0.15];
  const tri = (a: number[], b: number[], c: number[], color: number[]): void => {
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) col.push(...color);
  };
  // Corps : losange allongé, tête relevée, queue aplatie.
  const nose = [0, 0.06, -0.3];
  const head = [0, 0.1, -0.22];
  const top = [0, 0.075, -0.02];
  const bot = [0, -0.045, 0];
  const l = [-0.065, 0.015, -0.02];
  const r = [0.065, 0.015, -0.02];
  const tailL = [-0.055, 0.025, 0.3];
  const tailR = [0.055, 0.025, 0.3];
  const tail = [0, 0.03, 0.26];
  for (const [a, b] of [[l, head], [head, r], [r, bot], [bot, l]] as const) tri(nose, a, b, WHITE);
  tri(head, l, top, WHITE);
  tri(head, top, r, WHITE);
  tri(top, l, tailL, WHITE);
  tri(top, tailR, r, WHITE);
  tri(top, tailL, tail, WHITE);
  tri(top, tail, tailR, WHITE);
  tri(bot, tailL, l, WHITE);
  tri(bot, r, tailR, WHITE);
  tri(bot, tail, tailL, WHITE);
  tri(bot, tailR, tail, WHITE);
  // Bec.
  tri(nose, [0.012, 0.055, -0.3], [0, 0.045, -0.37], YELLOW);
  tri(nose, [0, 0.045, -0.37], [-0.012, 0.055, -0.3], YELLOW);
  // Ailes : partie intérieure jusqu'au poignet (0,35 m), puis la main pointue.
  for (const s of [1, -1]) {
    const rootLE = [s * 0.05, 0.03, -0.09];
    const rootTE = [s * 0.05, 0.03, 0.1];
    const elbLE = [s * 0.35, 0.03, -0.07];
    const elbTE = [s * 0.35, 0.03, 0.12];
    const handLE = [s * 0.56, 0.03, -0.02];
    const tip = [s * 0.7, 0.03, 0.1];
    tri(rootLE, elbLE, rootTE, GREY);
    tri(rootTE, elbLE, elbTE, GREY);
    tri(elbLE, handLE, elbTE, GREY);
    tri(elbTE, handLE, tip, BLACK);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Battement, repli des ailes et clapot, injectés dans le shader Lambert (après begin_vertex). */
const FLAP_GLSL = /* glsl */ `
  {
    float ax = abs(position.x);
    float side = position.x < 0.0 ? -1.0 : 1.0;
    float span = max(ax - 0.05, 0.0);          // distance à l'emplanture (m)
    float fold = aGull.z;
    // Ailes repliées le long du dos : envergure réduite, bouts vers la queue.
    float sx = span * mix(1.0, 0.1, fold);
    transformed.z += fold * span * 0.6;
    transformed.y += fold * min(span, 0.12) * 0.35;
    // Battement : l'aile intérieure pivote à l'emplanture, la main un peu plus.
    float a = aGull.y * sin(uTime * 17.0 + aGull.x) + 0.14 * (1.0 - fold);
    float inner = min(sx, 0.3);
    float outer = max(sx - 0.3, 0.0);
    float a2 = a * 1.35;
    if (span > 0.0) {
      transformed.x = side * (0.05 + inner * cos(a) + outer * cos(a2));
      transformed.y += inner * sin(a) + outer * sin(a2);
    }
    // Sur l'eau : la mouette se balance avec le clapot.
    float t = uTime * 1.6 + aGull.x * 3.0;
    transformed.y += aGull.w * (0.035 * sin(t) - 0.01);
    transformed.z += aGull.w * 0.02 * sin(t * 0.7);
    if (aGull.w > 0.0) transformed.y += aGull.w * seaHeight(instanceMatrix[3].xz) / ${GULL_SCALE.toFixed(4)};
  }
`;

export class Seagulls implements SceneOverlay {
  private readonly model: SeagullsModel;
  private mesh: THREE.InstancedMesh | null = null;
  private anim: THREE.InstancedBufferAttribute | null = null;
  private readonly uTime = { value: 0 };
  private enabled = false;
  private readonly boats: Vec2[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(lake: WorldQuery, seed: number, opts: GullsOptions = {}) {
    this.model = new SeagullsModel(lake, new Rng(seed).fork('mouettes'), opts);
  }

  /** Appelé quand une mouette posée s'envole (pour le son). Jamais si les mouettes sont désactivées. */
  set onTakeOff(listener: (pose: Readonly<GullPose>) => void) {
    this.model.onTakeOff = listener;
  }

  /** Oiseau de tête de chaque groupe, null s'il n'est pas en vol (pour le son). */
  flockLeaders(): (Readonly<GullPose> | null)[] {
    return this.model.flocks.map((f) => (this.enabled && f.pass ? f.birds[0]!.pose : null));
  }

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    const n = this.model.poses.length;
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.uTime;
      Object.assign(shader.uniforms, stormSea.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aGull;\nuniform float uTime;\n' + SEA_GLSL)
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${FLAP_GLSL}`);
    };
    const geom = gullGeometry();
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    this.anim.setUsage(THREE.DynamicDrawUsage);
    geom.setAttribute('aGull', this.anim);
    const mesh = new THREE.InstancedMesh(geom, material, n);
    mesh.name = 'mouettes';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.mesh = mesh;
    ctx.scene.add(mesh);
    // Réglage du back-office, lu une fois au démarrage.
    void gameSettings().then(({ mouettes: on }) => {
      this.enabled = on;
      mesh.visible = on;
    });
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo): void {
    const mesh = this.mesh;
    const anim = this.anim;
    if (!this.enabled || !mesh || !anim) return;
    const t = frame.simTime;
    this.uTime.value = t;
    // Bateaux qui font fuir les mouettes : le joueur et les voiliers du trafic.
    this.boats.length = 0;
    this.boats.push(boat.position);
    for (const tb of state.traffic) this.boats.push(tb.state.position);
    this.model.update(t, this.boats, state.wind.from);

    const a = anim.array as Float32Array;
    let changed = false;
    this.model.poses.forEach((p, i) => {
      if (!p.moved) return;
      p.moved = false;
      changed = true;
      if (!p.visible) {
        mesh.setMatrixAt(i, this.zero);
        return;
      }
      const w = worldToThree(p, p.alt);
      this.v.set(w.x, w.y, w.z);
      this.e.set(p.pitch, bearingToThreeYaw(p.heading), 0);
      this.q.setFromEuler(this.e);
      this.s.setScalar(GULL_SCALE);
      mesh.setMatrixAt(i, this.m.compose(this.v, this.q, this.s));
      a[i * 4] = p.phase;
      a[i * 4 + 1] = p.flap;
      a[i * 4 + 2] = p.fold;
      a[i * 4 + 3] = p.onWater;
    });
    if (changed) {
      mesh.instanceMatrix.needsUpdate = true;
      anim.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    (this.mesh?.material as THREE.Material | undefined)?.dispose();
    this.mesh?.removeFromParent();
  }
}
