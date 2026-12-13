/**
 * Client du service de régate (server/regattaStore.mjs, relayé par Apache sous /api/).
 * Le jeton de connexion est gardé dans le navigateur (localStorage) : on reste
 * connecté d'une visite à l'autre, jusqu'à « Se déconnecter ».
 */
export const REGATTA_API = '/api/regate';
const STORE_KEY = 'simulboat.regate';

export interface Account {
  pseudo: string;
  jeton: string;
}

export interface ScoreLine {
  rang: number;
  pseudo: string;
  tempsS: number;
  le: string;
  courses: number;
  /** Points de la place (provisoires tant que la semaine n'est pas finie) ; null hors challenge. */
  points: number | null;
}

/** Points d'une course du challenge pour un concurrent (null : course pas encore courue). */
export type CupRaceScore = { rang: number; points: number; provisoire?: boolean } | { absent: true; points: number } | null;

export interface CupLine {
  rang: number;
  pseudo: string;
  points: number;
  /** Nombre de régates courues sur les 8. */
  courues: number;
  parCourse: CupRaceScore[];
}

export interface WeekWind {
  /** D'où vient le vent (°, 0 = Nord, sens horaire). */
  dirDeg: number;
  forceKmh: number;
}

export interface Scores {
  challenge: { nom: string; courses: number; debut: string; semaine: number; termine: boolean };
  /** Semaine affichée par le tableau (0 = semaine d'essai avant le challenge). */
  semaine: { n: number; enCours: boolean; vent: WeekWind; debut: string | null; fin: string };
  top: ScoreLine[];
  moi: ScoreLine | null;
  participants: number;
  classement: { lignes: CupLine[]; moi: CupLine | null; participants: number };
}

export interface ResultReply {
  tempsS: number;
  rang: number;
  participants: number;
  record: boolean;
  semaine: number;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function savedAccount(): Account | null {
  try {
    const a = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as Account | null;
    return a && typeof a.pseudo === 'string' && typeof a.jeton === 'string' ? a : null;
  } catch {
    return null;
  }
}

function saveAccount(a: Account | null): void {
  try {
    if (a) localStorage.setItem(STORE_KEY, JSON.stringify(a));
    else localStorage.removeItem(STORE_KEY);
  } catch {
    /* navigation privée : on reste connecté le temps de la visite */
  }
}

async function call<T>(method: 'GET' | 'POST', route: string, body?: unknown, jeton?: string): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (jeton) headers.Authorization = `Bearer ${jeton}`;
  let res: Response;
  try {
    res = await fetch(`${REGATTA_API}/${route}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError('Serveur de régate injoignable : vérifiez votre connexion.', 0);
  }
  if (res.status === 204) return undefined as T;
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    /* réponse vide */
  }
  if (!res.ok) {
    const msg = (json as { erreur?: string } | null)?.erreur ?? (res.status >= 500 || res.status === 404 ? 'Serveur de régate indisponible pour le moment.' : `Erreur ${res.status}.`);
    throw new ApiError(msg, res.status);
  }
  return json as T;
}

export async function register(pseudo: string, motDePasse: string): Promise<Account> {
  const a = await call<Account>('POST', 'inscription', { pseudo, motDePasse });
  saveAccount(a);
  return a;
}

export async function login(pseudo: string, motDePasse: string): Promise<Account> {
  const a = await call<Account>('POST', 'connexion', { pseudo, motDePasse });
  saveAccount(a);
  return a;
}

export async function logout(a: Account): Promise<void> {
  saveAccount(null);
  await call('POST', 'deconnexion', undefined, a.jeton).catch(() => undefined);
}

/** Vérifie que le jeton gardé est toujours valable ; l'oublie sinon. */
export async function checkAccount(a: Account): Promise<Account | null> {
  try {
    const r = await call<{ pseudo: string }>('GET', 'moi', undefined, a.jeton);
    return { pseudo: r.pseudo, jeton: a.jeton };
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      saveAccount(null);
      return null;
    }
    return a; // serveur injoignable : on garde le compte, on verra à l'envoi
  }
}

/** Tableaux : semaine en cours par défaut, ou une semaine passée. */
export function fetchScores(a: Account | null, semaine?: number): Promise<Scores> {
  return call<Scores>('GET', semaine === undefined ? 'scores' : `scores?semaine=${semaine}`, undefined, a?.jeton);
}

/** `semaine` : celle dont le vent a été couru (refus si le reset du lundi est passé entre-temps). */
export function submitResult(a: Account, tempsS: number, semaine?: number): Promise<ResultReply> {
  return call<ResultReply>('POST', 'resultat', semaine === undefined ? { tempsS } : { tempsS, semaine }, a.jeton);
}
