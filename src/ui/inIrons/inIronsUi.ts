/**
 * Face au vent et sans vitesse (demande de fab) : dès que le bateau n'a presque plus de vitesse (avant qu'il recule),
 * une fenêtre explique le souci et la manœuvre, avec deux boutons :
 *   « OK » (ou Entrée, Échap) : ferme, le joueur fait la manœuvre ;
 *   « Fais-moi la manœuvre » : le programme tient barre et écoutes jusqu'à ce que le bateau
 *   ait repris de la vitesse. Un bandeau dit ce qu'il fait et permet de reprendre la main.
 * La simulation est en pause pendant la fenêtre. Une seule fenêtre par incident.
 * À placer AVANT TutorialOverlay et ResetConfirm dans la liste `ui` : ouverte, elle garde le clavier.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { InIronsState } from '@/sim/inIrons';
import { recoverySpeed } from '@/sim/inIrons';
import type { SimState } from '@/sim/state';
import { inIronsText, rescueText } from './inIronsText';

/** Espaces insécables devant la ponctuation double : jamais de « : » seul en début de ligne. */
const nbsp = (html: string): string => html.replace(/ ([:!?])/g, '\u00a0$1');

/** Durée du message « À vous la barre » (s, temps simulé). */
const DONE_DURATION = 5;

export class InIronsUi implements UiLayer {
  private commands: CommandSink | null = null;
  private backdrop!: HTMLElement;
  private banner!: HTMLElement;
  private bannerText!: HTMLElement;
  private bannerButton!: HTMLButtonElement;
  private open = false;
  private shown: InIronsState | null = null;
  private rescuing = false;
  private doneAt: number | null = null;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    // Le HUD texte est réécrit à chaque image : on se pose à côté.
    const root = hudRoot.parentElement ?? document.body;
    this.backdrop = document.createElement('div');
    this.backdrop.className = 'wreck-backdrop irons-backdrop';
    this.backdrop.innerHTML = `<div class="wreck-dialog irons-dialog" role="alertdialog" aria-modal="true" aria-labelledby="irons-title"></div>`;
    this.backdrop.addEventListener('click', this.onClick);
    this.banner = document.createElement('div');
    this.banner.className = 'irons-banner';
    this.banner.setAttribute('role', 'status');
    this.banner.innerHTML = '<p></p><button type="button" data-act="stop" tabindex="-1">Reprendre la barre</button>';
    this.banner.addEventListener('click', this.onClick);
    this.bannerText = this.banner.querySelector('p')!;
    this.bannerButton = this.banner.querySelector('button')!;
    root.append(this.backdrop, this.banner);
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  update(s: Readonly<SimState>): void {
    if (s.inIrons && s.inIrons !== this.shown && !s.rescue && !s.paused) this.show(s.inIrons);
    if (!s.inIrons) this.shown = null;

    if (s.rescue) {
      this.rescuing = true;
      const fast = s.rescue.timeFactor > 1 ? ` (temps accéléré ×${s.rescue.timeFactor})` : '';
      this.say(`<b>Manœuvre automatique${fast}</b><br>${rescueText(s.rescue)}`);
    } else if (this.rescuing) {
      // Fin de la manœuvre : message seulement si le bateau est bien reparti (pas après R ou une reprise en main).
      this.rescuing = false;
      this.doneAt = s.telemetry.speedThroughWater > 0.9 * recoverySpeed(s.wind.speed) ? s.simTime : null;
      this.say('<b>Le bateau a repris de la vitesse</b><br>À vous la barre !');
    }
    if (this.doneAt !== null && (s.simTime < this.doneAt || s.simTime - this.doneAt > DONE_DURATION)) this.doneAt = null;
    this.bannerButton.hidden = !s.rescue;
    this.banner.classList.toggle('open', s.rescue !== null || this.doneAt !== null);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.backdrop?.remove();
    this.banner?.remove();
  }

  private say(html: string): void {
    if (this.bannerText.dataset.html === html) return;
    this.bannerText.dataset.html = html;
    this.bannerText.innerHTML = nbsp(html);
  }

  private show(st: InIronsState): void {
    this.shown = st;
    this.open = true;
    const t = inIronsText(st, document.documentElement.classList.contains('phone'));
    // Boutons hors du parcours de focus : Espace ne doit pas en « cliquer » un.
    this.backdrop.querySelector('.irons-dialog')!.innerHTML = nbsp(`
      <h1 id="irons-title">${t.title}</h1>
      <p class="wreck-lead"><b>${t.lead}</b></p>
      <p>${t.why}</p>
      <div class="wreck-tip">
        <b>La manœuvre pour repartir</b>
        <ol>${t.steps.map((x) => `<li>${x}</li>`).join('')}</ol>
      </div>
      <footer>
        <button type="button" class="irons-ok" data-act="ok" tabindex="-1">${t.ok}</button>
        <button type="button" class="wreck-restart" data-act="auto" tabindex="-1">${t.auto}</button>
      </footer>`);
    this.commands?.dispatch({ type: 'pause', paused: true });
    this.backdrop.classList.add('open');
  }

  private close(auto: boolean): void {
    if (!this.open) return;
    this.open = false;
    this.backdrop.classList.remove('open');
    if (auto) this.commands?.dispatch({ type: 'rescue', action: 'start' });
    this.commands?.dispatch({ type: 'pause', paused: false });
  }

  private onClick = (e: Event): void => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'ok' || act === 'auto') this.close(act === 'auto');
    else if (act === 'stop') this.commands?.dispatch({ type: 'rescue', action: 'stop' });
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.open || e.ctrlKey || e.metaKey || e.altKey || /^(Tab|F\d+)$/.test(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation(); // le bateau ne bouge pas pendant la fenêtre
    if (!e.repeat && (e.key === 'Enter' || e.key === 'Escape')) this.close(false);
  };
}
