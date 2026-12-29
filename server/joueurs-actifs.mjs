// Compte les parties en cours (résumé reçu il y a moins de 5 min, partie non fermée).
// Lancé par le workflow de déploiement sur le VPS : `ssh … 'node -' < server/joueurs-actifs.mjs`.
// Lecture seule. Affiche le nombre de parties actives (0 si le fichier n'existe pas).
import fs from 'node:fs';
import os from 'node:os';

const file = process.env.STATS_DATA ?? `${os.homedir()}/simulboat-stats/data/stats.json`;
const ACTIVE_MS = 5 * 60 * 1000;
let n = 0;
try {
  const now = Date.now();
  const d = JSON.parse(fs.readFileSync(file, 'utf8'));
  n = (d.sessions ?? []).filter((s) => !s.ended && now - Date.parse(s.updatedAt ?? s.startedAt) < ACTIVE_MS).length;
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
console.log(n);
