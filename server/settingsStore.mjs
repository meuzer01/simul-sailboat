/**
 * Réglages du jeu décidés dans le back-office (page /stats) et lus par le jeu
 * au démarrage (GET /api/reglages). Fichier data/reglages.json.
 * Pour l'instant : mouettes sur le lac activées ou non (demande de fab).
 */

/** Valeurs par défaut : un réglage absent du fichier prend celle-ci. */
export const DEFAULT_SETTINGS = Object.freeze({ mouettes: true });

export class SettingsStore {
  /** @param {unknown} [data] contenu de reglages.json */
  constructor(data) {
    const d = /** @type {any} */ (data ?? {});
    this.mouettes = typeof d.mouettes === 'boolean' ? d.mouettes : DEFAULT_SETTINGS.mouettes;
    this.dirty = false;
  }

  /** Ce que le jeu lit (public, sans donnée sensible). */
  public() {
    return { mouettes: this.mouettes };
  }

  /**
   * Back-office : modifie un ou plusieurs réglages.
   * @param {unknown} body ex. { mouettes: false }
   */
  regler(body) {
    const b = /** @type {any} */ (body ?? {});
    if (typeof b.mouettes !== 'boolean') return { status: 400, body: { erreur: 'mouettes : true ou false.' } };
    if (b.mouettes !== this.mouettes) {
      this.mouettes = b.mouettes;
      this.dirty = true;
    }
    return { status: 200, body: this.public() };
  }

  toJSON() {
    return this.public();
  }
}
