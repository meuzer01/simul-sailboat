// @ts-check
/**
 * Comptes et tableau des scores de la RÉGATE DU LAC (logique pure, testée).
 *
 * - Compte = e-mail + pseudo + mot de passe (+ info personnelle facultative). Le mot
 *   de passe n'est jamais stocké : seulement un hachage scrypt avec un sel aléatoire
 *   par compte. L'e-mail n'est jamais renvoyé par les routes publiques (back-office seulement).
 * - Validation de l'e-mail (interrupteur du back-office, désactivé par défaut) : un
 *   lien à usage unique est envoyé par ./mailer.mjs ; tant qu'elle est exigée, un
 *   compte non validé ne peut pas courir. Les comptes d'avant l'e-mail doivent
 *   l'ajouter (route /email) avant leur prochaine régate.
 * - Connexion = jeton aléatoire (gardé par le navigateur, localStorage). Côté
 *   serveur on ne garde que son empreinte SHA-256, valable JETON_DUREE_MS.
 * - Résultat = meilleur temps par pseudo dans le tableau ; chaque course est gardée.
 * Aucune adresse IP n'est enregistrée ici.
 */
import crypto from 'node:crypto';
import { BOTS, planifier, tempsBoost, tempsNormal } from './bots.mjs';
import { CHALLENGE, PARCOURS, VENT_ESSAI, classementChallenge, debutSemaine, places, pointsPlace, semaineA, tirerVent, VENT_PARCOURS } from './challenge.mjs';

export const PSEUDO_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,19}$/u;
export const MDP_MIN = 4;
export const MDP_MAX = 100;
export const JETON_DUREE_MS = 90 * 24 * 3600 * 1000;
/** Lien de validation de l'e-mail : valable 7 jours. */
export const LIEN_DUREE_MS = 7 * 24 * 3600 * 1000;
export const EMAIL_MAX = 254;
export const INFO_MAX = 300;
/**
 * Vérification SYNTAXIQUE seulement (demande de fab) : partie locale, @, domaine
 * avec au moins un point et une extension de 2 lettres ou plus.
 */
export const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*\.[A-Za-z]{2,}$/;
/** Temps de course acceptés (s) : en dessous, impossible sur ce parcours ; au-dessus, oublié en mer. */
export const TEMPS_MIN_S = 60;
export const TEMPS_MAX_S = 4 * 3600;
/** Handicap des temps courus en ×1 (demande de fab) : même nombre que src/regatta/speed.ts. */
export const HANDICAP_X1 = 0.035;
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

/** E-mail nettoyé (espaces retirés, minuscules), ou null s'il est mal formé. @param {unknown} x @returns {string | null} */
export function cleanEmail(x) {
  if (typeof x !== 'string') return null;
  const e = x.trim().toLowerCase();
  if (e.length > EMAIL_MAX || e.split('@')[0].length > 64 || e.includes('..') || e.startsWith('.') || e.split('@')[0].endsWith('.')) return null;
  return EMAIL_RE.test(e) ? e : null;
}

/** Info personnelle facultative : texte libre court, '' si absente. @param {unknown} x @returns {string | null} */
function cleanInfo(x) {
  if (x === undefined || x === null) return '';
  if (typeof x !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = x.normalize('NFC').replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return t.length <= INFO_MAX ? t : null;
}

const ERR_EMAIL = { status: 400, body: { erreur: 'Adresse e-mail mal formée (exemple : prenom.nom@exemple.fr).' } };
const ERR_INFO = { status: 400, body: { erreur: `Information personnelle : ${INFO_MAX} caractères au plus.` } };
const ERR_EMAIL_PRIS = { status: 409, body: { erreur: 'Un compte existe déjà avec cet e-mail. Connectez-vous (onglet « J’ai déjà un compte »).' } };

/** @param {unknown} x @returns {string | null} */
function cleanMdp(x) {
  return typeof x === 'string' && x.length >= MDP_MIN && x.length <= MDP_MAX ? x : null;
}

export class RegattaStore {
  /**
   * @param {{ comptes?: any[], jetons?: any[], resultats?: any[], semaines?: any[] }} [data]
   * @param {{ rand?: () => number, mailer?: { pret: () => boolean, envoyerValidation: (email: string, pseudo: string, lien: string) => Promise<boolean> | boolean }, siteUrl?: string }} [opts]
   *   rand : aléatoire du tirage du vent (tests) ; mailer : envoi des liens de validation (./mailer.mjs)
   */
  constructor(data = {}, opts = {}) {
    this.rand = opts.rand ?? (() => crypto.randomInt(0, 1 << 30) / (1 << 30));
    this.mailer = opts.mailer ?? { pret: () => false, envoyerValidation: () => false };
    this.siteUrl = (opts.siteUrl ?? 'https://simulboat.fmeuzeret.mmi-troyes.fr').replace(/\/$/, '');
    /**
     * @typedef {{ pseudo: string, sel: string, hash: string, creeLe: string, bot?: boolean,
     *   email?: string, info?: string, emailValide?: boolean, valideLe?: string,
     *   lien?: { h: string, expire: number } }} Compte
     */
    /** @type {Map<string, Compte>} */
    this.comptes = new Map();
    /** @type {Map<string, string>} e-mail → clé du compte */
    this.emails = new Map();
    for (const c of data.comptes ?? []) if (c && typeof c.pseudo === 'string') {
      this.comptes.set(pseudoKey(c.pseudo), c);
      if (typeof c.email === 'string') this.emails.set(c.email, pseudoKey(c.pseudo));
    }
    /** Interrupteur du back-office : validation de l'e-mail exigée avant de courir. */
    this.validationEmail = /** @type {any} */ (data).validationEmail === true;
    /** @type {Map<string, { cle: string, expire: number }>} empreinte du jeton → compte */
    this.jetons = new Map();
    for (const j of data.jetons ?? []) if (j && typeof j.h === 'string') this.jetons.set(j.h, { cle: j.cle, expire: j.expire });
    /** @type {{ cle: string, tempsS: number, le: string, semaine: number, vitesse?: number, tempsReelS?: number }[]} tempsS toujours en équivalent ×2 */
    this.resultats = Array.isArray(data.resultats)
      ? data.resultats
          .filter((r) => r && typeof r.cle === 'string')
          // Résultats d'avant le challenge : semaine déduite de la date.
          .map((r) => (Number.isInteger(r.semaine) ? r : { ...r, semaine: semaineA(Date.parse(r.le)) }))
      : [];
    /** @type {Map<number, { n: number, dirDeg: number, forceKmh: number, parcours?: string, tireLe: string }>} vent et type de régate de chaque semaine (sans `parcours` : classique) */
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
    /** Type de régate des prochaines courses, choisi dans le back-office. */
    const pp = /** @type {any} */ (data).parcoursProchain;
    this.parcoursProchain = PARCOURS.includes(pp) ? pp : 'classique';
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
    const email = cleanEmail(b.email);
    if (!email) return ERR_EMAIL;
    const pseudo = cleanPseudo(b.pseudo);
    if (!pseudo) return { status: 400, body: { erreur: 'Pseudo : 2 à 20 caractères (lettres, chiffres, espace, - _ . \').' } };
    const mdp = cleanMdp(b.motDePasse);
    if (!mdp) return { status: 400, body: { erreur: `Mot de passe : au moins ${MDP_MIN} caractères.` } };
    const info = cleanInfo(b.info);
    if (info === null) return ERR_INFO;
    const cle = pseudoKey(pseudo);
    if (this.comptes.has(cle)) return { status: 409, body: { erreur: 'Ce pseudo est déjà pris. Connectez-vous ou choisissez-en un autre.' } };
    if (this.emails.has(email)) return ERR_EMAIL_PRIS;
    if (this.comptes.size >= MAX_COMPTES) return { status: 503, body: { erreur: 'Inscriptions fermées pour le moment.' } };
    const sel = crypto.randomBytes(16).toString('hex');
    this.comptes.set(cle, { pseudo, email, info, emailValide: false, sel, hash: hacher(mdp, sel), creeLe: new Date(now).toISOString() });
    this.emails.set(email, cle);
    this.dirty = true;
    if (this.validationEmail) this.envoyerLien(cle, now);
    return { status: 201, body: { pseudo, jeton: this.nouveauJeton(cle, now), ...this.etat(cle) } };
  }

  /**
   * Ce que le joueur doit encore faire avant de courir (jamais l'e-mail lui-même).
   * @param {string} cle
   */
  etat(cle) {
    const c = this.comptes.get(cle);
    const emailManquant = !c?.email;
    const aValider = !emailManquant && this.validationEmail && !c?.emailValide;
    return { emailManquant, aValider, peutCourir: !emailManquant && !aValider };
  }

  /**
   * Crée un lien de validation (empreinte seule gardée) et l'envoie, si un envoi
   * d'e-mail est configuré. Renvoie vrai si l'envoi est parti.
   * @param {string} cle @param {number} now
   */
  envoyerLien(cle, now) {
    const c = this.comptes.get(cle);
    if (!c?.email || !this.mailer.pret()) return false;
    const jeton = crypto.randomBytes(24).toString('base64url');
    c.lien = { h: sha256(jeton), expire: now + LIEN_DUREE_MS };
    this.dirty = true;
    const lien = `${this.siteUrl}/api/regate/valider?jeton=${jeton}`;
    Promise.resolve(this.mailer.envoyerValidation(c.email, c.pseudo, lien)).catch((e) => console.error('Envoi du lien de validation :', e));
    return true;
  }

  /**
   * Clic sur le lien reçu par e-mail.
   * @param {unknown} jeton @param {number} now
   * @returns {{ ok: boolean, pseudo?: string }}
   */
  valider(jeton, now) {
    if (typeof jeton !== 'string' || jeton.length < 16 || jeton.length > 100) return { ok: false };
    const h = sha256(jeton);
    for (const c of this.comptes.values()) {
      if (c.lien?.h !== h) continue;
      if (c.lien.expire < now) return { ok: false };
      delete c.lien;
      c.emailValide = true;
      c.valideLe = new Date(now).toISOString();
      this.dirty = true;
      return { ok: true, pseudo: c.pseudo };
    }
    return { ok: false };
  }

  /**
   * Joueur connecté : renvoyer le lien de validation.
   * @param {unknown} jeton @param {number} now
   */
  renvoyerLien(jeton, now) {
    const c = this.compte(jeton, now);
    if (!c) return { status: 401, body: { erreur: 'Connexion expirée : reconnectez-vous.' } };
    const e = this.etat(c.cle);
    if (!e.aValider) return { status: 200, body: { envoye: false, ...e } };
    if (!this.envoyerLien(c.cle, now)) return { status: 503, body: { erreur: 'L’envoi d’e-mails n’est pas encore disponible.' } };
    return { status: 200, body: { envoye: true, ...e } };
  }

  /**
   * Compte d'avant l'e-mail (ou e-mail à corriger tant qu'il n'est pas validé) :
   * le joueur connecté donne son e-mail, et s'il veut son info personnelle.
   * @param {unknown} jeton @param {unknown} body @param {number} now
   */
  ajouterEmail(jeton, body, now) {
    const c = this.compte(jeton, now);
    if (!c) return { status: 401, body: { erreur: 'Connexion expirée : reconnectez-vous.' } };
    const b = /** @type {any} */ (body ?? {});
    const email = cleanEmail(b.email);
    if (!email) return ERR_EMAIL;
    const info = cleanInfo(b.info);
    if (info === null) return ERR_INFO;
    const compte = /** @type {Compte} */ (this.comptes.get(c.cle));
    if (compte.emailValide && compte.email !== email) return { status: 409, body: { erreur: 'Votre e-mail est déjà validé : il ne peut plus être changé ici.' } };
    const autre = this.emails.get(email);
    if (autre && autre !== c.cle) return ERR_EMAIL_PRIS;
    if (compte.email && compte.email !== email) this.emails.delete(compte.email);
    const change = compte.email !== email;
    compte.email = email;
    this.emails.set(email, c.cle);
    if (b.info !== undefined) compte.info = info;
    if (change) {
      compte.emailValide = false;
      delete compte.lien;
    }
    this.dirty = true;
    if (change && this.validationEmail) this.envoyerLien(c.cle, now);
    return { status: 200, body: { pseudo: compte.pseudo, ...this.etat(c.cle) } };
  }

  /**
   * Back-office : exiger ou non la validation de l'e-mail. Refusé tant qu'aucun
   * envoi d'e-mail n'est configuré (sinon plus personne ne pourrait courir).
   * @param {unknown} on
   */
  reglerValidationEmail(on) {
    if (typeof on !== 'boolean') return { status: 400, body: { erreur: 'actif : true ou false.' } };
    if (on && !this.mailer.pret()) {
      return { status: 409, body: { erreur: 'Aucun envoi d’e-mail n’est encore configuré sur le serveur : la validation ne peut pas être activée.' } };
    }
    if (on !== this.validationEmail) {
      this.validationEmail = on;
      this.dirty = true;
    }
    return { status: 200, body: { actif: this.validationEmail, envoiPret: this.mailer.pret() } };
  }

  /** @param {unknown} body @param {number} now */
  connexion(body, now) {
    const b = /** @type {any} */ (body ?? {});
    const refus = { status: 401, body: { erreur: 'Pseudo ou mot de passe incorrect.' } };
    if (typeof b.pseudo !== 'string' || typeof b.motDePasse !== 'string' || b.motDePasse.length > MDP_MAX) return refus;
    // Le champ accepte le pseudo ou l'e-mail du compte.
    const id = b.pseudo.trim();
    const cleEmail = id.includes('@') ? this.emails.get(id.toLowerCase()) : undefined;
    const c = this.comptes.get(cleEmail ?? pseudoKey(id));
    if (!c || c.bot || !c.sel) return refus;
    const h = Buffer.from(hacher(b.motDePasse, c.sel), 'hex');
    const ref = Buffer.from(c.hash, 'hex');
    if (h.length !== ref.length || !crypto.timingSafeEqual(h, ref)) return refus;
    const cle = pseudoKey(c.pseudo);
    return { status: 200, body: { pseudo: c.pseudo, jeton: this.nouveauJeton(cle, now), ...this.etat(cle) } };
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
    const e = this.etat(c.cle);
    if (e.emailManquant) return { status: 403, body: { erreur: 'Ajoutez votre e-mail à votre compte pour que vos temps comptent.', ...e } };
    if (e.aValider) return { status: 403, body: { erreur: 'Validez votre e-mail (lien reçu par e-mail) pour que vos temps comptent.', ...e } };
    // Couru en ×1 : tout est enregistré et classé en équivalent ×2 (moitié du temps, plus le handicap).
    const vitesse = /** @type {any} */ (body ?? {}).vitesse ?? 2;
    if (vitesse !== 1 && vitesse !== 2) return { status: 400, body: { erreur: 'Vitesse de régate : 1 ou 2.' } };
    const reel = /** @type {any} */ (body ?? {}).tempsS;
    const t = vitesse === 1 && typeof reel === 'number' ? (reel / 2) * (1 + HANDICAP_X1) : reel;
    if (typeof t !== 'number' || !Number.isFinite(t) || t < TEMPS_MIN_S || t > TEMPS_MAX_S) {
      return { status: 400, body: { erreur: 'Temps de course invalide.' } };
    }
    const semaine = this.semaine(now).n;
    const demandee = /** @type {any} */ (body ?? {}).semaine;
    if (Number.isInteger(demandee) && demandee !== semaine) {
      return { status: 409, body: { erreur: 'La régate de la semaine a changé pendant votre course (nouvelle course le lundi à 4 h) : temps non compté.' } };
    }
    // Onglet ouvert avant un changement de type de régate : le temps d'un autre parcours ne compte pas.
    const parcours = this.semaine(now).parcours ?? 'classique';
    if ((/** @type {any} */ (body ?? {}).parcours ?? 'classique') !== parcours) {
      return { status: 409, body: { erreur: 'Ce n’est pas le parcours de la semaine : temps non compté. Rechargez la page.' } };
    }
    const avant = this.meilleur(c.cle, semaine);
    const tempsS = Math.round(t * 10) / 10;
    this.resultats.push({ cle: c.cle, tempsS, le: new Date(now).toISOString(), semaine, ...(vitesse === 1 ? { vitesse, tempsReelS: Math.round(reel * 10) / 10 } : {}) });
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
          : VENT_PARCOURS[this.parcoursProchain] ?? tirerVent((prec ?? VENT_ESSAI).dirDeg, this.rand);
      const parcours = k === 0 ? 'classique' : this.parcoursProchain;
      this.semaines.set(k, { n: k, ...vent, parcours, tireLe: new Date(now).toISOString() });
      this.dirty = true;
    }
    return /** @type {{ n: number, dirDeg: number, forceKmh: number, parcours?: string, tireLe: string }} */ (this.semaines.get(n));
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
      const t = r.boost ? tempsBoost(temps, this.rand) : tempsNormal(temps, this.rand, w.parcours);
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
   * Back-office : type de régate des prochaines courses, pris à chaque reset du
   * lundi jusqu'au prochain changement. La course en cours ne change pas.
   * @param {unknown} body
   */
  reglerParcoursProchain(body) {
    const p = /** @type {any} */ (body ?? {}).parcours;
    if (!PARCOURS.includes(p)) return { status: 400, body: { erreur: `Type de régate : ${PARCOURS.join(', ')}.` } };
    this.parcoursProchain = p;
    this.dirty = true;
    return { status: 200, body: { parcours: p } };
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
      semaines: [...this.semaines.values()].sort((a, b) => a.n - b.n).map((x) => ({ n: x.n, dirDeg: x.dirDeg, forceKmh: x.forceKmh, parcours: x.parcours ?? 'classique' })),
      ventProchain: { ...this.ventProchain, n: w.n + 1, debut: new Date(debutSemaine(w.n + 1)).toISOString() },
      parcoursProchain: this.parcoursProchain,
      validationEmail: { actif: this.validationEmail, envoiPret: this.mailer.pret() },
      // Back-office seulement (privé) : l'e-mail n'apparaît dans aucune route publique.
      listeComptes: [...this.comptes.values()]
        .filter((c) => !c.bot)
        .sort((a, b) => b.creeLe.localeCompare(a.creeLe))
        .map((c) => ({ pseudo: c.pseudo, email: c.email ?? null, info: c.info ?? '', creeLe: c.creeLe, emailValide: !!c.emailValide })),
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
    const lignesChal = chal.map((l, k) => ({
      rang: l.rang,
      pseudo: pseudo(l.cle),
      points: l.points,
      courues: l.courues,
      // Envoyé seulement s'il départage : un voisin du classement a le même total de points.
      tempsCumuleS: chal[k - 1]?.points === l.points || chal[k + 1]?.points === l.points ? l.tempsCumuleS : null,
      parCourse: l.parCourse,
    }));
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
        parcours: w.parcours ?? 'classique',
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
      parcoursProchain: this.parcoursProchain,
      validationEmail: this.validationEmail,
    };
  }
}
