import { describe, expect, it } from 'vitest';
import { chooseAmbiance, parseGameSettings } from './gameSettings';

describe('réglages du jeu lus au démarrage', () => {
  it('valeurs par défaut si la réponse est vide ou inconnue', () => {
    expect(parseGameSettings(null)).toEqual({ mouettes: true, ciel: 'jour' });
    expect(parseGameSettings({ ciel: 'nuit' })).toEqual({ mouettes: true, ciel: 'jour' });
  });
  it('lit le coucher de soleil et les mouettes', () => {
    expect(parseGameSettings({ mouettes: false, ciel: 'couchant' })).toEqual({ mouettes: false, ciel: 'couchant' });
  });
  it('?ciel= dans l’adresse passe avant le back-office', () => {
    const s = parseGameSettings({ ciel: 'couchant' });
    expect(chooseAmbiance(s, '')).toBe('couchant');
    expect(chooseAmbiance(s, '?ciel=jour')).toBe('jour');
    expect(chooseAmbiance(s, '?ciel=nimporte')).toBe('couchant');
  });
});
