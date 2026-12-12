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
 *   GET  /api/stats         tableau de bord (JSON) pour la page /stats
 *   GET  /api/health        → ok
 *
 * Données : un fichier JSON (STATS_DATA, défaut ./data/stats.json), réécrit
 * au plus toutes les 5 s par renommage atomique. Variables : PORT (8787),
 * HOST (127.0.0.1), STATS_DATA.
 *
 * Abus : corps ≤ 4 Ko ; par IP 20 parties/heure et 60 envois/10 min ; au plus
 * 3000 nouvelles parties par heure au total. L'IP ne sert qu'au limiteur en
 * mémoire : elle n'est jamais écrite.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { StatsStore, RateLimiter } from './statsStore.mjs';

const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA = path.resolve(process.env.STATS_DATA ?? path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'stats.json'));
const MAX_BODY = 4096;
const FLUSH_MS = 5000;

const startsPerIp = new RateLimiter(20, 3600_000);
const postsPerIp = new RateLimiter(60, 600_000);
const startsGlobal = new RateLimiter(3000, 3600_000);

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

function flush() {
  if (!store.dirty) return;
  store.dirty = false;
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  const tmp = `${DATA}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, DATA);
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
}, FLUSH_MS).unref();

/** @param {http.IncomingMessage} req */
function clientKey(req) {
  // Apache ajoute X-Forwarded-For ; la dernière valeur est celle qu'il a vue.
  const xff = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim();
  return xff || req.socket.remoteAddress || '?';
}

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

const server = http.createServer(async (req, res) => {
  const url = (req.url ?? '').split('?')[0];
  const now = Date.now();
  try {
    if (req.method === 'GET' && url === '/api/health') return reply(res, 200, { ok: true });
    if (req.method === 'GET' && (url === '/api/stats' || url === '/api/stats/')) return reply(res, 200, store.dashboard(now));
    if (req.method === 'POST' && (url === '/api/stats/start' || url === '/api/stats/update')) {
      const ip = clientKey(req);
      if (!postsPerIp.allow(ip, now)) return reply(res, 429);
      if (url.endsWith('/start') && (!startsPerIp.allow(ip, now) || !startsGlobal.allow('*', now))) return reply(res, 429);
      const body = await readJson(req);
      const ok = url.endsWith('/start') ? store.start(body, now) : store.update(body, now);
      return reply(res, ok ? 204 : 400);
    }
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
