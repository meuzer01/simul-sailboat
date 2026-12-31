/**
 * Ce qu'on doit ENTENDRE, calculé à partir de l'état du bateau : logique pure,
 * sans Web Audio (testée sous Node). À chaque image, `SoundDirector.step` donne
 * les niveaux des sons continus (vent, eau) et la liste des sons brefs à jouer
 * (battements de toile, claquements, clapot, mouettes). Le rendu est dans soundVoices.ts.
 */
import type { BoatState } from '@/contracts';
import type { SimState } from '@/sim/state';
import type { HornKind } from '@/regatta/startProcedure';
import type { Rng } from '@/core/rng';
import { clamp, degToRad, lerp } from '@/core/units';

export type SoundingSail = 'main' | 'jib' | 'spi';
const SAILS: readonly SoundingSail[] = ['main', 'jib', 'spi'];

export interface SailSound {
  /** 0 = voile pleine, 1 = faseye complètement. */
  luff: number;
  /** Part de la voile qui est établie (0 = affalée ou enroulée). */
  area: number;
  /** Côté et ouverture (rad, + = tribord). */
  angle: number;
}

export interface SoundScene {
  /** Durée réelle de l'image (s). */
  dt: number;
  paused: boolean;
  /** Partie finie : échoué (voiles encore en l'air) ou naufrage (le bateau coule). */
  over: 'non' | 'echoue' | 'naufrage';
  /** Vent apparent : force (m/s) et angle (rad). */
  windSpeed: number;
  windAngle: number;
  /** Vitesse dans l'eau (m/s). */
  boatSpeed: number;
  sails: Record<SoundingSail, SailSound>;
  /** Distance de l'oreille (la caméra) au bateau (m). */
  distance: number;
  /** Course « tempête » : mer formée (0..1), étrave qui vient d'enfourner (0..1), spi qui se déchire à cet instant. */
  sea?: number;
  slam?: number;
  tear?: boolean;
  /** Choc contre un ponton à cet instant (0..1 selon la vitesse). */
  bump?: number;
  /** Coups de corne de brume du commissaire à cet instant, et d'où ils viennent. */
  horns?: { kinds: readonly HornKind[]; from: Spot };
  /** Moteur : absent = arrêté. `rev` : 0 = ralenti, 1 = à fond. */
  engine?: { phase: 'demarre' | 'tourne'; rev: number };
}

/** Direction et distance d'un son vu de la caméra. */
export interface Spot {
  /** -1 = à gauche, +1 = à droite. */
  pan: number;
  distance: number;
}

export interface GullScene {
  /** Mouettes qui viennent de s'envoler. */
  departures: readonly Spot[];
  /** Un point par groupe : null = pas en vol. */
  flocks: readonly (Spot | null)[];
}

export type ShotKind = 'battement' | 'claquement' | 'clapot' | 'cri' | 'ailes' | 'paquet' | 'dechirure' | 'demarreur' | 'arret' | 'choc' | HornKind;

export interface Shot {
  kind: ShotKind;
  gain: number;
  pan: number;
  /** Attente avant de jouer (s). */
  delay: number;
  /** Hauteur : 1 = normale. */
  rate: number;
  /** Choix de la variante, [0, 1[. */
  variant: number;
}

export interface SoundFrame {
  wind: { gain: number; cutoff: number };
  water: { gain: number; cutoff: number };
  /** Diesel : niveau et explosions par seconde (un seul cylindre : on les distingue au ralenti). */
  engine: { gain: number; beat: number };
  shots: Shot[];
}

const IDLE_BEAT = 6.4;
const FULL_BEAT = 16.5;
const GULL_RANGE = 260;
const NO_GULLS: GullScene = { departures: [], flocks: [] };
const VOICE: Record<SoundingSail, { gain: number; pitch: number; pan: number }> = {
  main: { gain: 1, pitch: 0.95, pan: 0.1 },
  jib: { gain: 0.85, pitch: 1.15, pan: -0.1 },
  spi: { gain: 0.9, pitch: 1.4, pan: 0 },
};
/** Après une réinitialisation ou un départ de régate, les voiles se placent d'un coup : pas de claquement. */
const QUIET_AFTER_JUMP = 1.5;
/** Temps minimal entre deux claquements de la même voile (s). */
const SNAP_REST = 2.5;

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Scène sonore lue dans l'état du jeu. */
export function soundScene(boat: Readonly<BoatState>, state: Readonly<SimState>, dt: number, distance: number): SoundScene {
  const t = state.telemetry;
  const plain = (id: 'main' | 'jib'): SailSound => ({
    luff: t.sails[id].luffing,
    area: t.sails[id].effectiveArea / state.specs.sails[id].area,
    angle: boat.sailAngles[id],
  });
  const s = boat.spinnaker;
  const e = boat.engine;
  // Spi : il bat quand il est dégonflé, quand son bord au vent se replie, et pendant l'envoi ou l'affalage.
  const moving = s && s.hoist < 0.95 ? 0.6 : 0;
  return {
    dt,
    paused: state.paused,
    over: state.wreck ? 'naufrage' : state.stranded ? 'echoue' : 'non',
    windSpeed: t.apparentWindSpeed,
    windAngle: t.apparentWindAngle,
    boatSpeed: Math.abs(t.speedThroughWater),
    sails: {
      main: plain('main'),
      jib: plain('jib'),
      spi: s ? { luff: Math.max(s.collapse, 0.6 * s.curl, moving), area: s.hoist, angle: 0 } : { luff: 0, area: 0, angle: 0 },
    },
    distance,
    ...(e && (e.running || e.crank > 0) ? { engine: { phase: e.running ? 'tourne' : 'demarre', rev: Math.abs(e.power) } as const } : {}),
  };
}

/** Position d'un son par rapport à la caméra ; `right` = vecteur unitaire vers la droite de l'image. */
export function spotFrom(ear: Vec3, right: Vec3, p: Vec3): Spot {
  const d = { x: p.x - ear.x, y: p.y - ear.y, z: p.z - ear.z };
  const distance = Math.hypot(d.x, d.y, d.z);
  return { distance, pan: distance > 1 ? clamp((0.85 * (d.x * right.x + d.y * right.y + d.z * right.z)) / distance, -1, 1) : 0 };
}
interface Vec3 { x: number; y: number; z: number }

/** Niveau d'une mouette selon sa distance : 1 tout près, 0 au-delà de 260 m. */
export const gullLoudness = (distance: number): number =>
  clamp(30 / Math.max(distance, 1), 0, 1) * (1 - smooth(0.6 * GULL_RANGE, GULL_RANGE, distance));

/** Niveau de la corne de brume : jamais en dessous d'un seuil bien audible. */
export const hornLoudness = (distance: number): number => 0.12 + 0.3 / (1 + (distance / 200) ** 2);

/** Force du vent dans la toile : 1 vers 9 m/s (32 km/h). */
const sailWind = (speed: number): number => clamp((speed / 9) ** 1.3, 0.03, 1.8);

/** Oreille d'une voile : repère le moment où elle claque (empannage) ou se regonfle (virement, relance). */
class SnapWatch {
  private luffTime = 0;
  private sinceLuff = Infinity;
  private armed = false;
  private side = 0;
  private last = NaN;
  private crossing: { time: number; peak: number } | null = null;
  private rest = 0;

  forget(): void {
    this.luffTime = 0;
    this.armed = false;
    this.side = 0;
    this.last = NaN;
    this.crossing = null;
  }

  /** Force du claquement à jouer maintenant, 0 = rien. */
  step(sail: SailSound, windSpeed: number, windAngle: number, dt: number): number {
    this.rest -= dt;
    if (sail.area < 0.08) {
      this.forget();
      return 0;
    }
    const wind = sailWind(windSpeed);
    let snap = 0;

    // Empannage : la voile traverse, puis s'arrête net au bout de son écoute.
    const rate = dt > 0 && !Number.isNaN(this.last) ? Math.abs(sail.angle - this.last) / dt : 0;
    this.last = sail.angle;
    const side = Math.abs(sail.angle) > 0.03 ? Math.sign(sail.angle) : 0;
    if (side !== 0) {
      if (this.side !== 0 && side !== this.side && Math.abs(windAngle) > degToRad(100)) this.crossing = { time: 0, peak: rate };
      this.side = side;
    }
    if (this.crossing) {
      const c = this.crossing;
      c.time += dt;
      c.peak = Math.max(c.peak, rate);
      if (rate < 0.35 * c.peak || c.time > 2) {
        snap = wind ** 0.7 * clamp(0.5 + 0.3 * c.peak, 0.5, 1.3);
        this.crossing = null;
      }
    }

    // La toile battait et se regonfle : plus c'est vif, plus ça claque.
    if (sail.luff > 0.6) {
      this.luffTime += dt;
      this.sinceLuff = 0;
      if (this.luffTime > 0.25) this.armed = true;
    } else {
      this.luffTime = 0;
      this.sinceLuff += dt;
      if (this.armed && sail.luff < 0.2) {
        this.armed = false;
        if (this.sinceLuff < 3) snap = Math.max(snap, wind * lerp(1, 0.35, this.sinceLuff / 3));
      }
    }
    if (snap <= 0 || this.rest > 0) return 0;
    this.rest = SNAP_REST;
    return snap;
  }
}

export class SoundDirector {
  private readonly watch: Record<SoundingSail, SnapWatch> = { main: new SnapWatch(), jib: new SnapWatch(), spi: new SnapWatch() };
  private readonly nextFlap: Record<SoundingSail, number> = { main: 0, jib: 0, spi: 0 };
  private nextLap = 0.5;
  private nextCall: number[] = [];
  private quiet = QUIET_AFTER_JUMP;
  private engine: 'arrete' | 'demarre' | 'tourne' = 'arrete';
  /** Ondulations lentes du vent et de l'eau (le souffle n'est jamais régulier). */
  private readonly breath: Wander;
  private readonly swash: Wander;

  constructor(private readonly rng: Rng) {
    this.breath = new Wander(rng, 1.1, 0.55);
    this.swash = new Wander(rng, 3.1, 0.35);
  }

  /** Le bateau vient d'être replacé d'un coup (réinitialisation, départ de régate). */
  jump(): void {
    this.quiet = QUIET_AFTER_JUMP;
    this.engine = 'arrete';
    for (const id of SAILS) this.watch[id].forget();
  }

  step(scene: Readonly<SoundScene>, gulls: Readonly<GullScene> = NO_GULLS): SoundFrame {
    const dt = clamp(scene.dt, 0, 0.25);
    const shots: Shot[] = [];
    // Caméra éloignée : le bateau s'entend moins (inchangé jusqu'à une vingtaine de mètres).
    const near = 1 / (1 + (Math.max(0, scene.distance - 20) / 60) ** 2);
    const v = scene.boatSpeed;
    const wind = scene.windSpeed;

    this.sailShots(scene, dt, near, shots);

    // Clapot : petites claques irrégulières, plus rares à l'arrêt.
    const waterPause = scene.paused ? 0.25 : 1;
    this.nextLap -= dt;
    if (this.nextLap <= 0) {
      this.nextLap = this.rng.range(0.25, 1.5) / (0.9 + 0.35 * Math.min(v, 5));
      const strength = 0.45 + 0.35 * Math.min(1, wind / 10) + 0.12 * Math.min(v, 5);
      this.shot(shots, 'clapot', 0.038 * near * waterPause * strength * this.rng.range(0.35, 1), this.rng.range(-0.6, 0.6), this.rng.range(0.8, 1.25));
    }
    // Mer formée : l'étrave tape et l'eau retombe en gerbe.
    if (scene.slam) this.shot(shots, 'paquet', 0.34 * scene.slam ** 0.8 * near, this.rng.range(-0.25, 0.25), this.rng.range(0.85, 1.12));
    if (scene.tear) this.shot(shots, 'dechirure', 0.5 * near, 0, 1);
    if (scene.bump) this.shot(shots, 'choc', lerp(0.4, 0.75, scene.bump) * near, 0, this.rng.range(0.92, 1.06));
    // La corne porte loin : elle s'entend de tout le plan d'eau, un peu moins fort à distance.
    if (scene.horns) {
      const { kinds, from } = scene.horns;
      for (const kind of kinds) this.shot(shots, kind, hornLoudness(from.distance), from.pan, 1);
    }
    this.gullShots(gulls, dt, shots);
    const engine = this.engineSound(scene, near, shots);

    return {
      engine,
      wind: {
        gain: clamp(0.038 * (wind / 8) ** 1.3, 0.004, 0.13) * this.breath.step(dt) * (scene.paused ? 0.5 : 1),
        cutoff: clamp(380 + 45 * wind, 380, 1300),
      },
      water: {
        gain: (0.034 * clamp(v / 3, 0, 1.7) ** 1.3 + 0.03 * (scene.sea ?? 0)) * this.swash.step(dt) * near * waterPause,
        cutoff: clamp(1100 + 450 * v, 1100, 3300),
      },
      shots,
    };
  }

  /** Vieux diesel : démarreur, battement régulier, derniers coups à l'arrêt. */
  private engineSound(scene: Readonly<SoundScene>, near: number, shots: Shot[]): SoundFrame['engine'] {
    const e = scene.engine;
    const now = scene.over === 'non' && e ? e.phase : 'arrete';
    if (now === 'demarre' && this.engine === 'arrete') this.shot(shots, 'demarreur', 0.2 * near, 0, 1);
    if (now === 'arrete' && this.engine === 'tourne' && scene.over === 'non') this.shot(shots, 'arret', 0.2 * near, 0, 1);
    this.engine = now;
    if (now !== 'tourne') return { gain: 0, beat: IDLE_BEAT };
    return { gain: lerp(0.055, 0.085, e!.rev) * near * (scene.paused ? 0.3 : 1), beat: lerp(IDLE_BEAT, FULL_BEAT, e!.rev) };
  }

  private sailShots(scene: Readonly<SoundScene>, dt: number, near: number, shots: Shot[]): void {
    if (scene.paused || scene.over === 'naufrage') return;
    this.quiet -= dt;
    const wind = sailWind(scene.windSpeed);
    const calm = scene.over === 'echoue' ? 0.5 : 1;
    for (const id of SAILS) {
      const sail = scene.sails[id];
      const voice = VOICE[id];
      const snap = this.watch[id].step(sail, scene.windSpeed, scene.windAngle, dt);
      if (snap > 0 && this.quiet <= 0 && scene.over === 'non') {
        this.shot(shots, 'claquement', 0.26 * snap * voice.gain * Math.sqrt(clamp(sail.area, 0, 1)) * near, voice.pan, voice.pitch * this.rng.range(0.92, 1.08));
      }
      const flutter = sail.area < 0.08 ? 0 : smooth(0.12, 0.7, sail.luff);
      if (flutter <= 0) {
        this.nextFlap[id] = 0;
        continue;
      }
      this.nextFlap[id] -= dt;
      if (this.nextFlap[id] > 0) continue;
      this.nextFlap[id] = this.rng.range(0.6, 1.35) / (4 + 5 * Math.min(1, wind));
      const gain = 0.13 * voice.gain * flutter * wind * Math.sqrt(clamp(sail.area, 0, 1)) * calm * near;
      this.shot(shots, 'battement', gain * this.rng.range(0.5, 1), voice.pan + this.rng.range(-0.2, 0.2), voice.pitch * this.rng.range(0.85, 1.15));
    }
  }

  private gullShots(gulls: Readonly<GullScene>, dt: number, shots: Shot[]): void {
    const { rng } = this;
    // Envol : les ailes tout de suite, puis un ou deux cris.
    for (const g of gulls.departures.slice(0, 6)) {
      const loud = gullLoudness(g.distance);
      if (loud < 0.03) continue;
      this.shot(shots, 'ailes', 0.28 * loud, g.pan, rng.range(0.85, 1.15), rng.range(0, 0.25));
      const cries = rng.next() < 0.7 ? 1 + Math.floor(rng.next() * 2) : 0;
      for (let i = 0; i < cries; i++) this.cry(shots, g, rng.range(0.1, 0.7) + i * rng.range(0.5, 0.9));
    }
    // Groupe qui passe : des cris de temps en temps, plus fournis quand il est au-dessus.
    gulls.flocks.forEach((g, i) => {
      const loud = g ? gullLoudness(g.distance) : 0;
      if (!g || loud < 0.03) return;
      this.nextCall[i] = (this.nextCall[i] ?? rng.range(0, 1)) - dt;
      if (this.nextCall[i]! > 0) return;
      this.nextCall[i] = rng.range(0.7, 2.6) / (0.5 + loud);
      this.cry(shots, g, 0);
    });
  }

  private cry(shots: Shot[], g: Spot, delay: number): void {
    this.shot(shots, 'cri', 0.45 * gullLoudness(g.distance) * this.rng.range(0.55, 1), g.pan, this.rng.range(0.88, 1.14), delay);
  }

  private shot(shots: Shot[], kind: ShotKind, gain: number, pan: number, rate: number, delay = 0): void {
    if (gain > 0.0005) shots.push({ kind, gain, pan: clamp(pan, -1, 1), delay, rate, variant: this.rng.next() });
  }
}

/** Valeur qui erre entre `low` et 1, `hz` fois par seconde. */
class Wander {
  private from = 1;
  private to = 1;
  private t = 0;
  constructor(private readonly rng: Rng, private readonly hz: number, private readonly low: number) {}

  step(dt: number): number {
    this.t += dt * this.hz;
    if (this.t >= 1) {
      this.t %= 1;
      this.from = this.to;
      this.to = this.rng.range(this.low, 1);
    }
    return lerp(this.from, this.to, this.t);
  }
}
