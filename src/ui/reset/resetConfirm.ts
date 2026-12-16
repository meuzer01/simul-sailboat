/**
 * Fenêtre « Êtes-vous sûr de vouloir réinitialiser votre partie ? » (demande de fab) :
 * la touche R ne réinitialise plus directement, pour éviter les appuis par mégarde.
 *   Oui  (ou Entrée) : réinitialise ; en régate la course est perdue (texte adapté).
 *   Non  (ou Échap, ou clic à côté) : ferme, rien ne change.
 * La simulation est mise en pause pendant la fenêtre, puis remise dans son état d'avant.
 * Clavier capturé pendant la fenêtre : rien n'agit sur le bateau.
 * À placer APRÈS TutorialOverlay dans la liste `ui` : quand l'aide est ouverte, elle garde la touche R pour sa démo.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import { isTypingTarget } from '../typing';
import { resetConfirmText } from './resetText';

export class ResetConfirm implements UiLayer {
  private commands: CommandSink | null = null;
  private backdrop!: HTMLElement;
  private titleEl!: HTMLElement;
  private messageEl!: HTMLElement;
  private yesButton!: HTMLButtonElement;
  private noButton!: HTMLButtonElement;
  private open = false;
  private wasPaused = false;
  private state: Readonly<SimState> | null = null;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    const host = hudRoot.parentElement ?? document.body;
    const backdrop = document.createElement('div');
    backdrop.className = 'reset-backdrop';
    backdrop.setAttribute('role', 'alertdialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'reset-title');
    backdrop.setAttribute('aria-describedby', 'reset-message');
    backdrop.innerHTML = `
      <div class="reset-dialog">
        <h1 id="reset-title"></h1>
        <p id="reset-message"></p>
        <div class="reset-actions">
          <button type="button" class="reset-no"></button>
          <button type="button" class="reset-yes"></button>
        </div>
        <p class="reset-hint"><kbd>Entrée</kbd> oui · <kbd>Échap</kbd> non</p>
      </div>`;
    host.appendChild(backdrop);
    this.backdrop = backdrop;
    this.titleEl = backdrop.querySelector('#reset-title')!;
    this.messageEl = backdrop.querySelector('#reset-message')!;
    this.yesButton = backdrop.querySelector('.reset-yes')!;
    this.noButton = backdrop.querySelector('.reset-no')!;
    for (const b of [this.yesButton, this.noButton]) {
      b.tabIndex = -1; // pas de focus : Espace ne doit pas « cliquer » un bouton
      b.addEventListener('pointerdown', (e) => e.preventDefault());
    }
    this.yesButton.addEventListener('click', () => this.close(true));
    this.noButton.addEventListener('click', () => this.close(false));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) this.close(false);
    });
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  update(s: Readonly<SimState>): void {
    this.state = s;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.backdrop?.remove();
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    if (this.open) return;
    const t = resetConfirmText(this.state?.regatta?.phase);
    this.titleEl.textContent = t.title;
    this.messageEl.textContent = t.message;
    this.yesButton.textContent = t.yes;
    this.noButton.textContent = t.no;
    this.open = true;
    this.wasPaused = this.state?.paused ?? false;
    this.commands?.dispatch({ type: 'pause', paused: true });
    this.backdrop.classList.add('open');
  }

  private close(confirmed: boolean): void {
    if (!this.open) return;
    this.open = false;
    this.backdrop.classList.remove('open');
    if (confirmed) this.commands?.dispatch({ type: 'reset' });
    if (!this.wasPaused) this.commands?.dispatch({ type: 'pause', paused: false });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return; // saisie (pseudo de régate…)
    const k = e.key.toLowerCase();
    if (!this.open) {
      if (k === 'r' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.show();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || k === 'tab' || /^f\d+$/.test(k)) return; // raccourcis du navigateur
    e.preventDefault();
    e.stopImmediatePropagation(); // le bateau ne bouge pas pendant la question
    if (e.repeat) return; // R gardé appuyé : ne confirme rien
    if (k === 'enter') this.close(true);
    else if (k === 'escape') this.close(false);
  };
}
