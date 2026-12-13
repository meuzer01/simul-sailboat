// @ts-check
/**
 * Accès au BACK-OFFICE (page /stats et routes /api/admin/…), demande de fab.
 *
 * Identifiant + mot de passe, envoyés par la page en « Authorization: Basic ».
 * Le mot de passe n'est jamais dans le dépôt : seul un hachage scrypt (avec sel)
 * est gardé sur le VPS, dans data/admin.json, écrit par admin-password.mjs
 * (lancé par le déploiement à partir du secret GitHub ADMIN_PASSWORD).
 * Sans ce fichier, le back-office reste fermé.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

/** @param {string} mdp @param {string} sel */
export function hacherAdmin(mdp, sel) {
  return crypto.scryptSync(mdp.normalize('NFC'), Buffer.from(sel, 'hex'), SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString('hex');
}

/** Fiche d'accès à enregistrer. @param {string} user @param {string} mdp */
export function ficheAdmin(user, mdp) {
  const sel = crypto.randomBytes(16).toString('hex');
  return { user, sel, hash: hacherAdmin(mdp, sel) };
}

/** @param {string} file @returns {{ user: string, sel: string, hash: string } | null} */
export function chargerAdmin(file) {
  try {
    const a = JSON.parse(fs.readFileSync(file, 'utf8'));
    return a && typeof a.user === 'string' && typeof a.sel === 'string' && typeof a.hash === 'string' ? a : null;
  } catch {
    return null;
  }
}

/**
 * Vrai si l'en-tête Authorization donne le bon identifiant et le bon mot de passe.
 * @param {{ user: string, sel: string, hash: string } | null} fiche
 * @param {unknown} header
 */
export function verifierAdmin(fiche, header) {
  if (!fiche || typeof header !== 'string') return false;
  const m = /^Basic\s+([A-Za-z0-9+/=]{1,400})$/i.exec(header);
  if (!m) return false;
  const txt = Buffer.from(m[1], 'base64').toString('utf8');
  const i = txt.indexOf(':');
  if (i < 0) return false;
  const user = txt.slice(0, i);
  const mdp = txt.slice(i + 1);
  if (mdp.length > 200) return false;
  const h = Buffer.from(hacherAdmin(mdp, fiche.sel), 'hex');
  const ref = Buffer.from(fiche.hash, 'hex');
  const okUser = crypto.timingSafeEqual(crypto.createHash('sha256').update(user).digest(), crypto.createHash('sha256').update(fiche.user).digest());
  return h.length === ref.length && crypto.timingSafeEqual(h, ref) && okUser;
}
