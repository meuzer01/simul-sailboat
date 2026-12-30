/**
 * Panneau SPI (ordinateur) : bouton envoyer / affaler, et une fois le spi en
 * l'air ses deux réglages (écoute, tangon) avec le repère bleu du réglage idéal.
 * Comme le panneau de ris, il ne garde jamais le focus : le clavier reste au bateau.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import { spinnakerActions } from '@/physics/spinnaker';
import type { SimState } from '@/sim/state';

const gauge = (id: string, label: string, low: string, high: string): string => `
  <div class="spi-gauge" data-g="${id}">
    <span class="label">${label}</span>
    <div class="track"><i class="ideal"></i><i class="now"></i></div>
    <span class="ends"><span>${low}</span><span>${high}</span></span>
  </div>`;

/** État du spi en quelques mots ; en régate, aucun conseil de réglage (demande de fab). */
export function spinnakerStatus(s: Readonly<SimState>): { text: string; tone: 'ok' | 'alerte' | '' } {
  const up = s.controls.sails.spinnaker?.up ?? false;
  const t = s.telemetry.spinnaker;
  if (s.boat.spinnaker?.torn && up) return { text: 'déchiré : affale-le (F)', tone: 'alerte' };
  if (!up && !t && s.spinnakerTorn !== null) return { text: 'déchiré', tone: 'alerte' };
  if (!up) return { text: t ? 'on affale…' : 'dans son sac', tone: '' };
  if ((s.boat.spinnaker?.hoist ?? 0) < 1 || !t) return { text: 'on envoie…', tone: '' };
  if (t.collapsed) return { text: 'dégonflé', tone: 'alerte' };
  if (s.regatta) return { text: 'gonflé', tone: '' };
  const a = spinnakerActions(t);
  if (a.sheet !== 'ok') return { text: a.sheet === 'border' ? 'borde l’écoute (S)' : 'choque l’écoute (Z)', tone: '' };
  if (a.guy !== 'ok') return { text: a.guy === 'avancer' ? 'avance le tangon (E)' : 'recule le tangon (D)', tone: '' };
  return { text: 'bien réglé', tone: 'ok' };
}

export class SpinnakerPanel implements UiLayer {
  private root!: HTMLElement;
  private button!: HTMLButtonElement;
  private status!: HTMLElement;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    const root = document.createElement('section');
    root.className = 'spi-panel';
    root.setAttribute('aria-label', 'Spi');
    root.innerHTML = `<h2>Spi <span class="spi-status"></span></h2>
      <button type="button" class="spi-toggle" tabindex="-1"></button>
      <div class="spi-trim">${gauge('sheet', 'Écoute', 'S border', 'Z choquer')}${gauge('guy', 'Tangon', 'E avancer', 'D reculer')}</div>`;
    (hudRoot.parentElement ?? document.body).appendChild(root);
    this.root = root;
    this.button = root.querySelector('button')!;
    this.status = root.querySelector('.spi-status')!;
    this.button.addEventListener('click', () => {
      commands.dispatch({ type: 'spinnaker' });
      this.button.blur();
    });
    root.addEventListener('pointerdown', (e) => e.preventDefault());
  }

  update(s: Readonly<SimState>): void {
    const spi = s.controls.sails.spinnaker;
    const up = spi?.up ?? false;
    this.root.classList.toggle('up', up);
    this.root.classList.toggle('racing', s.regatta !== null);
    this.button.disabled = !up && s.spinnakerTorn !== null;
    const label = this.button.disabled ? 'Spi déchiré' : up ? 'Affaler le spi (F)' : 'Envoyer le spi (F)';
    if (this.button.textContent !== label) this.button.textContent = label;
    const st = spinnakerStatus(s);
    if (this.status.textContent !== st.text) this.status.textContent = st.text;
    this.status.className = `spi-status ${st.tone}`;
    if (!up || !spi) return;
    const t = s.telemetry.spinnaker;
    for (const [id, now, ideal] of [['sheet', spi.sheet, t?.idealSheet], ['guy', spi.guy, t?.idealGuy]] as const) {
      const g = this.root.querySelector<HTMLElement>(`[data-g="${id}"]`)!;
      g.style.setProperty('--now', now.toFixed(3));
      g.style.setProperty('--ideal', (ideal ?? now).toFixed(3));
    }
  }

  dispose(): void {
    this.root?.remove();
  }
}
