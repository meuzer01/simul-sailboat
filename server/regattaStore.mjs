// @ts-check
/**
 * Comptes et tableau des scores de la RÉGATE DU LAC (logique pure, testée).
 *
 * - Compte = pseudo + mot de passe. Le mot de passe n'est jamais stocké : seulement
 *   un hachage scrypt avec un sel aléatoire par compte.
 * - Connexion = jeton aléatoire (gardé par le navigateur, localStorage). Côté
 *   serveur on ne garde que son empreinte SHA-256, valable JETON_DUREE_MS.
 * - Résultat = meilleur temps par pseudo dans le tableau ; chaque course est gardée.
 * Aucune adresse IP n'est enregistrée ici.
 */
import crypto from 'node:crypto';
import { BOTS, planifier, tempsBoost, tempsNormal } from './bots.mjs';
import { CHALLENGE, VENT_ESSAI, classementChallenge, debutSemaine, places, pointsPlace, semaineA, tirerVent } from './challenge.mjs';

export const PSEUDO_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,19}$/u;
export const MDP_MIN = 4;
export const MDP_MAX = 100;
export const JETON_DUREE_MS = 90 * 24 * 3600 * 1000;
/** Temps de course acceptés (s) : en dessous, impossible sur ce parcours ; au-dessus, oublié en mer. */
export const TEMPS_MIN_S = 60;
export const TEMPS_MAX_S = 4 * 3600;
export const MAX_COMPTES = 20000;
export const MAX_RESULTATS = 50000;
/** Lignes renvoyées au plus par tableau (le client affiche tout, avec défilement). */
export const TOP = 200;
/** Force réglable à la main pour le vent des prochaines courses (km/h), comme le curseur du jeu. */
export const VENT_FORCE_MIN = 5;
export const VENT_FORCE_MAX = 70;
/** @param {unknown} dir @param {unknown} force */
export const ventValide = (dir, force) =>
  Number.isInteger(dir) && /** @type {number} */ (dir) >= 0 && /** @type {number} */ (dir) < 360 &&
  Number.isInteger(force) && /** @type {number} */ (force) >= VENT_FORCE_MIN && /** @type {number} */ (force) <= VENT_FORCE_MAX;

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

/** @param {string} s */
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
/** @param {string} pseudo */
export const pseudoKey = (pseudo) => pseudo.normalize('NFC').trim().toLocaleLowerCase('fr');

/** @param {string} mdp @param {string} sel */
function hacher(mdp, sel) {
  return crypto.scryptSync(mdp.normalize('NFC'), Buffer.from(sel, 'hex'), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString('hex');
}

/** @param {unknown} x @returns {string | null} */
function cleanPseudo(x) {
  if (typeof x !== 'string') return null;
  const p = x.normalize('NFC').trim().replace(/\s+/g, ' ');
  return PSEUDO_RE.test(p) ? p : null;
}

/** @param {unknown} x @returns {string | null} */
function cleanMdp(x) {
  return typeof x === 'string' && x.length >= MDP_MIN && x.length <= MDP_MAX ? x : null;
}

export class RegattaStore {
  /**
   * @param {{ comptes?: any[], jetons?: any[], resultats?: any[], semaines?: any[] }} [data]
   * @param {{ rand?: () => number }} [opts] aléatoire du tirage du vent (tests)
   */
  constructor(data = {}, opts = {}) {
    this.rand = opts.rand ?? (() => crypto.randomInt(0, 1 << 30) / (1 << 30));
    /** @type {Map<string, { pseudo: string, sel: string, hash: string, creeLe: string }>} */
    this.comptes = new Map();
    for (const c of data.comptes ?? []) if (c && typeof c.pseudo === 'string') this.comptes.set(pseudoKey(c.pseudo), c);
    /** @type {Map<string, { cle: string, expire: number }>} empreinte du jeton → compte */
    this.jetons = new Map();
    for (const j of data.jetons ?? []) if (j && typeof j.h === 'string') this.jetons.set(j.h, { cle: j.cle, expire: j.expire });
    /** @type {{ cle: string, tempsS: number, le: string, semaine: number }[]} */
    this.resultats = Array.isArray(data.resultats)
      ? data.resultats
          .filter((r) => r && typeof r.cle === 'string')
          // Résultats d'avant le challenge : semaine déduite de la date.
          .map((r) => (Number.isInteger(r.semaine) ? r : { ...r, semaine: semaineA(Date.parse(r.le)) }))
      : [];
    /** @type {Map<number, { n: number, dirDeg: number, forceKmh: number, tireLe: string }>} vent de chaque semaine */
    this.semaines = new Map();
    for (const w of data.semaines ?? []) if (w && Number.isInteger(w.n)) this.semaines.set(w.n, w);
    /** Robots gérés par le service (auto) ou à la main depuis le back-office (manuel). */
    this.robotsMode = data.robotsMode === 'manuel' ? 'manuel' : 'auto';
    /** Vent des prochaines courses : tiré au sort (auto) ou fixé depuis le back-office (manuel). */
    const vp = /** @type {any} */ (data).ventProchain;
    const vpOk = vp && ventValide(vp.dirDeg, vp.forceKmh);
    this.ventProchain = {
      mode: vpOk && vp.mode === 'manuel' ? 'manuel' : 'auto',
      dirDeg: vpOk ? vp.dirDeg : VENT_ESSAI.dirDeg,
      forceKmh: vpOk ? vp.forceKmh : VENT_ESSAI.forceKmh,
    };
    // Concurrents robots (./bots.mjs) : comptes sans mot de passe. Un pseudo déjà pris par un joueur reste au joueur.
    for (const pseudo of BOTS) {
      if (this.comptes.has(pseudoKey(pseudo))) continue;
      this.comptes.set(pseudoKey(pseudo), { pseudo, bot: true, sel: '', hash: '', creeLe: new Date().toISOString() });
      this.dirty = true;
    }
    this.dirty = false;
  }

  /** @param {string} cle @param {number} now */
  nouveauJeton(cle, now) {
    const jeton = crypto.randomBytes(24).toString('base64url');
    this.jetons.set(sha256(jeton), { cle, expire: now + JETON_DUREE_MS });
    this.dirty = true;
    return jeton;
  }

  /**
   * @param {unknown} body @param {number} now
   * @returns {{ status: number, body: Record<string, unknown> }}
   */
  inscription(body, now) {
    const b = /** @type {any} */ (body ?? {});
    const pseudo = cleanPseudo(b.pseudo);
    if (!pseudo) return { status: 400, body: { erreur: 'Pseudo : 2 à 20 caractères (lettres, chiffres, espace, - _ . \').' } };
    const mdp = cleanMdp(b.motDePasse);
    if (!mdp) return { status: 400, body: { erreur: `Mot de passe : au moins ${MDP_MIN} caractères.` } };
    const cle = pseudoKey(pseudo);
    if (this.comptes.has(cle)) return { status: 409, body: { erreur: 'Ce pseudo est déjà pris. Connectez-vous ou choisissez-en un autre.' } };
    if (this.comptes.size >= MAX_COMPTES) return { status: 503, body: { erreur: 'Inscriptions fermées pour le moment.' } };
    const sel = crypto.randomBytes(16).toString('hex');
    this.comptes.set(cle, { pseudo, sel, hash: hacher(mdp, sel), creeLe: new Date(now).toISOString() });
    return { status: 201, body: { pseudo, jeton: this.nouveauJeton(cle, now) } };
  }

  /** @param {unknown} body @param {number} now */
  connexion(body, now) {
    const b = /** @type {any} */ (body ?? {});
    const refus = { status: 401, body: { erreur: 'Pseudo ou mot de passe incorrect.' } };
    if (typeof b.pseudo !== 'string' || typeof b.motDePasse !== 'string' || b.motDePasse.length > MDP_MAX) return refus;
    const c = this.comptes.get(pseudoKey(b.pseudo));
    if (!c || c.bot || !c.sel) return refus;
    const h = Buffer.from(hacher(b.motDePasse, c.sel), 'hex');
    const ref = Buffer.from(c.hash, 'hex');
    if (h.length !== ref.length || !crypto.timingSafeEqual(h, ref)) return refus;
    return { status: 200, body: { pseudo: c.pseudo, jeton: this.nouveauJeton(pseudoKey(c.pseudo), now) } };
  }

  /** Compte lié au jeton, ou null. @param {unknown} jeton @param {number} now */
  compte(jeton, now) {
    if (typeof jeton !== 'string' || jeton.length < 16 || jeton.length > 100) return null;
    const j = this.jetons.get(sha256(jeton));
    if (!j || j.expire < now) return null;
    const c = this.comptes.get(j.cle);
    return c ? { cle: j.cle, pseudo: c.pseudo } : null;
  }

  /** @param {unknown} jeton */
  deconnexion(jeton) {
    if (typeof jeton === 'string' && this.jetons.delete(sha256(jeton))) this.dirty = true;
  }

  /**
   * Enregistre un temps de course.
   * @param {unknown} jeton @param {unknown} body @param {number} now
   */
  resultat(jeton, body, now) {
    const c = this.compte(jeton, now);
    if (!c) return { status: 401, body: { erreur: 'Connexion expirée : reconnectez-vous.' } };
    const t = /** @type {any} */ (body ?? {}).tempsS;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < TEMPS_MIN_S || t > TEMPS_MAX_S) {
      return { status: 400, body: { erreur: 'Temps de course invalide.' } };
    }
    const semaine = this.semaine(now).n;
    const demandee = /** @type {any} */ (body ?? {}).semaine;
    if (Number.isInteger(demandee) && demandee !== semaine) {
      return { status: 409, body: { erreur: 'La régate de la semaine a changé pendant votre course (nouvelle course le lundi à 4 h) : temps non compté.' } };
    }
    const avant = this.meilleur(c.cle, semaine);
    const tempsS = Math.round(t * 10) / 10;
    this.resultats.push({ cle: c.cle, tempsS, le: new Date(now).toISOString(), semaine });
    if (this.resultats.length > MAX_RESULTATS) this.resultats.splice(0, this.resultats.length - MAX_RESULTATS);
    this.dirty = true;
    const tab = this.classement(semaine);
    const rang = places(tab)[tab.findIndex((l) => l.cle === c.cle)];
    return { status: 201, body: { tempsS, rang, participants: tab.length, record: avant === null || tempsS < avant, semaine } };
  }

  /** Meilleur temps d'un compte pour une semaine. @param {string} cle @param {number} semaine */
  meilleur(cle, semaine) {
    let best = null;
    for (const r of this.resultats) if (r.cle === cle && r.semaine === semaine && (best === null || r.tempsS < best)) best = r.tempsS;
    return best;
  }

  /**
   * Semaine de régate en cours, avec son vent. Tire le vent des semaines qui
   * n'en ont pas encore (appelé à chaque requête et chaque minute : le tirage a
   * donc lieu le lundi vers 4 h).
   * @param {number} now
   */
  semaine(now) {
    const n = semaineA(now);
    for (let k = 0; k <= n; k++) {
      if (this.semaines.has(k)) continue;
      const prec = this.semaines.get(k - 1);
      const vent = k === 0
        ? VENT_ESSAI
        : this.ventProchain.mode === 'manuel'
          ? { dirDeg: this.ventProchain.dirDeg, forceKmh: this.ventProchain.forceKmh, manuel: true }
          : tirerVent((prec ?? VENT_ESSAI).dirDeg, this.rand);
      this.semaines.set(k, { n: k, ...vent, tireLe: new Date(now).toISOString() });
      this.dirty = true;
    }
    return /** @type {{ n: number, dirDeg: number, forceKmh: number, tireLe: string }} */ (this.semaines.get(n));
  }

  /**
   * Robots : programme de la semaine en cours (tiré à son premier passage),
   * puis écriture des temps dont l'heure est venue. Appelé chaque minute et à
   * chaque lecture du tableau.
   * @param {number} now
   */
  robots(now) {
    const w = /** @type {any} */ (this.semaine(now));
    if (w.n < 1 || this.robotsMode === 'manuel') return;
    if (!Array.isArray(w.robots)) {
      w.robots = planifier(w.n, now, this.rand);
      this.dirty = true;
    }
    for (const r of w.robots) {
      if (r.fait || r.at > now) continue;
      r.fait = true;
      this.dirty = true;
      const cle = pseudoKey(r.pseudo);
      if (!this.comptes.get(cle)?.bot) continue;
      const temps = this.classement(w.n).map((l) => l.tempsS);
      const t = r.boost ? tempsBoost(temps, this.rand) : tempsNormal(temps, this.rand);
      if (t === null) continue;
      const tempsS = Math.round(Math.min(TEMPS_MAX_S, Math.max(TEMPS_MIN_S, t)) * 10) / 10;
      this.resultats.push({ cle, tempsS, le: new Date(now).toISOString(), semaine: w.n });
    }
  }

  /**
   * Back-office : robots en automatique ou en manuel. En repassant en auto, les
   * régates programmées pendant le mode manuel sont sautées (pas de rafale de temps).
   * @param {unknown} mode @param {number} now
   */
  modeRobots(mode, now) {
    if (mode !== 'auto' && mode !== 'manuel') return { status: 400, body: { erreur: 'Mode : auto ou manuel.' } };
    if (mode === 'auto' && this.robotsMode === 'manuel') {
      const w = /** @type {any} */ (this.semaine(now));
      for (const r of w.robots ?? []) if (r.at <= now) r.fait = true;
    }
    this.robotsMode = mode;
    this.dirty = true;
    return { status: 200, body: { mode } };
  }

  /**
   * Back-office : vent des prochaines courses. En manuel, la direction et la
   * force données servent à chaque reset du lundi (sans les règles du tirage)
   * jusqu'au retour en auto. La course en cours ne change pas.
   * @param {unknown} body
   */
  reglerVentProchain(body) {
    const b = /** @type {any} */ (body ?? {});
    if (b.mode !== 'auto' && b.mode !== 'manuel') return { status: 400, body: { erreur: 'Mode : auto ou manuel.' } };
    const dirDeg = b.dirDeg ?? this.ventProchain.dirDeg;
    const forceKmh = b.forceKmh ?? this.ventProchain.forceKmh;
    if (!ventValide(dirDeg, forceKmh)) return { status: 400, body: { erreur: `Direction : 0 à 359° ; force : ${VENT_FORCE_MIN} à ${VENT_FORCE_MAX} km/h (nombres entiers).` } };
    this.ventProchain = { mode: b.mode, dirDeg, forceKmh };
    this.dirty = true;
    return { status: 200, body: { ...this.ventProchain } };
  }

  /**
   * Back-office : temps de régate d'un robot, saisi à la main (semaine en cours).
   * @param {unknown} body @param {number} now
   */
  tempsRobot(body, now) {
    const b = /** @type {any} */ (body ?? {});
    const cle = typeof b.pseudo === 'string' ? pseudoKey(b.pseudo) : '';
    if (!this.comptes.get(cle)?.bot) return { status: 400, body: { erreur: 'Ce pseudo n’est pas un robot.' } };
    const t = b.tempsS;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < TEMPS_MIN_S || t > TEMPS_MAX_S) return { status: 400, body: { erreur: 'Temps invalide (1 min à 4 h).' } };
    const semaine = this.semaine(now).n;
    const tempsS = Math.round(t * 10) / 10;
    this.resultats.push({ cle, tempsS, le: new Date(now).toISOString(), semaine });
    this.dirty = true;
    const tab = this.classement(semaine);
    return { status: 201, body: { pseudo: this.comptes.get(cle)?.pseudo, tempsS, semaine, rang: places(tab)[tab.findIndex((l) => l.cle === cle)] } };
  }

  /**
   * Back-office : tableaux complets (semaine choisie et challenge), robots et leur programme.
   * @param {number} now @param {unknown} [semaine]
   */
  admin(now, semaine) {
    const sc = this.scores(undefined, now, semaine);
    const w = /** @type {any} */ (this.semaine(now));
    const robots = [...this.comptes.values()].filter((c) => c.bot).map((c) => c.pseudo);
    return {
      ...sc,
      comptes: this.comptes.size - robots.length,
      robots: {
        mode: this.robotsMode,
        pseudos: robots,
        programme: (w.robots ?? []).map((/** @type {any} */ r) => ({ pseudo: r.pseudo, at: new Date(r.at).toISOString(), boost: !!r.boost, fait: !!r.fait })),
      },
      semaines: [...this.semaines.values()].sort((a, b) => a.n - b.n).map((x) => ({ n: x.n, dirDeg: x.dirDeg, forceKmh: x.forceKmh })),
      ventProchain: { ...this.ventProchain, n: w.n + 1, debut: new Date(debutSemaine(w.n + 1)).toISOString() },
    };
  }

  /** Meilleur temps de chaque pseudo pour une semaine, du plus rapide au plus lent. @param {number} semaine */
  classement(semaine) {
    /** @type {Map<string, { cle: string, tempsS: number, le: string, courses: number }>} */
    const best = new Map();
    for (const r of this.resultats) {
      if (r.semaine !== semaine) continue;
      const b = best.get(r.cle);
      if (!b) best.set(r.cle, { cle: r.cle, tempsS: r.tempsS, le: r.le, courses: 1 });
      else {
        b.courses++;
        if (r.tempsS < b.tempsS) Object.assign(b, { tempsS: r.tempsS, le: r.le });
      }
    }
    return [...best.values()].filter((b) => this.comptes.has(b.cle)).sort((a, b) => a.tempsS - b.tempsS || a.le.localeCompare(b.le));
  }

  /**
   * Tableaux publics : la course d'une semaine (la semaine en cours par défaut)
   * et le classement du challenge, avec la ligne du joueur connecté.
   * @param {unknown} [jeton] @param {number} [now] @param {unknown} [semaineDemandee]
   */
  scores(jeton, now = Date.now(), semaineDemandee) {
    this.robots(now);
    const courante = this.semaine(now);
    const n = Number.isInteger(semaineDemandee) && /** @type {number} */ (semaineDemandee) >= 0 && /** @type {number} */ (semaineDemandee) <= courante.n
      ? /** @type {number} */ (semaineDemandee)
      : courante.n;
    const w = this.semaines.get(n) ?? courante;
    const c = jeton ? this.compte(jeton, now) : null;
    const pseudo = (/** @type {string} */ cle) => this.comptes.get(cle)?.pseudo ?? '?';
    const enChallenge = n >= 1 && n <= CHALLENGE.courses;

    const tab = this.classement(n);
    const pl = places(tab);
    /** @param {(typeof tab)[number]} l @param {number} i */
    const ligne = (l, i) => ({
      rang: pl[i],
      pseudo: pseudo(l.cle),
      tempsS: l.tempsS,
      le: l.le,
      courses: l.courses,
      points: enChallenge ? pointsPlace(pl[i]) : null,
    });
    const i = c ? tab.findIndex((l) => l.cle === c.cle) : -1;

    const chal = classementChallenge((s) => this.classement(s), courante.n);
    /** @type {{ rang: number, pseudo: string, points: number, courues: number, parCourse: unknown[] }[]} */
    const lignesChal = [];
    chal.forEach((l, k) => {
      const prev = chal[k - 1];
      const rang = prev && prev.points === l.points && prev.courues === l.courues ? lignesChal[k - 1].rang : k + 1;
      lignesChal.push({ rang, pseudo: pseudo(l.cle), points: l.points, courues: l.courues, parCourse: l.parCourse });
    });
    const j = c ? chal.findIndex((l) => l.cle === c.cle) : -1;

    return {
      challenge: {
        nom: CHALLENGE.nom,
        courses: CHALLENGE.courses,
        debut: new Date(debutSemaine(1)).toISOString(),
        semaine: courante.n,
        termine: courante.n > CHALLENGE.courses,
      },
      semaine: {
        n,
        enCours: n === courante.n,
        vent: { dirDeg: w.dirDeg, forceKmh: w.forceKmh },
        debut: n >= 1 ? new Date(debutSemaine(n)).toISOString() : null,
        fin: new Date(debutSemaine(n + 1)).toISOString(),
      },
      top: tab.slice(0, TOP).map(ligne),
      moi: i >= 0 ? ligne(tab[i], i) : null,
      participants: tab.length,
      classement: { lignes: lignesChal.slice(0, TOP), moi: j >= 0 ? lignesChal[j] : null, participants: chal.length },
    };
  }

  /** Purge les jetons expirés. @param {number} now */
  sweep(now) {
    for (const [h, j] of this.jetons) if (j.expire < now) {
      this.jetons.delete(h);
      this.dirty = true;
    }
  }

  toJSON() {
    return {
      comptes: [...this.comptes.values()],
      jetons: [...this.jetons].map(([h, j]) => ({ h, ...j })),
      resultats: this.resultats,
      semaines: [...this.semaines.values()].sort((a, b) => a.n - b.n),
      robotsMode: this.robotsMode,
      ventProchain: this.ventProchain,
    };
  }
}
