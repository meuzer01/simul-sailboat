/**
 * Fenêtre « À propos » (demande de fab), ouverte depuis l'aide, sur ordinateur comme
 * sur téléphone. Elle se pose PAR-DESSUS l'aide, qui tient déjà la simulation en pause :
 * la fermer (bouton, Échap, Entrée ou clic à côté) ramène simplement à l'aide.
 *
 * À créer AVANT d'installer l'écoute du clavier de l'aide : ouverte, elle passe la première.
 */
import './about.css';
import { ABOUT_INTRO, ABOUT_SECTIONS } from './aboutText';

/** Touches qui font défiler le texte : déplacement en fraction de la hauteur visible. */
const SCROLL_KEYS: Readonly<Record<string, number>> = {
  arrowup: -0.12, arrowdown: 0.12, pageup: -0.9, pagedown: 0.9, ' ': 0.9, home: -Infinity, end: Infinity,
};

export class AboutDialog {
  private readonly backdrop: HTMLElement;
  private readonly body: HTMLElement;
  private open = false;

  constructor(host: HTMLElement) {
    const backdrop = document.createElement('div');
    backdrop.className = 'about-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'about-title');
    const sections = ABOUT_SECTIONS.map((s) => `
      <section>
        <h2>${s.title}</h2>
        ${s.paragraphs.map((p) => `<p>${p}</p>`).join('')}
        ${s.points ? `<ul>${s.points.map((p) => `<li>${p}</li>`).join('')}</ul>` : ''}
      </section>`).join('');
    backdrop.innerHTML = `
      <div class="about">
        <h1 id="about-title">À propos du simulateur</h1>
        <div class="about-body">
          <p class="about-intro">${ABOUT_INTRO}</p>
          ${sections}
        </div>
        <button type="button" class="about-close" tabindex="-1">Fermer</button>
      </div>`;
    host.appendChild(backdrop);
    this.backdrop = backdrop;
    this.body = backdrop.querySelector('.about-body')!;
    backdrop.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t === backdrop || t.closest('.about-close')) this.hide();
    });
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  show(): void {
    this.open = true;
    this.backdrop.classList.add('open');
    this.body.scrollTop = 0;
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.backdrop.classList.remove('open');
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.backdrop.remove();
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.open) return;
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || e.altKey || k === 'tab' || /^f\d+$/.test(k)) return; // raccourcis du navigateur
    e.stopImmediatePropagation(); // ni l'aide ni le bateau ne reçoivent la touche
    e.preventDefault();
    const scroll = SCROLL_KEYS[k];
    if (scroll !== undefined) {
      const el = this.body;
      el.scrollTop = Math.min(el.scrollHeight, Math.max(0, el.scrollTop + scroll * el.clientHeight));
      return;
    }
    if (!e.repeat && (k === 'escape' || k === 'enter')) this.hide();
  };
}
