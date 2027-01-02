/**
 * Scénario de la COURSE AVEC TEMPÊTE (demande de fab, 2026-12-30, revu le 2027-01-02).
 *
 * La tempête suit le bateau, pas le chrono : elle arrive à `enter` mètres AVANT la bouée Nord
 * (bouée Est passée) et s'en va à `leave` mètres APRÈS elle. Temps comptés en ×2 (en ×1, la
 * simulation étire tout du double) :
 *
 *   entrée   le ciel s'assombrit, le vent monte à 70 km/h en 45 s ;
 *            il tourne aussi, doucement : +115° (sens horaire) en 2 minutes ;
 *   sortie   le ciel se dégage, le vent redescend à 25 km/h en 45 s en gardant sa nouvelle
 *            direction (la mer, elle, met un peu plus longtemps à se calmer).
 *
 * Fonctions pures, testées. Ce que le vent casse est dans stormDamage.ts.
 */
import { kmhToMs, lerp, type Meters, type MetersPerSecond, type Radians, type Seconds, degToRad } from '@/core/units';

export const STORM = {
  /** Distance à cette bouée qui fait arriver, puis partir, la tempête. */
  mark: 'regate-nord',
  enter: 1100 as Meters,
  leave: 900 as Meters,
  /** Montée du vent, et sa baisse. */
  transition: 45 as Seconds,
  /** Rotation du vent, qui commence avec la montée. */
  veerTime: 120 as Seconds,
  veer: degToRad(115),
  windSpeed: kmhToMs(70),
  /** Vent après la tempête. */
  calmSpeed: kmhToMs(25),
  /** Le spi se déchire quand le vent moyen de la tempête passe cette force. */
  tearSpeed: kmhToMs(50),
  /** Après le retour au calme, temps que met la mer à s'aplatir. */
  seaDecay: 90 as Seconds,
} as const;

/** Vent de départ par défaut (°, km/h) ; mêmes nombres que VENT_PARCOURS dans server/challenge.mjs. */
export const STORM_START_WIND = { fromDeg: 115, speedKmh: 25 } as const;

export interface RaceStorm {
  /** 0 = beau temps, 1 = pleine tempête (ciel, pluie). */
  sky: number;
  /** 0 = eau plate, 1 = mer formée. */
  sea: number;
  /** D'où viennent les vagues (rad) : la direction du vent installé. */
  seaFrom: Radians;
  /** Vent moyen du moment. */
  meanSpeed: MetersPerSecond;
  meanFrom: Radians;
  /** Vrai pendant que le vent est assez fort pour déchirer un spi. */
  tearsSpinnaker: boolean;
  /** Vrai pendant que le vent est au maximum : il déchire aussi les autres voiles. */
  full: boolean;
}

const ease = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Temps qu'il fait `since` secondes après l'entrée (null : pas encore arrivée) et `after` secondes
 * après la sortie (null : pas encore sortie) ; `base` = vent du départ.
 */
export function raceStorm(since: Seconds | null, after: Seconds | null, base: { meanSpeed: MetersPerSecond; meanFrom: Radians }): RaceStorm {
  const s = STORM;
  const t = since ?? 0;
  const out = after ?? 0;
  // Sorti avant la fin de la montée : on redescend de là où l'on était.
  const grown = t - out;
  const rise = ease(0, s.transition, grown);
  const fall = ease(0, s.transition, out);
  const sea = ease(0.35 * s.transition, 1.5 * s.transition, grown);
  const meanSpeed = lerp(lerp(base.meanSpeed, s.windSpeed, rise), s.calmSpeed, fall);
  return {
    sky: rise * (1 - fall),
    // La mer se lève en retard sur le vent, et retombe après lui.
    sea: sea * (1 - ease(0.3 * s.transition, s.transition + s.seaDecay, out)),
    seaFrom: base.meanFrom + s.veer,
    meanSpeed,
    meanFrom: base.meanFrom + s.veer * ease(0, s.veerTime, t),
    tearsSpinnaker: since !== null && meanSpeed >= s.tearSpeed,
    full: since !== null && meanSpeed >= 0.97 * s.windSpeed,
  };
}
