#!/usr/bin/env node
// @ts-check
/**
 * Petit service HTTP des statistiques anonymes de simulboat. Sans dépendance
 * (Node ≥ 18). Écoute en local seulement ; Apache le publie sous /api/ :
 *
 *   ProxyPass        /api/ http://127.0.0.1:8787/api/
 *   ProxyPassReverse /api/ http://127.0.0.1:8787/api/
 *
 *   POST /api/stats/start   { id, v, windKmh, windFromDeg }       → 204
 *   POST /api/stats/update  { id, v, final, summary }             → 204
 *   GET  /api/stats         tableau de bord (JSON) pour la page /stats  (back-office : Authorization Basic)
 *   GET  /api/admin/moi, GET /api/admin/regate[?semaine=n], POST /api/admin/robots/mode { mode },
 *   POST /api/admin/robots/temps { pseudo, tempsS }  (back-office, voir adminAuth.mjs)
 *   GET  /api/health        → ok
 *
 * Régate du lac (comptes et tableau des scores, server/regattaStore.mjs) :
 *   POST /api/regate/inscription  { email, pseudo, motDePasse, info? } → 201 { pseudo, jeton, emailManquant, aValider, peutCourir }
 *   POST /api/regate/connexion    { pseudo (ou e-mail), motDePasse } → 200 { pseudo, jeton, …état }
 *   GET  /api/regate/moi          (Authorization: Bearer <jeton>) → { pseudo, …état }
 *   POST /api/regate/email        (Bearer) { email, info? } → 200 { pseudo, …état } (comptes d'avant l'e-mail)
 *   POST /api/regate/lien         (Bearer) → renvoie le lien de validation (si un envoi d'e-mail est configuré)
 *   GET  /api/regate/valider?jeton=… → 303 vers /?compte=valide (ou lien-invalide)
 *   POST /api/admin/validation-email { actif } (back-office)
 *   POST /api/regate/deconnexion  (Bearer) → 204
 *   POST /api/regate/resultat     (Bearer) { tempsS, semaine? } → 201 { …, semaine } ; 409 si la semaine a changé
 *   GET  /api/regate/scores[?semaine=n] (Bearer facultatif) → { challenge, semaine (vent, dates), top, moi,
 *                                  participants, classement (challenge The Frenchy Sailor Cup 2026) }
 *   Données : REGATE_DATA (défaut ./data/regate.json), sans adresse IP.
 *
 * Données : un fichier JSON (STATS_DATA, défaut ./data/stats.json), réécrit
 * au plus toutes les 5 s par renommage atomique. Variables : PORT (8787),
 * HOST (127.0.0.1), STATS_DATA.
 *
 * Abus : corps ≤ 4 Ko ; par IP 20 parties/heure et 60 envois/10 min ; au plus
 * 3000 nouvelles parties par heure au total.
 *
 * IP : l'adresse complète du joueur est enregistrée avec chaque partie (demande
 * de fab). X-Forwarded-For n'est cru que si la connexion vient d'Apache en local
 * (127.0.0.1 / ::1) ; on prend alors sa DERNIÈRE valeur, celle qu'Apache a ajoutée.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { StatsStore, RateLimiter, clientIp } from './statsStore.mjs';
import { RegattaStore } from './regattaStore.mjs';
import { SettingsStore } from './settingsStore.mjs';
import { PiloteStore } from './piloteStore.mjs';
import { chargerAdmin, verifierAdmin } from './adminAuth.mjs';
import { mailer } from './mailer.mjs';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA = path.resolve(process.env.STATS_DATA ?? path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'stats.json'));
const REGATE_DATA = path.resolve(process.env.REGATE_DATA ?? path.join(path.dirname(DATA), 'regate.json'));
const SETTINGS_DATA = path.resolve(process.env.SETTINGS_DATA ?? path.join(path.dirname(DATA), 'reglages.json'));
const PILOTE_DATA = path.resolve(process.env.PILOTE_DATA ?? path.join(path.dirname(DATA), 'pilote.json'));
const ADMIN_FILE = path.resolve(process.env.ADMIN_FILE ?? path.join(path.dirname(DATA), 'admin.json'));
const MAX_BODY = 4096;
const FLUSH_MS = 5000;

const startsPerIp = new RateLimiter(20, 3600_000);
const postsPerIp = new RateLimiter(60, 600_000);
const startsGlobal = new RateLimiter(3000, 3600_000);
// Régate : essais de connexion et inscriptions limités par IP (mots de passe devinés, comptes en masse).
const authPerIp = new RateLimiter(30, 600_000);
const signupsPerIp = new RateLimiter(10, 3600_000);
const resultsPerIp = new RateLimiter(30, 3600_000);
// Back-office : mots de passe faux limités par IP.
const adminFailsPerIp = new RateLimiter(20, 600_000);

function load() {
  try {
    const json = JSON.parse(fs.readFileSync(DATA, 'utf8'));
    return new StatsStore(Array.isArray(json.sessions) ? json.sessions : []);
  } catch (e) {
    if (/** @type {any} */ (e).code !== 'ENOENT') console.error('Lecture impossible, on repart de zéro :', e);
    return new StatsStore();
  }
}

const store = load();
console.log(`simulboat-stats : ${store.byId.size} parties chargées depuis ${DATA}`);

function loadRegatta() {
  try {
    return new RegattaStore(JSON.parse(fs.readFileSync(REGATE_DATA, 'utf8')), { mailer, siteUrl: process.env.SITE_URL });
  } catch (e) {
    if (/** @type {any} */ (e).code !== 'ENOENT') console.error('Régate : lecture impossible, on repart de zéro :', e);
    return new RegattaStore({}, { mailer, siteUrl: process.env.SITE_URL });
  }
}
const regatta = loadRegatta();
console.log(`simulboat-stats : ${regatta.comptes.size} comptes de régate chargés depuis ${REGATE_DATA}`);

function loadSettings() {
  try {
    return new SettingsStore(JSON.parse(fs.readFileSync(SETTINGS_DATA, 'utf8')));
  } catch (e) {
    if (/** @type {any} */ (e).code !== 'ENOENT') console.error('Réglages : lecture impossible, valeurs par défaut :', e);
    return new SettingsStore();
  }
}
const settings = loadSettings();

function loadPilote() {
  try {
    return new PiloteStore(JSON.parse(fs.readFileSync(PILOTE_DATA, 'utf8')));
  } catch (e) {
    if (/** @type {any} */ (e).code !== 'ENOENT') console.error('Pilote : lecture impossible, on repart de zéro :', e);
    return new PiloteStore();
  }
}
const pilote = loadPilote();

/** @param {{ dirty: boolean }} st @param {string} file */
function writeStore(st, file) {
  if (!st.dirty) return;
  st.dirty = false;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(st));
  fs.renameSync(tmp, file);
}
function flush() {
  writeStore(store, DATA);
  writeStore(regatta, REGATE_DATA);
  writeStore(settings, SETTINGS_DATA);
  writeStore(pilote, PILOTE_DATA);
}
setInterval(() => {
  try {
    flush();
  } catch (e) {
    console.error('Écriture impossible :', e);
  }
  const now = Date.now();
  startsPerIp.sweep(now);
  postsPerIp.sweep(now);
  authPerIp.sweep(now);
  signupsPerIp.sweep(now);
  resultsPerIp.sweep(now);
  adminFailsPerIp.sweep(now);
  regatta.sweep(now);
  regatta.robots(now); // lundi 4 h : vent de la nouvelle semaine tiré, puis temps des robots, même sans visiteur
}, FLUSH_MS).unref();


/** @param {http.ServerResponse} res @param {number} code @param {unknown} [body] */
function reply(res, code, body) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  if (body === undefined) {
    res.writeHead(code).end();
  } else {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
  }
}

/** @param {http.IncomingMessage} req @returns {Promise<unknown>} */
function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    /** @type {Buffer[]} */
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('trop gros'), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('JSON invalide'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

/** @param {http.IncomingMessage} req */
function bearer(req) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization ?? ''));
  return m ? m[1] : undefined;
}

/**
 * Routes de la régate du lac.
 * @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {string} url @param {number} now
 */
async function handleRegatta(req, res, url, now) {
  const route = url.slice('/api/regate/'.length).replace(/\/$/, '');
  const ip = clientIp(req);
  if (req.method === 'GET' && route === 'scores') {
    const q = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('semaine');
    return reply(res, 200, regatta.scores(bearer(req), now, q !== null && /^\d{1,3}$/.test(q) ? Number(q) : undefined));
  }
  if (req.method === 'GET' && route === 'moi') {
    const c = regatta.compte(bearer(req), now);
    return c ? reply(res, 200, { pseudo: c.pseudo, ...regatta.etat(c.cle) }) : reply(res, 401, { erreur: 'Non connecté.' });
  }
  if (req.method === 'GET' && route === 'valider') {
    // Lien reçu par e-mail : on valide puis on renvoie vers le jeu, qui affiche le résultat.
    const q = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('jeton');
    const r = regatta.valider(q, now);
    res.writeHead(303, { Location: r.ok ? '/?compte=valide' : '/?compte=lien-invalide', 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (req.method !== 'POST') return reply(res, 404);
  if (route === 'inscription' || route === 'connexion') {
    if (!authPerIp.allow(ip, now)) return reply(res, 429, { erreur: 'Trop d’essais : réessayez dans quelques minutes.' });
    if (route === 'inscription' && !signupsPerIp.allow(ip, now)) return reply(res, 429, { erreur: 'Trop d’inscriptions depuis cette connexion.' });
    const body = await readJson(req);
    const r = route === 'inscription' ? regatta.inscription(body, now) : regatta.connexion(body, now);
    return reply(res, r.status, r.body);
  }
  if (route === 'email') {
    if (!authPerIp.allow(ip, now)) return reply(res, 429, { erreur: 'Trop d’essais : réessayez dans quelques minutes.' });
    const r = regatta.ajouterEmail(bearer(req), await readJson(req), now);
    return reply(res, r.status, r.body);
  }
  if (route === 'lien') {
    if (!signupsPerIp.allow(ip, now)) return reply(res, 429, { erreur: 'Trop de demandes : réessayez plus tard.' });
    const r = regatta.renvoyerLien(bearer(req), now);
    return reply(res, r.status, r.body);
  }
  if (route === 'deconnexion') {
    regatta.deconnexion(bearer(req));
    return reply(res, 204);
  }
  if (route === 'resultat') {
    if (!resultsPerIp.allow(ip, now)) return reply(res, 429, { erreur: 'Trop de résultats envoyés.' });
    const body = await readJson(req);
    const r = regatta.resultat(bearer(req), body, now);
    return reply(res, r.status, r.body);
  }
  return reply(res, 404);
}

/**
 * Back-office (page /stats) : identifiant et mot de passe obligatoires.
 * Fiche relue à chaque requête : un nouveau mot de passe compte sans redémarrage.
 * @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {number} now
 * @returns {boolean} vrai si l'accès est accordé (sinon la réponse est déjà envoyée)
 */
function admis(req, res, now) {
  const ip = clientIp(req);
  const fiche = chargerAdmin(ADMIN_FILE);
  if (!fiche) {
    reply(res, 503, { erreur: 'Back-office pas encore configuré sur le serveur.' });
    return false;
  }
  if (adminFailsPerIp.blocked(ip, now)) {
    reply(res, 429, { erreur: 'Trop d’essais : réessayez dans quelques minutes.' });
    return false;
  }
  if (verifierAdmin(fiche, req.headers.authorization)) return true;
  if (!adminFailsPerIp.allow(ip, now)) {
    reply(res, 429, { erreur: 'Trop d’essais : réessayez dans quelques minutes.' });
    return false;
  }
  reply(res, 401, { erreur: 'Identifiant ou mot de passe incorrect.' });
  return false;
}

/** Routes du back-office. @param {http.IncomingMessage} req @param {http.ServerResponse} res @param {string} url @param {number} now */
async function handleAdmin(req, res, url, now) {
  if (!admis(req, res, now)) return;
  const route = url.slice('/api/admin/'.length).replace(/\/$/, '');
  if (req.method === 'GET' && route === 'moi') return reply(res, 204);
  if (req.method === 'GET' && route === 'regate') {
    const q = new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('semaine');
    return reply(res, 200, regatta.admin(now, q !== null && /^\d{1,3}$/.test(q) ? Number(q) : undefined));
  }
  if (req.method === 'POST' && route === 'robots/mode') {
    const r = regatta.modeRobots(/** @type {any} */ (await readJson(req))?.mode, now);
    return reply(res, r.status, r.body);
  }
  if (req.method === 'POST' && route === 'vent') {
    const r = regatta.reglerVentProchain(await readJson(req));
    return reply(res, r.status, r.body);
  }
  if (req.method === 'POST' && route === 'parcours') {
    const r = regatta.reglerParcoursProchain(await readJson(req));
    return reply(res, r.status, r.body);
  }
  if (req.method === 'POST' && route === 'validation-email') {
    const r = regatta.reglerValidationEmail(/** @type {any} */ (await readJson(req))?.actif);
    return reply(res, r.status, r.body);
  }
  if (route === 'reglages') {
    if (req.method === 'GET') return reply(res, 200, settings.public());
    if (req.method === 'POST') {
      const r = settings.regler(await readJson(req));
      return reply(res, r.status, r.body);
    }
  }
  if (req.method === 'POST' && route === 'robots/temps') {
    const r = regatta.tempsRobot(await readJson(req), now);
    return reply(res, r.status, r.body);
  }
  return reply(res, 404);
}

/** Temps enregistrés (arrivées valables) par pseudo, depuis toujours, d'après les scores de régate. */
function timesByPlayer() {
  /** @type {Record<string, number>} */
  const out = {};
  for (const r of regatta.resultats) {
    const pseudo = regatta.comptes.get(r.cle)?.pseudo;
    if (pseudo) out[pseudo] = (out[pseudo] ?? 0) + 1;
  }
  return out;
}

const server = http.createServer(async (req, res) => {
  const url = (req.url ?? '').split('?')[0];
  const now = Date.now();
  try {
    if (req.method === 'GET' && url === '/api/health') return reply(res, 200, { ok: true });
    // Réglages décidés dans le back-office, lus par le jeu au démarrage (mouettes…).
    if (req.method === 'GET' && (url === '/api/reglages' || url === '/api/reglages/')) return reply(res, 200, settings.public());
    if (req.method === 'GET' && (url === '/api/stats' || url === '/api/stats/')) {
      if (admis(req, res, now)) reply(res, 200, { ...store.dashboard(now), timesByPlayer: timesByPlayer(), pilote: pilote.dashboard(now) });
      return;
    }
    if (url.startsWith('/api/admin/')) return await handleAdmin(req, res, url, now);
    if (req.method === 'POST' && (url === '/api/stats/start' || url === '/api/stats/update')) {
      const ip = clientIp(req);
      if (!postsPerIp.allow(ip, now)) return reply(res, 429);
      if (url.endsWith('/start') && (!startsPerIp.allow(ip, now) || !startsGlobal.allow('*', now))) return reply(res, 429);
      const body = await readJson(req);
      // Pseudo du joueur : seulement si son jeton de régate est valide (le jeton n'est jamais stocké ici).
      const pseudo = regatta.compte(/** @type {any} */ (body)?.jeton, now)?.pseudo ?? '';
      const ok = url.endsWith('/start') ? store.start(body, now, ip, pseudo) : store.update(body, now, pseudo);
      return reply(res, ok ? 204 : 400);
    }
    // Appli Pilote : connexion et durée de chaque visite (POST /api/pilote/visite { id, durationS, final, startedAt?, late? }).
    if (req.method === 'POST' && url === '/api/pilote/visite') {
      const ip = clientIp(req);
      if (!postsPerIp.allow(ip, now)) return reply(res, 429);
      return reply(res, pilote.visit(await readJson(req), now, ip) ? 204 : 400);
    }
    if (url.startsWith('/api/regate/')) return await handleRegatta(req, res, url, now);
    return reply(res, 404);
  } catch (e) {
    return reply(res, /** @type {any} */ (e).status ?? 500);
  }
});
server.requestTimeout = 10_000;
server.headersTimeout = 5_000;
server.listen(PORT, HOST, () => console.log(`simulboat-stats : http://${HOST}:${PORT}/api/stats`));

function stop() {
  try {
    flush();
  } finally {
    process.exit(0);
  }
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
