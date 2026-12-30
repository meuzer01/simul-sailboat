/**
 * Deux lignes pédagogiques posées sur l'eau :
 *  - la TRACE (jaune) : le trajet réellement parcouru, qui s'efface en 2 minutes ;
 *  - la LIGNE DE CAP (orange, pointillés) : l'axe du bateau prolongé vers
 *    l'avant, c'est-à-dire où il irait s'il n'y avait pas de dérive.
 * L'écart d'angle entre la trace (derrière) et la ligne de cap (devant) montre
 * la dérive : le bateau « glisse » sous le vent, surtout au près.
 */
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { bearingToUnit } from '@/core/frame';
import type { SimState } from '@/sim/state';
import { Ribbon } from './ribbon';

/** Durée de vie de la trace (s de simulation). */
const TRACK_LIFE = 120;
/** Distance entre deux points de trace (m). */
const TRACK_STEP = 1.5;
const TRACK_CAPACITY = 4000;
/** Longueur de la ligne de cap (m). */
const HEADING_LENGTH = 220;
const HEADING_POINTS = 110; // assez serrés pour suivre les vagues

export class TrackLines implements SceneOverlay {
  private readonly track = new Ribbon({ capacity: TRACK_CAPACITY, color: 0xffd84a, width: 0.35, height: 0.06 });
  private readonly heading = new Ribbon({ capacity: HEADING_POINTS, color: 0xff6a3d, width: 0.35, height: 0.07, dash: 4 });
  // Points de trace (anneau simple : on consomme par le début).
  private xs: number[] = [];
  private ys: number[] = [];
  private ts: number[] = [];
  private start = 0;
  private bowX = 4;
  private readonly bufX = new Float32Array(TRACK_CAPACITY);
  private readonly bufY = new Float32Array(TRACK_CAPACITY);
  private readonly bufA = new Float32Array(TRACK_CAPACITY);
  private readonly hX = new Float32Array(HEADING_POINTS);
  private readonly hY = new Float32Array(HEADING_POINTS);
  private readonly hA = new Float32Array(HEADING_POINTS);

  attach(ctx: RenderContext, specs: BoatSpecs): void {
    this.bowX = specs.geometry.bowX;
    this.track.mesh.name = 'trace';
    this.heading.mesh.name = 'ligne-de-cap';
    ctx.scene.add(this.track.mesh, this.heading.mesh);
  }

  reset(): void {
    this.xs = [];
    this.ys = [];
    this.ts = [];
    this.start = 0;
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, _frame: FrameInfo): void {
    const now = state.simTime;
    this.updateTrack(boat, now, state.options.showTrack);
    this.updateHeading(boat, state.options.showHeadingLine);
  }

  private updateTrack(boat: Readonly<BoatState>, now: number, visible: boolean): void {
    const p = boat.position;
    const last = this.xs.length - 1;
    if (last < this.start || Math.hypot(p.x - this.xs[last]!, p.y - this.ys[last]!) >= TRACK_STEP) {
      this.xs.push(p.x);
      this.ys.push(p.y);
      this.ts.push(now);
    }
    // On continue d'enregistrer quand la trace est masquée : elle réapparaît complète.
    while (this.start < this.ts.length && now - this.ts[this.start]! > TRACK_LIFE) this.start++;
    while (this.ts.length - this.start > TRACK_CAPACITY - 1) this.start++;
    if (this.start > 2000) {
      this.xs.splice(0, this.start);
      this.ys.splice(0, this.start);
      this.ts.splice(0, this.start);
      this.start = 0;
    }
    this.track.visible = visible;
    if (!visible) return;
    let n = 0;
    for (let i = this.start; i < this.xs.length; i++, n++) {
      this.bufX[n] = this.xs[i]!;
      this.bufY[n] = this.ys[i]!;
      const age = (now - this.ts[i]!) / TRACK_LIFE;
      this.bufA[n] = 0.75 * (1 - age) ** 1.3;
    }
    // Dernier point = position actuelle, pour que la trace rejoigne le bateau.
    this.bufX[n] = p.x;
    this.bufY[n] = p.y;
    this.bufA[n] = 0.75;
    n++;
    this.track.set(this.bufX, this.bufY, this.bufA, n);
  }

  private updateHeading(boat: Readonly<BoatState>, visible: boolean): void {
    this.heading.visible = visible;
    if (!visible) return;
    const u = bearingToUnit(boat.heading);
    for (let i = 0; i < HEADING_POINTS; i++) {
      const t = i / (HEADING_POINTS - 1);
      const d = this.bowX + 0.5 + t * HEADING_LENGTH;
      this.hX[i] = boat.position.x + u.x * d;
      this.hY[i] = boat.position.y + u.y * d;
      this.hA[i] = 0.9 * (1 - t) ** 1.2;
    }
    this.heading.set(this.hX, this.hY, this.hA, HEADING_POINTS);
  }

  dispose(): void {
    this.track.mesh.removeFromParent();
    this.heading.mesh.removeFromParent();
    this.track.dispose();
    this.heading.dispose();
  }
}
