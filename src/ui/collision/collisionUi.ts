/**
 * Collisions entre bateaux, côté interface :
 *  - calage : petit bandeau « Contact » quelques secondes (angle, vitesse, ce qui se passe) ;
 *  - choc à quai (ponton, catway, bateau amarré) : même bandeau ;
 *  - naufrage : quand les bateaux ont coulé, fenêtre « voilier perdu, partie terminée »
 *    avec un rappel de la règle et le bouton « Nouvelle partie ».
 */
import type { CollisionEvent, CommandSink, UiLayer } from '@/contracts';
import { DOCK_WRECK_SPEED_KNOTS, MOOR_MAX_SPEED_KNOTS, isDock, WRECK_MIN_ANGLE_DEG, WRECK_MIN_SPEED_KNOTS } from '@/contracts';
import type { SimState } from '@/sim/state';
import { SINK_DURATION } from '@/fx/wreckFx';

/** Durée d'affichage du bandeau de contact (s, temps simulé). */
const TOAST_DURATION = 4;

const fmt1 = (x: number): string => x.toFixed(1).replace('.', ',');

export function otherName(kind: CollisionEvent['kind']): string {
  return { voilier: 'un autre voilier', peche: 'une barque de pêche', ponton: 'un ponton', catway: 'un catway', amarre: 'un bateau à quai' }[kind];
}

/** Texte du bandeau de calage. */
export function contactText(ev: CollisionEvent): string {
  if (isDock(ev.kind)) return `Choc contre ${otherName(ev.kind)} à ${fmt1(ev.speedKnots)} nœud : quelques éclats, rien de grave. Au-delà de ${fmt1(DOCK_WRECK_SPEED_KNOTS)} nœud, le voilier coulerait.`;
  const why =
    ev.angleDeg <= WRECK_MIN_ANGLE_DEG
      ? `l’angle est fin (${WRECK_MIN_ANGLE_DEG}° ou moins)`
      : `la vitesse est faible (${WRECK_MIN_SPEED_KNOTS} nœuds ou moins)`;
  return `Contact avec ${otherName(ev.kind)} : ${fmt1(ev.speedKnots)} nœuds, ${Math.round(ev.angleDeg)}° entre les caps. Pas de casse car ${why} : votre voilier se cale contre sa coque et glisse le long.`;
}

export class CollisionUi implements UiLayer {
  private commands: CommandSink | null = null;
  private toast: HTMLElement | null = null;
  private backdrop: HTMLElement | null = null;
  private shownToast: CollisionEvent | null = null;
  private shownWreck: object | null = null;
  private inRegatta = false;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    // Le HUD texte est réécrit à chaque image : on se pose à côté, comme la régate et le tutoriel.
    const root = hudRoot.parentElement ?? document.body;
    const toast = document.createElement('div');
    toast.className = 'collision-toast';
    root.appendChild(toast);
    this.toast = toast;

    const bd = document.createElement('div');
    bd.className = 'wreck-backdrop';
    bd.innerHTML = `<div class="wreck-dialog" role="dialog" aria-modal="true" aria-labelledby="wreck-title"></div>`;
    root.appendChild(bd);
    bd.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('[data-act="restart"]')) this.restart();
    });
    this.backdrop = bd;
  }

  update(state: Readonly<SimState>): void {
    // Bandeau de contact (calage).
    const ev = state.lastCollision;
    const showToast = !!ev && ev.outcome !== 'naufrage' && state.simTime - ev.simTime < TOAST_DURATION && !state.wreck;
    if (this.toast) {
      if (showToast && ev !== this.shownToast) {
        this.toast.textContent = contactText(ev);
        this.shownToast = ev;
      }
      this.toast.classList.toggle('open', showToast);
    }

    // Fenêtre de fin, une fois les bateaux coulés.
    const w = state.wreck;
    const open = !!w && state.simTime - w.simTime >= SINK_DURATION - 1;
    if (open && w !== this.shownWreck && this.backdrop) {
      this.shownWreck = w;
      this.inRegatta = state.regatta !== null;
      const dialog = this.backdrop.querySelector('.wreck-dialog')!;
      dialog.innerHTML = isDock(w!.kind) ? this.dockDialog(w!) : `
        <h1 id="wreck-title">Naufrage !</h1>
        <p class="wreck-lead">Votre voilier a percuté ${otherName(w!.kind)} à <b>${fmt1(w!.speedKnots)} nœuds</b>, avec <b>${Math.round(w!.angleDeg)}°</b> d’écart entre les deux caps.
        Au-delà de ${WRECK_MIN_SPEED_KNOTS} nœuds et de ${WRECK_MIN_ANGLE_DEG}°, le choc est fatal : les deux bateaux ont coulé.</p>
        <p class="wreck-end">Votre First 265 est perdu : la partie est terminée.${this.inRegatta ? ' La régate est perdue.' : ''}</p>
        <div class="wreck-tip">
          <b>Pour la prochaine fois</b>
          <ul>
            <li>Un bateau sur votre route ? Changez de cap <b>tôt</b> pour passer derrière lui.</li>
            <li>À l’approche, <b>choquez les écoutes</b> : sous ${WRECK_MIN_SPEED_KNOTS} nœuds, un contact ne casse rien.</li>
            <li>Si le contact est inévitable, mettez-vous presque <b>parallèle</b> à lui (moins de ${WRECK_MIN_ANGLE_DEG}°) : vous glisserez le long de sa coque.</li>
          </ul>
        </div>
        <footer><button type="button" class="wreck-restart" data-act="restart">Nouvelle partie</button></footer>`;
      setTimeout(() => (dialog.querySelector('.wreck-restart') as HTMLButtonElement | null)?.focus(), 0);
    }
    this.backdrop?.classList.toggle('open', open);
    if (!w) this.shownWreck = null;
  }

  private dockDialog(w: CollisionEvent): string {
    return `
        <h1 id="wreck-title">Naufrage !</h1>
        <p class="wreck-lead">Votre voilier a tapé ${otherName(w.kind)} à <b>${fmt1(w.speedKnots)} nœuds</b>. Au-delà de ${fmt1(DOCK_WRECK_SPEED_KNOTS)} nœud, la coque ne résiste pas.</p>
        <p class="wreck-end">Votre First 265 est perdu : la partie est terminée.${this.inRegatta ? ' La régate est perdue.' : ''}</p>
        <div class="wreck-tip">
          <b>Pour la prochaine fois</b>
          <ul>
            <li>Affalez les voiles et entrez au port <b>au moteur</b>, à petite vitesse.</li>
            <li>Le voilier n’a pas de frein : mettez au <b>point mort</b> tôt, puis un peu de <b>marche arrière</b> pour l’arrêter.</li>
            <li>Sous ${fmt1(MOOR_MAX_SPEED_KNOTS)} nœud dans une place au cadre jaune, il s’amarre tout seul.</li>
          </ul>
        </div>
        <footer><button type="button" class="wreck-restart" data-act="restart">Nouvelle partie</button></footer>`;
  }

  private restart(): void {
    if (this.inRegatta) this.commands?.dispatch({ type: 'regatta', action: 'stop' });
    this.commands?.dispatch({ type: 'reset' });
    this.backdrop?.classList.remove('open');
  }

  dispose(): void {
    this.toast?.remove();
    this.backdrop?.remove();
  }
}
