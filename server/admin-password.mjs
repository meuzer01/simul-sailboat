// @ts-check
/**
 * Enregistre l'accès au back-office : lit le mot de passe sur l'entrée standard
 * (jamais en argument, pour qu'il n'apparaisse pas dans la liste des processus)
 * et écrit son hachage dans data/admin.json.
 *
 *   printf '%s' "$MOT_DE_PASSE" | node admin-password.mjs admin [chemin/admin.json]
 */
import fs from 'node:fs';
import path from 'node:path';
import { ficheAdmin } from './adminAuth.mjs';

const user = process.argv[2] ?? 'admin';
const file = path.resolve(process.argv[3] ?? path.join(path.dirname(new URL(import.meta.url).pathname), 'data', 'admin.json'));
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const mdp = Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '');
if (mdp.length < 6) {
  console.error('Mot de passe trop court (6 caractères au moins) : rien écrit.');
  process.exit(1);
}
fs.mkdirSync(path.dirname(file), { recursive: true });
fs.writeFileSync(file, JSON.stringify(ficheAdmin(user, mdp)), { mode: 0o600 });
console.log(`Accès au back-office enregistré pour « ${user} » dans ${file}`);
