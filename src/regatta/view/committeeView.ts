/**
 * COMMISSAIRE DE COURSE du départ (demande de fab, 2026-12-31) : debout sur le bateau comité,
 * au bout de la ligne, il lève et descend les pavillons de la procédure (startProcedure.ts),
 * plus grands que nature pour se lire à 90 m : L d'une main, P de l'autre. En cas de départ
 * anticipé, il agite le pavillon triangulaire jaune bordé de bleu, en haut de la hampe du P.
 *
 * Il est accroché à la barque (il tangue et coule avec elle) et se tourne vers le voilier du
 * joueur : les pavillons, tendus de chaque côté, se présentent ainsi toujours de face.
 */
import * as THREE from 'three';
import type { BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { worldToThree } from '@/core/frame';
import type { SimState } from '@/sim/state';
import { ARM, armGeometry, bodyGeometry, poleGeometry } from './marshalsView';

const FLAG_W = 3;
const FLAG_H = 2;
const POLE = 4.7;
const COLS = 10;
const TOP = POLE - 0.25 - FLAG_H / 2;
/** Place du commissaire dans la barque : entre les deux bancs, pieds sur le plancher. */
const STAND = new THREE.Vector3(0, -0.03, 0.5);
/** Temps pour lever ou descendre un pavillon (s). */
const HOIST_S = 0.9;
const YELLOW = '#ffd400';
const BLUE = '#0b3fd1';

function flagTexture(draw: (g: CanvasRenderingContext2D, w: number, h: number) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 192;
  c.height = 128;
  draw(c.getContext('2d')!, c.width, c.height);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const drawL = (g: CanvasRenderingContext2D, w: number, h: number): void => {
  g.fillStyle = '#111';
  g.fillRect(0, 0, w, h);
  g.fillStyle = YELLOW;
  g.fillRect(0, 0, w / 2, h / 2);
  g.fillRect(w / 2, h / 2, w / 2, h / 2);
};
const drawP = (g: CanvasRenderingContext2D, w: number, h: number): void => {
  g.fillStyle = BLUE;
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#fff';
  g.fillRect(w * 0.22, h * 0.25, w * 0.56, h * 0.5);
};
/** Triangle, guindant à gauche ; le reste est transparent. */
const drawRecall = (g: CanvasRenderingContext2D, w: number, h: number): void => {
  const tri = (x0: number, y0: number, x1: number, color: string): void => {
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, h / 2);
    g.lineTo(x0, h - y0);
    g.fill();
  };
  tri(0, 0, w, BLUE);
  tri(w * 0.1, h * 0.24, w * 0.64, YELLOW);
};

/** Un pavillon : tissu qui part de la hampe vers l'extérieur (`side` : +1 vers +X, −1 vers −X). */
class Flag {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  /** 0 = descendu, 1 = en l'air. */
  up = 0;

  constructor(private readonly side: 1 | -1, private readonly phase: number, draw: Parameters<typeof flagTexture>[0]) {
    const geo = new THREE.PlaneGeometry(FLAG_W, FLAG_H, COLS, 2).translate((side * FLAG_W) / 2, 0, 0);
    if (side < 0) {
      // Le guindant (u = 0) reste contre la hampe.
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    const map = flagTexture(draw);
    this.mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, alphaTest: 0.5, roughness: 0.75, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.4 }));
    this.mesh.castShadow = true;
  }

  update(wanted: boolean, dt: number, time: number): void {
    this.up = Math.max(0, Math.min(1, this.up + ((wanted ? 1 : -1) * dt) / HOIST_S));
    this.mesh.visible = this.up > 0;
    if (!this.mesh.visible) return;
    this.mesh.scale.setScalar(Math.max(0.05, ease(this.up)));
    // Le tissu ondule, plus fort vers le bord libre.
    const pos = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      const x = (this.side * pos.getX(k)) / FLAG_W;
      pos.setZ(k, 0.22 * x * Math.sin(time * 6 + this.phase - x * 5.5));
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.map?.dispose();
    this.mesh.material.dispose();
  }
}

const ease = (x: number): number => x * x * (3 - 2 * x);

export class CommitteeView implements SceneOverlay {
  private readonly man = new THREE.Group();
  private readonly arms: { group: THREE.Group; pole: THREE.Mesh; side: 1 | -1 }[] = [];
  private readonly flagL = new Flag(1, 0, drawL);
  private readonly flagP = new Flag(-1, 2, drawP);
  private readonly recall = new Flag(-1, 4, drawRecall);
  private boat: THREE.Object3D | null = null;
  private race: unknown = null;
  private time = 0;
  private yaw: number | null = null;

  constructor(private readonly committee: () => THREE.Object3D | null) {}

  attach(_ctx: RenderContext): void {
    this.boat = this.committee();
    this.man.name = 'commissaire-depart';
    this.man.position.copy(STAND);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const arm = armGeometry(0);
    const pole = poleGeometry(POLE, 0.03);
    this.man.add(new THREE.Mesh(bodyGeometry(false), mat));
    for (const side of [1, -1] as const) {
      const group = new THREE.Group();
      group.position.set(side * 0.25, 1.42, 0);
      const staff = new THREE.Mesh(pole, mat);
      staff.position.y = ARM;
      staff.add(...(side === 1 ? [this.flagL.mesh] : [this.recall.mesh, this.flagP.mesh]));
      group.add(new THREE.Mesh(arm, mat), staff);
      this.man.add(group);
      this.arms.push({ group, pole: staff, side });
    }
    this.flagL.mesh.position.y = this.recall.mesh.position.y = TOP;
    this.man.traverse((o) => {
      o.castShadow = true;
    });
    this.boat?.add(this.man);
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo): void {
    if (!this.boat) return;
    const r = state.regatta;
    const dt = state.paused ? 0 : Math.min(frame.frameDt, 0.1);
    this.time += dt;
    // Nouvelle régate (ou régate fermée) : les bras redescendent d'un coup.
    if (r !== this.race) {
      this.race = r;
      this.flagL.up = this.flagP.up = this.recall.up = 0;
    }
    const recalled = r?.recalled ?? false;
    this.flagL.update(r?.signal?.flagL ?? false, dt, this.time);
    this.flagP.update(r?.signal?.flagP ?? false, dt, this.time);
    this.recall.update(recalled, dt, this.time);
    // Le P laisse le haut de la hampe au pavillon de rappel.
    this.flagP.mesh.position.y = TOP - (FLAG_H + 0.08) * ease(this.recall.up);

    for (const { group, pole, side } of this.arms) {
      const up = ease(side === 1 ? this.flagL.up : Math.max(this.flagP.up, this.recall.up));
      pole.visible = up > 0;
      pole.scale.setScalar(Math.max(0.05, up));
      const wave = side === -1 && recalled ? 0.12 + 0.42 * Math.sin(this.time * 4.2) : 0.04 * Math.sin(this.time * 1.3 + side);
      // Bras le long du corps au repos (2,95 rad), presque vertical pavillon levé.
      group.rotation.z = -side * (2.95 + (0.16 + wave - 2.95) * up);
    }

    // Il suit le voilier des yeux.
    const p = worldToThree(boat.position, 0);
    const to = Math.atan2(p.x - this.boat.position.x, p.z - this.boat.position.z) - this.boat.rotation.y;
    if (this.yaw === null) this.yaw = to;
    else this.yaw += Math.atan2(Math.sin(to - this.yaw), Math.cos(to - this.yaw)) * Math.min(1, dt * 2);
    this.man.rotation.y = this.yaw;
  }

  dispose(): void {
    this.man.removeFromParent();
    for (const f of [this.flagL, this.flagP, this.recall]) f.dispose();
  }
}
