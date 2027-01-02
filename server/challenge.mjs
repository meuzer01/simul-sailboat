// @ts-check
/**
 * CHALLENGE « The Frenchy Sailor Cup 2026 » (demande de fab, logique pure, testée).
 *
 * - Une régate par SEMAINE, du lundi 4 h au lundi suivant 4 h, heure de Paris
 *   (heure d'été gérée). 8 semaines = 8 courses à partir de CHALLENGE.debut.
 * - Chaque lundi 4 h : la course de la semaine se ferme (points comptés) et le
 *   vent de la nouvelle semaine est tiré : direction différente d'au moins 30°
 *   de celle de la semaine d'avant, jamais dans VENT_EXCLU (Est et Ouest, trop
 *   faciles pour la régate), force parmi VENT_FORCES_KMH.
 * - Points d'une course : 50, 40, 30, 20, 10 pour les 5 premiers (meilleur temps
 *   de la semaine : on peut la courir autant de fois qu'on veut), 5 pour tout
 *   autre participant. Temps égaux (au dixième) = même place, mêmes points.
 *   Course ratée (aucune arrivée valable dans la semaine : pas courue,
 *   abandon, bouée manquée) : -5, sans jamais descendre sous 0 (total borné à
 *   chaque course).
 * - Égalité de points (demande de fab) : le plus petit temps cumulé passe devant,
 *   soit la somme des meilleurs temps des courses terminées du challenge. Même
 *   temps cumulé = même place.
 * - Avant le début du challenge : semaine 0 « d'essai », vent Nord 30 km/h, sans points.
 *   Après la 8e course, les régates hebdomadaires continuent, hors challenge.
 */

export const CHALLENGE = {
  nom: 'The Frenchy Sailor Cup 2026',
  courses: 8,
  /** Premier lundi du challenge (date de Paris) ; la course 1 commence ce jour à 4 h. */
  debut: { y: 2026, m: 12, d: 14 },
  heure: 4,
};

/** Forces possibles du vent de la semaine (km/h). fab en a donné 4. */
export const VENT_FORCES_KMH = [15, 30, 55, 70];
/** Écart minimal de direction avec la semaine précédente (°). */
export const VENT_ECART_MIN = 30;
/** Directions jamais tirées (°, bornes comprises) : Est et Ouest, trop faciles pour la régate (fab). */
export const VENT_EXCLU = [{ de: 45, a: 145 }, { de: 240, a: 300 }];
/** Vrai si la direction (°) peut être tirée. @param {number} a */
export const ventAutorise = (a) => !VENT_EXCLU.some((z) => a >= z.de && a <= z.a);
/** Pas du tirage de direction (°). */
export const VENT_PAS = 5;
/** Vent de la semaine d'essai (avant le challenge) : celui de la régate d'origine. */
export const VENT_ESSAI = { dirDeg: 0, forceKmh: 30 };

/** Parcours qui ont leur propre vent de départ : pas de tirage au sort (mêmes nombres que STORM_START_WIND, src/regatta/storm.ts). @type {Record<string, { dirDeg: number, forceKmh: number }>} */
export const VENT_PARCOURS = { tempete: { dirDeg: 115, forceKmh: 25 } };

/** Types de régate (mêmes identifiants que CourseId, src/regatta/gates.ts). */
export const PARCOURS = ['classique', 'portes', 'brume', 'tempete', 'ponts'];

export const POINTS_TOP = [50, 40, 30, 20, 10];
export const POINTS_PARTICIPATION = 5;
export const POINTS_ABSENCE = -5;

const H = 3600_000;
const JOUR = 24 * H;

/** Dernier dimanche du mois (jour du mois), mois 1-12. @param {number} y @param {number} m */
function dernierDimanche(y, m) {
  const fin = new Date(Date.UTC(y, m, 0)); // dernier jour du mois m
  return fin.getUTCDate() - fin.getUTCDay();
}

/** Heure d'été en France à l'instant t (UTC ms) : du dernier dimanche de mars au dernier d'octobre, 1 h UTC. @param {number} t */
export function heureEteParis(t) {
  const y = new Date(t).getUTCFullYear();
  const debut = Date.UTC(y, 2, dernierDimanche(y, 3), 1);
  const fin = Date.UTC(y, 9, dernierDimanche(y, 10), 1);
  return t >= debut && t < fin;
}

/** Instant UTC (ms) d'une heure locale de Paris. @param {number} y @param {number} m 1-12 @param {number} d @param {number} h */
export function heureParis(y, m, d, h) {
  const naif = Date.UTC(y, m - 1, d, h);
  const hiver = naif - H;
  return heureEteParis(hiver) ? naif - 2 * H : hiver;
}

/** Début de la semaine k (k = 1 : course 1). Semaine 0 = tout ce qui précède. @param {number} k */
export function debutSemaine(k) {
  const { y, m, d } = CHALLENGE.debut;
  const jour = new Date(Date.UTC(y, m - 1, d) + (k - 1) * 7 * JOUR);
  return heureParis(jour.getUTCFullYear(), jour.getUTCMonth() + 1, jour.getUTCDate(), CHALLENGE.heure);
}

/** Numéro de la semaine de régate à l'instant t (0 = avant le challenge). @param {number} t */
export function semaineA(t) {
  if (t < debutSemaine(1)) return 0;
  let k = Math.max(1, Math.floor((t - debutSemaine(1)) / (7 * JOUR)));
  while (k > 1 && debutSemaine(k) > t) k--;
  while (debutSemaine(k + 1) <= t) k++;
  return k;
}

/** Écart d'angle (°, 0-180). @param {number} a @param {number} b */
export function ecartAngle(a, b) {
  const x = (((a - b) % 360) + 360) % 360;
  return Math.min(x, 360 - x);
}

/**
 * Tire le vent d'une nouvelle semaine.
 * @param {number} dirPrecedente direction (°) d'où venait le vent la semaine d'avant
 * @param {() => number} rand aléatoire dans [0, 1[
 */
export function tirerVent(dirPrecedente, rand) {
  const choix = [];
  for (let a = 0; a < 360; a += VENT_PAS) if (ventAutorise(a) && ecartAngle(a, dirPrecedente) >= VENT_ECART_MIN) choix.push(a);
  const dirDeg = choix[Math.min(choix.length - 1, Math.floor(rand() * choix.length))];
  const forceKmh = VENT_FORCES_KMH[Math.min(VENT_FORCES_KMH.length - 1, Math.floor(rand() * VENT_FORCES_KMH.length))];
  return { dirDeg, forceKmh };
}

/** Points d'une place dans la course (rang à partir de 1). @param {number} rang */
export const pointsPlace = (rang) => POINTS_TOP[rang - 1] ?? POINTS_PARTICIPATION;

/**
 * Places d'une course : temps égaux = même place (1, 2, 2, 4…).
 * @param {{ tempsS: number }[]} tab classé du plus rapide au plus lent
 * @returns {number[]}
 */
export function places(tab) {
  /** @type {number[]} */
  const r = [];
  tab.forEach((l, i) => r.push(i > 0 && l.tempsS === tab[i - 1].tempsS ? r[i - 1] : i + 1));
  return r;
}

/**
 * Classement du challenge.
 * @param {(sem: number) => { cle: string, tempsS: number }[]} ordreSemaine meilleur temps de chaque compte pour la course `sem`, du plus rapide au plus lent
 * @param {number} semaineCourante semaine en cours (ses points sont provisoires)
 * @returns {{ cle: string, rang: number, points: number, courues: number, tempsCumuleS: number | null, parCourse: ({ rang: number, points: number, provisoire?: boolean } | { absent: true, points: number } | null)[] }[]}
 */
export function classementChallenge(ordreSemaine, semaineCourante) {
  const n = CHALLENGE.courses;
  const derniere = Math.min(n, semaineCourante);
  /** @type {Map<string, { rang: number, tempsS: number }>[]} place et temps par course */
  const rangs = [];
  const tous = new Set();
  for (let s = 1; s <= derniere; s++) {
    const m = new Map();
    const tab = ordreSemaine(s);
    const pl = places(tab);
    tab.forEach(({ cle, tempsS }, i) => {
      m.set(cle, { rang: pl[i], tempsS });
      tous.add(cle);
    });
    rangs.push(m);
  }
  const lignes = [...tous].map((cle) => {
    let points = 0;
    let courues = 0;
    let dixiemes = 0; // temps cumulé, en dixièmes entiers pour des égalités exactes
    /** @type {any[]} */
    const parCourse = Array.from({ length: n }, () => null);
    for (let s = 1; s <= derniere; s++) {
      const course = rangs[s - 1].get(cle);
      const close = s < semaineCourante;
      if (course) {
        const { rang, tempsS } = course;
        courues++;
        const p = pointsPlace(rang);
        parCourse[s - 1] = close ? { rang, points: p } : { rang, points: p, provisoire: true };
        if (close) {
          points += p;
          dixiemes += Math.round(tempsS * 10);
        }
      } else if (close) {
        // Course ratée : -5, total jamais négatif (un concurrent arrivé en cours de challenge n'y perd rien).
        const avant = points;
        points = Math.max(0, points + POINTS_ABSENCE);
        parCourse[s - 1] = { absent: true, points: points - avant };
      }
    }
    // Aucune course terminée : pas de temps cumulé, classé après ceux qui en ont un.
    return { cle, rang: 0, points, courues, tempsCumuleS: dixiemes ? dixiemes / 10 : null, parCourse };
  });
  const temps = (/** @type {{ tempsCumuleS: number | null }} */ l) => l.tempsCumuleS ?? Number.MAX_VALUE;
  lignes.sort((a, b) => b.points - a.points || temps(a) - temps(b));
  lignes.forEach((l, i) => {
    const prev = lignes[i - 1];
    l.rang = prev && prev.points === l.points && prev.tempsCumuleS === l.tempsCumuleS ? prev.rang : i + 1;
  });
  return lignes;
}
