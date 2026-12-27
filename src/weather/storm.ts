/**
 * Rythme de l'orage (sans Three.js ni son, testé) : quand tombe la foudre, à
 * quelle distance, comment brille l'éclair, et quand arrive le tonnerre.
 */
import type { Rng } from '@/core/rng';
import { TWO_PI, type Meters, type Radians, type Seconds } from '@/core/units';

/** Vitesse du son : le tonnerre suit l'éclair de 3 s par kilomètre. */
export const SOUND_SPEED = 340;
export const FIRST_STRIKE: readonly [Seconds, Seconds] = [4, 9];
export const STRIKE_GAP: readonly [Seconds, Seconds] = [8, 22];
export const STRIKE_DISTANCE: readonly [Meters, Meters] = [700, 4200];
/** Durée d'un éclair, décharges comprises. */
export const FLASH_DURATION: Seconds = 1.3;

export interface Strike {
  distance: Meters;
  /** Relèvement compas de la foudre vue de la caméra. */
  azimuth: Radians;
  /** Trait de foudre visible (sinon l'éclair illumine seulement les nuages). */
  bolt: boolean;
  /** Instants des décharges. Au plus 3 par seconde : seuil de sécurité pour les personnes photosensibles. */
  pulses: { at: Seconds; level: number }[];
  /** Retard du tonnerre sur l'éclair. */
  thunderDelay: Seconds;
}

export class StormClock {
  private wait: Seconds;

  constructor(private readonly rng: Rng) {
    this.wait = rng.range(...FIRST_STRIKE);
  }

  /** Avance l'orage ; renvoie la foudre si elle tombe pendant ce pas. `view` = relèvement regardé par la caméra. */
  step(dt: Seconds, view: Radians): Strike | null {
    this.wait -= dt;
    if (this.wait > 0) return null;
    const r = this.rng;
    this.wait = r.range(...STRIKE_GAP);
    const [near, far] = STRIKE_DISTANCE;
    const distance = near + (far - near) * r.next();
    // Deux fois sur trois devant la caméra, pour qu'on la voie tomber.
    const azimuth = r.next() < 0.67 ? view + r.range(-0.6, 0.6) : r.range(0, TWO_PI);
    const pulses = [{ at: 0, level: 1 }, { at: r.range(0.36, 0.5), level: r.range(0.45, 0.8) }];
    return { distance, azimuth, bolt: r.next() < 0.8, pulses, thunderDelay: distance / SOUND_SPEED };
  }
}

/** Luminosité de l'éclair (0..1) `t` secondes après la foudre. */
export function flashLevel(s: Readonly<Strike>, t: Seconds): number {
  let level = 0;
  for (const p of s.pulses) {
    const d = t - p.at;
    if (d < 0) continue;
    level = Math.max(level, p.level * Math.min(1, d / 0.03) * Math.exp(-Math.max(0, d - 0.05) / 0.16));
  }
  return level < 0.01 ? 0 : level;
}
