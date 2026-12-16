// @ts-check
/**
 * Envoi des e-mails du jeu (lien de validation du compte de régate).
 *
 * PAS ENCORE BRANCHÉ (choix de fab, 2026-12-16) : aucun e-mail réel n'est envoyé.
 * `pret()` renvoie faux, donc le back-office refuse d'activer la validation par
 * e-mail. Pour brancher un envoi plus tard (SMTP, ou `sendmail` du VPS), remplir
 * `envoyerValidation` et faire renvoyer vrai à `pret()` quand il est configuré.
 */
export const mailer = {
  /** Vrai quand un envoi d'e-mail est configuré sur le serveur. */
  pret: () => false,
  /**
   * @param {string} email @param {string} pseudo @param {string} lien lien de validation à usage unique
   * @returns {Promise<boolean>} vrai si l'e-mail est parti
   */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  envoyerValidation: async (email, pseudo, lien) => false,
};
