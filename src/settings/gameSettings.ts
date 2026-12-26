/**
 * Réglages du jeu décidés dans le BACK-OFFICE (/stats, « Réglages du jeu ») et
 * lus une seule fois au démarrage : GET /api/reglages (server/settingsStore.mjs).
 * Sans réponse (serveur absent en local), on garde les valeurs par défaut.
 */

/** Ambiance de lumière sur le lac. */
export type Ambiance = 'jour' | 'couchant';

export interface GameSettings {
  mouettes: boolean;
  ciel: Ambiance;
}

export const DEFAULT_GAME_SETTINGS: Readonly<GameSettings> = { mouettes: true, ciel: 'jour' };

const SETTINGS_API = '/api/reglages';
/** Le jeu attend cette réponse pour construire le ciel : au-delà, il démarre avec les valeurs par défaut. */
const TIMEOUT_MS = 3000;

/** Réponse du serveur → réglages sûrs (une valeur absente ou inconnue prend celle par défaut). */
export function parseGameSettings(data: unknown): GameSettings {
  const d = (data ?? {}) as { mouettes?: unknown; ciel?: unknown };
  return {
    mouettes: d.mouettes !== false,
    ciel: d.ciel === 'couchant' ? 'couchant' : 'jour',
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
