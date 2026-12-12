/**
 * Contrat du module VENT (lot « Physique »).
 * Unités : m/s, radians, convention « d'où vient le vent » (voir core/frame.ts).
 */
import type { Vec2 } from '@/core/frame';
import type { MetersPerSecond, Radians, Ratio, Seconds } from '@/core/units';
import type { Rng } from '@/core/rng';
import { degToRad, kmhToMs } from '@/core/units';

/** Réglages du vent, modifiables par l'utilisateur (UI) à tout moment. */
export interface WindSettings {
  /** Vitesse moyenne du vent réel (m/s). */
  meanSpeed: MetersPerSecond;
  /** Direction moyenne d'où vient le vent (rad, 0 = Nord, sens horaire). */
  meanFrom: Radians;
  /** Intensité des rafales : 0 = vent établi, 1 = rafales jusqu'à environ +50 %. */
  gustiness: Ratio;
  /** Amplitude des bascules de direction (rad, typiquement 0 à 0,35). */
  shiftAmplitude: Radians;
}

/** Vent réel en un point et un instant. */
export interface WindSample {
  /** Direction d'où vient le vent réel (rad, [0, 2π[). */
  from: Radians;
  /** Vitesse du vent réel (m/s). */
  speed: MetersPerSecond;
  /** Vecteur vitesse de l'air dans le repère monde (où l'air VA), m/s. */
  velocity: Vec2;
}

export interface WindModel {
  readonly settings: Readonly<WindSettings>;
  /** Applique de nouveaux réglages (partiels). Les transitions éventuelles sont internes au modèle. */
  setSettings(patch: Partial<WindSettings>): void;
  /** Fait évoluer l'état interne (rafales, bascules). Appelé à chaque pas fixe. */
  update(dt: Seconds, simTime: Seconds): void;
  /** Vent réel à une position du lac. Fonction pure vis-à-vis de l'état courant. */
  sample(position: Vec2, simTime: Seconds): WindSample;
}

/** Plages par défaut sur le lac de la Forêt d'Orient : vent du Nord, 5 à 15 km/h. */
export const LAKE_WIND_DEFAULTS = {
  speedMin: kmhToMs(5),
  speedMax: kmhToMs(15),
  /** Force moyenne au DÉMARRAGE du simulateur (choix de fab : 30 km/h). */
  startSpeed: kmhToMs(30),
  fromCenter: 0,
  fromSpread: degToRad(20),
  gustiness: 0.3,
  shiftAmplitude: degToRad(8),
} as const;

/**
 * Vent de la RÉGATE DU LAC (demande de fab) : 30 km/h du Nord, verrouillé pendant
 * la course, avec les rafales et les petites bascules gauche/droite habituelles.
 */
export const REGATTA_WIND: Readonly<WindSettings> = {
  meanSpeed: kmhToMs(30),
  meanFrom: 0,
  gustiness: LAKE_WIND_DEFAULTS.gustiness,
  shiftAmplitude: LAKE_WIND_DEFAULTS.shiftAmplitude,
};

/**
 * Vent au démarrage : direction tirée au hasard autour du Nord, force moyenne
 * fixée à LAKE_WIND_DEFAULTS.startSpeed. Les rafales tournent autour.
 */
export function startupWind(rng: Rng): WindSettings {
  return { ...randomInitialWind(rng), meanSpeed: LAKE_WIND_DEFAULTS.startSpeed };
}

/** Tirage aléatoire d'un vent de lac (bouton « Vent au hasard »), selon LAKE_WIND_DEFAULTS. */
export function randomInitialWind(rng: Rng): WindSettings {
  const d = LAKE_WIND_DEFAULTS;
  const from = d.fromCenter + rng.range(-d.fromSpread, d.fromSpread);
  return {
    meanSpeed: rng.range(d.speedMin, d.speedMax),
    meanFrom: (from + 2 * Math.PI) % (2 * Math.PI),
    gustiness: d.gustiness,
    shiftAmplitude: d.shiftAmplitude,
  };
}
