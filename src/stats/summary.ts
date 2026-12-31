/**
 * STATISTIQUES ANONYMES : résumé agrégé d'UNE partie, envoyé au serveur
 * (server/statsStore.mjs) au début, toutes les 2 minutes et en fin de partie.
 *
 * Règles (demande de fab, site public) :
 *  - pas de cookie, identifiant de partie tiré au hasard à chaque chargement
 *    de page ; le SERVEUR note l'adresse IP de la partie (demande de fab : site
 *    diffusé à ses testeurs, pour voir d'où ils jouent) ;
 *  - rien de gourmand : pas de trace GPS, pas d'échantillonnage fin, seulement
 *    des moyennes / maximums / compteurs, quelques centaines d'octets par partie.
 *
 * Toute nouvelle clé doit aussi être ajoutée à SUMMARY_LIMITS dans
 * server/statsStore.mjs (sinon le serveur l'ignore).
 */
import type { PointOfSail } from '@/contracts';

export const STATS_VERSION = 1;

/** Allures, dans l'ordre d'affichage (du vent debout au vent arrière). */
export const POINTS_OF_SAIL: readonly PointOfSail[] = [
  'vent-debout', 'pres', 'bon-plein', 'travers', 'largue', 'grand-largue', 'vent-arriere',
];

/** Envoyé une fois au chargement de la page. */
export interface StatsStart {
  id: string;
  v: number;
  /** Vent tiré au départ : force moyenne (km/h) et direction d'où il vient (degrés). */
  windKmh: number;
  windFromDeg: number;
  /** Jeton du compte régate s'il est connecté : le serveur en déduit le pseudo (et ne garde pas le jeton). */
  jeton?: string;
  /** Vrai si la page tourne sur un téléphone (même détection que l'interface tactile). */
  mobile?: boolean;
}

/** Résumé de la partie depuis son début (cumulatif : chaque envoi remplace le précédent). */
export interface StatsSummary {
  /** Temps passé sur la page, onglet visible (s). */
  durationS: number;
  /** Temps de navigation hors pause (s) : base des moyennes ci-dessous. */
  sailingS: number;
  /** Distance parcourue sur le lac (milles nautiques). */
  distanceNm: number;
  avgSpeedKn: number;
  maxSpeedKn: number;
  /** Vent réel au bateau (km/h). */
  avgWindKmh: number;
  maxWindKmh: number;
  /** Génois déroulé moyen (% de sa surface) et surface correspondante (m²). */
  avgJibPct: number;
  avgJibM2: number;
  /** Grand-voile établie moyenne (% de sa surface, ris compris). */
  avgMainPct: number;
  /** Nombre de ris pris (chaque ris supplémentaire compte 1). */
  reefsTaken: number;
  maxReef: number;
  /** % du temps avec au moins un ris. */
  reefPct: number;
  /** Changements d'amure (virements + empannages) à plus de 1 nœud. */
  tacks: number;
  /** Gîte moyenne et maximale (degrés). */
  avgHeelDeg: number;
  maxHeelDeg: number;
  /** % du temps où une voile faseye franchement. */
  luffPct: number;
  /** % du temps en vue cockpit (touche O). */
  cockpitPct: number;
  /** % du temps en vitesse ×2. */
  fastPct: number;
  /** Spi : % du temps et durée (s) en l'air, nombre d'envois. */
  spiPct: number;
  spiS: number;
  spiSets: number;
  /** Régates lancées pendant la partie (abandons et régates perdues compris), et arrivées. */
  regattas: number;
  regattasFinished: number;
  /** Démarrages du moteur (le diesel a pris) et accostages réussis (amarré à une place). */
  engineStarts: number;
  dockings: number;
  /** Réinitialisations du bateau. */
  resets: number;
  /** Changements de vent faits par le joueur (panneau vent). */
  windChanges: number;
  /** % du temps passé à chaque allure, dans l'ordre de POINTS_OF_SAIL. */
  posPct: number[];
}

export interface StatsUpdate {
  id: string;
  v: number;
  /** Vrai pour le dernier envoi (page cachée ou fermée). */
  final: boolean;
  /** Voir StatsStart.jeton (le joueur peut se connecter en cours de partie). */
  jeton?: string;
  summary: StatsSummary;
}

/** Identifiant de partie : aléatoire, sans lien avec la personne. */
export function newSessionId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
