/**
 * La mer formée (course « tempête », ou météo « forte pluie ») en action : fait avancer les vagues, pose les bateaux
 * dessus, et lance les gerbes quand l'étrave enfourne. Passe APRÈS les vues des
 * bateaux (elle corrige leur pose) et AVANT le naufrage, la météo et le son.
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { bearingToUnit, worldToThree, type Vec2 } from '@/core/frame';
import { clamp } from '@/core/units';
import type { SimState } from '@/sim/state';
import { BOW, BoatRide } from './boatRide';
import { Spray } from './spray';
import { SEA_HALF, stormSea, type SeaState, type StormSea } from './stormSea';
import { Swell } from './swell';

export interface SeaTargets {
  player(): THREE.Object3D | null;
  sailboat(id: number): THREE.Object3D | null;
  /** Barques au mouillage : cap, coque puis plaque de contact avec l'eau. */
  fishing: readonly { position: Vec2; heading: number; objects: () => THREE.Object3D[] }[];
}

const FLAT: SeaState = { sea: 0, seaFrom: 0 };
const DROPS = 2400;
const DROPS_PHONE = 1000;

export class SeaOverlay implements SceneOverlay {
  /** Mouvement du bateau du joueur (la vue cockpit le suit). */
  readonly ride = new BoatRide();
  private readonly spray: Spray;
  private readonly density: number;
  /** Houle du réglage « forte pluie » ; null par les autres temps. */
  private readonly swell: Swell | null;
  private slam = 0;
  private wet = false;
  private readonly p = new THREE.Vector3();
  private readonly v = new THREE.Vector3();

  constructor(private readonly targets: SeaTargets, phone: boolean, swell = false, private readonly sea: StormSea = stormSea) {
    this.swell = swell ? new Swell() : null;
    this.spray = new Spray(phone ? DROPS_PHONE : DROPS);
    this.density = phone ? 0.45 : 1;
  }

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    ctx.scene.add(this.spray.points);
  }

  /** Force du dernier choc d'étrave, à lire une seule fois (son). */
  takeSlam(): number {
    const s = this.slam;
    this.slam = 0;
    return s;
  }

  get level(): number {
    return this.sea.level;
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo, ctx: RenderContext): void {
    const dt = frame.frameDt;
    const at = worldToThree(boat.position);
    this.sea.step(dt, this.seaState(state, dt), at.x, at.z);
    const active = this.sea.level > 0;
    this.spray.update(dt, { x: state.wind.velocity.x, z: -state.wind.velocity.y }, ctx.camera, ctx.renderer.domElement.height);
    if (!active && !this.wet) return;
    this.wet = active;

    const player = this.targets.player();
    if (player && !state.wreck) {
      if (active) {
        const hit = this.ride.step(dt, this.probe(at.x, at.z, boat.heading));
        this.pose(player, this.ride.heave, this.ride.pitch, this.ride.roll);
        if (!state.paused) this.splash(hit, boat, state, dt);
      } else {
        this.ride.reset();
        this.pose(player, 0, 0, 0);
      }
    }
    for (const b of state.traffic) {
      const o = this.targets.sailboat(b.id);
      if (!o || (state.wreck?.kind === 'voilier' && state.wreck.index === b.id)) continue;
      this.float(o, b.state.heading, 0.8, 0.45);
    }
    this.targets.fishing.forEach((f, i) => {
      if (state.wreck && state.wreck.kind !== 'voilier' && state.wreck.index === i) return;
      const q = worldToThree(f.position);
      if (Math.max(Math.abs(q.x - at.x), Math.abs(q.z - at.z)) > SEA_HALF && active) return;
      const [hull, contact] = f.objects();
      if (hull) this.float(hull, f.heading, 0.9, 0.7, true);
      if (contact) this.float(contact, f.heading, 1, 1, false, 0.05);
    });
  }

  /** Une course qui impose son temps impose aussi sa mer : tout le monde court dans la même. */
  private seaState(state: Readonly<SimState>, dt: number): Readonly<SeaState> | null {
    if (!this.swell) return state.storm;
    if (!state.storm && state.regatta?.course !== 'brume') return this.swell.step(dt, state.windSettings.meanFrom);
    this.swell.flatten();
    return state.storm ?? FLAT;
  }

  /** Lecture de l'eau dans le repère d'un bateau. */
  private probe(x: number, z: number, heading: number): (fwd: number, stbd: number) => number {
    const u = bearingToUnit(heading);
    return (f, s) => this.sea.height(x + u.x * f + u.y * s, z - u.y * f + u.x * s);
  }

  private pose(o: THREE.Object3D, y: number, pitch: number, roll: number): void {
    o.rotation.order = 'YXZ';
    o.position.y = y;
    o.rotation.x = pitch;
    o.rotation.z = -roll;
  }

  /** Bateau secondaire : posé sur l'eau sans inertie. `add` garde son clapot propre. */
  private float(o: THREE.Object3D, heading: number, pitch: number, roll: number, add = false, lift = 0.02): void {
    const w = this.probe(o.position.x, o.position.z, heading);
    const bow = w(2.6, 0);
    const stern = w(-2.6, 0);
    const y = (bow + stern) / 2;
    const px = pitch * Math.atan((bow - stern) / 5.2);
    const rz = roll * Math.atan((w(0, 1) - w(0, -1)) / 2);
    o.rotation.order = 'YXZ';
    if (add) {
      o.position.y += y;
      o.rotation.x += px;
      o.rotation.z += rz;
    } else {
      o.position.y = y + (lift > 0.02 ? 0.02 : 0);
      o.rotation.x = px;
      o.rotation.z = rz;
    }
  }

  /** Gerbe de part et d'autre de l'étrave, puis embruns tant que le nez est dans l'eau. */
  private splash(hit: number, boat: Readonly<BoatState>, state: Readonly<SimState>, dt: number): void {
    const speed = Math.abs(state.telemetry.speedThroughWater);
    const way = clamp(speed / 3, 0.15, 1.2);
    const force = hit * way * clamp(this.sea.level * 1.5, 0, 1);
    if (force > 0.05) this.slam = Math.max(this.slam, clamp(force, 0, 1));
    const depth = clamp(this.ride.bowDepth / 0.5, 0, 1);
    const n = Math.round(this.density * 520 * force) + (Math.random() < 90 * this.density * depth * way * dt ? 3 : 0);
    if (n === 0) return;
    const u = bearingToUnit(boat.heading);
    const k = state.options.speedFactor;
    const lee = state.telemetry.apparentWindAngle >= 0 ? -1 : 1;
    const power = hit > 0 ? 0.45 + 0.55 * force : 0.25;
    for (let i = 0; i < n; i++) {
      // Un peu plus d'eau du côté sous le vent, où l'étrave s'appuie.
      const side = Math.random() < 0.6 ? lee : -lee;
      const back = Math.random() ** 1.5 * 2.2;
      const f = BOW + 0.1 - back;
      const s = side * (0.12 + 0.34 * back);
      this.p.set(boat.position.x + u.x * f + u.y * s, 0, -boat.position.y - u.y * f + u.x * s);
      this.p.y = this.sea.height(this.p.x, this.p.z) + 0.1;
      // Éventail : les gouttes qui partent sur le côté montent moins.
      const fan = Math.random() * 1.35;
      const push = (1.6 + Math.random() ** 1.3 * 5.8) * (0.45 + 0.75 * power);
      const out = side * Math.sin(fan) * push;
      const up = (0.25 + Math.cos(fan)) * push;
      const drive = 0.8 + Math.random() * 0.3;
      this.v.set(boat.velocity.x * k * drive + u.y * out, up, -boat.velocity.y * k * drive + u.x * out);
      const mist = Math.random() < 0.3;
      this.spray.launch(this.p, this.v, mist ? 0.6 + Math.random() * 0.8 : 0.07 + Math.random() * 0.2, 0.8 + Math.random() * 0.9, mist ? 0.34 : 0.95);
    }
  }

  reset(): void {
    this.ride.reset();
    this.slam = 0;
  }

  dispose(): void {
    this.spray.dispose();
  }
}
