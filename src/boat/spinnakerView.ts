/**
 * Spi affiché : toile déformable, tangon, bras, écoute, balancine et hale-bas de tangon.
 */
import * as THREE from 'three';
import type { BoatGeometry, BoatVec3, SpinnakerState } from '@/contracts';
import { b3, fromBoat } from './coords';
import { COCKPIT, halfBeamAt, sheerAt, sToX } from './hullShape';
import { spinnakerMaterial } from './materials';
import { rowHeight, spinnakerCorners, spinnakerPoint } from './spinnakerShape';

const COLS = 32;
const ROWS = 32;
const UP = new THREE.Vector3(0, 1, 0);

export class SpinnakerView {
  readonly group = new THREE.Group();
  private readonly geom = new THREE.BufferGeometry();
  private readonly pos = new Float32Array((COLS + 1) * (ROWS + 1) * 3);
  private readonly cloth: THREE.Mesh;
  private readonly pole: THREE.Mesh;
  private readonly materials: THREE.Material[];
  private readonly guy: THREE.Line;
  private readonly sheet: THREE.Line;
  private readonly lift: THREE.Line;
  private readonly downhaul: THREE.Line;
  private readonly torn: { value: number };
  private readonly p: BoatVec3 = { x: 0, y: 0, z: 0 };

  constructor(private readonly g: BoatGeometry) {
    const uv = new Float32Array((COLS + 1) * (ROWS + 1) * 2);
    const idx: number[] = [];
    for (let j = 0; j <= ROWS; j++) {
      for (let i = 0; i <= COLS; i++) {
        const k = j * (COLS + 1) + i;
        uv[k * 2] = i / COLS;
        uv[k * 2 + 1] = rowHeight(j / ROWS);
        if (i < COLS && j < ROWS) idx.push(k, k + 1, k + COLS + 1, k + 1, k + COLS + 2, k + COLS + 1);
      }
    }
    this.geom.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geom.setAttribute('sailuv', new THREE.BufferAttribute(uv, 2));
    this.geom.setIndex(idx);
    const cloth = spinnakerMaterial();
    this.torn = cloth.userData.uTorn as { value: number };
    const alu = new THREE.MeshStandardMaterial({ color: 0xc3c7cc, roughness: 0.35, metalness: 0.7 });
    const red = new THREE.LineBasicMaterial({ color: 0xc23a2b });
    const green = new THREE.LineBasicMaterial({ color: 0x1f8a4c });
    const grey = new THREE.LineBasicMaterial({ color: 0x4a4f57 });
    this.materials = [cloth, alu, red, green, grey];
    this.cloth = new THREE.Mesh(this.geom, cloth);
    this.cloth.frustumCulled = false;
    this.cloth.castShadow = true;
    this.pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1, 10), alu);
    this.guy = line(3, red);
    this.sheet = line(2, green);
    this.lift = line(2, grey);
    this.downhaul = line(2, grey);
    this.group.add(this.cloth, this.pole, this.guy, this.sheet, this.lift, this.downhaul);
    this.group.visible = false;
  }

  /** `state` absent ou spi affalé : rien n'est affiché. */
  update(state: Readonly<SpinnakerState> | undefined, time: number): void {
    this.group.visible = state !== undefined && state.hoist > 0.02;
    if (!state || !this.group.visible) return;
    // Déchiré d'un coup : la toile s'ouvre en une demi-seconde et part en lambeaux.
    this.torn.value = state.torn ? Math.min(1, this.torn.value + 0.04) : 0;
    const flog = 0.5 * this.torn.value;
    const c = spinnakerCorners(this.g, state);
    for (let j = 0; j <= ROWS; j++) {
      const v = rowHeight(j / ROWS);
      for (let i = 0; i <= COLS; i++) {
        spinnakerPoint(c, state, time, i / COLS, v, this.p);
        if (flog > 0) {
          const u = i / COLS;
          const loose = flog * Math.sin(Math.PI * Math.min(1, v * 1.02)) * Math.min(1, 6 * u * (1 - u) + 0.1);
          const w = loose * (Math.sin(13 * time + 21 * u - 6 * v) + 0.6 * Math.sin(19 * time - 34 * u + 9 * v));
          this.p.x += c.belly.x * w;
          this.p.y += c.belly.y * w + 0.3 * loose * Math.sin(16 * time + 27 * u);
        }
        const k = (j * (COLS + 1) + i) * 3;
        this.pos[k] = this.p.y;
        this.pos[k + 1] = this.p.z;
        this.pos[k + 2] = -this.p.x;
      }
    }
    this.geom.attributes.position!.needsUpdate = true;
    this.geom.computeVertexNormals();

    const heel = fromBoat(c.poleHeel);
    const tack = fromBoat(c.tack);
    const tip = fromBoat(c.poleTip);
    const d = tip.clone().sub(heel);
    this.pole.position.copy(heel).addScaledVector(d, 0.5);
    this.pole.scale.y = d.length();
    this.pole.quaternion.setFromUnitVectors(UP, d.normalize());

    const windward = state.side >= 0 ? 1 : -1;
    // Le bras tient la voile, pas le tangon : pendant l'empannage, chacun garde son coin.
    const clew = fromBoat(spinnakerPoint(c, state, time, 1, 0, this.p));
    // Bras et écoute : du coin de voile à la poulie du tableau arrière ; le bras revient au winch.
    const block = (side: number): THREE.Vector3 => b3(sToX(0.5), side * (halfBeamAt(0.5) - 0.08), sheerAt(0.5) + 0.08);
    const winch = b3(sToX(1.85), windward * (COCKPIT.halfWidth + 0.16), sheerAt(1.85) + 0.16);
    setLine(this.guy, [tack, block(windward), winch]);
    setLine(this.sheet, [clew, block(-windward)]);
    const m = this.g.mast;
    setLine(this.lift, [b3(m.step.x + 0.08, 0, m.spreaderZ - 0.4), tip]);
    setLine(this.downhaul, [b3(m.step.x + 0.9, 0, sheerAt(5.6) + 0.12), tip]);
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Line) o.geometry.dispose();
    });
    this.materials.forEach((m) => m.dispose());
  }
}

function line(n: number, mat: THREE.LineBasicMaterial): THREE.Line {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
  const l = new THREE.Line(g, mat);
  l.frustumCulled = false;
  return l;
}

function setLine(l: THREE.Line, pts: readonly THREE.Vector3[]): void {
  const attr = l.geometry.attributes.position as THREE.BufferAttribute;
  pts.forEach((p, i) => attr.setXYZ(i, p.x, p.y, p.z));
  attr.needsUpdate = true;
}
