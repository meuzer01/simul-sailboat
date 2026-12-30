// @ts-check
/**
 * CONCURRENTS ROBOTS du challenge (demande de fab, logique pure, testée).
 *
 * Trois pseudos qui ne naviguent pas : le service écrit directement leurs
 * temps dans le tableau de la semaine, pour motiver les joueurs.
 * - Chaque semaine, chaque robot a 2 à 4 « régates » à des instants tirés au
 *   hasard entre le lundi (après le reset de 4 h) et le samedi 23 h (heure de Paris).
 * - Temps d'une régate : tiré entre le 1er et le 8e temps de la semaine à cet
 *   instant (sans jamais battre le 1er). Peu de temps au tableau : voir tempsNormal.
 * - Mi-semaine (du mercredi midi au jeudi soir), un robot tiré au sort bat le
 *   meilleur temps de la semaine de 2 à 7 s.
 * Leurs comptes n'ont pas de mot de passe : impossible de s'y connecter.
 */
import { CHALLENGE, heureParis } from './challenge.mjs';

export const BOTS = ['marinDu77', 'Erwan29', 'morbihanpower'];
export const BOT_REGATES_MIN = 2;
export const BOT_REGATES_MAX = 4;
/** Le boost bat le meilleur temps de 2 à 7 s. */
export const BOOST_MIN_S = 2;
export const BOOST_MAX_S = 7;
/** Temps tirés « entre le 1er et le 8e ». */
export const RANG_MAX = 8;
/** Aucun temps de joueur dans la semaine : temps plausible du parcours (13 à 17 min). */
export const TEMPS_DEFAUT_S = [780, 1020];
/** Un seul temps au tableau : on reste dans les 90 s derrière lui. */
export const ECART_SEUL_S = 90;

/** Instant UTC d'un jour de la semaine k (0 = lundi) à une heure de Paris. @param {number} n @param {number} jour @param {number} h */
export function instantSemaine(n, jour, h) {
  const { y, m, d } = CHALLENGE.debut;
  const date = new Date(Date.UTC(y, m - 1, d) + ((n - 1) * 7 + jour) * 24 * 3600_000);
  return heureParis(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), h);
}

/**
 * Programme d'une semaine : instants des régates de chaque robot et du boost.
 * Rien avant `now` (service lancé en cours de semaine).
 * @param {number} n @param {number} now @param {() => number} rand
 * @returns {{ pseudo: string, at: number, boost?: true }[]}
 */
export function planifier(n, now, rand) {
  const debut = Math.max(now, instantSemaine(n, 0, 6)); // lundi 6 h
  const fin = instantSemaine(n, 5, 23); // samedi 23 h
  /** @type {{ pseudo: string, at: number, boost?: true }[]} */
  const plan = [];
  if (fin <= debut) return plan;
  const entre = (/** @type {number} */ a, /** @type {number} */ b) => Math.round(a + rand() * (b - a));
  for (const pseudo of BOTS) {
    const k = BOT_REGATES_MIN + Math.min(BOT_REGATES_MAX - BOT_REGATES_MIN, Math.floor(rand() * (BOT_REGATES_MAX - BOT_REGATES_MIN + 1)));
    for (let i = 0; i < k; i++) plan.push({ pseudo, at: entre(debut, fin) });
  }
  // Boost du milieu de semaine : mercredi midi → jeudi 22 h (ou dès que possible si c'est passé).
  let b0 = Math.max(now, instantSemaine(n, 2, 12));
  let b1 = instantSemaine(n, 3, 22);
  if (b1 <= b0) b1 = fin;
  if (b1 > b0) plan.push({ pseudo: BOTS[Math.min(BOTS.length - 1, Math.floor(rand() * BOTS.length))], at: entre(b0, b1), boost: true });
  return plan.sort((a, b) => a.at - b.at);
}

/** Longueur de chaque parcours par rapport au classique (6,1 km, comme la brume et la tempête ; portes : 9,9 km ; ponts : environ 6,5 km et trois accostages). @type {Record<string, number>} */
const LONGUEUR = { classique: 1, portes: 1.63, brume: 1, tempete: 1, ponts: 1.6 };

/**
 * Temps d'une régate ordinaire de robot, d'après les meilleurs temps de la semaine (triés).
 * @param {number[]} temps meilleurs temps de la semaine, du plus rapide au plus lent
 * @param {() => number} rand
 * @param {string} [parcours] type de régate de la semaine
 */
export function tempsNormal(temps, rand, parcours = 'classique') {
  const t1 = temps[0];
  if (t1 === undefined) return (TEMPS_DEFAUT_S[0] + rand() * (TEMPS_DEFAUT_S[1] - TEMPS_DEFAUT_S[0])) * (LONGUEUR[parcours] ?? 1);
  const t8 = temps.length >= 2 ? temps[Math.min(RANG_MAX, temps.length) - 1] : t1 + ECART_SEUL_S;
  // Jamais devant le 1er (c'est le rôle du boost) : au moins un dixième derrière.
  return Math.max(t1 + 0.1, t1 + rand() * (t8 - t1));
}

/** Temps du boost : meilleur temps de la semaine moins 2 à 7 s. @param {number[]} temps @param {() => number} rand */
export function tempsBoost(temps, rand) {
  const t1 = temps[0];
  if (t1 === undefined) return null;
  return t1 - (BOOST_MIN_S + rand() * (BOOST_MAX_S - BOOST_MIN_S));
}
