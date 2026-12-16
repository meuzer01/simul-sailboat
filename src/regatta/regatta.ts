/**
 * Déroulé d'une RÉGATE (logique pure, avancée au pas fixe par la simulation).
 *
 *   approche  « Approchez-vous de la ligne de départ » ; à moins de 50 m de la
 *             ligne, le compte à rebours de 30 s démarre.
 *   compte    compte à rebours ; franchir la ligne d'est en ouest avant zéro =
 *             départ anticipé, régate perdue. La repasser vers l'est est permis.
 *   depart    zéro atteint = TOP DÉPART : le chrono démarre tout de suite (demande
 *             de fab : il faut bien calculer son passage de ligne). Il reste
 *             à franchir la ligne d'est en ouest.
 *   course    ligne franchie, chrono toujours en marche, la ligne devient « Arrivée ». Les bouées Ouest,
 *             Nord puis Est comptent dans l'ordre, contournées par l'extérieur
 *             dans le sens horaire. On termine en recoupant la ligne d'est en
 *             ouest, entre la bouée Sud et le comité (bouée Sud à l'extérieur) :
 *               - toutes les bouées faites → temps enregistrable ;
 *               - sinon (et si l'on s'est éloigné de la ligne) → arrivée sans
 *                 score, avec la bouée manquée.
 *   arrivee / perdue : terminé, en attendant que le joueur ferme.
 *
 * Le chrono compte le temps SIMULÉ : une pause ne le fait pas avancer.
 */
import type { Vec2 } from '@/core/frame';
import type { Seconds } from '@/core/units';
import {
  APPROACH_DISTANCE,
  COUNTDOWN,
  REGATTA_COURSE,
  distanceToLine,
  lineSide,
  markPassage,
  segmentCrossing,
  type RegattaCourse,
} from './course';

export type RegattaPhase = 'approche' | 'compte' | 'depart' | 'course' | 'arrivee' | 'perdue';

/** Il faut s'être éloigné d'autant de la ligne pour qu'un nouveau passage compte comme une arrivée. */
export const FINISH_MIN_EXCURSION = 300;

export interface RegattaResult {
  /** Temps de course (s simulées), du départ à l'arrivée. */
  timeS: number;
  /** Vrai si les trois bouées ont été contournées par l'extérieur, dans l'ordre. */
  valid: boolean;
  /** Nom de la première bouée manquée (si non valide). */
  missedMark: string | null;
}

export interface RegattaState {
  phase: RegattaPhase;
  /** Secondes restantes avant le départ (phase compte), 0 ensuite. */
  countdownLeft: Seconds;
  /** Chrono (s) : temps depuis le top départ (fin du compte à rebours), figé à l'arrivée. */
  elapsed: Seconds;
  /** Index de la prochaine bouée à contourner (= nombre de bouées faites). */
  nextMark: number;
  /** Distance du bateau à la ligne (m). */
  lineDistance: number;
  result: RegattaResult | null;
  /** Pourquoi la régate est perdue (phase perdue). */
  lostReason: string | null;
}

export class Regatta {
  readonly state: RegattaState;
  private countdownStart: Seconds = 0;
  private startTime: Seconds = 0;
  private farFromLine = false;

  constructor(readonly course: RegattaCourse = REGATTA_COURSE) {
    this.state = {
      phase: 'approche',
      countdownLeft: COUNTDOWN,
      elapsed: 0,
      nextMark: 0,
      lineDistance: Infinity,
      result: null,
      lostReason: null,
    };
  }

  get finished(): boolean {
    return this.state.phase === 'arrivee' || this.state.phase === 'perdue';
  }

  /** Le bateau va de p0 (instant t0) à p1 (instant t1). */
  step(p0: Vec2, p1: Vec2, t0: Seconds, t1: Seconds): void {
    const s = this.state;
    const c = this.course;
    if (this.finished) return;
    s.lineDistance = distanceToLine(c, p1);
    const cross = segmentCrossing(p0, p1, c.lineA, c.lineB);
    const tCross = cross === null ? t1 : t0 + cross * (t1 - t0);
    // Dans le bon sens = du côté départ (est) vers le côté parcours (ouest).
    const forward = cross !== null && lineSide(c, p0) < 0 && lineSide(c, p1) >= 0;

    switch (s.phase) {
      case 'approche':
        if (s.lineDistance <= APPROACH_DISTANCE) {
          s.phase = 'compte';
          this.countdownStart = t1;
          s.countdownLeft = COUNTDOWN;
        }
        break;
      case 'compte':
        s.countdownLeft = Math.max(0, COUNTDOWN - (t1 - this.countdownStart));
        if (forward && tCross < this.countdownStart + COUNTDOWN) {
          s.phase = 'perdue';
          s.lostReason = 'Départ anticipé : la ligne a été franchie avant la fin du compte à rebours.';
        } else if (s.countdownLeft <= 0) {
          // Top départ : le chrono part maintenant, ligne franchie ou pas.
          s.phase = 'depart';
          this.startTime = this.countdownStart + COUNTDOWN;
          s.elapsed = t1 - this.startTime;
          if (forward) this.start();
        }
        break;
      case 'depart':
        s.elapsed = t1 - this.startTime;
        if (forward) this.start();
        break;
      case 'course': {
        s.elapsed = t1 - this.startTime;
        // Bouées : seulement la prochaine compte ; repasser la précédente à l'envers l'annule.
        const next = c.marks[s.nextMark];
        if (next && markPassage(c, next, p0, p1) === 1) s.nextMark++;
        else if (s.nextMark > 0 && markPassage(c, c.marks[s.nextMark - 1]!, p0, p1) === -1) s.nextMark--;
        if (s.lineDistance > FINISH_MIN_EXCURSION) this.farFromLine = true;
        if (cross !== null) {
          const done = s.nextMark >= c.marks.length;
          if ((done && forward) || (!done && this.farFromLine)) {
            s.elapsed = tCross - this.startTime;
            s.phase = 'arrivee';
            s.result = { timeS: s.elapsed, valid: done, missedMark: done ? null : c.marks[s.nextMark]!.name };
          }
        }
        break;
      }
      default:
        break;
    }
  }

  /** Le joueur a réinitialisé son bateau (touche R) : après le compte à rebours, c'est perdu. */
  noteBoatReset(): void {
    const s = this.state;
    if (s.phase === 'compte' || s.phase === 'depart' || s.phase === 'course') {
      s.phase = 'perdue';
      s.lostReason = 'Abandon : partie réinitialisée (touche R) pendant la régate.';
    } else if (s.phase === 'approche') {
      s.lineDistance = Infinity;
    }
  }

  /** Naufrage (collision) : la régate est perdue, quelle que soit la phase en cours. */
  noteWreck(): void {
    const s = this.state;
    if (s.phase === 'arrivee' || s.phase === 'perdue') return;
    s.phase = 'perdue';
    s.lostReason = 'Naufrage : le voilier a coulé après une collision.';
  }

  /** Échouage (quille dans la vase) : la régate est perdue, comme un abandon. */
  noteStranding(): void {
    const s = this.state;
    if (s.phase === 'arrivee' || s.phase === 'perdue') return;
    s.phase = 'perdue';
    s.lostReason = 'Échouage : la quille s’est plantée dans la vase. Abandon de la régate.';
  }

  /** Ligne franchie après le top départ : la course compte (le chrono tourne depuis le top). */
  private start(): void {
    this.state.phase = 'course';
    this.state.countdownLeft = 0;
  }
}

/** Format du chrono : « 12:34,5 » (minutes:secondes,dixièmes). */
export function formatRaceTime(seconds: number): string {
  const tenths = Math.floor(Math.max(0, seconds) * 10 + 1e-6);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')},${tenths % 10}`;
}
