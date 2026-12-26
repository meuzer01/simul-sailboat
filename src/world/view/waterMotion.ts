/**
 * Mouvement de la surface du lac : avance l'eau PAS À PAS, image après image.
 *
 * Le vent varie sans arrêt (rafales, bascules). Si le motif était recalculé à
 * chaque image depuis le vent du moment (vent × temps total, vagues orientées
 * autour de l'origine du monde), la moindre variation le ferait sauter, et de
 * plus en plus fort avec la durée de la partie et la distance au port. Ici :
 *  - la dérive des risées et des micro-rides est cumulée ;
 *  - un train de vagues garde une direction FIXE, et ses phases sont comptées
 *    depuis un pivot qui suit la caméra ;
 *  - si le vent tourne nettement, un nouveau train remplace l'ancien en fondu.
 */

/** Vecteur du plan de l'eau (x, z Three). */
export interface PlaneVec {
  x: number;
  y: number;
}

export interface WaveTrain {
  /** Direction de propagation, unitaire. */
  dir: PlaneVec;
  /** Phase de chaque octave au pivot (rad). */
  phases: number[];
}

export const OCTAVES = 6;
/** Nombre d'onde de la première octave (rad/m) et rapport d'une octave à la suivante. */
export const FIRST_WAVENUMBER = 0.55;
export const WAVENUMBER_RATIO = 1.55;
/** Les octaves sont réparties en éventail autour de la direction du train (rad). */
export const FAN_ANGLE = 0.38;

/** Écart de direction du vent qui lance un nouveau train de vagues (rad, ≈ 10°). */
const TURN_THRESHOLD = 0.175;
/** Durée du fondu entre deux trains (s). */
const FADE_TIME = 5;
/** Plus grand pas pris en compte (onglet en arrière-plan…). */
const MAX_DT = 0.25;
/** Les vaguelettes d'un lac avancent à 1-2 m/s : dispersion en eau profonde, ralentie. */
const WAVE_SLOWDOWN = 0.45;
/** Lissage de la force du vent (1/s) : la mer ne réagit pas instantanément. */
const SPEED_RESPONSE = 1.2;
const TAU = Math.PI * 2;

const wavenumber = (i: number): number => FIRST_WAVENUMBER * WAVENUMBER_RATIO ** i;

/** Direction de l'octave i d'un train (même éventail que dans le shader). */
export function octaveDir(dir: Readonly<PlaneVec>, i: number): PlaneVec {
  const a = (i - (OCTAVES - 1) / 2) * FAN_ANGLE;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: dir.x * c - dir.y * s, y: dir.x * s + dir.y * c };
}

export class WaterMotion {
  /** Force du vent lissée (m/s). */
  windSpeed = 3;
  /** Point du plan d'où les phases sont comptées. */
  readonly pivot: PlaneVec = { x: 0, y: 0 };
  /** Déplacement cumulé des risées et des micro-rides (m). */
  readonly gustDrift: PlaneVec = { x: 0, y: 0 };
  readonly rippleDrift: PlaneVec = { x: 0, y: 0 };
  current: WaveTrain;
  /** Train qui prend la suite, pendant un fondu. */
  next: WaveTrain;
  /** 0 = seulement `current` ; 0..1 = fondu vers `next`. */
  fade = 0;

  private readonly windDir: PlaneVec = { x: 0, y: 1 };
  private started = false;

  constructor() {
    this.current = newTrain(this.windDir);
    this.next = newTrain(this.windDir);
  }

  /**
   * Avance de `dt` secondes.
   * @param wind vecteur du vent (direction où VA l'air) dans le plan (m/s)
   * @param pivot position de la caméra dans le plan
   */
  step(dt: number, wind: Readonly<PlaneVec>, pivot: Readonly<PlaneVec>): void {
    const h = Math.min(Math.max(dt, 0), MAX_DT);
    const speed = Math.hypot(wind.x, wind.y);
    if (speed > 1e-3) {
      this.windDir.x = wind.x / speed;
      this.windDir.y = wind.y / speed;
    }
    if (!this.started) {
      this.started = true;
      this.current = newTrain(this.windDir);
    }
    this.windSpeed += (speed - this.windSpeed) * (1 - Math.exp(-SPEED_RESPONSE * h));

    const move = { x: pivot.x - this.pivot.x, y: pivot.y - this.pivot.y };
    this.pivot.x = pivot.x;
    this.pivot.y = pivot.y;
    advance(this.current, move, h);
    if (this.fade > 0) advance(this.next, move, h);

    // Risées : ≈ 0,35 × le vent (3 m/s à 30 km/h) ; micro-rides : ≈ 1 m/s à 30 km/h.
    drift(this.gustDrift, this.windDir, Math.max(this.windSpeed, 0.5) * 0.35 * h);
    drift(this.rippleDrift, this.windDir, (0.4 + 0.08 * this.windSpeed) * h);

    if (this.fade > 0) {
      this.fade += h / FADE_TIME;
      if (this.fade >= 1) {
        this.current = this.next;
        this.fade = 0;
      }
    } else if (this.current.dir.x * this.windDir.x + this.current.dir.y * this.windDir.y < Math.cos(TURN_THRESHOLD)) {
      this.next = newTrain(this.windDir);
      this.fade = 1e-4;
    }
  }
}

function newTrain(dir: Readonly<PlaneVec>): WaveTrain {
  return { dir: { ...dir }, phases: Array.from({ length: OCTAVES }, (_, i) => i * 1.7) };
}

/** Déplace le pivot sans bouger les vagues, puis fait avancer celles-ci. */
function advance(train: WaveTrain, move: Readonly<PlaneVec>, dt: number): void {
  for (let i = 0; i < OCTAVES; i++) {
    const k = wavenumber(i);
    const d = octaveDir(train.dir, i);
    const w = Math.sqrt(9.81 * k) * WAVE_SLOWDOWN;
    train.phases[i] = (train.phases[i]! + k * (d.x * move.x + d.y * move.y) - w * dt) % TAU;
  }
}

function drift(v: PlaneVec, dir: Readonly<PlaneVec>, distance: number): void {
  v.x += dir.x * distance;
  v.y += dir.y * distance;
}
