/**
 * COMMANDE D'UNE ÉCOUTE au doigt (mode école) : toute la colonne est sensible, on glisse
 * vers le bas pour border, vers le haut pour choquer, comme dans la version téléphone du jeu.
 */
import { clamp, type Ratio } from '@/core/units';
import { sheetPercent } from './school';

export class SheetPad {
  value: Ratio = 0.5;
  private knob: HTMLElement;
  private note: HTMLElement;
  private track: HTMLElement;
  private drag: { id: number; at: number; from: Ratio } | null = null;

  /** @param along position du doigt le long de la colonne (px), l'écran pouvant être pivoté. */
  constructor(private root: HTMLElement, title: string, private along: (e: PointerEvent) => number) {
    root.innerHTML = `<h3>${title}</h3><div class="track"><i></i></div><p></p>`;
    this.track = root.querySelector('.track')!;
    this.knob = root.querySelector('i')!;
    this.note = root.querySelector('p')!;
    root.setAttribute('role', 'slider');
    root.setAttribute('aria-label', `Écoute ${title}`);
    root.tabIndex = 0;
    root.addEventListener('pointerdown', (e) => {
      root.setPointerCapture(e.pointerId);
      this.drag = { id: e.pointerId, at: along(e), from: this.value };
    });
    root.addEventListener('pointermove', (e) => {
      if (this.drag?.id !== e.pointerId) return;
      this.set(this.drag.from - (this.along(e) - this.drag.at) / this.travel());
    });
    const end = (e: PointerEvent): void => {
      if (this.drag?.id === e.pointerId) this.drag = null;
    };
    root.addEventListener('pointerup', end);
    root.addEventListener('pointercancel', end);
    root.addEventListener('keydown', (e) => {
      const step = e.key === 'ArrowUp' ? 0.05 : e.key === 'ArrowDown' ? -0.05 : 0;
      if (!step) return;
      e.preventDefault();
      this.set(this.value + step);
    });
  }

  private travel(): number {
    return Math.max(40, this.track.clientHeight - this.knob.offsetHeight);
  }

  set(value: Ratio): void {
    this.value = clamp(value, 0, 1);
    this.knob.style.bottom = `calc((100% - 30px) * ${this.value.toFixed(3)})`;
    this.root.setAttribute('aria-valuenow', String(Math.round(this.value * 100)));
    this.root.setAttribute('aria-valuetext', sheetPercent(this.value));
  }

  /** Rôle du moment : écoute qui travaille, libre, ou qui retient la voile. */
  role(text: string, kind: 'works' | 'free' | 'holds'): void {
    if (this.note.textContent !== text) this.note.textContent = text;
    this.root.dataset.kind = kind;
  }
}
