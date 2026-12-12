/**
 * Modèle de VENT du lac (lot « Physique »).
 *
 * Vent réel = vent moyen (réglé par l'utilisateur) modulé par :
 *  - une fluctuation lente de la force (processus d'Ornstein-Uhlenbeck, ~20 s) ;
 *  - des RAFALES discrètes : montée en ~2 s, palier de 4 à 10 s, retombée en ~3 s,
 *    environ une toutes les 40 s ;
 *  - des BASCULES de direction lentes (Ornstein-Uhlenbeck, ~60 s), bornées par
 *    `shiftAmplitude`. Une rafale s'accompagne d'une petite adonnante/refusante.
 *
 * `gustiness` = 1 donne des rafales jusqu'à environ +50 % ; 0 = vent parfaitement établi.
 * Les réglages s'appliquent IMMÉDIATEMENT (l'utilisateur voit l'effet de son geste).
 * Le vent est uniforme sur le lac (pas encore de dévente près des rives).
 * Tout l'aléa passe par le Rng reçu : une graine donnée rejoue le même vent.
 */
import type { WindModel, WindSample, WindSettings } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import { windFromToVector } from '@/core/frame';
import type { Rng } from '@/core/rng';
import type { Seconds } from '@/core/units';
import { clamp, wrapAngle2Pi } from '@/core/units';

/** Paramètres internes du modèle (valeurs de vent de lac, faciles à expliquer). */
export const WIND_DYNAMICS = {
  /** Fluctuation lente de la force : constante de temps (s) et écart-type relatif à gustiness = 1. */
  speedTau: 20,
  speedStd: 0.12,
  /** Rafales : intervalle moyen (s), gain relatif max à gustiness = 1, durées (s). */
  gustMeanInterval: 40,
  gustMaxGain: 0.38,
  gustRise: 2,
  gustHoldMin: 4,
  gustHoldMax: 10,
  gustFall: 3,
  /** Bascules : constante de temps (s). L'écart-type vaut la moitié de shiftAmplitude. */
  shiftTau: 60,
  /** Une rafale fait tourner le vent d'au plus cette fraction de shiftAmplitude. */
  gustVeer: 0.5,
} as const;

interface Gust {
  start: Seconds;
  gain: number;
  hold: Seconds;
  /** -1..1 : sens de la rotation qui accompagne la rafale. */
  veer: number;
}

export class GustyWind implements WindModel {
  private s: WindSettings;
  /** Processus normalisés (écart-type 1 en régime établi). */
  private speedNoise = 0;
  private shiftNoise = 0;
  private gust: Gust | null = null;
  private nextGustAt: Seconds;
  private time: Seconds = 0;

  constructor(initial: WindSettings, private readonly rng: Rng) {
    this.s = { ...initial };
    // Départ en régime établi : état initial tiré dans la loi stationnaire.
    this.speedNoise = rng.gaussian();
    this.shiftNoise = rng.gaussian();
    this.nextGustAt = this.drawGustDelay();
  }

  get settings(): Readonly<WindSettings> {
    return this.s;
  }

  setSettings(patch: Partial<WindSettings>): void {
    const next = { ...this.s, ...patch };
    next.meanSpeed = Math.max(0, next.meanSpeed);
    next.meanFrom = wrapAngle2Pi(next.meanFrom);
    next.gustiness = clamp(next.gustiness, 0, 1);
    next.shiftAmplitude = Math.max(0, next.shiftAmplitude);
    this.s = next;
  }

  update(dt: Seconds, simTime: Seconds): void {
    const d = WIND_DYNAMICS;
    this.time = simTime + dt;
    this.speedNoise = ou(this.speedNoise, dt, d.speedTau, this.rng);
    this.shiftNoise = ou(this.shiftNoise, dt, d.shiftTau, this.rng);

    if (this.gust && this.time > this.gust.start + d.gustRise + this.gust.hold + d.gustFall) this.gust = null;
    if (!this.gust && this.time >= this.nextGustAt) {
      this.gust = {
        start: this.time,
        gain: this.rng.range(0.4, 1),
        hold: this.rng.range(d.gustHoldMin, d.gustHoldMax),
        veer: this.rng.range(-1, 1),
      };
      this.nextGustAt = this.time + d.gustRise + this.gust.hold + d.gustFall + this.drawGustDelay();
    }
  }

  sample(_position: Vec2, _simTime?: Seconds): WindSample {
    const d = WIND_DYNAMICS;
    const g = this.s.gustiness;
    const env = this.gustEnvelope();
    const gustGain = this.gust ? this.gust.gain * env : 0;
    const factor = Math.max(0, 1 + g * (d.speedStd * this.speedNoise + d.gustMaxGain * gustGain));
    const speed = this.s.meanSpeed * factor;

    const amp = this.s.shiftAmplitude;
    const veer = this.gust ? this.gust.veer * env * d.gustVeer : 0;
    const offset = clamp(amp * (0.5 * this.shiftNoise + veer), -amp, amp);
    const from = wrapAngle2Pi(this.s.meanFrom + offset);
    return { from, speed, velocity: windFromToVector(from, speed) };
  }

  /** Vrai pendant une rafale (utile au HUD ou à la pédagogie : « attention, risée ! »). */
  get inGust(): boolean {
    return this.gustEnvelope() > 0.3;
  }

  /** 0..1 : forme de la rafale en cours (montée, palier, retombée). */
  private gustEnvelope(): number {
    if (!this.gust) return 0;
    const d = WIND_DYNAMICS;
    const t = this.time - this.gust.start;
    if (t < d.gustRise) return smooth(t / d.gustRise);
    if (t < d.gustRise + this.gust.hold) return 1;
    return smooth(1 - (t - d.gustRise - this.gust.hold) / d.gustFall);
  }

  private drawGustDelay(): Seconds {
    // Loi exponentielle (événements indépendants), bornée pour éviter les attentes extrêmes.
    return Math.min(-Math.log(1 - this.rng.next()) * WIND_DYNAMICS.gustMeanInterval, 4 * WIND_DYNAMICS.gustMeanInterval);
  }
}

/** Pas d'un processus d'Ornstein-Uhlenbeck normalisé (moyenne 0, écart-type 1), schéma exact. */
function ou(x: number, dt: Seconds, tau: Seconds, rng: Rng): number {
  const a = Math.exp(-dt / tau);
  return x * a + Math.sqrt(1 - a * a) * rng.gaussian();
}

function smooth(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}
