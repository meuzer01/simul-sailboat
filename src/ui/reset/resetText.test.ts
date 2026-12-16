import { describe, expect, it } from 'vitest';
import { resetConfirmText } from './resetText';

describe('confirmation de la touche R', () => {
  it('hors régate : simple réinitialisation', () => {
    expect(resetConfirmText(null).message).toContain('réinitialiser votre partie');
    expect(resetConfirmText('approche').title).toBe('Réinitialiser la partie ?');
    expect(resetConfirmText('arrivee').yes).toBe('Oui');
  });

  it('en course : prévient que la régate est perdue', () => {
    for (const p of ['compte', 'depart', 'course'] as const) {
      const t = resetConfirmText(p);
      expect(t.title).toBe('Abandonner la régate ?');
      expect(t.message).toContain('perdre la course');
    }
  });
});
