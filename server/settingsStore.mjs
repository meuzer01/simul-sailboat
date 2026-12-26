/**
 * Réglages du jeu décidés dans le back-office (page /stats) et lus par le jeu
 * au démarrage (GET /api/reglages). Fichier data/reglages.json.
 * Mouettes sur le lac activées ou non, ambiance du ciel (demandes de fab).
 */

/** Valeurs par défaut : un réglage absent du fichier prend celle-ci. */
export const DEFAULT_SETTINGS = Object.freeze({ mouettes: true, ciel: 'jour' });

/** Ambiances du ciel : plein jour ou coucher de soleil. */
export const CIELS = Object.freeze(['jour', 'couchant']);

export class SettingsStore {
  /** @param {unknown} [data] contenu de reglages.json */
  constructor(data) {
    const d = /** @type {any} */ (data ?? {});
    this.mouettes = typeof d.mouettes === 'boolean' ? d.mouettes : DEFAULT_SETTINGS.mouettes;
    this.ciel = CIELS.includes(d.ciel) ? d.ciel : DEFAULT_SETTINGS.ciel;
    this.dirty = false;
  }

  /** Ce que le jeu lit (public, sans donnée sensible). */
  public() {
    return { mouettes: this.mouettes, ciel: this.ciel };
  }

  /**
   * Back-office : modifie un ou plusieurs réglages.
   * @param {unknown} body ex. { mouettes: false } ou { ciel: 'couchant' }
   */
  regler(body) {
    const b = /** @type {any} */ (body ?? {});
    if (b.mouettes === undefined && b.ciel === undefined) return { status: 400, body: { erreur: 'Aucun réglage reconnu.' } };
    if (b.mouettes !== undefined && typeof b.mouettes !== 'boolean') return { status: 400, body: { erreur: 'mouettes : true ou false.' } };
    if (b.ciel !== undefined && !CIELS.includes(b.ciel)) return { status: 400, body: { erreur: 'ciel : jour ou couchant.' } };
    const mouettes = b.mouettes ?? this.mouettes;
    const ciel = b.ciel ?? this.ciel;
    if (mouettes !== this.mouettes || ciel !== this.ciel) {
      this.mouettes = mouettes;
      this.ciel = ciel;
      this.dirty = true;
    }
    return { status: 200, body: this.public() };
  }

  toJSON() {
    return this.public();
  }
}
