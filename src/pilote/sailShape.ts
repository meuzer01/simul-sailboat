/**
 * FORME DES VOILES vues de dessus (application « pilote »), du guindant à la chute.
 *
 * Le génois recouvre le mât : il ne peut pas le traverser. Pour changer de bord, son
 * point d'écoute remonte vers l'étrave, contourne le mât par DEVANT, puis redescend de
 * l'autre côté ; la toile glisse sur le mât. Une écoute au vent encore bordée l'arrête
 * avant le passage : le génois reste plaqué sur le mât, à contre.
 */
import { FIRST_265_GEOMETRY as G } from '@/contracts';
import { clamp, degToRad, lerp, type Radians } from '@/core/units';
import type { Pt } from './flow';

export const MAIN_PANELS = 14;
export const JIB_PANELS = 28;
/** Panneaux entre l'étai et le mât quand la toile s'appuie sur lui. */
const FRONT = 14;
/** Creux d'une voile pleine, en part de sa corde. */
const BELLY = 0.1;
/** Creux maximal de la toile molle pendant le passage : au-delà, elle se plisse. */
const MAX_BELLY = 0.42;
/** Durée du passage d'un bord à l'autre (s). */
const PASS_TIME = 2;
/** En dessous de cette ouverture, le génois serait dessiné dans le mât. */
const MIN_OPEN = degToRad(12);
/** Le génois qui bat ne change de bord que si le vent a franchement tourné. */
const SIDE_MARGIN = degToRad(4);
/** Plus tiré que cela du côté du vent, le génois y passe ; sinon il reste où il est. */
const PULLED_ACROSS = degToRad(6);

const MAST_Y = G.mast.step.x;
/** Point d'écoute au milieu du passage, et appui de la toile sur le mât. */
const FRONT_OF_MAST: Pt = { x: 0, y: MAST_Y + 0.42 };
const BESIDE_MAST: Pt = { x: 0.3, y: MAST_Y + 0.16 };

const mix = (a: Pt, b: Pt, t: number): Pt => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t) });
const distance = (a: Pt, b: Pt): number => Math.hypot(b.x - a.x, b.y - a.y);
const profile = (u: number): number => 4 * Math.pow(u, 0.8) * (1 - Math.pow(u, 0.8));
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Toile de `a` à `b` ; `off(u)` = écart à la corde, en part de sa longueur, positif vers tribord. */
function cloth(a: Pt, b: Pt, panels: number, off: (u: number) => number): Pt[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const out: Pt[] = [];
  for (let i = 0; i <= panels; i++) {
    const u = i / panels;
    const o = off(u);
    out.push({ x: a.x + dx * u - dy * o, y: a.y + dy * u + dx * o });
  }
  return out;
}

const lengthOf = (line: Pt[]): number => line.reduce((sum, p, i) => (i ? sum + distance(line[i - 1]!, p) : 0), 0);

/** Creux qui loge `length` mètres de toile entre deux points distants de `chord`. */
function bellyFor(length: number, chord: number): number {
  let low = 0;
  let high = MAX_BELLY;
  const straight = { x: 0, y: -1 };
  for (let i = 0; i < 9; i++) {
    const h = (low + high) / 2;
    if (lengthOf(cloth({ x: 0, y: 0 }, straight, 12, (u) => h * profile(u))) * chord < length) low = h;
    else high = h;
  }
  return (low + high) / 2;
}

const jibChord = G.sails.jib.tack.x - G.sails.jib.clew.x;
const JIB_TACK: Pt = { x: 0, y: G.sails.jib.tack.x };
const JIB_LENGTH = lengthOf(cloth({ x: 0, y: 0 }, { x: 0, y: -1 }, 12, (u) => BELLY * profile(u))) * jibChord;

/** Grand-voile : elle tourne autour du mât, en arrière de lui. */
export function mainLine(angle: Radians, flapping: boolean, time: number): Pt[] {
  const { tack, clew } = G.sails.main;
  const length = tack.x - clew.x;
  const from = { x: 0, y: tack.x };
  const to = { x: length * Math.sin(angle), y: tack.x - length * Math.cos(angle) };
  const side = Math.sign(angle) || 1;
  return cloth(from, to, MAIN_PANELS, (u) => (flapping ? 0.07 * u * Math.sin(7 * u - 13 * time + 1.5) : side * BELLY * profile(u)));
}

/**
 * @param pass position du point d'écoute : -1 = à bâbord, 0 = devant le mât, +1 = à tribord
 * @param open ouverture (≥ 0) une fois le passage terminé
 * @param belly côté du creux, de -1 (bâbord) à +1 (tribord)
 * @param flap part de battement, 0 à 1
 */
export function jibLine(pass: number, open: Radians, belly: number, flap: number, time: number): Pt[] {
  const s = pass < 0 ? -1 : 1;
  const r = smooth(Math.min(1, Math.abs(pass)));
  const a = Math.max(open, MIN_OPEN);
  const rest = { x: s * jibChord * Math.sin(a), y: JIB_TACK.y - jibChord * Math.cos(a) };
  // Le point d'écoute contourne le mât, puis file vers l'arrière le long du bord.
  const around = { x: s * 0.95, y: MAST_Y + 0.1 };
  const clew = mix(mix(FRONT_OF_MAST, around, r), mix(around, rest, r), r);
  const ripple = (u: number): number => 0.07 * u * Math.sin(7 * u - 13 * time);

  // Toile gonflée du côté où se trouve le point d'écoute : rien ne la gêne. Elle ne bat qu'une fois passée.
  const chord = distance(JIB_TACK, clew);
  const h = bellyFor(JIB_LENGTH, chord);
  const free = cloth(JIB_TACK, clew, JIB_PANELS, (u) => lerp(s * h * profile(u), ripple(u), flap * r));

  // Toile gonflée de l'autre côté : elle s'appuie sur le mât, le reste traîne derrière.
  // Voile grande ouverte : la toile passe loin du mât, elle n'a pas à faire le détour.
  const spread = Math.atan2(Math.abs(clew.x), JIB_TACK.y - clew.y);
  const clear = smooth(clamp((spread - degToRad(22)) / degToRad(25), 0, 1));
  const onMast = mix(FRONT_OF_MAST, { x: s * BESIDE_MAST.x, y: BESIDE_MAST.y }, Math.min(1, 4 * r));
  const beside = mix(onMast, mix(JIB_TACK, clew, FRONT / JIB_PANELS), clear);
  const frontBelly = bellyFor(JIB_LENGTH - distance(beside, clew), distance(JIB_TACK, beside));
  const front = cloth(JIB_TACK, beside, FRONT, (u) => -s * frontBelly * profile(u));
  const tail = cloth(beside, clew, JIB_PANELS - FRONT, () => 0);
  const leaning = [...front, ...tail.slice(1)];

  const w = smooth(clamp((belly * s + 1) / 2, 0, 1));
  return free.map((p, i) => mix(leaning[i]!, p, w));
}

export interface JibTarget {
  /** Angle de la voile, + = tribord. */
  angle: Radians;
  belly: 1 | -1;
  flapping: boolean;
  /** Retenu par l'écoute au vent. */
  backed: boolean;
}

/** État affiché du génois : il rejoint le réglage demandé en passant devant le mât. */
export class JibMotion {
  private side: 1 | -1 = 1;
  private pass = 1;
  private open = 0;
  private belly = 1;
  private flap = 0;
  private started = false;

  /** Le génois est en train de changer de bord. */
  get passing(): boolean {
    return this.pass !== this.side;
  }

  update(target: JibTarget, dt: number, time: number): Pt[] {
    const sign = target.angle < 0 ? -1 : 1;
    const undecided = target.backed ? sign === target.belly || Math.abs(target.angle) < PULLED_ACROSS : target.flapping && Math.abs(target.angle) < SIDE_MARGIN;
    if (!this.started || !undecided) this.side = sign;
    // En battant, le creux n'a pas de côté : il suit le point d'écoute.
    const belly = target.flapping ? this.side : target.belly;
    if (!this.started) {
      this.started = true;
      this.pass = this.side;
      this.open = Math.abs(target.angle);
      this.belly = belly;
      this.flap = target.flapping ? 1 : 0;
    }
    const ease = 1 - Math.exp(-dt / 0.3);
    this.open = lerp(this.open, Math.abs(target.angle), ease);
    this.belly = lerp(this.belly, belly, ease);
    this.flap = lerp(this.flap, target.flapping ? 1 : 0, ease);
    const step = (2 * dt) / PASS_TIME;
    this.pass = this.pass + clamp(this.side - this.pass, -step, step);
    return jibLine(this.pass, this.open, this.belly, this.flap, time);
  }
}
