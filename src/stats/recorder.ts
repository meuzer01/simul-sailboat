/**
 * Accumule le résumé d'une partie à partir de l'état de la simulation.
 * Coût : quelques additions par image, aucune allocation ; rien n'est gardé
 * en mémoire au-delà des sommes (pas d'historique).
 */
import type { BoatSpecs, BoatTelemetry, SailControls } from '@/contracts';
import { MAIN_REEF_COUNT, mainReefEffect } from '@/contracts';
import { msToKmh, msToKnots, radToDeg } from '@/core/units';
import { POINTS_OF_SAIL, type StatsSummary } from './summary';

/** Ce que l'enregistreur lit dans SimState (sous-ensemble, pour les tests). */
export interface RecorderInput {
  paused: boolean;
  specs: BoatSpecs;
  boat: { position: { x: number; y: number }; heel: number; spinnaker?: { hoist: number }; engine?: { running: boolean } };
  telemetry: BoatTelemetry;
  controls: { sails: SailControls };
  options: { cockpitView: boolean; speedFactor: number };
  /** Régate en cours (un nouvel objet à chaque « Lancer la régate »), ou null. */
  regatta?: { phase: string } | null;
  /** Amarrage en cours (un nouvel objet à chaque fois que le voilier s'amarre), ou null. */
  mooring?: { berth: { position: { x: number; y: number } } } | null;
}

const METERS_PER_NM = 1852;
/** Saut de position au-delà duquel on considère une réinitialisation (m par image). */
const TELEPORT_M = 60;
/** Vitesse minimale pour compter un changement d'amure (m/s ≈ 1 nœud). */
const TACK_MIN_SPEED = 0.51;
const LUFF_THRESHOLD = 0.5;
/** Spi considéré comme envoyé au-delà de cette fraction de la drisse. */
const SPI_UP = 0.9;
/** Il faut s'être éloigné d'autant (m) d'une place pour qu'un retour à cette même place compte de nouveau. */
const REDOCK_M = 15;

const round = (x: number, digits = 1): number => {
  const k = 10 ** digits;
  return Math.round(x * k) / k;
};

export class StatsRecorder {
  private visibleS = 0;
  private sailS = 0;
  private distanceM = 0;
  private speedSum = 0;
  private speedMax = 0;
  private windSum = 0;
  private windMax = 0;
  private jibSum = 0;
  private jibM2Sum = 0;
  private mainSum = 0;
  private reefTime = 0;
  private heelSum = 0;
  private heelMax = 0;
  private luffTime = 0;
  private cockpitTime = 0;
  private fastTime = 0;
  private spiTime = 0;
  private spiSets = 0;
  private spiUp = false;
  private posTime = POINTS_OF_SAIL.map(() => 0);
  private reefsTaken = 0;
  private maxReef = 0;
  private tacks = 0;
  private resets = 0;
  private windChanges = 0;
  private regattas = 0;
  private regattasFinished = 0;
  private lastRegatta: object | null = null;
  private regattaArrived = false;
  private engineStarts = 0;
  private engineRunning = false;
  private dockings = 0;
  /** Dernière place comptée, tant que le voilier est resté à côté. */
  private lastBerth: { position: { x: number; y: number } } | null = null;

  private lastReef: number | undefined;
  private lastTack: string | undefined;
  private lastPos: { x: number; y: number } | undefined;

  /** À appeler à chaque image, avec le temps réel écoulé (s). */
  sample(s: RecorderInput, dt: number): void {
    if (!(dt > 0)) return;
    this.visibleS += dt;
    const sails = s.controls.sails;
    // Les ris sont comptés même en pause (le joueur peut régler à l'arrêt).
    // GV affalée (cran au-delà du 3e ris) : compte comme le 3e ris, pas comme un ris de plus.
    const reef = Math.min(sails.mainReef, MAIN_REEF_COUNT);
    if (this.lastReef !== undefined && reef > this.lastReef) this.reefsTaken += reef - this.lastReef;
    this.lastReef = reef;
    this.maxReef = Math.max(this.maxReef, reef);
    // Régates : chaque lancement compte (même abandonné ou perdu) ; une arrivée compte une fois.
    const reg = s.regatta ?? null;
    if (reg && reg !== this.lastRegatta) {
      this.regattas++;
      this.regattaArrived = false;
    }
    this.lastRegatta = reg;
    if (reg && reg.phase === 'arrivee' && !this.regattaArrived) {
      this.regattasFinished++;
      this.regattaArrived = true;
    }

    // Moteur : compté quand le diesel a pris, pas au coup de démarreur interrompu.
    const running = s.boat.engine?.running ?? false;
    if (running && !this.engineRunning) this.engineStarts++;
    this.engineRunning = running;

    const pos = s.boat.position;
    // Accostages : un petit coup de moteur sur place, qui réamarre aussitôt, ne compte pas.
    const berth = s.mooring?.berth ?? null;
    if (berth) {
      if (berth !== this.lastBerth) this.dockings++;
      this.lastBerth = berth;
    } else if (this.lastBerth && Math.hypot(pos.x - this.lastBerth.position.x, pos.y - this.lastBerth.position.y) > REDOCK_M) {
      this.lastBerth = null;
    }

    if (s.paused) {
      this.lastPos = { x: pos.x, y: pos.y };
      return;
    }
    const t = s.telemetry;
    this.sailS += dt;

    if (this.lastPos) {
      const d = Math.hypot(pos.x - this.lastPos.x, pos.y - this.lastPos.y);
      if (d < TELEPORT_M) this.distanceM += d;
    }
    this.lastPos = { x: pos.x, y: pos.y };

    const speed = Math.max(0, t.speedThroughWater);
    this.speedSum += speed * dt;
    this.speedMax = Math.max(this.speedMax, speed);
    this.windSum += t.trueWindSpeed * dt;
    this.windMax = Math.max(this.windMax, t.trueWindSpeed);

    const jibOut = 1 - Math.min(1, Math.max(0, sails.jibFurl));
    this.jibSum += jibOut * dt;
    this.jibM2Sum += jibOut * s.specs.sails.jib.area * dt;
    this.mainSum += mainReefEffect(s.specs.geometry, sails.mainReef).areaRatio * dt;
    if (sails.mainReef > 0) this.reefTime += dt;

    const heel = Math.abs(radToDeg(s.boat.heel));
    this.heelSum += heel * dt;
    this.heelMax = Math.max(this.heelMax, heel);
    if (t.sails.main.luffing > LUFF_THRESHOLD || (jibOut > 0.05 && t.sails.jib.luffing > LUFF_THRESHOLD)) this.luffTime += dt;
    if (s.options.cockpitView) this.cockpitTime += dt;
    if (s.options.speedFactor > 1) this.fastTime += dt;
    // Spi : compté « en l'air » quand il est envoyé à plus de 90 % ; chaque envoi compte 1.
    const spiUp = (s.boat.spinnaker?.hoist ?? 0) > SPI_UP;
    if (spiUp) this.spiTime += dt;
    if (spiUp && !this.spiUp) this.spiSets++;
    this.spiUp = spiUp;
    const i = POINTS_OF_SAIL.indexOf(t.pointOfSail);
    if (i >= 0) this.posTime[i]! += dt;

    if (speed > TACK_MIN_SPEED) {
      if (this.lastTack !== undefined && t.tack !== this.lastTack) this.tacks++;
      this.lastTack = t.tack;
    }
  }

  noteReset(): void {
    this.resets++;
    this.lastPos = undefined;
    this.lastTack = undefined;
  }

  noteWindChange(): void {
    this.windChanges++;
  }

  summary(): StatsSummary {
    const T = this.sailS;
    const avg = (sum: number): number => (T > 0 ? sum / T : 0);
    const pct = (sum: number): number => round(avg(sum) * 100, 0);
    return {
      durationS: Math.round(this.visibleS),
      sailingS: Math.round(T),
      distanceNm: round(this.distanceM / METERS_PER_NM, 3),
      avgSpeedKn: round(msToKnots(avg(this.speedSum))),
      maxSpeedKn: round(msToKnots(this.speedMax)),
      avgWindKmh: round(msToKmh(avg(this.windSum))),
      maxWindKmh: round(msToKmh(this.windMax)),
      avgJibPct: pct(this.jibSum),
      avgJibM2: round(avg(this.jibM2Sum)),
      avgMainPct: pct(this.mainSum),
      reefsTaken: this.reefsTaken,
      maxReef: this.maxReef,
      reefPct: pct(this.reefTime),
      tacks: this.tacks,
      avgHeelDeg: round(avg(this.heelSum)),
      maxHeelDeg: round(this.heelMax),
      luffPct: pct(this.luffTime),
      cockpitPct: pct(this.cockpitTime),
      fastPct: pct(this.fastTime),
      spiPct: pct(this.spiTime),
      spiS: Math.round(this.spiTime),
      spiSets: this.spiSets,
      regattas: this.regattas,
      regattasFinished: this.regattasFinished,
      engineStarts: this.engineStarts,
      dockings: this.dockings,
      resets: this.resets,
      windChanges: this.windChanges,
      posPct: this.posTime.map((x) => pct(x)),
    };
  }
}
