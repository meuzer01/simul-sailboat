/**
 * Rendu des voiliers du trafic : chaque bateau réutilise le modèle 3D complet
 * du First 265 (voiles déformables, bôme, gîte, safran), sans penons, avec une
 * couleur de coque propre, et son propre sillage d'écume (WakeFoam).
 *
 * Performances : un bateau trop loin de la caméra est masqué et n'est plus mis
 * à jour ; seuls les bateaux proches projettent une ombre et dessinent leur écume.
 */
import type * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay, TrafficBoat } from '@/contracts';
import { cloneBoatState } from '@/contracts';
import { worldToThree } from '@/core/frame';
import { lerp, lerpAngle, wrapAngle2Pi } from '@/core/units';
import type { SimOptions, SimState } from '@/sim/state';
import { First265View } from '@/boat/first265View';
import { WakeFoam } from '@/fx/wakeFoam';

/** Couleurs de coque : blanc, marine, vert anglais, rouge, gris clair, crème, bleu roi, sable, anthracite, blanc cassé ; turquoise = voilier fantôme. */
export const TRAFFIC_HULL_COLORS = [0xf5f5f0, 0x1d3557, 0x24533f, 0xa8322d, 0xc9ced3, 0xefe6cf, 0x2a5fa0, 0xd9c7a0, 0x3b4046, 0xfbfaf4, 0x12a594];

/** Au-delà, le bateau n'est plus dessiné (m). */
const DRAW_DISTANCE = 3500;
/** En deçà, ombre portée (m). */
const SHADOW_DISTANCE = 450;
/** En deçà, sillage d'écume (m). */
const WAKE_DISTANCE = 900;
/** Au-delà, les petites pièces (chandeliers, haubans, winches, écoutes…) sont masquées (m). */
const DETAIL_DISTANCE = 250;
/** Rayon sous lequel une pièce compte comme détail (m). */
const DETAIL_RADIUS = 0.9;

interface Item {
  boat: TrafficBoat;
  view: First265View;
  wake: WakeFoam;
  interp: BoatState;
  /** Mini-état lu par WakeFoam (simTime, options, télémétrie du bateau). */
  wakeState: { simTime: number; options: SimOptions; telemetry: TrafficBoat['telemetry'] };
  shadows: boolean;
  /** Petites pièces masquées de loin (moins d'appels de dessin). */
  details: THREE.Object3D[];
  detailed: boolean;
}

export class TrafficView implements SceneOverlay {
  private ctx: RenderContext | null = null;
  private specs: BoatSpecs | null = null;
  private items: Item[] = [];
  private readonly viewOptions: SimOptions = {
    advancedControls: false,
    showTelltales: false,
    showAdvice: false,
    showWake: true,
    showTrack: false,
    showHeadingLine: false,
    speedFactor: 1,
    cockpitView: false,
  };

  attach(ctx: RenderContext, specs: BoatSpecs): void {
    this.ctx = ctx;
    this.specs = specs;
  }

  update(_boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo, ctx: RenderContext): void {
    if (this.items.length !== state.traffic.length) this.sync(state.traffic);
    const cam = ctx.camera.position;
    for (const it of this.items) {
      const b = it.boat;
      interpolate(b.prevState, b.state, frame.alpha, it.interp);
      const p = worldToThree(it.interp.position);
      const d = Math.hypot(p.x - cam.x, p.z - cam.z);
      const visible = d < DRAW_DISTANCE;
      it.view.object.visible = visible;
      if (visible) {
        const shadows = d < SHADOW_DISTANCE;
        if (shadows !== it.shadows) setShadows(it.view.object, shadows);
        it.shadows = shadows;
        const detailed = d < DETAIL_DISTANCE;
        if (detailed !== it.detailed) it.details.forEach((o) => (o.visible = detailed));
        it.detailed = detailed;
        it.view.setOptions(this.viewOptions);
        it.view.update(it.interp, b.telemetry, b.controls, frame);
      }
      it.wakeState.simTime = state.simTime;
      it.wakeState.options = d < WAKE_DISTANCE ? state.options : { ...state.options, showWake: false };
      it.wake.update(it.interp, it.wakeState as unknown as SimState, frame);
    }
  }

  /** Variante de couleur d'un voilier du trafic. */
  variantOf(id: number): number | null {
    return this.items.find((it) => it.boat.id === id)?.boat.variant ?? null;
  }

  /** Modèle 3D d'un voilier du trafic (animation de naufrage). */
  objectFor(id: number): THREE.Object3D | null {
    return this.items.find((it) => it.boat.id === id)?.view.object ?? null;
  }

  dispose(): void {
    this.items.forEach((it) => {
      it.view.dispose();
      it.wake.dispose();
    });
    this.items = [];
  }

  /** Ajoute les voiliers apparus et retire les disparus (le fantôme va et vient) sans toucher aux autres. */
  private sync(boats: readonly TrafficBoat[]): void {
    if (!this.ctx || !this.specs) return;
    this.items = this.items.filter((it) => {
      if (boats.includes(it.boat)) return true;
      it.view.dispose();
      it.wake.dispose();
      return false;
    });
    for (const boat of boats) {
      if (this.items.some((it) => it.boat === boat)) continue;
      const view = new First265View({
        hullColor: TRAFFIC_HULL_COLORS[boat.variant % TRAFFIC_HULL_COLORS.length],
        name: `voilier-${boat.id}`,
      });
      view.attach(this.ctx, this.specs);
      const wake = new WakeFoam();
      wake.attach(this.ctx, this.specs);
      this.items.push({
        boat,
        view,
        wake,
        interp: cloneBoatState(boat.state),
        wakeState: { simTime: 0, options: this.viewOptions, telemetry: boat.telemetry },
        shadows: true,
        details: collectDetails(view.object),
        detailed: true,
      });
    }
  }
}

function interpolate(a: BoatState, b: BoatState, t: number, o: BoatState): void {
  o.position.x = lerp(a.position.x, b.position.x, t);
  o.position.y = lerp(a.position.y, b.position.y, t);
  o.velocity.x = b.velocity.x;
  o.velocity.y = b.velocity.y;
  o.heading = wrapAngle2Pi(lerpAngle(a.heading, b.heading, t));
  o.yawRate = b.yawRate;
  o.heel = lerp(a.heel, b.heel, t);
  o.heelRate = b.heelRate;
  o.sailAngles.main = lerp(a.sailAngles.main, b.sailAngles.main, t);
  o.sailAngles.jib = lerp(a.sailAngles.jib, b.sailAngles.jib, t);
  o.rudderAngle = lerp(a.rudderAngle, b.rudderAngle, t);
}

/** Pièces fixes de petite taille (hors voiles, dont la géométrie change à chaque image). */
function collectDetails(root: THREE.Object3D): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    const m = o as THREE.Mesh | THREE.Line;
    if (!(m as THREE.Mesh).isMesh && !(m as THREE.Line).isLine) return;
    if ((m as THREE.Line).isLine) return void out.push(m);
    if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
    const s = m.scale;
    const r = (m.geometry.boundingSphere?.radius ?? 1) * Math.max(Math.abs(s.x), Math.abs(s.y), Math.abs(s.z));
    if (r < DETAIL_RADIUS && m.frustumCulled) out.push(m);
  });
  return out;
}

function setShadows(root: THREE.Object3D, on: boolean): void {
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = on;
  });
}
