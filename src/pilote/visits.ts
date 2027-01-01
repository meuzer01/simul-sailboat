/**
 * Statistiques de l'appli Pilote (demande de fab) : seulement la connexion et sa
 * durée, affichées dans le back-office /stats. Une visite envoie un signal au
 * chargement, toutes les 2 minutes et quand l'appli passe en arrière-plan.
 *
 * Sur l'eau, le réseau manque souvent : une visite qui n'a pas pu être envoyée
 * est gardée dans le téléphone (localStorage, 20 au plus) et part à la visite
 * suivante avec réseau, avec son heure de début (`late`).
 * Désactivé avec ?stats=0. Les erreurs sont ignorées : rien ne doit gêner l'appli.
 */

export const PILOTE_API = '/api/pilote/visite';
const PENDING_KEY = 'simulboat.pilote.visites';
const PERIOD_MS = 120_000;
const MAX_PENDING = 20;

export interface VisitPayload {
  id: string;
  durationS: number;
  final: boolean;
  startedAt?: string;
  late?: boolean;
}

function newId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

/** Visites en attente (hors réseau). */
export function readPending(storage: Pick<Storage, 'getItem'>): VisitPayload[] {
  try {
    const a = JSON.parse(storage.getItem(PENDING_KEY) ?? '[]') as unknown;
    return Array.isArray(a) ? (a as VisitPayload[]).filter((v) => v && typeof v.id === 'string') : [];
  } catch {
    return [];
  }
}

/** Ajoute ou remplace (même id) une visite en attente ; garde les plus récentes. */
export function withPending(list: VisitPayload[], v: VisitPayload): VisitPayload[] {
  return [...list.filter((x) => x.id !== v.id), v].slice(-MAX_PENDING);
}

function savePending(list: VisitPayload[]): void {
  try {
    if (list.length) localStorage.setItem(PENDING_KEY, JSON.stringify(list));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    /* navigation privée : tant pis pour cette visite */
  }
}

async function post(v: VisitPayload): Promise<boolean> {
  try {
    const r = await fetch(PILOTE_API, { method: 'POST', body: JSON.stringify(v), headers: { 'Content-Type': 'text/plain' }, keepalive: true });
    // 400 = refusée par le serveur : inutile de la renvoyer.
    return r.ok || r.status === 400;
  } catch {
    return false;
  }
}

export function trackVisits(): void {
  if (new URLSearchParams(location.search).get('stats') === '0') return;
  const id = newId();
  const startedAt = new Date().toISOString();
  let visibleMs = 0;
  let since = document.visibilityState === 'visible' ? performance.now() : -1;
  let reached = false; // le serveur a reçu le début de cette visite
  let lastSent = performance.now();

  const duration = (): number => Math.round((visibleMs + (since >= 0 ? performance.now() - since : 0)) / 1000);
  const keep = (final: boolean): void => savePending(withPending(readPending(localStorage), { id, startedAt, durationS: duration(), final, late: true }));

  const send = (final: boolean): void => {
    lastSent = performance.now();
    const v: VisitPayload = { id, durationS: duration(), final };
    if (!reached || !navigator.onLine) return keep(final);
    if (final && navigator.sendBeacon?.(PILOTE_API, new Blob([JSON.stringify(v)], { type: 'text/plain' }))) return;
    void post(v).then((ok) => ok || keep(final));
  };

  const flushPending = async (): Promise<void> => {
    if (!navigator.onLine) return;
    let list = readPending(localStorage);
    for (const v of list) if (await post(v)) list = list.filter((x) => x.id !== v.id);
    savePending(list);
  };

  void post({ id, durationS: 0, final: false }).then((ok) => {
    reached = ok;
    if (!ok) keep(false);
    void flushPending();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (since >= 0) visibleMs += performance.now() - since;
      since = -1;
      send(true);
    } else if (since < 0) since = performance.now();
  });
  // Fermeture ou changement de page (visibilitychange n'arrive pas toujours) : dernier signal.
  window.addEventListener('pagehide', () => {
    if (since >= 0) visibleMs += performance.now() - since;
    since = -1;
    send(true);
  });
  window.addEventListener('online', () => {
    if (!reached) void post({ id, startedAt, durationS: duration(), final: false, late: true }).then((ok) => (reached = ok));
    void flushPending();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible' && performance.now() - lastSent >= PERIOD_MS) send(false);
  }, 15_000);
}
