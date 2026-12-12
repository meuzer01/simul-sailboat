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

export const PSEUDO_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,19}$/u;
export const MDP_MIN = 4;
export const MDP_MAX = 100;
export const JETON_DUREE_MS = 90 * 24 * 3600 * 1000;
/** Temps de course acceptés (s) : en dessous, impossible sur ce parcours ; au-dessus, oublié en mer. */
export const TEMPS_MIN_S = 60;
export const TEMPS_MAX_S = 4 * 3600;
export const MAX_COMPTES = 20000;
export const MAX_RESULTATS = 50000;
export const TOP = 20;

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
  /** @param {{ comptes?: any[], jetons?: any[], resultats?: any[] }} [data] */
  constructor(data = {}) {
    /** @type {Map<string, { pseudo: string, sel: string, hash: string, creeLe: string }>} */
    this.comptes = new Map();
    for (const c of data.comptes ?? []) if (c && typeof c.pseudo === 'string') this.comptes.set(pseudoKey(c.pseudo), c);
    /** @type {Map<string, { cle: string, expire: number }>} empreinte du jeton → compte */
    this.jetons = new Map();
    for (const j of data.jetons ?? []) if (j && typeof j.h === 'string') this.jetons.set(j.h, { cle: j.cle, expire: j.expire });
    /** @type {{ cle: string, tempsS: number, le: string }[]} */
    this.resultats = Array.isArray(data.resultats) ? data.resultats.filter((r) => r && typeof r.cle === 'string') : [];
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
    if (!c) return refus;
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
    const avant = this.meilleur(c.cle);
    const tempsS = Math.round(t * 10) / 10;
    this.resultats.push({ cle: c.cle, tempsS, le: new Date(now).toISOString() });
    if (this.resultats.length > MAX_RESULTATS) this.resultats.splice(0, this.resultats.length - MAX_RESULTATS);
    this.dirty = true;
    const tab = this.classement();
    const rang = tab.findIndex((l) => l.cle === c.cle) + 1;
    return { status: 201, body: { tempsS, rang, participants: tab.length, record: avant === null || tempsS < avant } };
  }

  /** @param {string} cle */
  meilleur(cle) {
    let best = null;
    for (const r of this.resultats) if (r.cle === cle && (best === null || r.tempsS < best)) best = r.tempsS;
    return best;
  }

  /** Meilleur temps de chaque pseudo, du plus rapide au plus lent. */
  classement() {
    /** @type {Map<string, { cle: string, tempsS: number, le: string, courses: number }>} */
    const best = new Map();
    for (const r of this.resultats) {
      const b = best.get(r.cle);
      if (!b) best.set(r.cle, { cle: r.cle, tempsS: r.tempsS, le: r.le, courses: 1 });
      else {
        b.courses++;
        if (r.tempsS < b.tempsS) Object.assign(b, { tempsS: r.tempsS, le: r.le });
      }
    }
    return [...best.values()].filter((b) => this.comptes.has(b.cle)).sort((a, b) => a.tempsS - b.tempsS || a.le.localeCompare(b.le));
  }

  /** Tableau public : les TOP premiers, et la ligne du joueur connecté. @param {unknown} [jeton] @param {number} [now] */
  scores(jeton, now = Date.now()) {
    const tab = this.classement();
    /** @param {(typeof tab)[number]} l @param {number} i */
    const ligne = (l, i) => ({ rang: i + 1, pseudo: this.comptes.get(l.cle)?.pseudo ?? '?', tempsS: l.tempsS, le: l.le, courses: l.courses });
    const c = jeton ? this.compte(jeton, now) : null;
    const i = c ? tab.findIndex((l) => l.cle === c.cle) : -1;
    return { top: tab.slice(0, TOP).map(ligne), moi: i >= 0 ? ligne(tab[i], i) : null, participants: tab.length };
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
    };
  }
}
