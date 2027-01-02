/**
 * Panneau RIS de la grand-voile (lot « Pédagogie/UI ») : 5 boutons (GV haute,
 * 1er, 2e, 3e ris, GV affalée) et un indicateur de gîte. Même règle que le panneau vent :
 * il se règle à la souris et ne garde JAMAIS le focus clavier (le clavier sert
 * à barrer et régler les écoutes). Au clavier : P = prendre un ris (puis affaler après le 3e), M = larguer / rehisser.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import { FIRST_265, MAIN_LOWERED, mainReefEffect, reefLabel } from '@/contracts';
import type { SimState } from '@/sim/state';
import { radToDeg } from '@/core/units';

/** Gîte (degrés) au-delà de laquelle le bateau est trop toilé (repère pour débutant). */
export const HEEL_TOO_MUCH_DEG = 25;

export class ReefPanel implements UiLayer {
  private root!: HTMLElement;
  private buttons: HTMLButtonElement[] = [];
  private area!: HTMLElement;
  private heelBar!: HTMLElement;
  private heelText!: HTMLElement;
  private shownReef = -1;
  private shownTorn = false;
  private heelSmooth = 0;
  private last = performance.now();

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    const host = hudRoot.parentElement ?? document.body;
    const root = document.createElement('section');
    root.className = 'reef-panel';
    root.setAttribute('aria-label', 'Ris de grand-voile');
    root.innerHTML = '<h2>Grand-voile : ris</h2>';
    host.appendChild(root);
    this.root = root;

    const row = document.createElement('div');
    row.className = 'reef-buttons';
    root.appendChild(row);
    for (let r = 0; r <= MAIN_LOWERED; r++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.textContent = r === 0 ? 'Haute' : r === MAIN_LOWERED ? 'Affalée' : r === 1 ? '1er' : `${r}e`;
      const area = Math.round(mainReefEffect(FIRST_265.geometry, r).areaRatio * 100);
      b.title =
        r === 0
          ? 'GV haute : toute la toile (larguer les ris)'
          : r === MAIN_LOWERED
            ? 'GV affalée : la grand-voile est entièrement descendue sur la bôme (on avance au génois seul)'
            : `${reefLabel(r)} : il reste ${area} % de la grand-voile`;
      b.addEventListener('click', () => commands.dispatch({ type: 'reef', value: r }));
      row.appendChild(b);
      this.buttons.push(b);
    }
    this.area = document.createElement('div');
    this.area.className = 'reef-area';
    root.appendChild(this.area);

    const heel = document.createElement('div');
    heel.className = 'reef-heel';
    heel.innerHTML = '<span class="label">Gîte</span><div class="track"><div class="zone"></div><div class="bar"></div></div><span class="val"></span>';
    root.appendChild(heel);
    this.heelBar = heel.querySelector('.bar')!;
    this.heelText = heel.querySelector('.val')!;
    (heel.querySelector('.zone') as HTMLElement).style.left = `${(HEEL_TOO_MUCH_DEG / 45) * 100}%`;

    const keys = document.createElement('div');
    keys.className = 'reef-keys';
    keys.textContent = 'P prendre un ris (puis affaler) · M larguer / rehisser';
    root.appendChild(keys);

    // Jamais de focus : le clavier reste au bateau.
    root.addEventListener('pointerdown', (e) => e.preventDefault());
    root.addEventListener('click', () => {
      const a = document.activeElement;
      if (a instanceof HTMLElement && root.contains(a)) a.blur();
    });
  }

  update(s: Readonly<SimState>): void {
    if (!this.root) return;
    const reef = s.controls.sails.mainReef ?? 0;
    const torn = s.boat.tornSails?.main ?? false;
    if (reef !== this.shownReef || torn !== this.shownTorn) {
      this.shownReef = reef;
      this.shownTorn = torn;
      this.buttons.forEach((b, i) => b.classList.toggle('on', i === reef));
      const e = mainReefEffect(s.specs.geometry, reef);
      const m2 = s.specs.sails.main.area * e.areaRatio;
      this.area.textContent = reef >= MAIN_LOWERED ? 'GV affalée · 0 m² de GV' : `${reefLabel(reef)} · ${m2.toFixed(1)} m² de GV${torn ? ' · déchirée' : ''}`;
    }
    const now = performance.now();
    const dt = Math.min(0.2, (now - this.last) / 1000);
    this.last = now;
    const heel = Math.abs(radToDeg(s.boat.heel));
    this.heelSmooth += (heel - this.heelSmooth) * (1 - Math.exp(-dt / 0.4));
    const h = this.heelSmooth;
    this.heelBar.style.width = `${Math.min(100, (h / 45) * 100)}%`;
    this.heelBar.classList.toggle('alert', h > HEEL_TOO_MUCH_DEG);
    this.heelText.textContent = `${h.toFixed(0)}°`;
  }

  dispose(): void {
    this.root?.remove();
  }
}
