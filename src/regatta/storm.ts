/**
 * Scénario de la COURSE AVEC TEMPÊTE (demande de fab, 2026-12-30), en temps de course ×2
 * (en ×1, la simulation étire tout du double) :
 *
 *   9:00   le ciel s'assombrit, le vent monte et tourne doucement de 70° (sens horaire) ;
 *  10:00   pluie, orage, 70 km/h : la tempête dure 5 minutes ;
 *  15:00   le ciel se dégage, le vent redescend à 30 km/h en gardant sa nouvelle direction ;
 *  16:00   temps clément (la mer, elle, met un peu plus longtemps à se calmer).
 *
 * Fonction pure du temps de course : tout le monde court dans le même temps, et la pause l'arrête.
 */
import { kmhToMs, lerp, type MetersPerSecond, type Radians, type Seconds, degToRad } from '@/core/units';

export const STORM = {
  start: 9 * 60,
  /** Passage du beau temps à la tempête, puis de la tempête au beau temps. */
  transition: 60,
  /** Durée de la pleine tempête. */
  duration: 5 * 60,
  windSpeed: kmhToMs(70),
  /** Vent après la tempête. */
  calmSpeed: kmhToMs(30),
  veer: degToRad(70),
  /** Le spi se déchire quand le vent moyen de la tempête passe cette force. */
  tearSpeed: kmhToMs(50),
  /** Après le retour au calme, temps que met la mer à s'aplatir. */
  seaDecay: 90,
} as const;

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
}

const ease = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Temps qu'il fait à `t` secondes de course ; `base` = vent choisi au départ, `start` = début du changement. */
export function raceStorm(t: Seconds, base: { meanSpeed: MetersPerSecond; meanFrom: Radians }, start: Seconds = STORM.start): RaceStorm {
  const s = STORM;
  const full = start + s.transition;
  const end = full + s.duration;
  const calm = end + s.transition;
  const rise = ease(start, full, t);
  const fall = ease(end, calm, t);
  const meanSpeed = t < end ? lerp(base.meanSpeed, s.windSpeed, rise) : lerp(s.windSpeed, s.calmSpeed, fall);
  return {
    sky: rise * (1 - fall),
    // La mer se lève en retard sur le vent, et retombe après lui.
    sea: ease(start + 0.35 * s.transition, full + 0.5 * s.transition, t) * (1 - ease(end + 0.3 * s.transition, calm + s.seaDecay, t)),
    seaFrom: base.meanFrom + s.veer,
    meanSpeed,
    meanFrom: base.meanFrom + s.veer * rise,
    tearsSpinnaker: t > start && t < calm && meanSpeed >= s.tearSpeed,
  };
}
