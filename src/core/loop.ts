/**
 * Boucle de simulation à pas de temps fixe, découplée du rendu
 * (schéma « accumulateur », cf. Glenn Fiedler, « Fix Your Timestep! »).
 *
 * - `fixedUpdate(dt)` est appelé 0..N fois par image avec dt = fixedDt CONSTANT :
 *   toute la physique s'y trouve, ce qui la rend stable et reproductible.
 * - `render(alpha, frameDt)` est appelé une fois par image ; alpha ∈ [0,1[ est la
 *   fraction de pas en attente, pour interpoler l'état précédent → courant.
 *
 * La boucle ne dépend pas du DOM : `tick(realDt)` peut être piloté à la main
 * (tests, rejeu). `start()` la branche sur requestAnimationFrame.
 */

import type { Seconds } from './units';

export interface LoopOptions {
  /** Pas fixe de la physique. Défaut 1/120 s. */
  fixedDt?: Seconds;
  /** Nombre max de pas par image (évite la « spirale de la mort »). Défaut 8. */
  maxStepsPerFrame?: number;
  /** Durée réelle max prise en compte par image (onglet en arrière-plan…). Défaut 0,25 s. */
  maxFrameDt?: Seconds;
}

export interface LoopCallbacks {
  fixedUpdate(dt: Seconds, simTime: Seconds): void;
  render(alpha: number, frameDt: Seconds): void;
}

export class SimulationLoop {
  readonly fixedDt: Seconds;
  readonly maxStepsPerFrame: number;
  readonly maxFrameDt: Seconds;

  /** Facteur d'accélération du temps (0 = pause, 1 = temps réel, 2 = x2…). */
  timeScale = 1;
  /** Temps simulé écoulé (s). */
  simTime: Seconds = 0;
  /** Nombre total de pas fixes exécutés. */
  stepCount = 0;

  private accumulator: Seconds = 0;
  private rafId: number | null = null;
  private lastTimestamp: number | null = null;
  private pendingSteps = 0;

  constructor(private readonly callbacks: LoopCallbacks, options: LoopOptions = {}) {
    this.fixedDt = options.fixedDt ?? 1 / 120;
    this.maxStepsPerFrame = options.maxStepsPerFrame ?? 8;
    this.maxFrameDt = options.maxFrameDt ?? 0.25;
  }

  get paused(): boolean {
    return this.timeScale === 0;
  }

  /** Avance la boucle d'une durée réelle `realDt` (s). Retourne le nombre de pas exécutés. */
  tick(realDt: Seconds): number {
    const frameDt = Math.min(Math.max(realDt, 0), this.maxFrameDt);
    this.accumulator += frameDt * this.timeScale;

    let steps = 0;
    while (this.accumulator >= this.fixedDt && steps < this.maxStepsPerFrame) {
      this.runStep();
      this.accumulator -= this.fixedDt;
      steps++;
    }
    // Retard irrattrapable : on l'abandonne plutôt que de ralentir encore.
    if (steps === this.maxStepsPerFrame && this.accumulator >= this.fixedDt) {
      this.accumulator = this.accumulator % this.fixedDt;
    }
    // Pas demandés manuellement pendant une pause.
    while (this.pendingSteps > 0) {
      this.runStep();
      this.pendingSteps--;
      steps++;
    }

    this.callbacks.render(this.accumulator / this.fixedDt, frameDt);
    return steps;
  }

  /** Demande un pas unique (utile en pause, pour l'observation pas à pas). */
  stepOnce(): void {
    this.pendingSteps++;
  }

  start(): void {
    if (this.rafId !== null) return;
    const frame = (ts: number): void => {
      const dt = this.lastTimestamp === null ? 0 : (ts - this.lastTimestamp) / 1000;
      this.lastTimestamp = ts;
      this.tick(dt);
      this.rafId = requestAnimationFrame(frame);
    };
    this.rafId = requestAnimationFrame(frame);
  }

  stop(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.rafId = null;
    this.lastTimestamp = null;
  }

  private runStep(): void {
    this.callbacks.fixedUpdate(this.fixedDt, this.simTime);
    this.simTime += this.fixedDt;
    this.stepCount++;
  }
}
