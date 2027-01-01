/**
 * Le voilier FANTÔME (demande de fab) : un concurrent qui suit la même route
 * générale que le joueur, mais en zigzaguant autour d'elle en longs bords. Il
 * la coupe toutes les 5 minutes en moyenne, le plus souvent devant l'étrave :
 * c'est un handicap, il faut le surveiller et parfois manœuvrer.
 *
 * Pilotage : un point visé se déplace dans le repère du joueur. Il s'écarte de
 * ESCORT_OFFSET sur un côté de la route moyenne, puis revient et la traverse à
 * la date du prochain croisement. Le fantôme rejoint ce point comme un voilier :
 * jamais dans le lit du vent (il tire des bords), vitesse tirée de la polaire
 * avec une marge pour ne pas se laisser distancer, rives et zones évitées. Il ne
 * cherche pas la collision, mais il est solide comme les autres voiliers.
 *
 * GhostTraffic enveloppe les autres voiliers : le fantôme n'apparaît dans
 * `boats` que pendant les modes où il est activé (back-office).
 */
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import type { Meters, Radians, Seconds } from '@/core/units';
import { clamp, degToRad, knotsToMs, msToKnots, radToDeg, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import type { Rng } from '@/core/rng';
import type { TrafficBoat, TrafficModel, TrafficStepInput, WindSample, WorldQuery } from '@/contracts';
import { cloneBoatState, defaultControls, emptyTelemetry } from '@/contracts';
import { polarSpeedKnots } from '@/physics/polars';
import { copyState, routeBlocked, updateLook, type SimBoat } from './sailingTraffic';

/** Modes de jeu où le fantôme navigue. */
export interface GhostModes {
  normal: boolean;
  regatta: boolean;
}

export const GHOST_ID = 100;
/** Couleur de coque propre au fantôme (TRAFFIC_HULL_COLORS). */
const GHOST_VARIANT = 10;

/** Temps entre deux croisements : 5 min en moyenne (demande de fab), un peu irrégulier. */
export const CROSSING_MEAN: Seconds = 300;
const CROSSING_SPREAD: Seconds = 60;
/** Écart maximal avec la route du joueur, en bout de bord. */
const ESCORT_OFFSET: Meters = 420;
/** Joueur au près : bords plus courts, sinon le fantôme perd trop de terrain sur l'autre amure. */
const UPWIND_OFFSET: Meters = 240;
/** Au croisement : distance devant l'étrave du joueur (ou derrière son tableau, une fois sur trois). */
const AHEAD: readonly [Meters, Meters] = [55, 100];
const ASTERN: readonly [Meters, Meters] = [50, 90];
const ASTERN_SHARE = 1 / 3;

/** Lissage de la route et de la vitesse moyennes du joueur. */
const COURSE_TAU: Seconds = 60;
const VELOCITY_TAU: Seconds = 20;
/** Temps visé pour rattraper un écart avec le point visé. */
const CATCH_UP: Seconds = 35;

/** Vitesse par rapport à la polaire : il traîne ou force l'allure pour être au rendez-vous. */
const MIN_EFFORT = 0.4;
const MAX_EFFORT = 1.35;
/** Jamais plus près du lit du vent. */
const TWA_MIN = degToRad(42);
const TURN_RATE = degToRad(9);

/** Le fantôme change de route s'il doit passer à moins de cette distance d'un autre bateau. */
const CLEARANCE: Meters = 30;
const LOOKAHEAD: Seconds = 30;

/** Ce qu'il en coûte de changer de cap ou d'amure (rad) : garde des bords longs et francs. */
const COST_TURN = 0.35;
const COST_TACK = degToRad(25);

const SPAWN_MIN: Meters = 280;
const SPAWN_MAX: Meters = 1500;

export class GhostTraffic implements TrafficModel {
  readonly boats: TrafficBoat[];
  private readonly ghost: GhostPilot;

  constructor(
    private readonly others: TrafficModel,
    world: WorldQuery,
    rng: Rng,
    private readonly modes: Readonly<GhostModes>,
  ) {
    this.boats = [...others.boats];
    this.ghost = new GhostPilot(world, rng);
  }

  step(input: TrafficStepInput): void {
    this.others.step(input);
    this.follow();
    const wanted = input.regatta ? this.modes.regatta : this.modes.normal;
    const at = this.boats.indexOf(this.ghost.boat);
    if (!wanted) {
      if (at >= 0) this.boats.splice(at, 1);
      this.ghost.leave();
      return;
    }
    this.ghost.step(input, this.others.boats);
    if (at < 0 && this.ghost.placed) this.boats.push(this.ghost.boat);
  }

  /** Les autres voiliers changent en cours de partie (gêneurs des portes, gateBoats.ts) : la liste suit. */
  private follow(): void {
    const all = this.others.boats;
    const ghost = this.boats.includes(this.ghost.boat);
    if (this.boats.length === all.length + (ghost ? 1 : 0) && all.every((b) => this.boats.includes(b))) return;
    this.boats.splice(0, this.boats.length, ...all, ...(ghost ? [this.ghost.boat] : []));
  }

  sink(id: number): void {
    if (id === GHOST_ID) this.ghost.sink();
    else this.others.sink?.(id);
  }

  /** Nouvelle partie : le joueur est revenu au départ, le fantôme se replace près de lui. */
  refloat(): void {
    this.others.refloat?.();
    this.ghost.leave();
  }
}

class GhostPilot {
  readonly boat: SimBoat;
  placed = false;
  private sunk = false;
  speed = 0;
  private wind: WindSample | null = null;
  private windTimer = 0;
  private decideTimer = 0;
  /** Cap et vitesse choisis à la dernière décision. */
  private course: Radians = 0;
  private wantedSpeed = 0;

  // Joueur : route moyenne et vitesse moyenne sur le fond.
  private last: Vec2 | null = null;
  private readonly axis: Vec2 = { x: 0, y: 1 };
  private readonly drift: Vec2 = { x: 0, y: 0 };

  // Croisements : côté actuel (+1 = à tribord de la route), chronomètre, date et distance du prochain.
  private side: 1 | -1 = 1;
  private clock: Seconds = 0;
  private period: Seconds = CROSSING_MEAN;
  private lead: Meters = 0;
  private lastLead: Meters = 0;
  private lastAim: Vec2 | null = null;

  constructor(
    private readonly world: WorldQuery,
    private readonly rng: Rng,
  ) {
    const state = {
      position: { x: 0, y: 0 },
      velocity: { x: 0, y: 0 },
      heading: 0,
      yawRate: 0,
      heel: 0,
      heelRate: 0,
      sailAngles: { main: 0, jib: 0 },
      rudderAngle: 0,
    };
    this.boat = {
      id: GHOST_ID,
      pattern: 'fantome',
      variant: GHOST_VARIANT,
      state,
      prevState: cloneBoatState(state),
      telemetry: emptyTelemetry(),
      controls: defaultControls(),
      maneuver: 'route',
    };
  }

  leave(): void {
    this.placed = false;
    this.sunk = false;
    this.last = null;
  }

  sink(): void {
    this.sunk = true;
    this.speed = 0;
    this.boat.state.velocity = { x: 0, y: 0 };
    this.boat.state.yawRate = 0;
    copyState(this.boat.state, this.boat.prevState);
  }

  step(input: TrafficStepInput, others: readonly TrafficBoat[]): void {
    const { dt } = input;
    const st = this.boat.state;
    if (this.sunk) return copyState(st, this.boat.prevState);
    this.followPlayer(input);
    if (!this.placed && !this.place(input)) return;
    copyState(st, this.boat.prevState);

    this.windTimer -= dt;
    if (!this.wind || this.windTimer <= 0) {
      this.wind = input.windAt(st.position);
      this.windTimer = 0.25;
    }
    const wind = this.wind;

    this.clock += dt;
    if (this.clock >= this.period) this.nextCrossing();

    this.decideTimer -= dt;
    if (this.decideTimer <= 0) {
      this.decideTimer = 0.5;
      this.decide(input, wind, others);
    }

    // Cap, vitesse, déplacement.
    const yawRate = clamp(wrapAnglePi(this.course - st.heading) * 0.8, -TURN_RATE, TURN_RATE);
    st.heading = wrapAngle2Pi(st.heading + yawRate * dt);
    const twa = wrapAnglePi(wind.from - st.heading);
    this.speed = this.nextSpeed(this.speed, wind, st.heading, dt);
    const u = bearingToUnit(st.heading);
    st.velocity.x = u.x * this.speed;
    st.velocity.y = u.y * this.speed;
    st.position.x += st.velocity.x * dt * input.advanceFactor;
    st.position.y += st.velocity.y * dt * input.advanceFactor;
    st.yawRate = yawRate;
    updateLook(this, wind, twa, yawRate, dt);
  }

  /** Route et vitesse moyennes du joueur, mesurées sur sa position (déplacement ×2 compris). */
  private followPlayer(input: TrafficStepInput): void {
    const { dt, player } = input;
    const p = player.position;
    if (!this.last || Math.hypot(p.x - this.last.x, p.y - this.last.y) > 50) {
      const u = bearingToUnit(player.heading);
      this.axis.x = u.x;
      this.axis.y = u.y;
      this.drift.x = player.velocity.x * input.advanceFactor;
      this.drift.y = player.velocity.y * input.advanceFactor;
    } else {
      const vx = (p.x - this.last.x) / dt;
      const vy = (p.y - this.last.y) / dt;
      const kv = 1 - Math.exp(-dt / VELOCITY_TAU);
      this.drift.x += (vx - this.drift.x) * kv;
      this.drift.y += (vy - this.drift.y) * kv;
      const v = Math.hypot(vx, vy);
      if (v > 0.5) {
        const kc = 1 - Math.exp(-dt / COURSE_TAU);
        this.axis.x += (vx / v - this.axis.x) * kc;
        this.axis.y += (vy / v - this.axis.y) * kc;
      }
    }
    this.last = { x: p.x, y: p.y };
  }

  /** Route moyenne (unitaire) ; à défaut (demi-tour en cours), le cap du joueur. */
  private meanCourse(input: TrafficStepInput): Vec2 {
    const n = Math.hypot(this.axis.x, this.axis.y);
    return n > 0.15 ? { x: this.axis.x / n, y: this.axis.y / n } : bearingToUnit(input.player.heading);
  }

  private nextCrossing(): void {
    this.side = -this.side as 1 | -1;
    this.clock = 0;
    this.schedule();
  }

  private schedule(): void {
    this.period = CROSSING_MEAN + this.rng.range(-CROSSING_SPREAD, CROSSING_SPREAD);
    this.lastLead = this.lead;
    this.lead = this.rng.next() < ASTERN_SHARE ? -this.rng.range(...ASTERN) : this.rng.range(...AHEAD);
  }

  /** Apparition à distance du joueur, en eau libre. */
  private place(input: TrafficStepInput): boolean {
    const p = input.player.position;
    for (let i = 0; i < 60; i++) {
      const r = SPAWN_MIN + ((SPAWN_MAX - SPAWN_MIN) * i) / 60;
      const a = this.rng.range(0, 2 * Math.PI);
      const u = bearingToUnit(a);
      const q = { x: p.x + u.x * r, y: p.y + u.y * r };
      if (!this.openWater(q, 100)) continue;
      const wind = input.windAt(q);
      const along = [wind.from + Math.PI / 2, wind.from - Math.PI / 2];
      const heading = along.find((h) => !routeBlocked(this.world, q, h, 6));
      if (heading === undefined) continue;
      const st = this.boat.state;
      st.position = q;
      st.heading = wrapAngle2Pi(heading);
      this.course = st.heading;
      this.wind = wind;
      this.speed = this.wantedSpeed = polarSpeed(wind, Math.PI / 2) * 0.8;
      const v = bearingToUnit(st.heading);
      st.velocity = { x: v.x * this.speed, y: v.y * this.speed };
      copyState(st, this.boat.prevState);
      const m = this.meanCourse(input);
      this.side = (q.x - p.x) * m.y - (q.y - p.y) * m.x >= 0 ? 1 : -1;
      this.lead = 0;
      this.schedule();
      this.clock = this.period / 2; // en bout de bord : premier croisement dans 2 à 3 min
      this.decideTimer = 0;
      this.lastAim = null;
      this.placed = true;
      return true;
    }
    return false;
  }

  private openWater(q: Vec2, margin: Meters): boolean {
    const w = this.world;
    return w.depthAt(q) >= 3 && (w.shoreDistance?.(q) ?? Infinity) >= margin && !w.zoneAt?.(q);
  }

  /** Vitesse sur le fond à prendre pour être au rendez-vous. */
  private desiredVelocity(input: TrafficStepInput, windFrom: Radians): Vec2 {
    const p = input.player.position;
    const u = this.meanCourse(input);
    const r = { x: u.y, y: -u.x }; // tribord de la route
    const f = this.clock / this.period;
    const twaDeg = Math.abs(radToDeg(wrapAnglePi(windFrom - Math.atan2(u.x, u.y))));
    const width = UPWIND_OFFSET + (ESCORT_OFFSET - UPWIND_OFFSET) * clamp((twaDeg - 50) / 30, 0, 1);
    // Triangle : 0 au croisement, `width` à mi-chemin, 0 au croisement suivant.
    const lateral = this.side * width * (1 - Math.abs(2 * f - 1));
    const lateralRate = (this.side * (f < 0.5 ? 1 : -1) * width * 2) / this.period;
    const along = this.lastLead + (this.lead - this.lastLead) * f;
    // Le croisement se fait sur la ligne de cap du joueur, l'escorte autour de sa route moyenne.
    const bow = bearingToUnit(input.player.heading);
    let aim: Vec2 | null = null;
    let k = 1;
    for (; k > 0.1; k -= 0.2) {
      const q = { x: p.x + bow.x * along + r.x * lateral * k, y: p.y + bow.y * along + r.y * lateral * k };
      if (this.openWater(q, 60)) {
        aim = q;
        break;
      }
    }
    // Joueur au port ou collé à la rive : le fantôme attend près du dernier point accessible.
    const waiting = aim === null;
    aim ??= this.lastAim ?? this.boat.state.position;
    this.lastAim = aim;
    const st = this.boat.state;
    const v = { x: (aim.x - st.position.x) / CATCH_UP, y: (aim.y - st.position.y) / CATCH_UP };
    if (!waiting) {
      v.x += this.drift.x + r.x * lateralRate * k;
      v.y += this.drift.y + r.y * lateralRate * k;
    }
    return v;
  }

  /** Choisit le cap le plus proche du cap voulu parmi ceux qu'un voilier peut tenir sans danger. */
  private decide(input: TrafficStepInput, wind: WindSample, others: readonly TrafficBoat[]): void {
    const st = this.boat.state;
    const v = this.desiredVelocity(input, wind.from);
    const ground = Math.hypot(v.x, v.y);
    const wanted = ground > 0.3 ? Math.atan2(v.x, v.y) : this.course;
    const tack = Math.sign(wrapAnglePi(wind.from - this.course));
    this.wantedSpeed = ground / Math.max(input.advanceFactor, 0.1);

    const options: { heading: Radians; cost: number }[] = [];
    const consider = (heading: Radians): void => {
      const twa = wrapAnglePi(wind.from - heading);
      if (Math.abs(twa) < TWA_MIN - 1e-6) return;
      let cost = Math.abs(wrapAnglePi(heading - wanted)) + COST_TURN * Math.abs(wrapAnglePi(heading - this.course));
      if (Math.sign(twa) !== tack) cost += COST_TACK;
      options.push({ heading, cost });
    };
    consider(wanted);
    consider(wind.from + TWA_MIN);
    consider(wind.from - TWA_MIN);
    for (let i = 0; i < 36; i++) consider((i * Math.PI) / 18);
    options.sort((a, b) => a.cost - b.cost);

    const free = options.filter((o) => !routeBlocked(this.world, st.position, o.heading, this.speed * input.advanceFactor));
    // Tout est bouché (fond d'une anse) : on prend la route qui s'éloigne le plus de la rive.
    const choices = free.length > 0 ? free : this.awayFromShore(options);
    let best = choices[0]!;
    let margin = -1;
    for (const o of choices) {
      const m = this.clearance(o.heading, input, wind, others);
      if (m > margin) {
        best = o;
        margin = m;
      }
      if (m >= CLEARANCE) break; // le premier cap assez dégagé ; à défaut, le plus dégagé
    }
    this.boat.maneuver = best === choices[0] ? 'route' : 'evitement';
    this.course = wrapAngle2Pi(best.heading);
  }

  private awayFromShore<T extends { heading: Radians }>(options: T[]): T[] {
    const p = this.boat.state.position;
    const room = (o: T): Meters => {
      const u = bearingToUnit(o.heading);
      const q = { x: p.x + u.x * 60, y: p.y + u.y * 60 };
      return this.world.shoreDistance?.(q) ?? this.world.depthAt(q);
    };
    return options.map((o) => ({ o, d: room(o) })).sort((a, b) => b.d - a.d).slice(0, 5).map((x) => x.o);
  }

  /**
   * Plus courte distance à un autre bateau dans les prochaines secondes si l'on prend ce cap,
   * en comptant le virage et la vitesse perdue face au vent (sinon il vire sous l'étrave du joueur).
   */
  private clearance(course: Radians, input: TrafficStepInput, wind: WindSample, others: readonly TrafficBoat[]): Meters {
    const st = this.boat.state;
    const adv = input.advanceFactor;
    const near = [input.player, ...others.map((o) => o.state)].filter(
      (o) => Math.abs(o.position.x - st.position.x) < 500 && Math.abs(o.position.y - st.position.y) < 500,
    );
    let min = Infinity;
    let { x, y } = st.position;
    let heading = st.heading;
    let speed = this.speed;
    for (let t = 1; t <= LOOKAHEAD; t++) {
      heading += clamp(wrapAnglePi(course - heading) * 0.8, -TURN_RATE, TURN_RATE);
      speed = this.nextSpeed(speed, wind, heading, 1);
      x += Math.sin(heading) * speed * adv;
      y += Math.cos(heading) * speed * adv;
      for (const o of near) {
        const dx = o.position.x + o.velocity.x * adv * t - x;
        const dy = o.position.y + o.velocity.y * adv * t - y;
        min = Math.min(min, Math.hypot(dx, dy));
      }
    }
    return min;
  }

  /** Vitesse après dt : tend vers la vitesse voulue, dans les limites de la polaire. */
  private nextSpeed(speed: number, wind: WindSample, heading: Radians, dt: Seconds): number {
    const polar = polarSpeed(wind, wrapAnglePi(wind.from - heading));
    const target = clamp(this.wantedSpeed, polar * MIN_EFFORT, polar * MAX_EFFORT);
    return speed + (target - speed) * (1 - Math.exp(-dt / (target > speed ? 5 : 9)));
  }
}

function polarSpeed(wind: WindSample, twa: Radians): number {
  return knotsToMs(polarSpeedKnots(msToKnots(wind.speed), Math.abs(radToDeg(twa))));
}
