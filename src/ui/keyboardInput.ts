import type { BoatControls, CommandSink, ControlInput } from '@/contracts';
import type { Seconds } from '@/core/units';
import { clamp } from '@/core/units';
import { isTypingTarget } from './typing';

/**
 * Clavier par défaut (AZERTY ou QWERTY : on lit la lettre tapée, pas la position).
 *   ← / →   barre (revient au centre quand on relâche)
 *   Q / A   GV : border / choquer
 *   S / Z   génois : border / choquer
 *   D / E   génois : enrouler / dérouler
 *   F       spi : envoyer / affaler. Spi envoyé, S / Z règlent son écoute et D / E le tangon (bras)
 *   P / M   GV : prendre un ris / larguer un ris (3 ris)
 *   B       affaler toutes les voiles / les rehisser
 *   G       moteur : démarrer / arrêter ; ↑ / ↓ manette vers l'avant / vers l'arrière (cran au point mort)
 *   Espace  pause      N  pas à pas      R  réinitialiser (après confirmation : ui/reset/resetConfirm.ts)
 *   T trace   C ligne de cap   V vitesse de déplacement ×1 / ×2
 *   O       vue cockpit / vue orbitale (en cockpit : glisser la souris pour tourner la tête)
 *   H       aide (tutoriel de démarrage, géré par TutorialOverlay ; liste dans ui/tutorial/tutorialKeys.ts)
 */
export class KeyboardInput implements ControlInput {
  /** Vitesses de manœuvre, en fraction de course par seconde. */
  static readonly SHEET_RATE = 0.25;
  static readonly FURL_RATE = 0.2;
  static readonly RUDDER_RATE = 1.5;
  static readonly RUDDER_RETURN_RATE = 2;

  static readonly THROTTLE_RATE = 0.6;

  /** Au passage par le point mort, la manette s'y arrête tant qu'on ne relâche pas la flèche. */
  private detent = false;
  private held = new Set<string>();
  private commands: CommandSink | null = null;

  private onDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return; // on tape un pseudo, pas un ordre au bateau
    const k = e.key.toLowerCase();
    if (k === ' ') {
      this.commands?.dispatch({ type: 'pause' });
      e.preventDefault();
    } else if (k === 'n') this.commands?.dispatch({ type: 'step' });
    else if ((k === 'p' || k === 'm') && !e.repeat) this.commands?.dispatch({ type: 'reef', delta: k === 'p' ? 1 : -1 });
    else if (k === 'f' && !e.repeat) this.commands?.dispatch({ type: 'spinnaker' });
    else if (k === 'b' && !e.repeat) this.commands?.dispatch({ type: 'sails' });
    else if (k === 'g' && !e.repeat) this.commands?.dispatch({ type: 'engine' });
    else if (k === 't') this.commands?.dispatch({ type: 'toggleOption', option: 'showTrack' });
    else if (k === 'c') this.commands?.dispatch({ type: 'toggleOption', option: 'showHeadingLine' });
    else if (k === 'v') this.commands?.dispatch({ type: 'toggleOption', option: 'speedFactor' });
    else if (k === 'o') this.commands?.dispatch({ type: 'toggleOption', option: 'cockpitView' });
    this.held.add(k);
    if (k.startsWith('arrow')) e.preventDefault();
  };
  private onUp = (e: KeyboardEvent): void => {
    this.held.delete(e.key.toLowerCase());
  };
  private onBlur = (): void => this.held.clear();

  attach(_target: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  update(dt: Seconds, c: BoatControls): void {
    const h = (k: string): number => (this.held.has(k) ? 1 : 0);
    const K = KeyboardInput;

    const steer = h('arrowright') - h('arrowleft');
    if (steer !== 0) c.rudder = clamp(c.rudder + steer * K.RUDDER_RATE * dt, -1, 1);
    else c.rudder -= Math.sign(c.rudder) * Math.min(Math.abs(c.rudder), K.RUDDER_RETURN_RATE * dt);

    const push = h('arrowup') - h('arrowdown');
    if (push === 0) this.detent = false;
    else if (c.engine?.on && !this.detent) {
      const from = c.engine.throttle;
      const to = clamp(from + push * K.THROTTLE_RATE * dt, -1, 1);
      this.detent = from * to < 0 || (from !== 0 && to === 0);
      c.engine.throttle = this.detent ? 0 : to;
    }

    c.sails.mainSheet = clamp(c.sails.mainSheet + (h('a') - h('q')) * K.SHEET_RATE * dt, 0, 1);
    // Spi envoyé : le génois est enroulé, ses touches passent au spi.
    const spi = c.sails.spinnaker;
    if (spi?.up) {
      spi.sheet = clamp(spi.sheet + (h('z') - h('s')) * K.SHEET_RATE * dt, 0, 1);
      spi.guy = clamp(spi.guy + (h('d') - h('e')) * K.SHEET_RATE * dt, 0, 1);
      return;
    }
    c.sails.jibSheet = clamp(c.sails.jibSheet + (h('z') - h('s')) * K.SHEET_RATE * dt, 0, 1);
    c.sails.jibFurl = clamp(c.sails.jibFurl + (h('d') - h('e')) * K.FURL_RATE * dt, 0, 1);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
  }
}
