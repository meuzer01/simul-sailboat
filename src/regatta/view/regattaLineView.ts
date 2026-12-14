/**
 * Ligne de départ de la régate dessinée sur l'eau : pointillés rouges de 50 m
 * entre la bouée Sud et le bateau comité (barque de pêche, rendue avec les
 * autres bateaux de pêche), et le mot « Départ » écrit à plat sur l'eau, côté
 * est, lisible en arrivant pour franchir la ligne vers l'ouest. Une fois la course lancée,
 * le mot devient « Arrivée ». Visible seulement pendant une régate.
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { worldToThree } from '@/core/frame';
import type { SimState } from '@/sim/state';
import { LINE_CENTRE, REGATTA_COURSE, closestPointOnLine } from '../course';
import { Ribbon } from '@/fx/ribbon';

const DASH = 3;
const GAP = 2;
const LINE_WIDTH = 1.6;
const WATER_Y = 0.14;
/**
 * Taille du mot sur l'eau (m) et recul au sud de la ligne. Lettres étirées dans
 * le sens de la marche (comme un marquage au sol) : vues au ras de l'eau, elles
 * paraissent moins écrasées.
 */
const TEXT_W = 40;
const TEXT_H = 18;
const TEXT_OFFSET = 14;

function wordTexture(word: string): THREE.CanvasTexture {
  const W = 1024;
  const H = 256;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d')!;
  c.font = `900 ${Math.round(H * 0.78)}px system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 22;
  c.strokeStyle = 'rgba(150, 0, 0, 0.95)';
  c.strokeText(word.toUpperCase(), W / 2, H / 2 + 6);
  c.fillStyle = '#ffffff';
  c.fillText(word.toUpperCase(), W / 2, H / 2 + 6);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Points du trait vert bateau → ligne (il suit la surface de l'eau). */
const GUIDE_POINTS = 32;

export class RegattaLineView implements SceneOverlay {
  private readonly group = new THREE.Group();
  /**
   * Trait vert sur l'eau du voilier jusqu'au point le plus proche de la ligne de
   * départ (demande de fab) : visible pendant l'approche et le compte à rebours, effacé
   * dès que le chrono démarre (top départ).
   */
  // Trait fin (0,3 m) en vraie perspective : widthRef immense = pas d'élargissement avec la
  // distance, il s'amincit au loin comme un objet posé sur l'eau (retour de fab).
  private readonly guide = new Ribbon({ capacity: GUIDE_POINTS, color: 0x2ee66b, width: 0.3, widthRef: 1e7, height: 0.1 });
  private readonly gx = new Float32Array(GUIDE_POINTS);
  private readonly gy = new Float32Array(GUIDE_POINTS);
  private readonly ga = new Float32Array(GUIDE_POINTS).fill(0.8);
  private textMesh!: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly textures: Record<'depart' | 'arrivee', THREE.CanvasTexture | null> = { depart: null, arrivee: null };
  private shown: 'depart' | 'arrivee' | null = null;

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    const { lineA: a, lineB: b } = REGATTA_COURSE;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    // Rotation autour de la verticale qui aligne l'axe x local sur la ligne : en three,
    // x local → (cos, −sin) en (x, z), soit (cos, sin) en (Est, Nord).
    const yaw = Math.atan2(uy, ux);

    const dashMat = new THREE.MeshBasicMaterial({ color: 0xff1a1a, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false });
    const dashGeo = new THREE.PlaneGeometry(DASH, LINE_WIDTH).rotateX(-Math.PI / 2);
    const n = Math.floor((len + GAP) / (DASH + GAP));
    const used = n * DASH + (n - 1) * GAP;
    const dashes = new THREE.InstancedMesh(dashGeo, dashMat, n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const one = new THREE.Vector3(1, 1, 1);
    for (let i = 0; i < n; i++) {
      const d = (len - used) / 2 + i * (DASH + GAP) + DASH / 2;
      const p = worldToThree({ x: a.x + ux * d, y: a.y + uy * d }, WATER_Y);
      dashes.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q, one));
    }
    dashes.renderOrder = 2;
    this.group.add(dashes);

    // Mot à plat sur l'eau, du côté d'où l'on arrive (à droite de A → B, l'est), le haut
    // des lettres vers le sens de franchissement (l'ouest) : lisible en approchant.
    this.textures.depart = wordTexture('Départ');
    this.textures.arrivee = wordTexture('Arrivée');
    const textGeo = new THREE.PlaneGeometry(TEXT_W, TEXT_H).rotateX(-Math.PI / 2);
    const textMat = new THREE.MeshBasicMaterial({ map: this.textures.depart, transparent: true, depthWrite: false, toneMapped: false });
    this.textMesh = new THREE.Mesh(textGeo, textMat);
    const tp = worldToThree({ x: LINE_CENTRE.x + uy * TEXT_OFFSET, y: LINE_CENTRE.y - ux * TEXT_OFFSET }, WATER_Y);
    this.textMesh.position.set(tp.x, tp.y, tp.z);
    this.textMesh.rotation.y = yaw;
    this.textMesh.renderOrder = 2;
    this.group.add(this.textMesh);
    this.shown = 'depart';

    this.guide.mesh.visible = false;
    ctx.scene.add(this.guide.mesh);
    this.group.visible = false;
    ctx.scene.add(this.group);
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, _frame: FrameInfo, _ctx: RenderContext): void {
    const r = state.regatta;
    this.group.visible = r !== null;
    // Le chrono part au top départ (fin du compte à rebours) : le trait s'efface à ce moment-là.
    const before = r !== null && (r.phase === 'approche' || r.phase === 'compte');
    this.guide.mesh.visible = before;
    if (before) {
      const p = boat.position;
      const q = closestPointOnLine(REGATTA_COURSE, p);
      for (let i = 0; i < GUIDE_POINTS; i++) {
        const t = i / (GUIDE_POINTS - 1);
        this.gx[i] = p.x + (q.x - p.x) * t;
        this.gy[i] = p.y + (q.y - p.y) * t;
      }
      this.guide.set(this.gx, this.gy, this.ga, GUIDE_POINTS);
    }
    if (!r) return;
    const word = r.phase === 'course' || r.phase === 'arrivee' ? 'arrivee' : 'depart';
    if (word !== this.shown) {
      this.textMesh.material.map = this.textures[word];
      this.textMesh.material.needsUpdate = true;
      this.shown = word;
    }
  }

  dispose(): void {
    this.guide.mesh.removeFromParent();
    this.group.removeFromParent();
  }
}
