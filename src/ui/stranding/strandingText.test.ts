import { describe, expect, it } from 'vitest';
import { strandingText } from './strandingText';

describe('fenêtre d’échouage', () => {
  const st = { simTime: 12, speedKnots: 4.26, depth: 1.18, draft: 1.5 };

  it('reprend la phrase de fab et un seul bouton « Relancer une partie »', () => {
    const t = strandingText(st, false);
    expect(t.lead).toBe('Vous vous êtes échoué, votre quille s’est plantée profondément dans la vase.');
    expect(t.button).toBe('Relancer une partie');
    expect(t.details).toContain('1,5 m de tirant d’eau');
    expect(t.details).toContain('4,3 nœuds');
    expect(t.end).not.toContain('régate');
  });

  it('en régate, l’échouage vaut abandon', () => {
    expect(strandingText(st, true).end).toContain('abandonnez la régate');
  });
});
