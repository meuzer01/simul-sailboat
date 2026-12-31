// @ts-check
/**
 * Stockage des statistiques anonymes de simulboat (logique pure, testée).
 *
 * Une partie = { id, startedAt, updatedAt, ip, pseudo, windKmh, windFromDeg, mobile?, ended, s }
 * (mobile : présent et vrai seulement pour une partie lancée sur téléphone)
 * où `s` est le résumé StatsSummary (src/stats/summary.ts) nettoyé : seules les
 * clés de SUMMARY_LIMITS sont gardées, bornées. `ip` = adresse complète du
 * joueur vue par le serveur (demande de fab, 2026-12-12), jamais celle que le
 * client prétend envoyer. Aucun autre en-tête HTTP n'est conservé. Taille : ~0,5 Ko par partie ; on garde au plus MAX_SESSIONS.
 */

export const MAX_SESSIONS = 20000;
/** Un résumé n'est plus accepté pour une partie commencée il y a plus de 24 h. */
export const UPDATE_WINDOW_MS = 24 * 3600 * 1000;
/** Nombre de parties détaillées renvoyées au tableau de bord. */
export const LIST_LIMIT = 300;
/** Nombre d'adresses IP renvoyées dans le regroupement. */
export const IP_LIMIT = 200;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

/** Clé → [min, max] ; toute autre clé est ignorée. Garder synchronisé avec StatsSummary. */
export const SUMMARY_LIMITS = {
  durationS: [0, 86400],
  sailingS: [0, 86400],
  distanceNm: [0, 1000],
  avgSpeedKn: [0, 50],
  maxSpeedKn: [0, 50],
  avgWindKmh: [0, 200],
  maxWindKmh: [0, 200],
  avgJibPct: [0, 100],
  avgJibM2: [0, 100],
  avgMainPct: [0, 100],
  reefsTaken: [0, 10000],
  maxReef: [0, 3],
  reefPct: [0, 100],
  tacks: [0, 100000],
  avgHeelDeg: [0, 90],
  maxHeelDeg: [0, 180],
  luffPct: [0, 100],
  cockpitPct: [0, 100],
  fastPct: [0, 100],
  spiPct: [0, 100],
  spiS: [0, 86400],
  spiSets: [0, 100000],
  regattas: [0, 10000],
  regattasFinished: [0, 10000],
  engineStarts: [0, 10000],
  dockings: [0, 10000],
  resets: [0, 100000],
  windChanges: [0, 100000],
};
const POS_COUNT = 7;

/** @param {unknown} x @param {number} min @param {number} max */
function num(x, min, max) {
  const n = typeof x === 'number' && Number.isFinite(x) ? x : 0;
  return Math.round(Math.min(max, Math.max(min, n)) * 100) / 100;
}

/** @param {unknown} raw */
export function cleanSummary(raw) {
  /** @type {Record<string, unknown>} */
  const r = raw && typeof raw === 'object' ? /** @type {any} */ (raw) : {};
  /** @type {Record<string, number | number[]>} */
  const out = {};
  for (const [k, [min, max]] of Object.entries(SUMMARY_LIMITS)) out[k] = num(r[k], min, max);
  const pos = Array.isArray(r.posPct) ? r.posPct : [];
  out.posPct = Array.from({ length: POS_COUNT }, (_, i) => num(pos[i], 0, 100));
  return out;
}

export class StatsStore {
  /** @param {any[]} [sessions] */
  constructor(sessions = []) {
    /** @type {Map<string, any>} */
    this.byId = new Map();
    for (const s of sessions) if (s && typeof s.id === 'string') this.byId.set(s.id, s);
    this.dirty = false;
  }

  /**
   * @param {unknown} body @param {number} now @param {string} [ip]
   * @param {string} [pseudo] pseudo du compte régate, résolu par le serveur depuis le jeton (jamais celui que le client écrit)
   * @returns {boolean}
   */
  start(body, now, ip = '', pseudo = '') {
    const b = /** @type {any} */ (body);
    if (!b || typeof b.id !== 'string' || !ID_RE.test(b.id)) return false;
    if (this.byId.has(b.id)) return this.setPseudo(this.byId.get(b.id), pseudo), true;
    const iso = new Date(now).toISOString();
    this.byId.set(b.id, {
      id: b.id,
      startedAt: iso,
      updatedAt: iso,
      ip: String(ip).slice(0, 64),
      pseudo: String(pseudo).slice(0, 40),
      windKmh: num(b.windKmh, 0, 200),
      windFromDeg: num(b.windFromDeg, 0, 360),
      ...(b.mobile === true ? { mobile: true } : {}),
      ended: false,
      s: null,
    });
    this.prune();
    this.dirty = true;
    return true;
  }

  /** @param {unknown} body @param {number} now @param {string} [pseudo] @returns {boolean} */
  update(body, now, pseudo = '') {
    const b = /** @type {any} */ (body);
    if (!b || typeof b.id !== 'string') return false;
    const sess = this.byId.get(b.id);
    if (!sess) return false;
    if (now - Date.parse(sess.startedAt) > UPDATE_WINDOW_MS) return false;
    sess.s = cleanSummary(b.summary);
    this.setPseudo(sess, pseudo);
    sess.ended = b.final === true;
    sess.updatedAt = new Date(now).toISOString();
    this.dirty = true;
    return true;
  }

  /** Le joueur a pu se connecter en cours de partie : on garde le dernier pseudo connu. @param {any} sess @param {string} pseudo */
  setPseudo(sess, pseudo) {
    if (pseudo && sess.pseudo !== pseudo) {
      sess.pseudo = String(pseudo).slice(0, 40);
      this.dirty = true;
    }
  }

  prune() {
    // Map conserve l'ordre d'insertion : les plus anciennes d'abord.
    while (this.byId.size > MAX_SESSIONS) {
      const first = this.byId.keys().next().value;
      if (first === undefined) break;
      this.byId.delete(first);
    }
  }

  toJSON() {
    return { version: 1, sessions: [...this.byId.values()] };
  }

  /**
   * Tableau de bord : totaux, moyennes et liste des dernières parties.
   * Les moyennes portent sur les parties ayant envoyé au moins un résumé.
   * @param {number} now
   */
  dashboard(now) {
    const all = [...this.byId.values()];
    const withS = all.filter((x) => x.s && x.s.durationS > 0);
    /** @param {(x: any) => number} f @param {any[]} [arr] */
    const mean = (f, arr = withS) => (arr.length ? arr.reduce((a, x) => a + f(x), 0) / arr.length : 0);
    const sailing = withS.filter((x) => x.s.sailingS > 0);
    /** Moyenne pondérée par le temps de navigation. @param {string} k */
    const wmean = (k) => {
      const T = sailing.reduce((a, x) => a + x.s.sailingS, 0);
      return T > 0 ? sailing.reduce((a, x) => a + x.s[k] * x.s.sailingS, 0) / T : 0;
    };
    const durations = withS.map((x) => x.s.durationS).sort((a, b) => a - b);
    const median = durations.length ? durations[Math.floor(durations.length / 2)] : 0;
    const day = 86400000;

    // Parties par jour, 30 derniers jours (heure de Paris).
    const fmt = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
    /** @type {{date: string, count: number}[]} */
    const perDay = [];
    for (let i = 29; i >= 0; i--) perDay.push({ date: fmt.format(new Date(now - i * day)), count: 0 });
    const idx = new Map(perDay.map((d, i) => [d.date, i]));
    for (const x of all) {
      const i = idx.get(fmt.format(new Date(x.startedAt)));
      if (i !== undefined) perDay[i].count++;
    }

    // Regroupement par adresse IP : nombre de parties, temps cumulé, dernière visite.
    /** @type {Map<string, {ip: string, pseudos: string[], sessions: number, durationS: number, sailingS: number, lastAt: string}>} */
    const ips = new Map();
    for (const x of all) {
      const key = x.ip || '?';
      let g = ips.get(key);
      if (!g) ips.set(key, (g = { ip: key, pseudos: [], sessions: 0, durationS: 0, sailingS: 0, lastAt: x.startedAt }));
      g.sessions++;
      if (x.pseudo && !g.pseudos.includes(x.pseudo)) g.pseudos.push(x.pseudo);
      g.durationS += x.s?.durationS ?? 0;
      g.sailingS += x.s?.sailingS ?? 0;
      if (x.startedAt > g.lastAt) g.lastAt = x.startedAt;
    }
    const byIp = [...ips.values()].sort((a, b) => b.sessions - a.sessions || (a.lastAt < b.lastAt ? 1 : -1)).slice(0, IP_LIMIT);

    // Par joueur (pseudo du compte régate) : parties, régates lancées et arrivées (depuis le 29/12/2026),
    // démarrages du moteur et accostages réussis (depuis le 31/12/2026). Les parties sans compte vont ensemble dans `noAccount`.
    /** @param {string} pseudo */
    const tally = (pseudo) => ({ pseudo, sessions: 0, sailingS: 0, regattas: 0, regattasFinished: 0, engineStarts: 0, dockings: 0, lastAt: '' });
    /** @type {Map<string, ReturnType<typeof tally>>} */
    const players = new Map();
    const noAccount = tally('');
    for (const x of all) {
      let g = x.pseudo ? players.get(x.pseudo) : noAccount;
      if (!g) players.set(x.pseudo, (g = tally(x.pseudo)));
      g.sessions++;
      g.sailingS += x.s?.sailingS ?? 0;
      g.regattas += x.s?.regattas ?? 0;
      g.regattasFinished += x.s?.regattasFinished ?? 0;
      g.engineStarts += x.s?.engineStarts ?? 0;
      g.dockings += x.s?.dockings ?? 0;
      if (x.startedAt > g.lastAt) g.lastAt = x.startedAt;
    }
    const byPlayer = [...players.values()].sort((a, b) => b.regattas - a.regattas || b.sessions - a.sessions);

    const posTotals = Array.from({ length: POS_COUNT }, (_, i) => {
      const T = sailing.reduce((a, x) => a + x.s.sailingS, 0);
      return T > 0 ? sailing.reduce((a, x) => a + (x.s.posPct[i] ?? 0) * x.s.sailingS, 0) / T : 0;
    });

    return {
      generatedAt: new Date(now).toISOString(),
      totals: {
        sessions: all.length,
        last24h: all.filter((x) => now - Date.parse(x.startedAt) < day).length,
        last7d: all.filter((x) => now - Date.parse(x.startedAt) < 7 * day).length,
        withSummary: withS.length,
        avgDurationS: mean((x) => x.s.durationS),
        medianDurationS: median,
        totalSailingS: sailing.reduce((a, x) => a + x.s.sailingS, 0),
        totalDistanceNm: withS.reduce((a, x) => a + x.s.distanceNm, 0),
        avgSpeedKn: wmean('avgSpeedKn'),
        maxSpeedKn: withS.reduce((a, x) => Math.max(a, x.s.maxSpeedKn), 0),
        avgWindKmh: wmean('avgWindKmh'),
        avgStartWindKmh: mean((x) => x.windKmh, all),
        avgJibPct: wmean('avgJibPct'),
        avgJibM2: wmean('avgJibM2'),
        avgMainPct: wmean('avgMainPct'),
        reefsTaken: withS.reduce((a, x) => a + x.s.reefsTaken, 0),
        sessionsWithReef: withS.filter((x) => x.s.maxReef > 0).length,
        avgTacks: mean((x) => x.s.tacks),
        avgHeelDeg: wmean('avgHeelDeg'),
        luffPct: wmean('luffPct'),
        cockpitPct: wmean('cockpitPct'),
        sessionsWithCockpit: withS.filter((x) => x.s.cockpitPct > 0).length,
        fastPct: wmean('fastPct'),
        spiPct: wmean('spiPct'),
        regattas: withS.reduce((a, x) => a + (x.s.regattas ?? 0), 0),
        sessionsWithSpi: withS.filter((x) => x.s.spiSets > 0).length,
        avgResets: mean((x) => x.s.resets),
        distinctIps: ips.size,
        sessionsWindChanged: withS.filter((x) => x.s.windChanges > 0).length,
      },
      posPct: posTotals,
      perDay,
      byIp,
      byPlayer,
      noAccount: noAccount.sessions ? noAccount : null,
      sessions: all.slice(-LIST_LIMIT).reverse(),
    };
  }
}

/**
 * Limiteur de débit en mémoire (jamais écrit sur disque, vidé régulièrement).
 * Les compteurs par IP ne sont gardés que le temps de la fenêtre.
 */
export class RateLimiter {
  /** @param {number} max @param {number} windowMs */
  constructor(max, windowMs) {
    this.max = max;
    this.windowMs = windowMs;
    /** @type {Map<string, {n: number, t: number}>} */
    this.hits = new Map();
  }

  /** @param {string} key @param {number} now */
  allow(key, now) {
    const h = this.hits.get(key);
    if (!h || now - h.t > this.windowMs) {
      if (this.hits.size > 50000) this.sweep(now);
      this.hits.set(key, { n: 1, t: now });
      return true;
    }
    h.n++;
    return h.n <= this.max;
  }

  /** Vrai si la limite est déjà atteinte (sans compter un essai de plus). @param {string} key @param {number} now */
  blocked(key, now) {
    const h = this.hits.get(key);
    return !!h && now - h.t <= this.windowMs && h.n >= this.max;
  }

  /** @param {number} now */
  sweep(now) {
    for (const [k, h] of this.hits) if (now - h.t > this.windowMs) this.hits.delete(k);
  }
}

const LOCAL_PROXIES = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * Adresse IP du joueur. Derrière Apache en local, la dernière valeur de
 * X-Forwarded-For ; sinon l'adresse de la connexion.
 * @param {{ socket: { remoteAddress?: string }, headers: Record<string, unknown> }} req
 */
export function clientIp(req) {
  const peer = req.socket.remoteAddress ?? '';
  if (!LOCAL_PROXIES.has(peer)) return peer.replace(/^::ffff:/, '') || '?';
  // Apache (mod_proxy) ajoute l'adresse qu'il a vue à la FIN de X-Forwarded-For ;
  // les valeurs précédentes viennent du client et ne sont pas fiables.
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  return xff || peer;
}
