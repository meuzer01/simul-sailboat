/**
 * Places d'amarrage du joueur : contour jaune posé sur l'eau et panneau avec le
 * numéro, visibles en approchant. Cachés en régate, où l'on ne s'amarre pas,
 * sauf au tour des ponts : on y voit les places imposées qui restent à faire, et de plus loin.
 */
import * as THREE from 'three';
import type { Berth, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { bearingToUnit, worldToThree } from '@/core/frame';
import type { SimState } from '@/sim/state';
import { isRaceBerth } from '@/regatta/piers';
import { Ribbon } from './ribbon';

const VISIBLE_RANGE = 350;
const RACE_RANGE = 900;
const HALF_LENGTH = 4.3;
const HALF_WIDTH = 1.75;
/** Points par côté du contour. */
const STEPS = 6;

export class BerthMarkers implements SceneOverlay {
  private readonly marks: { berth: Berth; ribbon: Ribbon; sign: THREE.Sprite }[] = [];

  constructor(private readonly berths: readonly Berth[]) {}

  attach(ctx: RenderContext): void {
    for (const berth of this.berths) {
      const ribbon = new Ribbon({ capacity: 4 * STEPS + 1, color: 0xffd21f, width: 0.16, widthRef: 60, height: 0.08 });
      ribbon.mesh.name = `place-${berth.id}`;
      const u = bearingToUnit(berth.heading);
      const corners = [[1, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]] as const;
      const xs = new Float32Array(4 * STEPS + 1);
      const ys = new Float32Array(4 * STEPS + 1);
      const alphas = new Float32Array(4 * STEPS + 1).fill(0.95);
      for (let i = 0; i <= 4 * STEPS; i++) {
        const side = Math.min(3, Math.floor(i / STEPS));
        const t = i / STEPS - side;
        const a = (corners[side]![0] * (1 - t) + corners[side + 1]![0] * t) * HALF_LENGTH;
        const b = (corners[side]![1] * (1 - t) + corners[side + 1]![1] * t) * HALF_WIDTH;
        xs[i] = berth.position.x + u.x * a + u.y * b;
        ys[i] = berth.position.y + u.y * a - u.x * b;
      }
      ribbon.set(xs, ys, alphas, 4 * STEPS + 1);
      const sign = new THREE.Sprite(new THREE.SpriteMaterial({ map: signTexture(berth.id), transparent: true, depthWrite: false }));
      sign.position.copy(worldToThree(berth.position, 3) as THREE.Vector3);
      sign.scale.set(2.4, 1.5, 1);
      this.marks.push({ berth, ribbon, sign });
      ctx.scene.add(ribbon.mesh, sign);
    }
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, _frame: FrameInfo): void {
    const r = state.regatta;
    const ponts = r?.course === 'ponts';
    for (const m of this.marks) {
      const d = Math.hypot(boat.position.x - m.berth.position.x, boat.position.y - m.berth.position.y);
      const shown = (!r || (ponts && isRaceBerth(m.berth.id) && !r.piersDone.includes(m.berth.id))) && state.mooring?.berth !== m.berth && d < (ponts ? RACE_RANGE : VISIBLE_RANGE);
      m.ribbon.mesh.visible = shown;
      // Dans la place, le panneau gênerait la vue ; en course, il cacherait le commissaire.
      m.sign.visible = shown && d > (ponts ? 45 : 6);
      const k = Math.max(1, d / 70);
      m.sign.scale.set(2.4 * k, 1.5 * k, 1);
    }
  }

  dispose(): void {
    for (const m of this.marks) {
      m.ribbon.mesh.removeFromParent();
      m.sign.removeFromParent();
      m.sign.material.map?.dispose();
      m.sign.material.dispose();
    }
  }
}

function signTexture(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 80;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffd21f';
  g.strokeStyle = '#10263a';
  g.lineWidth = 6;
  g.beginPath();
  g.roundRect(5, 5, 118, 70, 14);
  g.fill();
  g.stroke();
  g.fillStyle = '#10263a';
  g.font = 'bold 46px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 43);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
