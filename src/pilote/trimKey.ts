/**
 * Lecture des penons du génois EN IMAGE (application « pilote ») : trois cas côte à côte,
 * dans le même ordre et les mêmes couleurs que la fiche du génois (penon au vent en haut).
 * « Bordez » est à gauche et « Choquez » à droite, comme sur la jauge d'écoute.
 */
import { PORT, STARBOARD, yarnPath } from './sailCard';

/** Penon qui s'agite dans chaque case : 0 = au vent (haut), 1 = sous le vent (bas). */
const CASES = [
  { word: 'Bordez', moves: 0 },
  { word: 'C’est bon', moves: -1 },
  { word: 'Choquez', moves: 1 },
] as const;

export class TrimKey {
  private yarns: SVGPathElement[][];

  constructor(root: HTMLElement) {
    root.innerHTML = '<p>Que font vos penons de génois ?</p>' + CASES.map(
      (c) => `<div class="case${c.moves < 0 ? ' good' : ''}"><svg viewBox="0 0 100 38" aria-hidden="true"><path/><path/></svg><b>${c.word}</b></div>`,
    ).join('');
    root.setAttribute('aria-label', 'Penon au vent agité : bordez. Les deux penons filent : c’est bon. Penon sous le vent agité : choquez.');
    this.yarns = [...root.querySelectorAll('svg')].map((svg) => [...svg.querySelectorAll('path')]);
  }

  animate(t: number, windFromStarboard: boolean): void {
    const colours = windFromStarboard ? [STARBOARD, PORT] : [PORT, STARBOARD];
    CASES.forEach((c, i) =>
      this.yarns[i]!.forEach((yarn, row) => {
        const moves = c.moves === row;
        yarn.setAttribute('d', yarnPath(24, row ? 28 : 10, 52, 0, moves ? 11 : 1.2, t + row * 0.2));
        yarn.setAttribute('stroke', colours[row]!);
      }),
    );
  }
}
