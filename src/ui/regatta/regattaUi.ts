/**
 * RÉGATE DU LAC (demande de fab) : bouton « Régate » à côté du « ? », fenêtre
 * d'inscription (pseudo + mot de passe, ou connexion à un compte existant),
 * explication du parcours avec un plan animé, tableau des scores, puis bandeau
 * en haut de l'écran pendant la course (approche, compte à rebours, chrono,
 * prochaine bouée, bouton Abandonner) et résultat à l'arrivée.
 *
 * La course elle-même (ligne, compte à rebours, bouées) est suivie par la
 * simulation (src/regatta/regatta.ts) ; ici on ne fait qu'afficher, et envoyer
 * le temps au tableau des scores quand il est valable.
 *
 * Fenêtre ouverte : simulation en pause, et les touches tapées dans les champs
 * ne pilotent pas le bateau.
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import { COUNTDOWN } from '@/regatta/course';
import { EARLY_START, PROCEDURE_COUNTDOWN, hasStartProcedure } from '@/regatta/startProcedure';
import { PLACE_DISTANCE } from '@/regatta/startPlacement';
import { bubbleHtml, departureSide, tornBubbleHtml } from './startBubble';
import { GATES, courseFor, courseWords, isCourseId, towards, type CourseId } from '@/regatta/gates';
import { STORM_START_WIND } from '@/regatta/storm';
import { DEFAULT_RACE_SPEED, SLOW_HANDICAP, equivalentTime, type RaceSpeed } from '@/regatta/speed';
import { PIERS_AFTER_START, PIERS_TO_MOOR, RACE_PIERS } from '@/regatta/piers';
import { DOCK_WRECK_SPEED_KNOTS, MOOR_MAX_SPEED_KNOTS } from '@/contracts';
import { formatRaceTime, type RegattaState } from '@/regatta/regatta';
import { degToRad } from '@/core/units';
import { formatBearing, fromName } from '@/ui/wind/windFormat';
import {
  addEmail,
  checkAccount,
  emailLooksValid,
  INFO_MAX,
  resendLink,
  fetchScores,
  login,
  logout,
  register,
  savedAccount,
  submitResult,
  type Account,
  type CupLine,
  type CupRaceScore,
  type Scores,
  type WeekWind,
} from '@/regatta/api';
import { coursePlanSvg } from './coursePlan';
import { downloadCourseMap } from './courseMap';
import type { Vec2 } from '@/core/frame';
import type { ForetOrientLake } from '@/world/foretOrientLake';

export const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** « 12 min 34,5 s » pour les phrases ; le bandeau garde 12:34,5. */
function longTime(s: number): string {
  const [m, rest] = formatRaceTime(s).split(':');
  return Number(m) > 0 ? `${m} min ${rest} s` : `${rest} s`;
}

const HANDICAP_TEXT = `${(SLOW_HANDICAP * 100).toFixed(1).replace('.', ',')} %`;

/** Chrono : le temps réel et, couru en ×1, l'équivalent ×2 à côté (celui des tableaux, arrondi comme sur le serveur à l'arrivée). */
export function chronoHtml(timeS: number, speed: RaceSpeed, final = false): string {
  const real = `<span class="rb-big rb-chrono">${formatRaceTime(timeS)}</span>`;
  if (speed === 2) return real;
  const eq = equivalentTime(timeS, speed);
  return `${real}<small class="rb-speed">×1</small> <span class="rb-equiv" title="Équivalent ×2 : moitié du temps, plus ${HANDICAP_TEXT} de handicap"><span class="rb-chrono">${formatRaceTime(final ? Math.round(eq * 10) / 10 : eq)}</span><small class="rb-speed">×2</small></span>`;
}

export const rankText = (r: number): string => (r === 1 ? '1er' : `${r}e`);

/** Logo du challenge (public/frenchy-sailor.png, image de fab). */
export const CUP_LOGO = `${import.meta.env.BASE_URL}frenchy-sailor.png`;
export const CUP_NAME = 'The Frenchy Sailor Cup 2026';
export const CUP_RACES = 8;
/** Points d'une place (mêmes règles que server/challenge.mjs). */
const placePoints = (rang: number): number => [50, 40, 30, 20, 10][rang - 1] ?? 5;

/** « 55 km/h du Nord-Est (035°) » */
export function weekWindText(w: WeekWind): string {
  const r = degToRad(w.dirDeg);
  return `${w.forceKmh} km/h ${fromName(r)} (${formatBearing(r)})`;
}

/** « lundi 21 décembre à 4 h » (heure de Paris). */
export function resetText(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  return `${day} à 4 h`;
}

export const raceLabel = (n: number): string => (n === 0 ? 'Semaine d’essai' : n > CUP_RACES ? `Semaine ${n} (hors challenge)` : `Course ${n}/${CUP_RACES}`);

/** Temps cumulé, en tout petit à côté des points, pour les concurrents à égalité de points. */
export const tieTime = (l: CupLine): string =>
  l.tempsCumuleS == null ? '' : `<span class="tie-time" title="Temps cumulé, qui départage les égalités de points">${formatRaceTime(l.tempsCumuleS)}</span>`;

function cupCell(c: CupRaceScore): string {
  if (!c) return '<td class="c-none">·</td>';
  if ('absent' in c) return `<td class="c-abs" title="Course ratée">${c.points ? '−5' : '0'}</td>`;
  return `<td class="c-pts${c.provisoire ? ' prov' : ''}" title="${rankText(c.rang)}${c.provisoire ? ' (provisoire, jusqu’à lundi 4 h)' : ''}">${c.points}<small>${rankText(c.rang)}</small></td>`;
}

/**
 * Essai d'un parcours avant sa semaine : ?parcours=portes (brume, tempete, ponts) dans l'adresse. Les temps
 * d'un autre parcours que celui de la semaine ne sont pas envoyés.
 */
function trialCourse(): CourseId | null {
  const q = typeof location === 'undefined' ? null : new URLSearchParams(location.search);
  // ?depart=tempete : la fenêtre Régate montre la même course que celle qui est partie.
  const p = q?.get('parcours') ?? (import.meta.env.DEV && q?.get('depart') === 'tempete' ? 'tempete' : null);
  return isCourseId(p) ? p : null;
}

/** Essai en local déjà parti (sim/trialStart.ts) : le temps n'est pas celui d'une course entière. */
const trialStarted = (): boolean => typeof location !== 'undefined' && new URLSearchParams(location.search).has('depart');

/** « E11 au Club…, C31… » */
const berthList = (): string => RACE_PIERS.map((p) => `<b>${p.berth.id}</b> ${p.place}`).join(', ');
const knots = (x: number): string => x.toFixed(1).replace('.', ',');

const gateList = (): string => GATES.map((g) => `<b>${g.name}</b> ${towards(g.headingDeg)}`).join(', ');

/** Petite explication en haut de la fenêtre quand la régate n'est pas la classique (demande de fab). */
function introHtml(course: CourseId): string {
  if (course === 'brume') {
    return `
    <h2>La course dans la brume</h2>
    <ul>
      <li><b>On ne voit rien au-delà de 300 m environ</b> et il n’y a <b>pas de carte du lac</b> : vous ne verrez ni votre position ni celle des bouées.</li>
      <li><b>Il est donc important de bien préparer votre course avant de partir</b> : <b>téléchargez et imprimez la carte de la course</b> (bouton bleu sous le plan), mesurez le <b>cap</b> et la <b>distance</b> de chaque bord et notez-les.</li>
      <li><b>À la place de la carte</b>, vous aurez un <b>compas marin</b> pour lire votre cap et un <b>compteur de milles</b>, qui part de zéro au passage de la porte de départ (1 mille = 1 852 m). À vous de faire vos calculs !</li>
      <li><b>Le tour se fait à l’envers</b> : bouées Est, Nord puis Ouest, et ligne franchie <b>d’ouest en est</b>, au départ comme à l’arrivée.</li>
    </ul>`;
  }
  if (course === 'tempete') {
    // Rien sur la météo, ici ni ailleurs avant le départ : les joueurs doivent avoir la surprise (fab).
    return `
    <h2>La course à l’envers</h2>
    <ul>
      <li><b>Le tour se fait à l’envers</b> : bouées Est, Nord puis Ouest, à laisser sur bâbord.</li>
      <li><b>La ligne se franchit d’ouest en est</b>, au départ comme à l’arrivée.</li>
    </ul>`;
  }
  if (course === 'ponts') {
    return `
    <h2>Le tour des ponts</h2>
    <ul>
      <li><b>Allez vous amarrer aux ${PIERS_TO_MOOR} pontons du lac, dans l’ordre que vous voulez.</b> Il faut prendre exactement ces places : ${berthList()}.</li>
      <li><b>Le chrono démarre quand vous êtes amarré au premier ponton choisi</b> et s’arrête quand vous vous amarrez au ${PIERS_AFTER_START}e ponton suivant, une fois les ${PIERS_TO_MOOR} places faites.</li>
      <li><b>Choisissez bien votre ordre avant de partir</b> : selon le vent, un même trajet se fait vite ou au louvoyage. Le ponton de départ compte aussi : le trajet pour le rejoindre n’est pas chronométré.</li>
      <li><b>Un commissaire de course vous attend devant chaque place</b>, sur le ponton, et agite un drapeau jaune. Le drapeau passe au vert quand la place est validée. Toute autre place ne compte pas.</li>
    </ul>`;
  }
  if (course !== 'portes') return '';
  return `
    <h2>Nouveau parcours : la régate à trois portes</h2>
    <ul>
      <li><b>Partez</b> par la ligne de départ, d’est en ouest : c’est la première porte.</li>
      <li><b>Passez les portes A et B</b>, dans l’ordre que vous voulez : à vous de choisir le meilleur selon le vent.</li>
      <li><b>Respectez le sens des flèches</b> dessinées sur l’eau (${gateList()}) : une porte prise à l’envers ne compte pas.</li>
      <li><b>Revenez</b> franchir la ligne d’est en ouest pour arrêter le chrono.</li>
    </ul>`;
}

/** Ce que l'on fait de la carte de course à télécharger. */
function mapText(course: CourseId): string {
  if (course === 'brume') return '<b>Indispensable pour cette course : téléchargez-la et imprimez-la</b> (format A4) pour calculer vos caps et vos distances. Rose des vents, échelle et quadrillage en milles, vent de la semaine.';
  if (course === 'ponts') return 'Téléchargez la carte de la course pour choisir votre ordre : position des quatre places, distance, cap et allure de chaque trajet possible avec le vent de la semaine.';
  return 'Téléchargez la carte de la course pour réfléchir à votre stratégie de navigation : route entre les bouées, bords à tirer au près, réglage des voiles selon l’allure de chaque bord. Elle indique le vent de la semaine (direction et force moyenne).';
}

/** Règles du parcours affichées dans la fenêtre Régate. */
function rulesHtml(course: CourseId): string {
  if (course === 'ponts') {
    return `
              <li>Rejoignez le <b>ponton de votre choix</b> : pas de ligne de départ ni de compte à rebours, et le chrono ne tourne pas encore.</li>
              <li><b>Pour vous amarrer</b> : rangez toutes les voiles, démarrez le moteur (permis dans cette course) et arrêtez-vous dans le cadre jaune, <b>sous ${knots(MOOR_MAX_SPEED_KNOTS)} nœud</b>. Un choc à plus de ${knots(DOCK_WRECK_SPEED_KNOTS)} nœud contre un ponton ou un bateau coule le voilier : régate perdue.</li>
              <li>Au premier amarrage, <b>le chrono démarre aussitôt</b>. Repartez en marche avant ou arrière, dégagez-vous, puis renvoyez les voiles.</li>
              <li>Amarrez-vous aux <b>${PIERS_AFTER_START} autres pontons, dans l’ordre voulu</b>. Au dernier, le chrono s’arrête et votre temps entre au tableau des scores.</li>`;
  }
  const w = courseWords(course);
  const [m1, m2, m3] = courseFor(course).marks.map((m) => m.name);
  const start = hasStartProcedure(course) ? `
              <li>Votre bateau est posé à environ <b>${PLACE_DISTANCE} m</b> de la <b class="red">ligne de départ</b> (pointillés rouges entre la <b>bouée Sud</b> et le <b>bateau comité</b>), déjà lancé vers elle. Dix secondes plus tard, le <b>commissaire de course</b>, debout sur le bateau comité, commence la procédure. Chaque signal s’accompagne d’un coup de <b>corne de brume</b> :
                <ul class="start-signals">
                  <li><b>2 minutes</b> : il lève le pavillon <b>L</b> (damier jaune et noir).</li>
                  <li><b>1 minute</b> : il lève aussi le pavillon <b>P</b> (blanc bordé de bleu).</li>
                  <li><b>30 secondes</b> : il descend le pavillon P (un coup long).</li>
                  <li><b>Zéro</b> : il descend le pavillon L, c’est le départ !</li>
                </ul></li>
              <li>À zéro, le <b>chrono</b> démarre aussitôt, que vous soyez sur la ligne ou non. Franchissez-la alors ${w.line} : calculez bien votre approche pour la couper juste au top ! <b>Départ anticipé</b> : la corne sonne 3 secondes et le commissaire agite un pavillon triangulaire jaune bordé de bleu. ${EARLY_START === 'rappel' ? `Revenez derrière la ligne (côté ${departureSide(course)}), puis refranchissez-la après le départ.` : 'La régate est perdue.'}</li>` : `
              <li>Approchez-vous de la <b class="red">ligne de départ</b> : pointillés rouges sur l’eau, entre la <b>bouée Sud</b> (au large du port) et le <b>bateau comité</b> (une barque). À moins de 50 m, un <b>compte à rebours de ${COUNTDOWN} s</b> démarre.</li>
              <li>À zéro, c’est le <b>top départ</b> : le <b>chrono</b> démarre aussitôt, que vous soyez sur la ligne ou non. Franchissez-la alors ${w.line} : calculez bien votre approche pour la couper juste au top ! La franchir <b>avant zéro</b> = départ anticipé, régate perdue.</li>`;
  if (course === 'portes') {
    return `${start}
              <li>Passez les <b>deux autres portes</b> (deux bouées roses reliées par des pointillés jaunes), <b>dans l’ordre que vous voulez</b>, mais chacune <b>dans le sens des flèches</b> dessinées sur l’eau : ${gateList()}. Une porte passée devient verte ; prise à l’envers, elle ne compte pas.</li>
              <li>Revenez sur la ligne, devenue <b>Arrivée</b>, et franchissez-la encore d’est en ouest, entre la bouée Sud et le comité : le chrono s’arrête et votre temps entre au tableau des scores. Tant qu’il reste une porte à passer, la ligne ne compte pas.</li>`;
  }
  return `${start}
              <li>Faites <b>un tour des bouées roses</b> ${w.turn} : <b>${m1}, ${m2} puis ${m3}</b>, en les laissant toujours <b>à l’extérieur du parcours</b> (sur ${w.side}).</li>
              <li>Revenez sur la ligne, devenue <b>Arrivée</b>, et franchissez-la encore ${w.line}, entre la bouée Sud et le comité : le chrono s’arrête et votre temps entre au tableau des scores. Bouée oubliée ou contournée par l’intérieur : temps non enregistré.</li>`;
}

/** Durée d'affichage de « Le spi s'est déchiré » dans le bandeau (s). */
const TORN_NOTICE_S = 10;

type ScoreView = 'semaine' | 'challenge';

type SubmitStatus = { kind: 'idle' } | { kind: 'sending' } | { kind: 'ok'; text: string } | { kind: 'error'; text: string };

/**
 * Retour du lien de validation reçu par e-mail (/?compte=valide ou lien-invalide) :
 * message pour la fenêtre Régate, et l'adresse est remise au propre.
 */
function takeValidationFlash(): { ok: boolean; text: string } | null {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search);
  const v = q.get('compte');
  if (!v) return null;
  q.delete('compte');
  const rest = q.toString();
  history.replaceState(null, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  return v === 'valide'
    ? { ok: true, text: 'Votre e-mail est validé : vous pouvez lancer la régate.' }
    : { ok: false, text: 'Lien de validation invalide ou expiré (7 jours). Connectez-vous et demandez un nouveau lien.' };
}

export class RegattaUi implements UiLayer {
  private commands: CommandSink | null = null;
  private button!: HTMLButtonElement;
  private backdrop!: HTMLElement;
  private accountEl!: HTMLElement;
  private scoresEl!: HTMLElement;
  private launchButton!: HTMLButtonElement;
  private launchHint!: HTMLElement;
  private planEl!: HTMLElement;
  private weekEl!: HTMLElement;
  private noteEl!: HTMLElement;
  private bigEl!: HTMLElement;
  private bigBody!: HTMLElement;
  private bigNav!: HTMLElement;

  /** Dernier tableau reçu, vue choisie, semaine affichée (undefined = en cours), vue agrandie. */
  private scores: Scores | null = null;
  private scoresError = '';
  private view: ScoreView = 'semaine';
  private viewWeek: number | undefined;
  private big = false;
  /** Vent et numéro de la semaine EN COURS (vent imposé au lancement). */
  private weekWind: WeekWind | null = null;
  private currentWeek: number | undefined;
  /** Type de régate de la semaine en cours, et parcours d'essai demandé dans l'adresse. */
  private weekCourse: CourseId = 'classique';
  private readonly trial = trialCourse();
  /** Type de la régate lancée (envoyé avec le temps). */
  private raceCourse: CourseId = 'classique';
  /** Semaine dont le vent a été couru (envoyée avec le temps). */
  private raceWeek: number | undefined;
  /** Vitesse choisie dans la fenêtre pour la prochaine régate. */
  private speed: RaceSpeed = DEFAULT_RACE_SPEED;
  private banner!: HTMLElement;
  private bannerMain!: HTMLElement;
  private bannerSub!: HTMLElement;
  private bannerActions!: HTMLElement;
  private bubble!: HTMLElement;
  private lastBubble = '';

  constructor(
    /** Lac et bateaux de pêche, pour la carte de course à télécharger. */
    private readonly lake: ForetOrientLake | null = null,
    private readonly fishing: readonly { position: Vec2 }[] = [],
  ) {}

  private account: Account | null = savedAccount();
  private mode: 'inscription' | 'connexion' = 'inscription';
  private busy = false;
  private formError = '';
  /** Message affiché au-dessus du compte (retour du lien de validation, lien renvoyé…). */
  private flash: { ok: boolean; text: string } | null = takeValidationFlash();

  private open = false;
  private wasPaused = false;
  private simPaused = false;

  /** Dernier état affiché (pour ne réécrire le DOM que s'il change). */
  private lastBannerKey = '';
  private lastActions = '';
  private lastPhase: RegattaState['phase'] | null = null;
  private submit: SubmitStatus = { kind: 'idle' };

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    const host = hudRoot.parentElement ?? document.body;

    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'regatta-button';
    b.innerHTML = '<span aria-hidden="true">⚑</span> Régate';
    b.title = 'Régate du lac : inscription, parcours et tableau des scores';
    noFocus(b);
    b.addEventListener('click', () => this.show());
    host.appendChild(b);
    this.button = b;

    // ---------------------------------------------------------------- fenêtre
    const bd = document.createElement('div');
    bd.className = 'regatta-backdrop';
    bd.setAttribute('role', 'dialog');
    bd.setAttribute('aria-modal', 'true');
    bd.setAttribute('aria-labelledby', 'regatta-title');
    bd.innerHTML = `
      <div class="regatta-dialog">
        <header>
          <div class="cup-brand">
            <img class="cup-logo" src="${CUP_LOGO}" alt="The Frenchy Sailor" width="64" height="64">
            <div>
              <h1 id="regatta-title">${CUP_NAME}</h1>
              <p class="cup-week">Régate du lac de la Forêt d’Orient</p>
            </div>
          </div>
          <button type="button" class="regatta-close" aria-label="Fermer">×</button>
        </header>
        <div class="regatta-intro">${introHtml(this.course)}</div>
        <div class="regatta-cols">
          <section class="regatta-left">
            <div class="regatta-account"></div>
            <h2>Le parcours</h2>
            <ol class="regatta-rules">
              ${rulesHtml(this.course)}
            </ol>
            <p class="regatta-note"></p>
            <h2>Le challenge</h2>
            <p class="cup-rules"><b>${CUP_RACES} courses, une par semaine.</b> Chaque <b>lundi à 4 h</b>, la course de la semaine se ferme et une nouvelle commence avec un <b>nouveau vent</b> (direction changée d’au moins 30°, jamais d’Est ni d’Ouest, force de 15, 30, 55 ou 70 km/h). Votre meilleur temps de la semaine compte ; vous pouvez recourir autant que vous voulez.<br>
            Points : <b>50, 40, 30, 20, 10</b> pour les 5 premiers, <b>5</b> pour les autres participants, <b>−5</b> par course ratée (jamais en dessous de 0).</p>
          </section>
          <section class="regatta-right">
            <fieldset class="regatta-speed">
              <legend>Vitesse de la régate</legend>
              <label><input type="radio" name="regatta-speed" value="2" checked> <span><b>×2</b> vitesse normale</span></label>
              <label><input type="radio" name="regatta-speed" value="1"> <span><b>×1</b> pour les puristes</span></label>
              <p>La régate se court normalement en ×2. En ×1, elle dure environ deux fois plus longtemps. Pendant la course, vous voyez <b>les deux temps</b> : le vôtre en ×1 et, à côté, son équivalent en ×2, celui des tableaux (moitié du temps, plus ${HANDICAP_TEXT} de handicap).</p>
              <p><b>Pourquoi ${HANDICAP_TEXT} ?</b> Le ×2 double le chemin parcouru, pas le reste : l’inertie du bateau, un virement ou votre temps de réaction durent autant dans les deux cas. En ×1, ils coûtent donc deux fois moins de chemin. Le handicap compense cet avantage.</p>
              <p>Le choix est bloqué une fois la régate lancée.</p>
            </fieldset>
            <figure class="regatta-plan">
              <div class="regatta-plan-svg">${coursePlanSvg(undefined, this.course)}</div>
              <div class="regatta-launch-box">
                <button type="button" class="regatta-launch">⚑ Lancer la régate</button>
                <span class="regatta-launch-hint"></span>
              </div>
            </figure>
            <div class="cup-map">
              <button type="button" class="cup-map-dl">⬇ Télécharger la carte de la course (JPG)</button>
              <p class="cup-map-text">${mapText(this.course)}</p>
            </div>
            <div class="cup-scores-head">
              <div class="regatta-tabs cup-view" role="tablist">
                <button type="button" role="tab" data-view="semaine">Course de la semaine</button>
                <button type="button" role="tab" data-view="challenge">Classement du challenge</button>
              </div>
              <button type="button" class="cup-expand" title="Voir les tableaux en grand">⤢ Agrandir</button>
            </div>
            <div class="regatta-scores"><p class="muted">Chargement…</p></div>
          </section>
        </div>
      </div>
      <div class="cup-big" role="dialog" aria-label="Tableaux des scores en grand">
        <header>
          <div class="cup-brand">
            <img class="cup-logo" src="${CUP_LOGO}" alt="" width="84" height="84">
            <div><h1>${CUP_NAME}</h1><p class="cup-week"></p></div>
          </div>
          <div class="cup-big-tools">
            <div class="regatta-tabs cup-view" role="tablist">
              <button type="button" role="tab" data-view="semaine">Course de la semaine</button>
              <button type="button" role="tab" data-view="challenge">Classement du challenge</button>
            </div>
            <div class="cup-nav"></div>
          </div>
          <button type="button" class="regatta-close cup-big-close" aria-label="Fermer la vue agrandie">×</button>
        </header>
        <div class="cup-big-body regatta-scores"></div>
      </div>`;
    host.appendChild(bd);
    this.backdrop = bd;
    this.accountEl = bd.querySelector('.regatta-account')!;
    this.scoresEl = bd.querySelector('.regatta-scores')!;
    this.launchButton = bd.querySelector('.regatta-launch')!;
    this.launchHint = bd.querySelector('.regatta-launch-hint')!;
    this.planEl = bd.querySelector('.regatta-plan-svg')!;
    this.weekEl = bd.querySelector('.regatta-dialog .cup-week')!;
    this.noteEl = bd.querySelector('.regatta-note')!;
    this.bigEl = bd.querySelector('.cup-big')!;
    this.bigBody = bd.querySelector('.cup-big-body')!;
    this.bigNav = bd.querySelector('.cup-nav')!;
    bd.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((t) =>
      t.addEventListener('click', () => {
        this.view = t.dataset.view as ScoreView;
        this.renderScores();
      }),
    );
    bd.querySelector('.cup-expand')!.addEventListener('click', () => this.setBig(true));
    const dl = bd.querySelector<HTMLButtonElement>('.cup-map-dl')!;
    dl.hidden = !this.lake;
    dl.addEventListener('click', () => void this.downloadMap(dl));
    bd.querySelector('.cup-big-close')!.addEventListener('click', () => this.setBig(false));
    this.bigNav.addEventListener('click', (e) => {
      const w = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-week]')?.dataset.week;
      if (w !== undefined) void this.refreshScores(Number(w));
    });
    noFocus(this.launchButton);
    bd.querySelectorAll<HTMLInputElement>('[name="regatta-speed"]').forEach((i) =>
      i.addEventListener('change', () => {
        this.speed = i.value === '1' ? 1 : 2;
        this.renderLaunch();
      }),
    );
    this.launchButton.addEventListener('click', () => this.launch());
    bd.querySelector('.regatta-close')!.addEventListener('click', () => this.hide());
    bd.addEventListener('pointerdown', (e) => {
      if (e.target === bd) this.hide();
    });
    // Fenêtre ouverte : les touches restent dans la fenêtre, rien ne part vers le
    // bateau ni vers l'aide (écouteur en capture, posé avant celui du tutoriel).
    bd.addEventListener('keydown', (e) => e.stopPropagation());
    window.addEventListener('keydown', this.onKeyDown, true);

    // ---------------------------------------------------------------- bandeau de course
    const bn = document.createElement('div');
    bn.className = 'regatta-banner';
    bn.setAttribute('aria-live', 'polite');
    bn.innerHTML = '<div class="rb-main"></div><div class="rb-sub"></div><div class="rb-actions"></div><div class="start-bubble" hidden></div>';
    host.appendChild(bn);
    this.banner = bn;
    this.bannerMain = bn.querySelector('.rb-main')!;
    this.bannerSub = bn.querySelector('.rb-sub')!;
    this.bannerActions = bn.querySelector('.rb-actions')!;
    this.bubble = bn.querySelector('.start-bubble')!;
    this.bannerActions.addEventListener('click', (e) => {
      const act = (e.target as HTMLElement).closest('button')?.dataset.act;
      if (act === 'abandon' || act === 'close') this.commands?.dispatch({ type: 'regatta', action: 'stop' });
      else if (act === 'again') this.startRace();
      else if (act === 'scores') this.show();
    });

    this.renderAccount();
    if (this.account) {
      void checkAccount(this.account).then((a) => {
        this.account = a;
        this.renderAccount();
      });
    }
    // Arrivée par le lien de validation : on ouvre la fenêtre Régate avec le message.
    if (this.flash) this.show();
  }

  update(s: Readonly<SimState>): void {
    this.simPaused = s.paused;
    const r = s.regatta;
    this.button.classList.toggle('hidden', r !== null);
    this.banner.classList.toggle('open', r !== null);
    if (!r) {
      this.lastPhase = null;
      this.lastBannerKey = '';
      this.lastActions = '';
      return;
    }
    if (r.phase !== this.lastPhase) {
      if (r.phase === 'approche') this.submit = { kind: 'idle' };
      if (r.phase === 'arrivee' && r.result?.valid) this.sendResult(r.result.timeS, r.speed);
      this.lastPhase = r.phase;
    }
    this.renderBanner(r, s);
    const torn = r.phase === 'course' || r.phase === 'depart' ? tornBubbleHtml(s.sailTorn, s.simTime) : '';
    const bubble = torn || bubbleHtml(r, s.simTime);
    if (bubble !== this.lastBubble) {
      this.lastBubble = bubble;
      this.bubble.hidden = bubble === '';
      if (bubble) this.bubble.innerHTML = bubble;
      this.bubble.dataset.tone = torn || bubble.includes('Départ anticipé') ? 'warn' : '';
      this.banner.classList.toggle('with-bubble', bubble !== '');
    }
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.open) return;
    if (e.key === 'Escape') {
      if (this.big) this.setBig(false);
      else this.hide();
      e.preventDefault();
    }
    // Saisie dans la fenêtre : on laisse arriver la touche au champ (arrêtée ensuite par la fenêtre).
    if (e.target instanceof Node && this.backdrop.contains(e.target)) return;
    e.stopImmediatePropagation();
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    this.button?.remove();
    this.backdrop?.remove();
    this.banner?.remove();
  }

  // ------------------------------------------------------------------ fenêtre

  show(): void {
    if (this.open) return;
    this.open = true;
    this.viewWeek = undefined;
    this.wasPaused = this.simPaused;
    this.commands?.dispatch({ type: 'pause', paused: true });
    this.backdrop.classList.add('open');
    this.renderAccount();
    void this.refreshScores();
    const first = this.accountEl.querySelector<HTMLInputElement>('input');
    first?.focus();
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.setBig(false);
    this.backdrop.classList.remove('open');
    const a = document.activeElement;
    if (a instanceof HTMLElement) a.blur();
    if (!this.wasPaused) this.commands?.dispatch({ type: 'pause', paused: false });
  }

  private launch(): void {
    if (!this.canRace()) return;
    this.startRace();
    this.hide();
  }

  /** Départ (ou « Recommencer ») avec le vent de la semaine en cours. */
  private startRace(): void {
    const w = this.weekWind;
    this.raceWeek = this.currentWeek;
    this.raceCourse = this.course;
    this.commands?.dispatch({ type: 'regatta', action: 'start', wind: w ? { fromDeg: w.dirDeg, speedKmh: w.forceKmh } : undefined, course: this.raceCourse, speed: this.speed });
  }

  /** Carte JPG du parcours avec le vent de la semaine en cours. */
  private async downloadMap(btn: HTMLButtonElement): Promise<void> {
    if (!this.lake || btn.disabled) return;
    const sc = this.scores;
    const n = this.currentWeek ?? 0;
    const wind = this.weekWind ?? { dirDeg: 0, forceKmh: 30 };
    const until = sc?.semaine.enCours ? ` · jusqu’au ${resetText(sc.semaine.fin)}` : '';
    btn.disabled = true;
    const text = btn.textContent;
    btn.textContent = 'Préparation de la carte…';
    try {
      await downloadCourseMap(this.lake, {
        wind,
        subtitle: `${raceLabel(n)}${until}`,
        fishing: this.fishing,
        course: this.course,
        logoUrl: CUP_LOGO,
        fileName: `frenchy-sailor-cup-${n === 0 ? 'semaine-essai' : `course-${n}`}-carte.jpg`,
      });
    } catch (e) {
      console.error('Carte de course :', e);
    } finally {
      btn.disabled = false;
      btn.textContent = text;
    }
  }

  private setBig(on: boolean): void {
    this.big = on;
    this.bigEl.classList.toggle('open', on);
    this.renderScores();
  }

  private renderAccount(): void {
    const el = this.accountEl;
    const flash = this.flash ? `<p class="${this.flash.ok ? 'regatta-ok' : 'regatta-error'}" role="status">${esc(this.flash.text)}</p>` : '';
    if (this.account) {
      const etat = this.account.etat;
      let todo = '';
      if (etat?.emailManquant) {
        todo = `
        <form class="regatta-form regatta-form-email" autocomplete="on" novalidate>
          <p class="regatta-todo"><b>Nouveau :</b> les comptes de régate ont maintenant une adresse e-mail. Ajoutez la vôtre pour lancer la régate (elle n’est jamais affichée dans les tableaux).</p>
          <label>E-mail <input name="email" type="email" autocomplete="email" maxlength="254" required></label>
          <label class="wide">Info personnelle <span class="muted">(facultatif)</span> <textarea name="info" rows="2" maxlength="${INFO_MAX}" placeholder="Club, bateau, niveau… ce que vous voulez"></textarea></label>
          <button type="submit" ${this.busy ? 'disabled' : ''}>Enregistrer</button>
          <p class="regatta-error" role="alert">${esc(this.formError)}</p>
        </form>`;
      } else if (etat?.aValider) {
        todo = `<p class="regatta-todo">Validez votre compte : cliquez sur le lien reçu par e-mail, puis revenez ici. <button type="button" class="link" data-act="resend" ${this.busy ? 'disabled' : ''}>Renvoyer le lien</button></p>
          <p class="regatta-error" role="alert">${esc(this.formError)}</p>`;
      }
      el.innerHTML = `${flash}<p class="regatta-who">Connecté : <b>${esc(this.account.pseudo)}</b> <button type="button" class="link" data-act="logout">Se déconnecter</button></p>${todo}`;
      el.querySelector('[data-act="logout"]')!.addEventListener('click', () => {
        const a = this.account;
        this.account = null;
        this.flash = null;
        this.formError = '';
        if (a) void logout(a);
        this.renderAccount();
        void this.refreshScores();
      });
      el.querySelector('[data-act="resend"]')?.addEventListener('click', () => void this.resend());
      const form = el.querySelector<HTMLFormElement>('form.regatta-form-email');
      form?.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = new FormData(form);
        void this.saveEmail(String(data.get('email') ?? ''), String(data.get('info') ?? ''));
      });
    } else {
      const ins = this.mode === 'inscription';
      el.innerHTML = `${flash}
        <div class="regatta-tabs" role="tablist">
          <button type="button" role="tab" data-mode="inscription" aria-selected="${ins}">Créer un compte</button>
          <button type="button" role="tab" data-mode="connexion" aria-selected="${!ins}">J’ai déjà un compte</button>
        </div>
        <form class="regatta-form${ins ? ' regatta-form-signup' : ''}" autocomplete="on" novalidate>
          ${ins ? '<label>E-mail <input name="email" type="email" autocomplete="email" maxlength="254" required></label>' : ''}
          <label>${ins ? 'Pseudo de joueur' : 'Pseudo ou e-mail'} <input name="pseudo" autocomplete="username" maxlength="${ins ? 20 : 254}" required></label>
          <label>Mot de passe <input name="mdp" type="password" autocomplete="${ins ? 'new-password' : 'current-password'}" maxlength="100" required></label>
          ${ins ? `<label class="wide">Info personnelle <span class="muted">(facultatif)</span> <textarea name="info" rows="2" maxlength="${INFO_MAX}" placeholder="Club, bateau, niveau… ce que vous voulez"></textarea></label>` : ''}
          <button type="submit" ${this.busy ? 'disabled' : ''}>${ins ? 'S’inscrire' : 'Se connecter'}</button>
          <p class="regatta-error" role="alert">${esc(this.formError)}</p>
          <p class="muted">${ins ? 'E-mail valide obligatoire (jamais affiché dans les tableaux). Pseudo de 2 à 20 caractères, mot de passe d’au moins 4. Votre mot de passe est chiffré : personne ne peut le lire.' : 'Entrez votre pseudo (ou votre e-mail) et le mot de passe choisi à l’inscription.'}</p>
        </form>`;
      el.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((t) =>
        t.addEventListener('click', () => {
          this.mode = t.dataset.mode as typeof this.mode;
          this.formError = '';
          this.renderAccount();
          el.querySelector<HTMLInputElement>('input')?.focus();
        }),
      );
      const form = el.querySelector('form')!;
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const data = new FormData(form);
        void this.authenticate({
          email: String(data.get('email') ?? ''),
          pseudo: String(data.get('pseudo') ?? ''),
          mdp: String(data.get('mdp') ?? ''),
          info: String(data.get('info') ?? ''),
        });
      });
    }
    this.renderLaunch();
  }

  /** Parcours affiché et lancé. */
  private get course(): CourseId {
    return this.trial ?? this.weekCourse;
  }

  private canRace(): boolean {
    return !!this.account && this.account.etat?.peutCourir !== false;
  }

  private renderLaunch(): void {
    this.launchButton.textContent = `⚑ Lancer la régate${this.speed === 1 ? ' en ×1' : ''}`;
    this.launchButton.disabled = !this.canRace();
    this.launchHint.textContent = !this.account
      ? 'Inscrivez-vous ou connectez-vous pour lancer la régate.'
      : this.account.etat?.emailManquant
        ? 'Ajoutez votre e-mail (ci-dessus) pour lancer la régate.'
        : this.account.etat?.aValider
          ? 'Validez votre e-mail (lien reçu par e-mail) pour lancer la régate.'
          : this.weekWind
        ? '' // le vent de la semaine est déjà affiché sous le titre
        : 'Vent de la semaine inconnu (serveur injoignable) : 30 km/h du Nord.';
    this.launchButton.title = this.weekWind ? `Le vent passe à ${weekWindText(this.weekWind)} dès le lancement.` : '';
  }

  /** Semaine en cours : vent sur le plan, dans la note et le bandeau du titre. */
  private renderWeek(): void {
    const sc = this.scores;
    if (!sc) return;
    const cur = sc.challenge.semaine;
    const label = raceLabel(cur);
    const until = sc.semaine.enCours ? `jusqu’au ${resetText(sc.semaine.fin)}` : '';
    const head = `${label} · vent de la semaine : <b>${weekWindText(this.weekWind ?? sc.semaine.vent)}</b>`;
    this.weekEl.innerHTML = head;
    this.bigEl.querySelector('.cup-week')!.innerHTML = head;
    this.noteEl.innerHTML = `${label}${until ? ` (${until})` : ''} : vent de <b>${weekWindText(this.weekWind ?? sc.semaine.vent)}</b>, verrouillé pendant la régate (avec rafales et petites bascules). La vitesse choisie (×2 ou ×1) reste bloquée et la touche R fait perdre la course. La pause arrête le chrono.`;
    if (this.trial && this.trial !== this.weekCourse) this.noteEl.innerHTML += ' <b>Parcours d’essai</b> : ce n’est pas celui de la semaine, vos temps ne sont pas enregistrés.';
    if (cur === 0) this.noteEl.innerHTML += ` Le challenge commence le ${resetText(sc.challenge.debut)} : les temps de la semaine d’essai ne rapportent pas de points.`;
  }

  private async authenticate(f: { email: string; pseudo: string; mdp: string; info: string }): Promise<void> {
    if (this.busy) return;
    const ins = this.mode === 'inscription';
    // Vérifications immédiates (le serveur refait les mêmes).
    if (ins && !emailLooksValid(f.email)) this.formError = 'Adresse e-mail mal formée (exemple : prenom.nom@exemple.fr).';
    else if (!f.pseudo.trim() || !f.mdp) this.formError = ins ? 'Pseudo et mot de passe obligatoires.' : 'Entrez votre pseudo (ou e-mail) et votre mot de passe.';
    else this.formError = '';
    if (this.formError) {
      this.renderAccount();
      this.refill(f);
      return;
    }
    this.busy = true;
    this.flash = null;
    try {
      this.account = ins
        ? await register({ email: f.email.trim(), pseudo: f.pseudo, motDePasse: f.mdp, info: f.info.trim() || undefined })
        : await login(f.pseudo, f.mdp);
      void this.refreshScores();
    } catch (e) {
      this.formError = e instanceof Error ? e.message : String(e);
    } finally {
      this.busy = false;
      this.renderAccount();
      if (!this.account) this.refill(f);
    }
  }

  /** Remet ce qui a été tapé après un refus (sauf le mot de passe) et place le curseur. */
  private refill(f: { email: string; pseudo: string; info: string }): void {
    const form = this.accountEl.querySelector('form');
    if (!form) return;
    const set = (name: string, v: string): void => {
      const i = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
      if (i) i.value = v;
    };
    set('email', f.email);
    set('pseudo', f.pseudo);
    set('info', f.info);
    const empty = [...form.querySelectorAll<HTMLInputElement>('input')].find((i) => !i.value || /e-mail/.test(this.formError) && i.name === 'email');
    (empty ?? form.querySelector<HTMLInputElement>('input'))?.focus();
  }

  private async saveEmail(email: string, info: string): Promise<void> {
    const a = this.account;
    if (!a || this.busy) return;
    if (!emailLooksValid(email)) {
      this.formError = 'Adresse e-mail mal formée (exemple : prenom.nom@exemple.fr).';
      this.renderAccount();
      this.refill({ email, pseudo: '', info });
      return;
    }
    this.busy = true;
    this.formError = '';
    try {
      this.account = await addEmail(a, email.trim(), info.trim());
      this.flash = { ok: true, text: 'E-mail enregistré. Merci !' };
    } catch (e) {
      this.formError = e instanceof Error ? e.message : String(e);
    } finally {
      this.busy = false;
      this.renderAccount();
      if (this.formError) this.refill({ email, pseudo: '', info });
    }
  }

  private async resend(): Promise<void> {
    const a = this.account;
    if (!a || this.busy) return;
    this.busy = true;
    this.formError = '';
    try {
      await resendLink(a);
      this.flash = { ok: true, text: 'Lien renvoyé : regardez votre boîte e-mail (et les indésirables).' };
    } catch (e) {
      this.formError = e instanceof Error ? e.message : String(e);
    } finally {
      this.busy = false;
      this.renderAccount();
    }
  }

  /** Charge les tableaux (semaine en cours, ou une semaine passée). */
  private async refreshScores(week?: number): Promise<void> {
    try {
      const sc = await fetchScores(this.account, week);
      this.scores = sc;
      this.scoresError = '';
      this.viewWeek = sc.semaine.enCours ? undefined : sc.semaine.n;
      if (sc.semaine.enCours) {
        const parcours = isCourseId(sc.semaine.parcours) ? sc.semaine.parcours : 'classique';
        const newCourse = parcours !== this.weekCourse;
        this.weekCourse = parcours;
        if (newCourse) {
          this.backdrop.querySelector('.regatta-rules')!.innerHTML = rulesHtml(this.course);
          this.backdrop.querySelector('.regatta-intro')!.innerHTML = introHtml(this.course);
          this.backdrop.querySelector('.cup-map-text')!.innerHTML = mapText(this.course);
        }
        // Essai de la tempête une autre semaine : son vent de départ, pas celui de la semaine.
        const vent = this.trial === 'tempete' && parcours !== 'tempete' ? { dirDeg: STORM_START_WIND.fromDeg, forceKmh: STORM_START_WIND.speedKmh } : sc.semaine.vent;
        const changed = newCourse || this.weekWind?.dirDeg !== vent.dirDeg || this.weekWind?.forceKmh !== vent.forceKmh;
        this.weekWind = vent;
        this.currentWeek = sc.semaine.n;
        if (changed) this.planEl.innerHTML = coursePlanSvg(vent, this.course);
      }
      this.renderWeek();
      this.renderLaunch();
    } catch (e) {
      this.scoresError = e instanceof Error ? e.message : String(e);
    }
    this.renderScores();
  }

  private renderScores(): void {
    this.backdrop.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.view === this.view)));
    const sc = this.scores;
    const html = this.scoresError && !sc ? `<p class="muted">${esc(this.scoresError)}</p>` : !sc ? '<p class="muted">Chargement…</p>' : this.view === 'semaine' ? this.weekTable(sc) : this.cupTable(sc);
    this.scoresEl.innerHTML = html;
    if (this.big) {
      this.bigBody.innerHTML = html;
      this.renderNav();
    }
  }

  /** Flèches pour revoir les courses passées (vue agrandie, onglet semaine). */
  private renderNav(): void {
    const sc = this.scores;
    if (!sc || this.view !== 'semaine') {
      this.bigNav.innerHTML = '';
      return;
    }
    const n = sc.semaine.n;
    const cur = sc.challenge.semaine;
    const btn = (w: number, txt: string, ok: boolean): string => `<button type="button" data-week="${w}" ${ok ? '' : 'disabled'}>${txt}</button>`;
    this.bigNav.innerHTML = `${btn(n - 1, '◀', n > 0)}<span>${raceLabel(n)}${n === cur ? ' · en cours' : ''}</span>${btn(n + 1, '▶', n < cur)}`;
  }

  private isMe(pseudo: string): boolean {
    return pseudo.toLocaleLowerCase('fr') === this.account?.pseudo.toLocaleLowerCase('fr');
  }

  private weekTable(sc: Scores): string {
    const n = sc.semaine.n;
    const inCup = n >= 1 && n <= CUP_RACES;
    const title = `<p class="cup-caption">${raceLabel(n)} · vent ${weekWindText(sc.semaine.vent)}${sc.semaine.enCours ? ` · fin ${resetText(sc.semaine.fin)}` : ' · terminée'}</p>`;
    if (!sc.top.length) return `${title}<p class="muted">Aucun temps ${sc.semaine.enCours ? 'cette semaine pour l’instant : soyez le premier !' : 'pour cette course.'}</p>`;
    const ptsHead = inCup ? `<th class="num">${sc.semaine.enCours ? 'Points*' : 'Points'}</th>` : '';
    const row = (l: Scores['top'][number]): string =>
      `<tr class="${this.isMe(l.pseudo) ? 'me' : ''}${l.rang <= 3 ? ` podium p${l.rang}` : ''}"><td class="rk">${l.rang}</td><td class="name">${esc(l.pseudo)}</td><td class="num">${formatRaceTime(l.tempsS)}</td>${inCup ? `<td class="num">${l.points ?? ''}</td>` : ''}<td class="num">${l.courses}</td></tr>`;
    let rows = sc.top.map(row).join('');
    if (sc.moi && sc.moi.rang > sc.top.length) rows += `<tr class="gap"><td colspan="5">…</td></tr>${row(sc.moi)}`;
    return `${title}<div class="cup-table"><table><thead><tr><th>#</th><th>Pseudo</th><th class="num">Meilleur temps</th>${ptsHead}<th class="num">Essais</th></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted">${sc.participants} participant${sc.participants > 1 ? 's' : ''}${inCup && sc.semaine.enCours ? ' · * points provisoires, comptés lundi à 4 h' : ''}.</p>`;
  }

  private cupTable(sc: Scores): string {
    const c = sc.classement;
    const cur = sc.challenge.semaine;
    const intro = cur === 0
      ? `<p class="cup-caption">Le challenge commence le ${resetText(sc.challenge.debut)}.</p>`
      : `<p class="cup-caption">${sc.challenge.termine ? 'Challenge terminé : classement final' : `Après ${Math.min(cur - 1, CUP_RACES)} course${cur - 1 > 1 ? 's' : ''} comptée${cur - 1 > 1 ? 's' : ''} sur ${CUP_RACES} · course ${cur} en cours`}</p>`;
    if (!c.lignes.length) return `${intro}<p class="muted">Aucun concurrent pour l’instant.</p>`;
    const races = Array.from({ length: CUP_RACES }, (_, i) => `<th class="num c-race${i + 1 === cur ? ' now' : ''}" title="Course ${i + 1}">C${i + 1}</th>`).join('');
    const row = (l: CupLine): string =>
      `<tr class="${this.isMe(l.pseudo) ? 'me' : ''}${l.rang <= 3 ? ` podium p${l.rang}` : ''}"><td class="rk">${l.rang}</td><td class="name">${esc(l.pseudo)}</td><td class="num pts">${tieTime(l)}${l.points}</td><td class="num">${l.courues}/${CUP_RACES}</td>${l.parCourse.map(cupCell).join('')}</tr>`;
    let rows = c.lignes.map(row).join('');
    if (c.moi && c.moi.rang > c.lignes.length) rows += `<tr class="gap"><td colspan="${4 + CUP_RACES}">…</td></tr>${row(c.moi)}`;
    return `${intro}<div class="cup-table cup-ranking"><table><thead><tr><th>#</th><th>Pseudo</th><th class="num">Points</th><th class="num">Régates</th>${races}</tr></thead><tbody>${rows}</tbody></table></div>
      <p class="muted">${c.participants} concurrent${c.participants > 1 ? 's' : ''} · en italique : points provisoires de la course en cours · −5 : course ratée · à égalité de points, le plus petit temps cumulé passe devant.</p>`;
  }

  // ------------------------------------------------------------------ course

  private sendResult(timeS: number, speed: RaceSpeed): void {
    const a = this.account;
    if (!a) {
      this.submit = { kind: 'error', text: 'Non connecté : temps non enregistré.' };
      return;
    }
    if (this.raceCourse !== this.weekCourse || trialStarted()) {
      this.submit = { kind: 'ok', text: 'Parcours d’essai : temps non enregistré.' };
      return;
    }
    this.submit = { kind: 'sending' };
    submitResult(a, timeS, this.raceWeek, this.raceCourse, speed).then(
      (r) => {
        const inCup = r.semaine >= 1 && r.semaine <= CUP_RACES;
        this.submit = {
          kind: 'ok',
          text: `Temps enregistré : ${rankText(r.rang)} sur ${r.participants} cette semaine${inCup ? ` (${placePoints(r.rang)} pts si ça tient jusqu’à lundi 4 h)` : ''}${r.record ? ' · nouveau record personnel !' : ''}`,
        };
      },
      (e: unknown) => {
        this.submit = { kind: 'error', text: `Temps non enregistré : ${e instanceof Error ? e.message : String(e)}` };
        if (e && typeof e === 'object' && 'status' in e && e.status === 401) {
          this.account = null;
          this.renderAccount();
        }
      },
    );
  }

  private renderBanner(r: Readonly<RegattaState>, s: Readonly<SimState>): void {
    const marks = courseFor(r.course).marks;
    const w = courseWords(r.course);
    const piersLeft = RACE_PIERS.filter((p) => !r.piersDone.includes(p.berth.id)).map((p) => `<b>${p.berth.id}</b> ${p.name}`).join(' · ');
    const wrongBerth = r.wrongBerth === null ? '' : `La place <b>${r.wrongBerth}</b> ne compte pas. Places à prendre : ${piersLeft}`;
    const recall = `<b>Départ anticipé !</b> Revenez derrière la ligne (côté ${departureSide(r.course)}), puis refranchissez-la ${w.line} après le départ.`;
    let main = '';
    let sub = '';
    let actions = '<button type="button" data-act="abandon">Abandonner</button>';
    let tone = '';
    switch (r.phase) {
      case 'approche':
        if (r.course === 'ponts') {
          main = 'Rejoignez votre premier ponton';
          sub = wrongBerth || `Au choix : ${piersLeft}. Le chrono partira dès que vous serez amarré.`;
          if (wrongBerth) tone = 'warn';
          break;
        }
        if (hasStartProcedure(r.course)) {
          main = `Premier signal dans <span class="rb-big">${Math.max(0, Math.ceil(r.countdownLeft - PROCEDURE_COUNTDOWN - 1e-6))}</span> s`;
          sub = 'Surveillez le commissaire, debout sur le bateau comité au bout de la ligne.';
          break;
        }
        main = 'Approchez-vous de la ligne de départ';
        sub = Number.isFinite(r.lineDistance) ? `Ligne à ${Math.round(r.lineDistance)} m · pointillés rouges entre la bouée Sud et le comité` : 'Pointillés rouges entre la bouée Sud et le comité';
        break;
      case 'compte':
        main = `Départ dans <span class="rb-big rb-chrono">${formatCountdown(r.countdownLeft)}</span>`;
        sub = 'Le chrono partira à zéro : soyez sur la ligne au top, sans la franchir avant !';
        tone = r.countdownLeft <= 10 ? 'warn' : '';
        if (r.recalled) {
          sub = recall;
          tone = 'warn';
        }
        break;
      case 'depart':
        main = `<span class="rb-big">Partez !</span> ${chronoHtml(r.elapsed, r.speed)}`;
        sub = `Top départ donné, le chrono tourne : franchissez vite la ligne ${w.line} !`;
        tone = 'go';
        if (r.recalled) {
          main = chronoHtml(r.elapsed, r.speed);
          sub = recall;
          tone = 'warn';
        }
        break;
      case 'course': {
        main = chronoHtml(r.elapsed, r.speed);
        if (r.course === 'ponts') {
          const last = r.piersDone.at(-1);
          const here = s.mooring?.berth.id === last ? `Place <b>${last}</b> validée ! ` : '';
          const n = PIERS_TO_MOOR - r.piersDone.length;
          sub = wrongBerth || `${here}${n > 1 ? `Encore ${n} pontons, dans l’ordre voulu` : 'Dernier ponton'} : ${piersLeft}`;
          tone = wrongBerth ? 'warn' : here ? 'go' : '';
          break;
        }
        if (r.course === 'portes') {
          const left = GATES.filter((_, i) => !r.gatesDone[i]);
          const wrong = r.wrongGate === null ? undefined : GATES[r.wrongGate];
          if (wrong) {
            sub = `Porte <b>${wrong.name}</b> prise à l’envers, elle ne compte pas : repassez-la ${towards(wrong.headingDeg)}.`;
            tone = 'warn';
          } else {
            sub = left.length
              ? `${left.length > 1 ? 'Portes à passer, dans l’ordre voulu' : 'Dernière porte'} : ${left.map((g) => `<b>${g.name}</b> ${towards(g.headingDeg)}`).join(', ')}`
              : 'Toutes les portes sont passées : franchissez la ligne d’arrivée d’est en ouest, entre la bouée Sud et le comité !';
          }
          break;
        }
        const m = marks[r.nextMark];
        sub = m
          ? `Prochaine bouée : <b>${m.name}</b> (${r.nextMark + 1}/${marks.length}), à laisser sur ${w.side}, à l’extérieur du parcours`
          : `Les 3 bouées sont passées : franchissez la ligne d’arrivée ${w.line}, entre la bouée Sud et le comité !`;
        break;
      }
      case 'arrivee': {
        const res = r.result!;
        actions = '<button type="button" data-act="again">Recommencer</button><button type="button" data-act="scores">Tableau des scores</button><button type="button" data-act="close">Fermer</button>';
        if (res.valid) {
          main = `Arrivée ! ${chronoHtml(res.timeS, r.speed, true)}`;
          sub = this.submit.kind === 'sending' || this.submit.kind === 'idle' ? 'Envoi du temps au tableau des scores…' : esc(this.submit.text);
          tone = this.submit.kind === 'error' ? 'warn' : 'go';
        } else {
          main = `Arrivée en ${longTime(res.timeS)}, <b>temps non enregistré</b>`;
          sub = `La bouée ${res.missedMark} n’a pas été contournée par l’extérieur du parcours (${w.turn}).`;
          tone = 'warn';
        }
        break;
      }
      case 'perdue':
        main = '<b>Régate perdue</b>';
        sub = esc(r.lostReason ?? '');
        tone = 'warn';
        actions = '<button type="button" data-act="again">Recommencer</button><button type="button" data-act="close">Fermer</button>';
        break;
    }
    if (s.spinnakerTorn !== null && s.simTime - s.spinnakerTorn < TORN_NOTICE_S && (r.phase === 'course' || r.phase === 'depart')) {
      sub = '<b>Le spi s’est déchiré !</b> Affalez-le pour retrouver le génois.';
      tone = 'warn';
    }
    // Une voile déchirée par le faseyement a sa bulle ; ici, le génois trop grand pour ce vent.
    if (s.sailTorn?.cause === 'toile' && s.simTime - s.sailTorn.at < TORN_NOTICE_S && (r.phase === 'course' || r.phase === 'depart')) {
      sub = '<b>Le génois s’est déchiré !</b> Trop de toile pour ce vent.';
      tone = 'warn';
    }
    if (s.paused && (r.phase === 'course' || r.phase === 'compte' || r.phase === 'depart')) sub += ' · <i>en pause</i>';
    const key = `${tone}|${main}|${sub}|${actions}`;
    if (key === this.lastBannerKey) return;
    this.lastBannerKey = key;
    this.banner.dataset.tone = tone;
    // Téléphone : avant le départ, bandeau réduit pour laisser voir le commissaire et la ligne.
    this.banner.classList.toggle('compact', hasStartProcedure(r.course) && (r.phase === 'approche' || r.phase === 'compte') && !r.recalled);
    this.bannerMain.innerHTML = main;
    this.bannerSub.innerHTML = sub;
    // Boutons recréés seulement quand ils changent (sinon le clic se perd : bouton refait à chaque image).
    if (this.lastActions !== actions) {
      this.lastActions = actions;
      this.bannerActions.innerHTML = actions;
      this.bannerActions.querySelectorAll('button').forEach(noFocus);
    }
  }
}

/** « 1:45 » au-delà d'une minute, « 45 s » ensuite. */
function formatCountdown(left: number): string {
  const s = Math.ceil(left - 1e-6);
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}\u00a0s`;
}

/** Les boutons ne gardent pas le focus (sinon Espace les « cliquerait » au lieu de mettre en pause). */
function noFocus(b: HTMLButtonElement): void {
  b.tabIndex = -1;
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  b.addEventListener('click', () => b.blur());
}
