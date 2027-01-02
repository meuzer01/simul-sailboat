/**
 * Bulle explicative sous le bandeau de régate : à chaque changement de pavillon, ce que veut dire le
 * signal ; dans la tempête, pourquoi une voile s'est déchirée.
 */
import type { RegattaState } from '@/regatta/regatta';
import { courseFor, courseWords, type CourseId } from '@/regatta/gates';
import type { StartSignalId } from '@/regatta/startProcedure';
import type { SimState } from '@/sim/state';

/** Durée d'affichage après un signal (s simulées). */
export const BUBBLE_S = 9;

const svg = (body: string, down: boolean): string => `<svg viewBox="0 0 45 30"${down ? ' class="down"' : ''} aria-hidden="true">${body}</svg>`;
const L = (down = false): string =>
  svg('<rect width="45" height="30" fill="#111"/><path d="M0 0h22.5v15H0z M22.5 15H45v15H22.5z" fill="#ffd400"/><rect x=".5" y=".5" width="44" height="29" fill="none" stroke="#0005"/>', down);
const P = (down = false): string => svg('<rect width="45" height="30" fill="#0b3fd1"/><rect x="10" y="7.5" width="25" height="15" fill="#fff"/>', down);
const RECALL = svg('<path d="M0 0 45 15 0 30z" fill="#0b3fd1"/><path d="M5 7.5 27.5 15 5 22.5z" fill="#ffd400"/>', false);

/** La bulle des voiles déchirées est plus longue à lire. */
export const TORN_BUBBLE_S = 12;
const TORN = svg('<path d="M20 1v28M24 3v22h17z" fill="none" stroke="#0d1b26" stroke-width="2"/><path d="M24 14l6-2-2 5 7-1" fill="none" stroke="#c2185b" stroke-width="2"/>', false);

/** Voile déchirée par la tempête : la bulle qui dit pourquoi, ou ''. */
export function tornBubbleHtml(torn: Readonly<SimState['sailTorn']>, simTime: number): string {
  if (!torn || simTime - torn.at > TORN_BUBBLE_S) return '';
  const [title, text] = torn.cause === 'toile'
    ? ['Génois déchiré !', 'Votre génois est resté trop longtemps déroulé à 100 % par grand vent. Trop sollicité, il s’est déchiré.']
    : ({
    main: ['Grand-voile déchirée !', 'Votre grand-voile a faseyé trop longtemps par grand vent. Trop sollicitée, elle s’est déchirée.'],
    jib: ['Génois déchiré !', 'Votre génois a faseyé trop longtemps par grand vent. Trop sollicité, il s’est déchiré.'],
    both: ['Voiles déchirées !', 'Vos voiles ont faseyé trop longtemps par grand vent. Trop sollicitées, elles se sont déchirées.'],
  }[torn.sail] as [string, string]);
  return `<span class="sb-flags">${TORN}</span><span><b>${title}</b>${text}</span>`;
}

/** Côté de la ligne d'où l'on part. */
export const departureSide = (course: CourseId): string => (courseFor(course).turn === 1 ? 'est' : 'ouest');

const SIGNAL: Record<StartSignalId, { flags: string; title: string; text: (line: string) => string }> = {
  avertissement: { flags: L(), title: 'Avertissement : 2 minutes', text: () => 'Pavillon L levé, un coup de corne. La procédure de départ commence.' },
  preparatoire: { flags: L() + P(), title: 'Préparatoire : 1 minute', text: () => 'Pavillon P levé, un coup de corne. Placez-vous, sans franchir la ligne.' },
  minute: { flags: L() + P(true), title: 'Plus que 30 secondes', text: () => 'Pavillon P descendu, un coup long. Lancez votre bateau vers la ligne.' },
  depart: { flags: L(true), title: 'Départ !', text: (line) => `Pavillon L descendu, un coup de corne. Franchissez la ligne ${line}.` },
};

/** Contenu de la bulle, ou '' quand il n'y a rien à dire. Un rappel passe devant les signaux ; ensuite, le bandeau continue de le dire. */
export function bubbleHtml(r: Readonly<RegattaState>, simTime: number): string {
  const html = (flags: string, title: string, text: string): string => `<span class="sb-flags">${flags}</span><span><b>${title}</b>${text}</span>`;
  if (r.recalled && simTime - r.recalledAt <= BUBBLE_S) return html(RECALL, 'Départ anticipé', 'Corne de 3 secondes et pavillon triangulaire jaune bordé de bleu : vous avez franchi la ligne trop tôt. Revenez derrière.');
  if (!r.signal || simTime - r.signalAt > BUBBLE_S || r.phase === 'perdue') return '';
  const s = SIGNAL[r.signal.id];
  return html(s.flags, s.title, s.text(courseWords(r.course).line));
}
