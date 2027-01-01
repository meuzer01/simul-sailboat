/** Fiche d'une voile (application « pilote ») : écoute, jauge bordée ↔ choquée et penons vus de côté. */
import type { TelltaleState } from './advice';

export const STARBOARD = '#0b8a3c';
export const PORT = '#d3222a';
const LEECH = '#d35400';

const YARN_X = 8;
const YARN_LENGTH = 42;

export class SailCard {
  private label: HTMLElement;
  private dot: HTMLElement;
  private yarns: SVGPathElement[];
  private notes: SVGTextElement[];

  /** @param pair vrai : deux penons (au vent, sous le vent) ; faux : un penon de chute. */
  constructor(root: HTMLElement, title: string, private pair: boolean) {
    const rows = pair ? [13, 36] : [20];
    root.innerHTML = `<h3>${title}</h3><p class="set"></p><div class="gauge"><i></i></div>
      <svg viewBox="0 0 162 48" preserveAspectRatio="xMinYMid meet" role="img" aria-label="Position des penons">${rows
        .map((y) => `<path/><text x="56" y="${y + 5}"></text>`)
        .join('')}</svg>`;
    this.label = root.querySelector('.set')!;
    this.dot = root.querySelector('.gauge i')!;
    this.yarns = [...root.querySelectorAll('path')];
    this.notes = [...root.querySelectorAll('text')];
  }

  set(label: string, open: number): void {
    if (this.label.textContent !== label) this.label.textContent = label;
    this.dot.style.left = `${Math.round(open * 100)}%`;
  }

  /** @param windFromStarboard côté au vent : tribord (penon vert) ou bâbord (penon rouge). */
  animate(t: number, state: TelltaleState, windFromStarboard: boolean): void {
    if (!this.pair) {
      const falls = state !== 'filent';
      this.yarn(0, 20, LEECH, falls ? 0.75 : 0, state === 'battent', t);
      this.note(0, state === 'battent' ? 'penon : bat' : falls ? 'penon : tombe' : 'penon : file');
      return;
    }
    const colours = windFromStarboard ? [STARBOARD, PORT] : [PORT, STARBOARD];
    const wild = [state === 'battent' || state === 'au-vent-agite', state === 'battent' || state === 'sous-le-vent-agite'];
    const falls = [state === 'illisibles', state === 'illisibles' || state === 'sous-le-vent-tombe'];
    (['au vent', 'sous le vent'] as const).forEach((name, row) => {
      this.yarn(row, row ? 36 : 13, colours[row]!, falls[row] ? 0.5 : 0, wild[row]!, t + 0.2 * row);
      this.note(row, `${name} : ${wild[row] ? 'bat' : falls[row] ? 'tombe' : 'file'}`);
    });
  }

  private note(i: number, text: string): void {
    if (this.notes[i]!.textContent !== text) this.notes[i]!.textContent = text;
  }

  private yarn(i: number, y: number, colour: string, fall: number, wild: boolean, t: number): void {
    this.yarns[i]!.setAttribute('d', yarnPath(YARN_X, y, YARN_LENGTH, wild ? 0 : fall, wild ? 9 : fall > 0 ? 2.5 : 1.6, t));
    this.yarns[i]!.setAttribute('stroke', colour);
  }
}

/** Brin de laine : droit quand il file, courbé vers le bas quand il tombe (fall), ondulant selon `amp`. */
export function yarnPath(x0: number, y: number, length: number, fall: number, amp: number, t: number): string {
  let d = '';
  for (let j = 0; j <= 12; j++) {
    const u = j / 12;
    const x = x0 + length * u * (1 - 0.45 * fall * u);
    const yy = y + fall * 22 * u * u + amp * u * Math.sin(7 * u - 11 * t);
    d += `${j ? 'L' : 'M'}${x.toFixed(1)} ${yy.toFixed(1)}`;
  }
  return d;
}
