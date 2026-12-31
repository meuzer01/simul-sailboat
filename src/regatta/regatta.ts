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
 * Régate de type « portes » (gates.ts) : mêmes départ et arrivée, mais au lieu des
 * bouées, deux portes à passer dans l'ordre que l'on veut, chacune dans son sens.
 * Passer une porte à l'envers ne compte pas (et n'annule rien). Comme la ligne est
 * au milieu du parcours, la recouper sans avoir passé les deux portes ne termine pas.
 *
 * Course « brume » : le tour classique à l'envers (Est, Nord puis Ouest, ligne franchie d'ouest
 * en est). Tout est dans le parcours (`courseFor`), le déroulé est le même.
 *
 * Course « ponts » (piers.ts) : ni ligne ni compte à rebours. approche jusqu'au premier amarrage
 * à une place imposée, course ensuite, arrivee à l'amarrage qui complète le tour.
 *
 * Le chrono compte le temps SIMULÉ : une pause ne le fait pas avancer.
 */
import type { Vec2 } from '@/core/frame';
import type { Seconds } from '@/core/units';
import { GATES, gatePassage, type CourseId, type Gate } from './gates';
import { PIERS_TO_MOOR, isRaceBerth } from './piers';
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

/** Durée d'affichage de l'avertissement « porte prise à l'envers » (s). */
const WRONG_WAY_S = 8;

export interface RegattaState {
  /** Type de régate en cours. */
  course: CourseId;
  /** Type « portes » : portes déjà passées dans le bon sens (même ordre que GATES) ; vide sinon. */
  gatesDone: boolean[];
  /** Index de la porte qui vient d'être prise à l'envers (quelques secondes), ou null. */
  wrongGate: number | null;
  /** Course « ponts » : places imposées déjà faites, dans l'ordre des amarrages. */
  piersDone: string[];
  /** Course « ponts » : place où l'on est amarré alors qu'elle ne compte pas, ou null. */
  wrongBerth: string | null;
  phase: RegattaPhase;
  /** Secondes restantes avant le départ (phase compte), 0 ensuite. */
  countdownLeft: Seconds;
  /** Chrono (s) : temps depuis le top départ (fin du compte à rebours), figé à l'arrivée. */
  elapsed: Seconds;
  /** Chemin parcouru (m) depuis le passage de la ligne de départ, figé à l'arrivée. */
  distance: number;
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
  private wrongUntil: Seconds = 0;

  constructor(readonly course: RegattaCourse = REGATTA_COURSE, id: CourseId = 'classique', readonly gates: readonly Gate[] = GATES) {
    this.state = {
      course: id,
      gatesDone: id === 'portes' ? gates.map(() => false) : [],
      wrongGate: null,
      piersDone: [],
      wrongBerth: null,
      phase: 'approche',
      countdownLeft: COUNTDOWN,
      elapsed: 0,
      distance: 0,
      nextMark: 0,
      lineDistance: Infinity,
      result: null,
      lostReason: null,
    };
  }

  get finished(): boolean {
    return this.state.phase === 'arrivee' || this.state.phase === 'perdue';
  }

  /** Le bateau va de p0 (instant t0) à p1 (instant t1) ; `berth` : place où il est amarré. */
  step(p0: Vec2, p1: Vec2, t0: Seconds, t1: Seconds, berth: string | null = null): void {
    const s = this.state;
    const c = this.course;
    if (this.finished) return;
    if (s.course === 'ponts') return this.stepPiers(Math.hypot(p1.x - p0.x, p1.y - p0.y), t1, berth);
    s.lineDistance = distanceToLine(c, p1);
    const cross = segmentCrossing(p0, p1, c.lineA, c.lineB);
    const tCross = cross === null ? t1 : t0 + cross * (t1 - t0);
    // Dans le bon sens = du côté départ vers le côté parcours (vers l'ouest ; vers l'est en « brume »).
    const forward = cross !== null && lineSide(c, p0) < 0 && lineSide(c, p1) >= 0;

    // Chemin de ce pas, et sa part avant la ligne quand elle est coupée.
    const path = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    const before = (cross ?? 0) * path;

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
          if (forward) this.start(path - before);
        }
        break;
      case 'depart':
        s.elapsed = t1 - this.startTime;
        if (forward) this.start(path - before);
        break;
      case 'course': {
        s.elapsed = t1 - this.startTime;
        s.distance += path;
        if (s.course === 'portes') {
          this.stepGates(p0, p1, t1);
          if (forward && s.gatesDone.every(Boolean)) {
            s.elapsed = tCross - this.startTime;
            s.distance += before - path;
            s.phase = 'arrivee';
            s.result = { timeS: s.elapsed, valid: true, missedMark: null };
          }
          break;
        }
        // Bouées : seulement la prochaine compte ; repasser la précédente à l'envers l'annule.
        const next = c.marks[s.nextMark];
        if (next && markPassage(c, next, p0, p1) === 1) s.nextMark++;
        else if (s.nextMark > 0 && markPassage(c, c.marks[s.nextMark - 1]!, p0, p1) === -1) s.nextMark--;
        if (s.lineDistance > FINISH_MIN_EXCURSION) this.farFromLine = true;
        if (cross !== null) {
          const done = s.nextMark >= c.marks.length;
          if ((done && forward) || (!done && this.farFromLine)) {
            s.elapsed = tCross - this.startTime;
            s.distance += before - path;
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

  /** Ponts : ordre libre, chaque place imposée compte une fois. */
  private stepPiers(path: number, t: Seconds, berth: string | null): void {
    const s = this.state;
    const wanted = berth !== null && isRaceBerth(berth);
    s.wrongBerth = berth !== null && !wanted ? berth : null;
    if (s.phase === 'course') {
      s.elapsed = t - this.startTime;
      s.distance += path;
    }
    if (!wanted || s.piersDone.includes(berth)) return;
    s.piersDone.push(berth);
    if (s.phase === 'approche') {
      // Premier amarrage : le chrono part.
      this.startTime = t;
      this.start(0);
    } else if (s.piersDone.length >= PIERS_TO_MOOR) {
      s.phase = 'arrivee';
      s.result = { timeS: s.elapsed, valid: true, missedMark: null };
    }
  }

  /** Portes : ordre libre, seul le bon sens compte. */
  private stepGates(p0: Vec2, p1: Vec2, t: Seconds): void {
    const s = this.state;
    if (s.wrongGate !== null && t >= this.wrongUntil) s.wrongGate = null;
    this.gates.forEach((g, i) => {
      if (s.gatesDone[i]) return;
      const pass = gatePassage(g, p0, p1);
      if (pass === 1) {
        s.gatesDone[i] = true;
        if (s.wrongGate === i) s.wrongGate = null;
      } else if (pass === -1) {
        s.wrongGate = i;
        this.wrongUntil = t + WRONG_WAY_S;
      }
    });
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
  private start(distance: number): void {
    this.state.distance = distance;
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
