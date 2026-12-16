import type { RegattaPhase } from '@/regatta/regatta';

export interface ResetConfirmText {
  title: string;
  message: string;
  yes: string;
  no: string;
}

/**
 * Texte de la fenêtre de confirmation de la touche R.
 * En régate (compte à rebours, départ, course) R fait perdre la course : on le dit.
 */
export function resetConfirmText(phase: RegattaPhase | null | undefined): ResetConfirmText {
  if (phase === 'compte' || phase === 'depart' || phase === 'course') {
    return {
      title: 'Abandonner la régate ?',
      message: 'Réinitialiser le bateau pendant la régate fait perdre la course. Êtes-vous sûr de vouloir réinitialiser votre partie ?',
      yes: 'Oui, abandonner',
      no: 'Non, continuer',
    };
  }
  return {
    title: 'Réinitialiser la partie ?',
    message: 'Êtes-vous sûr de vouloir réinitialiser votre partie ? Le bateau repart du point de départ, voiles et barre au neutre.',
    yes: 'Oui',
    no: 'Non',
  };
}
