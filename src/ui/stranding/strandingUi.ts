/**
 * Échouage (demande de fab) : quand la quille se plante dans la vase d'un haut-fond,
 * le voilier reste arrêté et une fenêtre annonce la fin de la partie, avec un seul
 * bouton « Relancer une partie ». Même habillage que la fenêtre « Naufrage ! ».
 * En régate, l'échouage vaut abandon (la simulation a déjà marqué la course perdue).
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState, StrandedState } from '@/sim/state';
import { strandingText } from './strandingText';

/** Délai avant la fenêtre (s, temps simulé) : on voit d'abord le bateau s'arrêter net. */
const OPEN_DELAY = 1.2;

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

export class StrandingUi implements UiLayer {
  private commands: CommandSink | null = null;
  private backdrop: HTMLElement | null = null;
  private shown: StrandedState | null = null;
  private inRegatta = false;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    // Le HUD texte est réécrit à chaque image : on se pose à côté.
    const root = hudRoot.parentElement ?? document.body;
    const bd = document.createElement('div');
    bd.className = 'wreck-backdrop stranding-backdrop';
    bd.innerHTML = `<div class="wreck-dialog stranding-dialog" role="dialog" aria-modal="true" aria-labelledby="stranding-title"></div>`;
    root.appendChild(bd);
    bd.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-act="restart"]')) this.restart();
    });
    this.backdrop = bd;
  }

  update(state: Readonly<SimState>): void {
    const st = state.stranded;
    const open = !!st && state.simTime - st.simTime >= OPEN_DELAY;
    if (open && st !== this.shown && this.backdrop) {
      this.shown = st;
      this.inRegatta = state.regatta !== null;
      const t = strandingText(st!, this.inRegatta);
      const dialog = this.backdrop.querySelector('.wreck-dialog')!;
      dialog.innerHTML = `
        <h1 id="stranding-title">${esc(t.title)}</h1>
        <p class="wreck-lead"><b>${esc(t.lead)}</b></p>
        <p>${esc(t.details)}</p>
        <p class="wreck-end">${esc(t.end)}</p>
        <div class="wreck-tip">
          <b>Pour la prochaine fois</b>
          <ul>
            <li>Près des rives, le fond remonte vite : restez à <b>une cinquantaine de mètres</b> du bord.</li>
            <li>Gardez un œil sur la <b>mini-carte</b> et virez de bord <b>avant</b> d’arriver sur la berge.</li>
          </ul>
        </div>
        <footer><button type="button" class="wreck-restart" data-act="restart">${esc(t.button)}</button></footer>`;
      setTimeout(() => (dialog.querySelector('.wreck-restart') as HTMLButtonElement | null)?.focus(), 0);
    }
    this.backdrop?.classList.toggle('open', open);
    if (!st) this.shown = null;
  }

  private restart(): void {
    if (this.inRegatta) this.commands?.dispatch({ type: 'regatta', action: 'stop' });
    this.commands?.dispatch({ type: 'reset' });
    this.backdrop?.classList.remove('open');
  }

  dispose(): void {
    this.backdrop?.remove();
  }
}
