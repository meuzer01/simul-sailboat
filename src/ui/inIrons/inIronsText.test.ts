import { describe, expect, it } from 'vitest';
import { inIronsText, rescueText } from './inIronsText';

describe('fenêtre « face au vent »', () => {
  it('reprend la phrase et les deux boutons de fab', () => {
    const t = inIronsText({ simTime: 0, side: 1 }, false);
    expect(t.lead).toBe('Face au vent et sans vitesse, le voilier devient non manœuvrable : danger !');
    expect([t.ok, t.auto]).toEqual(['OK', 'Fais-moi la manœuvre']);
  });

  it('donne la barre inversée du bon côté, sans touche de clavier sur téléphone', () => {
    expect(inIronsText({ simTime: 0, side: 1 }, false).steps.join()).toContain('barre à gauche');
    expect(inIronsText({ simTime: 0, side: -1 }, false).steps.join()).toContain('barre à droite');
    expect(inIronsText({ simTime: 0, side: 1 }, true).steps.join()).not.toContain('kbd');
    expect(rescueText({ phase: 'ecarter', side: -1, backing: true, timeFactor: 1 })).toContain('barre à droite');
    expect(rescueText({ phase: 'ecarter', side: -1, backing: false, timeFactor: 1 })).toContain('on attend que le bateau recule');
  });
});
