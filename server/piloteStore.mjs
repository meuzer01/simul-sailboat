// @ts-check
/**
 * Visites de l'appli téléphone Pilote (/pilote/) : seulement la connexion et sa
 * durée (demande de fab, 2027-01-01). Une visite = { id, startedAt, updatedAt,
 * ip, durationS, ended, late } ; `late` = reçue après coup (visite faite hors
 * réseau, envoyée à la visite suivante). Fichier data/pilote.json.
 */

export const MAX_VISITS = 20000;
/** Une visite hors ligne envoyée plus tard : acceptée si elle date de moins de 14 jours. */
export const LATE_WINDOW_MS = 14 * 24 * 3600 * 1000;
export const LIST_LIMIT = 300;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const MAX_DURATION_S = 24 * 3600;

export class PiloteStore {
  /** @param {{ visits?: any[] }} [data] */
  constructor(data = {}) {
    /** @type {Map<string, any>} */
    this.byId = new Map();
    for (const v of data.visits ?? []) if (v && typeof v.id === 'string') this.byId.set(v.id, v);
    this.dirty = false;
  }

  /**
   * Crée ou met à jour une visite. `startedAt` (heure du téléphone) n'est cru que
   * pour une visite envoyée après coup, dans la fenêtre LATE_WINDOW_MS.
   * @param {unknown} body @param {number} now @param {string} ip @returns {boolean}
   */
  visit(body, now, ip) {
    const b = /** @type {any} */ (body);
    if (!b || typeof b.id !== 'string' || !ID_RE.test(b.id)) return false;
    const d = typeof b.durationS === 'number' && Number.isFinite(b.durationS) ? Math.round(Math.min(MAX_DURATION_S, Math.max(0, b.durationS))) : 0;
    const iso = new Date(now).toISOString();
    let v = this.byId.get(b.id);
    if (!v) {
      const claimed = typeof b.startedAt === 'string' ? Date.parse(b.startedAt) : NaN;
      const late = b.late === true && claimed < now && now - claimed < LATE_WINDOW_MS;
      v = { id: b.id, startedAt: late ? new Date(claimed).toISOString() : iso, updatedAt: iso, ip: String(ip).slice(0, 64), durationS: 0, ended: false, late };
      this.byId.set(b.id, v);
      while (this.byId.size > MAX_VISITS) {
        const first = this.byId.keys().next().value;
        if (first === undefined) break;
        this.byId.delete(first);
      }
    }
    v.durationS = Math.max(v.durationS, d);
    v.ended = v.ended || b.final === true;
    v.updatedAt = iso;
    this.dirty = true;
    return true;
  }

  toJSON() {
    return { version: 1, visits: [...this.byId.values()] };
  }

  /** @param {number} now */
  dashboard(now) {
    const all = [...this.byId.values()].sort((a, b) => (a.startedAt < b.startedAt ? -1 : 1));
    const day = 86400000;
    const timed = all.filter((v) => v.durationS > 0);
    return {
      totals: {
        visits: all.length,
        last24h: all.filter((v) => now - Date.parse(v.startedAt) < day).length,
        last7d: all.filter((v) => now - Date.parse(v.startedAt) < 7 * day).length,
        distinctIps: new Set(all.map((v) => v.ip)).size,
        avgDurationS: timed.length ? timed.reduce((a, v) => a + v.durationS, 0) / timed.length : 0,
        totalDurationS: all.reduce((a, v) => a + v.durationS, 0),
        late: all.filter((v) => v.late).length,
      },
      visits: all.slice(-LIST_LIMIT).reverse(),
    };
  }
}
