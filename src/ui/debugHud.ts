import type { CommandSink, UiLayer } from '@/contracts';
import { POINT_OF_SAIL_LABEL, reefLabel } from '@/contracts';
import { FAST_SPEED_FACTOR, type SimState } from '@/sim/state';
import { engineAllowed } from '@/regatta/piers';
import { engineStatus } from '@/ui/engine/engineStatus';
import { msToKnots, radToDeg } from '@/core/units';

/** HUD de développement : valeurs brutes pour vérifier la chaîne. Le lot UI fera la vraie interface. */
export class DebugHud implements UiLayer {
  private el: HTMLElement | null = null;
  private last = performance.now();
  private acc = 0;

  attach(root: HTMLElement, _commands: CommandSink): void {
    this.el = root;
  }

  update(s: Readonly<SimState>): void {
    if (!this.el) return;
    const now = performance.now();
    const dt = (now - this.last) / 1000;
    this.last = now;
    this.acc += dt;
    if (this.acc < 0.1) return; // rafraîchit le texte 10 fois par seconde
    this.acc = 0;

    const deg = (r: number): string => `${radToDeg(r).toFixed(0)}°`;
    const pct = (v: number): string => `${Math.round(v * 100)} %`;
    const t = s.telemetry;
    const spi = s.controls.sails.spinnaker;
    const engine = engineAllowed(s.regatta) ? s.controls.engine : undefined;
    this.el.innerHTML = `
      <div><b>Cap</b> ${deg(s.boat.heading)} · <b>Allure</b> ${POINT_OF_SAIL_LABEL[t.pointOfSail]} (${t.tack}) · <b>Vitesse</b> ${msToKnots(t.speedThroughWater).toFixed(1)} nd · <b>Dérive</b> ${deg(Math.abs(t.leeway))} · <b>Gîte</b> ${deg(Math.abs(s.boat.heel))}${s.options.speedFactor !== 1 ? ` · <span class="fast">déplacement ×${s.options.speedFactor} : le bateau avance comme à ${msToKnots(t.speedThroughWater * s.options.speedFactor).toFixed(1)} nd${s.regatta ? '' : ' (V pour ×1)'}</span>` : ` · <span class="muted">déplacement réel${s.regatta ? '' : ` (V pour ×${FAST_SPEED_FACTOR})`}</span>`}</div>
      <div><b>Écoute GV</b> ${pct(s.controls.sails.mainSheet)} · <b>GV</b> <span class="${s.controls.sails.mainReef ? 'reef' : ''}">${reefLabel(s.controls.sails.mainReef ?? 0)}</span> · ${spi?.up ? `<b>Écoute de spi</b> ${pct(spi.sheet)} · <b>Tangon</b> ${pct(spi.guy)}` : `<b>Écoute génois</b> ${pct(s.controls.sails.jibSheet)} · <b>Enrouleur</b> ${pct(s.controls.sails.jibFurl)}`} · <b>Barre</b> ${pct(s.controls.rudder)}${engine?.on ? ` · <b>Moteur</b> ${engineStatus(s).text}` : ''}</div>
      ${s.paused ? '<div class="muted">PAUSE</div>' : ''}
      ${s.regatta ? '' : s.advice.map((a) => `<div class="advice ${a.severity}">${a.message}</div>`).join('')}
      <div class="muted keys">← → barre · Q/A GV · ${spi?.up ? 'S/Z écoute de spi · D/E tangon · F affaler le spi' : 'S/Z génois · D/E enrouleur · F envoyer le spi'} · P/M ris (puis affaler) / larguer${!engineAllowed(s.regatta) ? '' : engine?.on ? ' · ↑↓ marche avant / arrière · G arrêter le moteur' : ' · G démarrer le moteur'} · Espace pause · R réinitialiser · T trace · C ligne de cap · V déplacement ×1/×2 · O ${s.options.cockpitView ? 'vue orbitale' : 'vue cockpit'} · H aide</div>
      ${s.options.cockpitView ? '<div class="muted keys">Vue cockpit : glisser la souris pour tourner la tête · molette pour zoomer sur les penons · double-clic pour revenir au regard par défaut</div>' : ''}`;
  }
}
