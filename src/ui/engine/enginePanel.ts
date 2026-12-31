/**
 * Panneau MOTEUR (ordinateur), au-dessus des ris : démarrer ou arrêter le
 * moteur, et sa manette une fois qu'il tourne.
 * Comme les autres panneaux, il ne garde jamais le focus : le clavier reste au bateau.
 */
import './engine.css';
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import { engineAllowed } from '@/regatta/piers';
import { engineStatus } from './engineStatus';

export class EnginePanel implements UiLayer {
  private root!: HTMLElement;
  private engine!: HTMLButtonElement;
  private status!: HTMLElement;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    const root = document.createElement('section');
    root.className = 'engine-panel';
    root.setAttribute('aria-label', 'Moteur');
    root.innerHTML = `<h2>Moteur <span class="engine-status"></span></h2>
      <button type="button" class="engine-toggle" tabindex="-1"></button>
      <div class="engine-lever"><div class="track"><i class="neutral"></i><i class="now"></i></div>
        <div class="ends"><span>↓ arrière</span><span>point mort</span><span>avant ↑</span></div></div>`;
    (hudRoot.parentElement ?? document.body).appendChild(root);
    this.root = root;
    this.engine = root.querySelector('.engine-toggle')!;
    this.status = root.querySelector('.engine-status')!;
    this.engine.addEventListener('click', () => commands.dispatch({ type: 'engine' }));
    root.addEventListener('pointerdown', (e) => e.preventDefault());
    root.addEventListener('click', () => {
      if (document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
    });
  }

  update(s: Readonly<SimState>): void {
    const on = s.controls.engine?.on ?? false;
    this.root.classList.toggle('on', on);
    this.engine.disabled = !engineAllowed(s.regatta);
    label(this.engine, on ? 'Arrêter le moteur (G)' : 'Démarrer le moteur (G)');
    const st = engineStatus(s);
    label(this.status, st.text);
    this.status.className = `engine-status ${st.tone}`;
    if (on) this.root.style.setProperty('--now', ((s.controls.engine!.throttle + 1) / 2).toFixed(3));
  }

  dispose(): void {
    this.root?.remove();
  }
}

function label(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
