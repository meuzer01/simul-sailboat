/**
 * État global de la simulation : UNE seule source de vérité, lue par tous.
 * Qui écrit quoi :
 *   controls          ← entrées (ControlInput), une fois par image
 *   wind, windSettings← modèle de vent, à chaque pas fixe
 *   boat, telemetry   ← physique, à chaque pas fixe
 *   prevBoat          ← simulation (copie de `boat` avant chaque pas, pour interpoler)
 *   advice            ← pédagogie, à PEDAGOGY_RATE_HZ
 *   options           ← commandes SimCommand
 *   traffic           ← modèle de trafic (autres voiliers), à chaque pas fixe
 *   regatta, windLocked ← simulation (commande 'regatta' puis suivi au pas fixe)
 *   storm, spinnakerTorn, sailTorn ← simulation (course « tempête », voir regatta/storm.ts)
 *   wreck, lastCollision ← simulation (collisions entre bateaux, au pas fixe)
 *   mooring           ← simulation (amarrage à un ponton, voir mooring.ts)
 *   stranded          ← simulation (échouage sur un haut-fond, au pas fixe)
 *   engineNotice      ← simulation (moteur refusé ou coupé : une voile est sortie)
 *   inIrons, rescue   ← simulation (face au vent sans vitesse, manœuvre automatique ; voir inIrons.ts)
 */
import type { TearCause } from '@/regatta/stormDamage';
import type { Seconds } from '@/core/units';
import type { RegattaState } from '@/regatta/regatta';
import type { RaceStorm } from '@/regatta/storm';
import type { InIronsState, RescueState } from './inIrons';
import type { Advice, BoatControls, BoatSpecs, BoatState, BoatTelemetry, CollisionEvent, MooringState, SailId, SailName, TrafficBoat, WindSample, WindSettings, WreckState } from '@/contracts';

export interface SimOptions {
  /** Affiche et active chariot, hale-bas, cunningham. */
  advancedControls: boolean;
  /** Affiche les penons (activé par défaut : public débutant). */
  showTelltales: boolean;
  /** Affiche les commentaires pédagogiques. */
  showAdvice: boolean;
  /** Écume de sillage et d'étrave. */
  showWake: boolean;
  /** Trace du trajet parcouru sur l'eau (s'efface avec le temps). */
  showTrack: boolean;
  /** Ligne de cap : où irait le bateau sans dérive (axe du bateau prolongé). */
  showHeadingLine: boolean;
  /**
   * Facteur de déplacement : le bateau parcourt `speedFactor` fois plus de
   * distance par seconde que le vrai First 265, sans changer sa dynamique
   * (efforts, polaires, gîte, rotation) ni les nœuds affichés. Revient à
   * naviguer sur un lac `speedFactor` fois plus petit. 1 = réaliste.
   */
  speedFactor: number;
  /**
   * Vue cockpit (touche O) : caméra à la place du barreur, on tourne la tête à la
   * souris. Faux = vue orbitale autour du bateau.
   */
  cockpitView: boolean;
}

/** Valeur du facteur de déplacement quand on l'active (touche V). Demandé par fab : ×2. */
export const FAST_SPEED_FACTOR = 2;

export const DEFAULT_OPTIONS: SimOptions = {
  advancedControls: false,
  showTelltales: true,
  showAdvice: true,
  showWake: true,
  showTrack: true,
  showHeadingLine: true,
  speedFactor: FAST_SPEED_FACTOR,
  cockpitView: false,
};

export interface SimState {
  readonly seed: number;
  simTime: Seconds;
  paused: boolean;
  timeScale: number;
  specs: BoatSpecs;
  windSettings: WindSettings;
  /** Vent réel au niveau du bateau, au dernier pas. */
  wind: WindSample;
  controls: BoatControls;
  boat: BoatState;
  prevBoat: BoatState;
  telemetry: BoatTelemetry;
  advice: Advice[];
  options: SimOptions;
  /** Autres voiliers du lac (lecture seule pour les vues et l'UI). */
  traffic: readonly TrafficBoat[];
  /** Régate en cours (ou terminée, en attente de fermeture) ; null hors régate. Lecture seule. */
  regatta: RegattaState | null;
  /** Vent verrouillé (régate) : le panneau vent ne règle plus rien. */
  windLocked: boolean;
  /** Course « tempête » : le temps du moment (null sinon). Lecture seule. */
  storm: RaceStorm | null;
  /** Instant (temps simulé) où le spi s'est déchiré ; null = spi en état. */
  spinnakerTorn: Seconds | null;
  /** Dernière voile blanche déchirée par la tempête, 'both' si les deux ont cédé ensemble (l'état de chaque voile est dans boat.tornSails) ; null = aucune. */
  sailTorn: { sail: SailId | 'both'; cause: TearCause; at: Seconds } | null;
  /** Naufrage après une collision : partie finie (null sinon). Lecture seule. */
  wreck: WreckState | null;
  /** Dernier choc avec un autre bateau ou un ponton, pour l'affichage. */
  lastCollision: CollisionEvent | null;
  /** Amarré à une place (null sinon) : le voilier ne bouge plus. Lecture seule. */
  mooring: MooringState | null;
  /** Échouage : la quille s'est plantée dans la vase, partie finie (null sinon). Lecture seule. */
  stranded: StrandedState | null;
  /** Face au vent et presque arrêté, jusqu'à ce que le bateau reparte (null sinon, et en régate). Lecture seule. */
  inIrons: InIronsState | null;
  /** Manœuvre automatique en cours : elle tient les commandes, les entrées du joueur sont ignorées. Lecture seule. */
  rescue: RescueState | null;
  /** Dernier refus ou arrêt du moteur à cause d'une voile sortie (null = rien à dire). Un nouvel objet à chaque fois. */
  engineNotice: EngineNoticeState | null;
}

/** Le moteur a refusé de démarrer, ou vient d'être coupé, parce que ces voiles sont sorties. */
export interface EngineNoticeState {
  kind: 'refuse' | 'coupe';
  sails: SailName[];
}

/** Échouage sur un haut-fond (demande de fab) : le voilier reste planté, la partie est finie. */
export interface StrandedState {
  /** Temps simulé de l'échouage (s). */
  simTime: Seconds;
  /** Vitesse du voilier juste avant de toucher (nœuds). */
  speedKnots: number;
  /** Profondeur d'eau sous l'étrave (m) et tirant d'eau du bateau (m). */
  depth: number;
  draft: number;
}
