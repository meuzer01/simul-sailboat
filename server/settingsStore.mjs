/**
 * Réglages du jeu décidés dans le back-office (page /stats) et lus par le jeu
 * au démarrage (GET /api/reglages). Fichier data/reglages.json.
 * Mouettes sur le lac activées ou non, ambiance du ciel,
 * voilier fantôme en navigation libre et en régate (demandes de fab).
 */

/** Valeurs par défaut : un réglage absent du fichier prend celle-ci. */
export const DEFAULT_SETTINGS = Object.freeze({ mouettes: true, ciel: 'jour', fantomeNormal: false, fantomeRegate: false });

/** Réglages oui / non. */
const BOOLEENS = Object.freeze(['mouettes', 'fantomeNormal', 'fantomeRegate']);

/** Ambiances du ciel : plein jour ou coucher de soleil. */
export const CIELS = Object.freeze(['jour', 'couchant']);

export class SettingsStore {
  /** @param {unknown} [data] contenu de reglages.json */
  constructor(data) {
    const d = /** @type {any} */ (data ?? {});
    this.valeurs = { ...DEFAULT_SETTINGS };
    for (const k of BOOLEENS) if (typeof d[k] === 'boolean') this.valeurs[k] = d[k];
    if (CIELS.includes(d.ciel)) this.valeurs.ciel = d.ciel;
    this.dirty = false;
  }

  /** Ce que le jeu lit (public, sans donnée sensible). */
  public() {
    return { ...this.valeurs };
  }

  /**
   * Back-office : modifie un ou plusieurs réglages.
   * @param {unknown} body ex. { mouettes: false } ou { ciel: 'couchant' }
   */
  regler(body) {
    const b = /** @type {any} */ (body ?? {});
    const cles = Object.keys(DEFAULT_SETTINGS).filter((k) => b[k] !== undefined);
    if (cles.length === 0) return { status: 400, body: { erreur: 'Aucun réglage reconnu.' } };
    for (const k of cles) {
      if (BOOLEENS.includes(k) && typeof b[k] !== 'boolean') return { status: 400, body: { erreur: `${k} : true ou false.` } };
      if (k === 'ciel' && !CIELS.includes(b.ciel)) return { status: 400, body: { erreur: 'ciel : jour ou couchant.' } };
    }
    for (const k of cles) {
      if (this.valeurs[k] === b[k]) continue;
      this.valeurs[k] = b[k];
      this.dirty = true;
    }
    return { status: 200, body: this.public() };
  }

  toJSON() {
    return this.public();
  }
}
