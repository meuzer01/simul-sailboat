/**
 * INSTRUMENTS DE LA COURSE « BRUME » (demande de fab, 2026-12-30) : à la place de la
 * carte du lac, un compas marin et un compteur de milles, remis à zéro au passage de
 * la porte de départ. Rien d'autre : au joueur de faire ses calculs.
 *
 * Compas de bateau : la rose tourne et le trait rouge (ligne de foi) est fixe, le cap
 * se lit en haut.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import { radToDeg, wrapAngle2Pi } from '@/core/units';
import type { SimState } from '@/sim/state';
import { formatBearing } from '@/ui/wind/windFormat';
import './raceInstruments.css';

export const METERS_PER_MILE = 1852;

/** « 1,07 » : milles marins au centième. */
export const formatMiles = (m: number): string => (Math.floor((m / METERS_PER_MILE) * 100 + 1e-6) / 100).toFixed(2).replace('.', ',');

const CARDINALS: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };

/** Rose graduée de 5° en 5°, chiffrée tous les 30°. */
function cardSvg(): string {
  let s = '';
  for (let d = 0; d < 360; d += 5) {
    const len = d % 30 === 0 ? 11 : d % 10 === 0 ? 8 : 4.5;
    s += `<line x1="100" y1="14" x2="100" y2="${14 + len}" transform="rotate(${d} 100 100)"/>`;
    if (d % 30 === 0) s += `<text class="deg" x="100" y="38" transform="rotate(${d} 100 100)">${String(d).padStart(3, '0')}</text>`;
    const name = CARDINALS[d];
    if (name) s += `<text class="${name.length === 1 ? 'card' : 'inter'}${d === 0 ? ' north' : ''}" x="100" y="${name.length === 1 ? 60 : 57}" transform="rotate(${d} 100 100)">${name}</text>`;
  }
  return s;
}

export class RaceInstruments implements UiLayer {
  private host: HTMLElement | null = null;
  private root: HTMLElement | null = null;
  private card!: SVGGElement;
  private heading!: HTMLElement;
  private log!: HTMLElement;

  attach(hudRoot: HTMLElement, _commands: CommandSink): void {
    this.host = hudRoot.parentElement ?? document.body;
    const root = document.createElement('div');
    root.className = 'race-instruments';
    root.innerHTML = `
      <div class="ri-compass">
        <svg viewBox="0 0 200 200" role="img" aria-label="Compas : cap du voilier">
          <circle class="ri-bezel" cx="100" cy="100" r="97"/><circle class="ri-face" cx="100" cy="100" r="88"/>
          <g class="ri-card">${cardSvg()}</g>
          <path class="ri-boat" d="M100,74 C110,88 111,106 107,124 H93 C89,106 90,88 100,74 Z"/>
          <path class="ri-lubber" d="M97.5,2 h5 v19 l-2.5,5 l-2.5,-5 Z"/>
        </svg>
      </div>
      <dl><div><dt>Cap</dt><dd data-v="cap"></dd></div><div><dt>Milles<span class="ri-long"> parcourus</span></dt><dd data-v="log"></dd></div></dl>`;
    this.host.appendChild(root);
    this.root = root;
    this.card = root.querySelector('.ri-card')!;
    this.heading = root.querySelector('[data-v="cap"]')!;
    this.log = root.querySelector('[data-v="log"]')!;
  }

  update(s: Readonly<SimState>): void {
    const r = s.regatta;
    const on = r?.course === 'brume';
    // Cette classe masque aussi la carte du lac (raceInstruments.css).
    this.host?.classList.toggle('race-brume', on);
    if (!on || !this.root) return;
    this.card.setAttribute('transform', `rotate(${(-radToDeg(wrapAngle2Pi(s.boat.heading))).toFixed(1)} 100 100)`);
    setText(this.heading, formatBearing(s.boat.heading));
    setText(this.log, formatMiles(r.distance));
  }

  dispose(): void {
    this.root?.remove();
    this.host?.classList.remove('race-brume');
  }
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
