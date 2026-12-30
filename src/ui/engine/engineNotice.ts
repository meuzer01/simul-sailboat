/** Bandeau bref : pourquoi le moteur ne démarre pas, ou vient d'être coupé (une voile est sortie). */
import type { SailName, UiLayer } from '@/contracts';
import type { EngineNoticeState, SimState } from '@/sim/state';

const SHOW_MS = 6000;
const NAMES: Record<SailName, { the: string; key: string }> = {
  main: { the: 'la grand-voile', key: 'P' },
  jib: { the: 'le génois', key: 'D' },
  spinnaker: { the: 'le spi', key: 'F' },
};

/** `keys` : cite les touches (ordinateur) ; sur téléphone, tout se range dans le tiroir. */
export function engineNoticeText(n: Readonly<EngineNoticeState>, keys: boolean): string {
  const list = (withKeys: boolean): string => {
    const all = n.sails.map((s) => (withKeys ? `${NAMES[s].the} (${NAMES[s].key})` : NAMES[s].the));
    return all.length < 2 ? all.join('') : `${all.slice(0, -1).join(', ')} et ${all[all.length - 1]}`;
  };
  if (n.kind === 'refuse') return `Le moteur ne démarre que voiles rangées : range d’abord ${list(keys)}.`;
  return `Moteur coupé : tu as ressorti ${list(false)}. Il ne marche que voiles rangées.`;
}

export class EngineNotice implements UiLayer {
  private el!: HTMLElement;
  private shown: EngineNoticeState | null = null;
  private until = 0;

  attach(hudRoot: HTMLElement): void {
    this.el = document.createElement('div');
    this.el.className = 'collision-toast engine-notice';
    this.el.setAttribute('role', 'status');
    (hudRoot.parentElement ?? document.body).appendChild(this.el);
  }

  update(s: Readonly<SimState>): void {
    const n = s.engineNotice;
    if (n !== this.shown) {
      this.shown = n;
      this.until = n ? performance.now() + SHOW_MS : 0;
      if (n) this.el.textContent = engineNoticeText(n, !document.documentElement.classList.contains('phone'));
    }
    this.el.classList.toggle('open', performance.now() < this.until);
  }

  dispose(): void {
    this.el?.remove();
  }
}
