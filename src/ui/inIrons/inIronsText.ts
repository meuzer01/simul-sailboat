import type { InIronsState, RescueState } from '@/sim/inIrons';

export interface InIronsText {
  title: string;
  lead: string;
  why: string;
  steps: string[];
  ok: string;
  auto: string;
}

/** Texte de la fenêtre « face au vent et sans vitesse » (demande de fab). Le HTML des étapes est écrit ici, sans donnée extérieure. */
export function inIronsText(st: Readonly<InIronsState>, phone: boolean): InIronsText {
  // En marche arrière la barre agit à l'envers : pour écarter l'étrave vers la droite, on barre à gauche.
  const helm = st.side === 1 ? 'gauche' : 'droite';
  const bow = st.side === 1 ? 'droite' : 'gauche';
  return {
    title: 'Danger : face au vent !',
    lead: 'Face au vent et sans vitesse, le voilier devient non manœuvrable : danger !',
    why: 'Les voiles battent sans pousser, la barre ne répond plus et le vent va faire reculer le bateau.',
    steps: [
      `<b>Bordez le génois à fond</b> (${phone ? 'curseur tout en bas' : 'touche <kbd>S</kbd>'}) : il écarte l’étrave du vent.`,
      `<b>Choquez la GV à moitié</b> (${phone ? 'curseur aux deux tiers' : 'touche <kbd>A</kbd>, environ 2 secondes'}) : bordée, elle vous ramène face au vent.`,
      `<b>Dès que le bateau recule, barre à ${helm}</b>${phone ? '' : ` (touche <kbd>${helm === 'gauche' ? '←' : '→'}</kbd>)`} : en marche arrière elle agit à l’envers, l’étrave part donc à ${bow}.`,
      '<b>Voiles gonflées, le bateau repart</b> : relâchez la barre, puis réglez les voiles.',
    ],
    ok: 'OK',
    auto: 'Fais-moi la manœuvre',
  };
}

/** Ce que le programme est en train de faire, pour que le joueur apprenne en regardant. */
export function rescueText(r: Readonly<RescueState>): string {
  if (r.phase === 'ecarter') {
    if (!r.backing) return 'Génois bordé, GV choquée à moitié : on attend que le bateau recule pour inverser la barre.';
    return `Génois bordé, GV choquée à moitié, barre à ${r.side === 1 ? 'gauche' : 'droite'} : l’étrave s’écarte du vent.`;
  }
  return 'Les voiles se gonflent : on garde le cap, le bateau reprend de la vitesse.';
}
