/**
 * Déroulé d'une RÉGATE (logique pure, avancée au pas fixe par la simulation).
 *
 * (déroulé d'origine, gardé pour les « portes »)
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
 * Courses classique, brume et tempête (startProcedure.ts) : pas de zone de 50 m. Le premier signal
 * est donné 10 s après le lancement (phase approche), puis le compte à rebours dure 2 minutes, avec
 * un signal à 2 min, 1 min, 30 s et zéro. Franchir la ligne avant zéro = rappel : il faut revenir du
 * côté départ, puis la refranchir après zéro (EARLY_START pour revenir à « régate perdue »).
 *
 * Course « ponts » (piers.ts) : ni ligne ni compte à rebours. approche jusqu'au premier amarrage
 * à une place imposée, course ensuite, arrivee à l'amarrage qui complète le tour.
 *
 * Le chrono compte le temps SIMULÉ : une pause ne le fait pas avancer.
 */
import type { Vec2 } from '@/core/frame';
import type { Seconds } from '@/core/units';
import { GATES, gatePassage, type CourseId, type Gate } from './gates';
import { DEFAULT_RACE_SPEED, type RaceSpeed } from './speed';
import { PIERS_TO_MOOR, isRaceBerth } from './piers';
import { EARLY_START, FIRST_SIGNAL_DELAY, PROCEDURE_COUNTDOWN, START_SIGNALS, hasStartProcedure, type EarlyStartRule, type HornKind, type StartSignal } from './startProcedure';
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
  /** Déplacement choisi avant le départ : ×2, ou ×1 pour les puristes (speed.ts). Le chrono est toujours en temps réel. */
  speed: RaceSpeed;
  /** Type « portes » : portes déjà passées dans le bon sens (même ordre que GATES) ; vide sinon. */
  gatesDone: boolean[];
  /** Index de la porte qui vient d'être prise à l'envers (quelques secondes), ou null. */
  wrongGate: number | null;
  /** Course « ponts » : places imposées déjà faites, dans l'ordre des amarrages. */
  piersDone: string[];
  /** Course « ponts » : place où l'on est amarré alors qu'elle ne compte pas, ou null. */
  wrongBerth: string | null;
  phase: RegattaPhase;
  /** Procédure de départ : dernier signal donné et son instant (s simulées), ou null. */
  signal: StartSignal | null;
  signalAt: Seconds;
  /** Vrai tant que le bateau, parti trop tôt, n'est pas revenu derrière la ligne. */
  recalled: boolean;
  /** Instant du dernier départ anticipé (s simulées). */
  recalledAt: Seconds;
  /** Tous les coups de corne donnés depuis le lancement, dans l'ordre. */
  horns: HornKind[];
  /** Secondes restantes avant le départ (procédure de départ : dès le lancement), 0 ensuite. */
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
  private launchedAt: Seconds | null = null;
  private readonly procedure: boolean;
  private readonly countdown: Seconds;
  private startTime: Seconds = 0;
  private farFromLine = false;
  private wrongUntil: Seconds = 0;

  constructor(readonly course: RegattaCourse = REGATTA_COURSE, id: CourseId = 'classique', readonly gates: readonly Gate[] = GATES, private readonly earlyStart: EarlyStartRule = EARLY_START, speed: RaceSpeed = DEFAULT_RACE_SPEED) {
    this.procedure = hasStartProcedure(id);
    this.countdown = this.procedure ? PROCEDURE_COUNTDOWN : COUNTDOWN;
    this.state = {
      course: id,
      speed,
      gatesDone: id === 'portes' ? gates.map(() => false) : [],
      wrongGate: null,
      piersDone: [],
      wrongBerth: null,
      signal: null,
      signalAt: 0,
      recalled: false,
      recalledAt: 0,
      horns: [],
      phase: 'approche',
      countdownLeft: this.procedure ? FIRST_SIGNAL_DELAY + PROCEDURE_COUNTDOWN : COUNTDOWN,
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

    // Rappelé : de retour du côté départ, il peut repartir.
    if (s.recalled && lineSide(c, p1) < 0) s.recalled = false;

    switch (s.phase) {
      case 'approche':
        if (this.procedure) {
          this.launchedAt ??= t0;
          this.countdownStart = this.launchedAt + FIRST_SIGNAL_DELAY;
          s.countdownLeft = Math.max(0, this.countdownStart + this.countdown - t1);
          if (forward) this.early(tCross);
          if (t1 >= this.countdownStart && !this.finished) {
            s.phase = 'compte';
            this.giveSignals(t1);
          }
        } else if (s.lineDistance <= APPROACH_DISTANCE) {
          s.phase = 'compte';
          this.countdownStart = t1;
          s.countdownLeft = this.countdown;
        }
        break;
      case 'compte': {
        const top = this.countdownStart + this.countdown;
        s.countdownLeft = Math.max(0, top - t1);
        const tooEarly = forward && tCross < top;
        if (tooEarly) this.early(tCross);
        if (this.finished) break;
        if (this.procedure) this.giveSignals(t1);
        if (s.countdownLeft <= 0) {
          // Top départ : le chrono part maintenant, ligne franchie ou pas.
          s.phase = 'depart';
          this.startTime = top;
          s.elapsed = t1 - this.startTime;
          if (forward && !tooEarly) this.start(path - before);
        }
        break;
      }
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

  /** Signaux du commissaire dont l'heure est passée. */
  private giveSignals(t: Seconds): void {
    const s = this.state;
    const given = s.signal ? START_SIGNALS.indexOf(s.signal) + 1 : 0;
    for (const signal of START_SIGNALS.slice(given)) {
      if (s.countdownLeft > signal.at) break;
      s.signal = signal;
      s.signalAt = t;
      s.horns.push(signal.horn);
    }
  }

  /** Ligne franchie avant le départ. */
  private early(t: Seconds): void {
    const s = this.state;
    if (this.procedure) {
      s.recalled = true;
      s.recalledAt = t;
      s.horns.push('corneRappel');
      if (this.earlyStart === 'rappel') return;
    }
    s.phase = 'perdue';
    s.lostReason = 'Départ anticipé : la ligne a été franchie avant la fin du compte à rebours.';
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

  /** Essais en local (trialStart.ts) : départ considéré comme pris, chrono lancé à l'instant `t`, `marks` bouées déjà passées. */
  skipStart(t: Seconds, marks = 0): void {
    this.state.nextMark = marks;
    this.startTime = t;
    this.start(0);
  }

  /** Le joueur a réinitialisé son bateau (touche R) : après le compte à rebours, c'est perdu. */
  noteBoatReset(): void {
    const s = this.state;
    if (s.phase === 'compte' || s.phase === 'depart' || s.phase === 'course') {
      s.phase = 'perdue';
      s.lostReason = 'Abandon : partie réinitialisée (touche R) pendant la régate.';
    } else if (s.phase === 'approche') {
      s.lineDistance = Infinity;
      // Avant le premier signal : le bateau est replacé près de la ligne, les 10 s repartent.
      if (this.procedure) this.launchedAt = null;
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
