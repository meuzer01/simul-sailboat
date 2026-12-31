/**
 * Ligne de départ de la régate dessinée sur l'eau : pointillés rouges de 50 m
 * entre la bouée Sud et le bateau comité (barque de pêche, rendue avec les
 * autres bateaux de pêche), et le mot « Départ » écrit à plat sur l'eau, côté
 * est, lisible en arrivant pour franchir la ligne vers l'ouest. Une fois la course lancée,
 * le mot devient « Arrivée ». Tour à l'envers (« brume », « tempête ») : le mot est de l'autre côté (ligne franchie vers l'est). Visible seulement pendant une régate, sauf au tour des ponts, qui n'a pas de ligne.
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import type { SimState } from '@/sim/state';
import { REGATTA_COURSE, closestPointOnLine } from '../course';
import { courseFor } from '../gates';
import { Ribbon } from '@/fx/ribbon';
import { GatesView } from './gatesView';
import { dashedLine, waterPlate, wordTexture } from './waterMarking';

/**
 * Taille du mot sur l'eau (m) et recul au sud de la ligne. Lettres étirées dans
 * le sens de la marche (comme un marquage au sol) : vues au ras de l'eau, elles
 * paraissent moins écrasées.
 */
const TEXT_W = 40;
const TEXT_H = 18;
const TEXT_OFFSET = 14;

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
  /** Le mot, posé du côté d'où l'on arrive : à l'est, ou à l'ouest quand le tour se fait à l'envers. */
  private textMesh!: Record<'classique' | 'brume', THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>>;
  private readonly textures: Record<'depart' | 'arrivee', THREE.CanvasTexture | null> = { depart: null, arrivee: null };
  private readonly gates = new GatesView();
  private shown: 'depart' | 'arrivee' | null = null;

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    const { lineA: a, lineB: b } = REGATTA_COURSE;
    this.group.add(dashedLine(a, b, 0xff1a1a));

    // Mot à plat sur l'eau, du côté d'où l'on arrive (à droite de A → B, l'est), le haut
    // des lettres vers le sens de franchissement (l'ouest) : lisible en approchant.
    this.textures.depart = wordTexture('Départ');
    this.textures.arrivee = wordTexture('Arrivée');
    const plate = (id: 'classique' | 'brume') => {
      const c = courseFor(id);
      return waterPlate(c.lineA, c.lineB, TEXT_OFFSET, TEXT_W, TEXT_H, this.textures.depart);
    };
    this.textMesh = { classique: plate('classique'), brume: plate('brume') };
    this.group.add(this.textMesh.classique, this.textMesh.brume);
    this.shown = 'depart';

    this.guide.mesh.visible = false;
    ctx.scene.add(this.guide.mesh);
    this.group.visible = false;
    ctx.scene.add(this.group, this.gates.group);
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, _frame: FrameInfo, _ctx: RenderContext): void {
    const r = state.regatta;
    this.group.visible = r !== null && r.course !== 'ponts';
    this.gates.update(r);
    // Le chrono part au top départ (fin du compte à rebours) : le trait s'efface à ce moment-là.
    const before = this.group.visible && r !== null && (r.phase === 'approche' || r.phase === 'compte');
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
    this.textMesh.brume.visible = courseFor(r.course).turn === -1;
    this.textMesh.classique.visible = !this.textMesh.brume.visible;
    const word = r.phase === 'course' || r.phase === 'arrivee' ? 'arrivee' : 'depart';
    if (word !== this.shown) {
      for (const m of Object.values(this.textMesh)) {
        m.material.map = this.textures[word];
        m.material.needsUpdate = true;
      }
      this.shown = word;
    }
  }

  dispose(): void {
    this.guide.mesh.removeFromParent();
    this.gates.dispose();
    this.group.removeFromParent();
  }
}
