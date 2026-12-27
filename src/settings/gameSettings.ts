/**
 * Réglages du jeu décidés dans le BACK-OFFICE (/stats, « Réglages du jeu ») et
 * lus une seule fois au démarrage : GET /api/reglages (server/settingsStore.mjs).
 * Sans réponse (serveur absent en local), on garde les valeurs par défaut.
 */

/** Ambiance de lumière sur le lac. */
export type Ambiance = 'jour' | 'couchant';

/** Météo sur le lac : temps normal, brouillard, ou forte pluie avec éclairs et tonnerre. */
export type Weather = 'normal' | 'brouillard' | 'pluie';

export const WEATHERS: readonly Weather[] = ['normal', 'brouillard', 'pluie'];

const isWeather = (v: unknown): v is Weather => WEATHERS.includes(v as Weather);

export interface GameSettings {
  mouettes: boolean;
  ciel: Ambiance;
  meteo: Weather;
  /** Voilier fantôme qui louvoie autour de la route du joueur : navigation libre / régate. */
  fantomeNormal: boolean;
  fantomeRegate: boolean;
}

export const DEFAULT_GAME_SETTINGS: Readonly<GameSettings> = { mouettes: true, ciel: 'jour', meteo: 'normal', fantomeNormal: false, fantomeRegate: false };

const SETTINGS_API = '/api/reglages';
/** Le jeu attend cette réponse pour construire le ciel : au-delà, il démarre avec les valeurs par défaut. */
const TIMEOUT_MS = 3000;

/** Réponse du serveur → réglages sûrs (une valeur absente ou inconnue prend celle par défaut). */
export function parseGameSettings(data: unknown): GameSettings {
  const d = (data ?? {}) as Partial<Record<keyof GameSettings, unknown>>;
  return {
    mouettes: d.mouettes !== false,
    ciel: d.ciel === 'couchant' ? 'couchant' : 'jour',
    meteo: isWeather(d.meteo) ? d.meteo : 'normal',
    fantomeNormal: d.fantomeNormal === true,
    fantomeRegate: d.fantomeRegate === true,
  };
}

let pending: Promise<GameSettings> | null = null;

/** Réglages du back-office (une seule requête, partagée par tout le jeu). */
export function gameSettings(): Promise<GameSettings> {
  pending ??= (async () => {
    try {
      const res = await fetch(SETTINGS_API, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
      return res.ok ? parseGameSettings(await res.json()) : { ...DEFAULT_GAME_SETTINGS };
    } catch {
      return { ...DEFAULT_GAME_SETTINGS };
    }
  })();
  return pending;
}

/** Ambiance à afficher : ?ciel=jour ou ?ciel=couchant dans l'adresse (pour essayer) passe avant le back-office. */
export function chooseAmbiance(settings: Readonly<GameSettings>, search: string): Ambiance {
  const forced = new URLSearchParams(search).get('ciel');
  return forced === 'jour' || forced === 'couchant' ? forced : settings.ciel;
}

/** Météo à afficher : ?meteo=normal, brouillard ou pluie dans l'adresse (pour essayer) passe avant le back-office. */
export function chooseWeather(settings: Readonly<GameSettings>, search: string): Weather {
  const forced = new URLSearchParams(search).get('meteo');
  return isWeather(forced) ? forced : settings.meteo;
}

/** Voilier fantôme par mode : ?fantome=1 ou ?fantome=0 dans l'adresse (pour essayer) force les deux modes. */
export function chooseGhost(settings: Readonly<GameSettings>, search: string): { normal: boolean; regatta: boolean } {
  const forced = new URLSearchParams(search).get('fantome');
  if (forced === '1' || forced === '0') return { normal: forced === '1', regatta: forced === '1' };
  return { normal: settings.fantomeNormal, regatta: settings.fantomeRegate };
}
