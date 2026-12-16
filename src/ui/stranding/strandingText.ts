import type { StrandedState } from '@/sim/state';

const fmt1 = (x: number): string => x.toFixed(1).replace('.', ',');

export interface StrandingText {
  title: string;
  lead: string;
  details: string;
  end: string;
  button: string;
}

/**
 * Texte de la fenêtre d'échouage (demande de fab, mot pour mot pour la 1re phrase).
 * En régate, s'échouer revient à abandonner : la course est perdue.
 */
export function strandingText(st: Readonly<StrandedState>, inRegatta: boolean): StrandingText {
  return {
    title: 'Échouage !',
    lead: 'Vous vous êtes échoué, votre quille s’est plantée profondément dans la vase.',
    details: `Le fond est remonté sous l’étrave : il n’y avait plus assez d’eau pour les ${fmt1(st.draft)} m de tirant d’eau du First 265. Vous avez touché à ${fmt1(st.speedKnots)} nœuds : impossible de vous dégager seul.`,
    end: inRegatta ? 'La partie est terminée, et vous abandonnez la régate : la course est perdue.' : 'La partie est terminée.',
    button: 'Relancer une partie',
  };
}
