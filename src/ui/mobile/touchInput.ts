import type { BoatControls, CommandSink, ControlInput } from '@/contracts';
import type { Seconds } from '@/core/units';
import { clamp } from '@/core/units';

/** Ce que demandent les doigts, écrit par MobileUi. null = rien à changer. */
export class TouchTargets {
  /** Barre voulue tant que le doigt est posé ; null = lâchée, elle revient au centre. */
  rudder: number | null = null;
  mainSheet: number | null = null;
  jibSheet: number | null = null;
  jibFurl: number | null = null;
  /** Spi envoyé : son écoute et son bras (tangon). */
  spiSheet: number | null = null;
  spiGuy: number | null = null;
  /** Manette du moteur, -1 (arrière) à +1 (avant). */
  throttle: number | null = null;

  release(): void {
    this.rudder = this.mainSheet = this.jibSheet = this.jibFurl = this.spiSheet = this.spiGuy = this.throttle = null;
  }
}

/** Entrée tactile : amène les commandes du bateau vers ce que demandent les doigts, à vitesse limitée. */
export class TouchInput implements ControlInput {
  /** Fractions de course par seconde. */
  static readonly SHEET_RATE = 1.5;
  static readonly FURL_RATE = 0.6;
  static readonly THROTTLE_RATE = 3;
  static readonly RUDDER_RATE = 4;
  static readonly RUDDER_RETURN_RATE = 2;

  constructor(private readonly targets: TouchTargets) {}

  attach(_target: HTMLElement, _commands: CommandSink): void {}

  update(dt: Seconds, c: BoatControls): void {
    const t = this.targets;
    const K = TouchInput;
    c.rudder = toward(c.rudder, t.rudder ?? 0, (t.rudder === null ? K.RUDDER_RETURN_RATE : K.RUDDER_RATE) * dt);
    for (const [key, rate] of [['mainSheet', K.SHEET_RATE], ['jibSheet', K.SHEET_RATE], ['jibFurl', K.FURL_RATE]] as const) {
      const goal = t[key];
      if (goal === null) continue;
      c.sails[key] = clamp(toward(c.sails[key], goal, rate * dt), 0, 1);
      if (c.sails[key] === goal) t[key] = null;
    }
    if (!c.engine?.on) t.throttle = null;
    else if (t.throttle !== null) {
      c.engine.throttle = clamp(toward(c.engine.throttle, t.throttle, K.THROTTLE_RATE * dt), -1, 1);
      if (c.engine.throttle === t.throttle) t.throttle = null;
    }
    const spi = c.sails.spinnaker;
    if (!spi?.up) {
      t.spiSheet = t.spiGuy = null;
      return;
    }
    for (const [key, from] of [['sheet', 'spiSheet'], ['guy', 'spiGuy']] as const) {
      const goal = t[from];
      if (goal === null) continue;
      spi[key] = clamp(toward(spi[key], goal, K.SHEET_RATE * dt), 0, 1);
      if (spi[key] === goal) t[from] = null;
    }
  }

  dispose(): void {
    this.targets.release();
  }
}

function toward(v: number, goal: number, step: number): number {
  return Math.abs(goal - v) <= step ? goal : v + Math.sign(goal - v) * step;
}
