import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_SETTINGS, chooseAmbiance, chooseGhost, chooseWeather, parseGameSettings } from './gameSettings';

describe('réglages du jeu lus au démarrage', () => {
  it('valeurs par défaut si la réponse est vide ou inconnue', () => {
    expect(parseGameSettings(null)).toEqual(DEFAULT_GAME_SETTINGS);
    expect(parseGameSettings({ ciel: 'nuit' })).toEqual(DEFAULT_GAME_SETTINGS);
  });
  it('lit le coucher de soleil et les mouettes', () => {
    expect(parseGameSettings({ mouettes: false, ciel: 'couchant' })).toEqual({ ...DEFAULT_GAME_SETTINGS, mouettes: false, ciel: 'couchant' });
  });
  it('?ciel= dans l’adresse passe avant le back-office', () => {
    const s = parseGameSettings({ ciel: 'couchant' });
    expect(chooseAmbiance(s, '')).toBe('couchant');
    expect(chooseAmbiance(s, '?ciel=jour')).toBe('jour');
    expect(chooseAmbiance(s, '?ciel=nimporte')).toBe('couchant');
  });
  it('météo : normale par défaut, ?meteo= passe avant le back-office', () => {
    expect(parseGameSettings({ meteo: 'neige' }).meteo).toBe('normal');
    const s = parseGameSettings({ meteo: 'brouillard' });
    expect(chooseWeather(s, '')).toBe('brouillard');
    expect(chooseWeather(s, '?meteo=pluie')).toBe('pluie');
    expect(chooseWeather(s, '?meteo=normal')).toBe('normal');
    expect(chooseWeather(s, '?meteo=neige')).toBe('brouillard');
  });
  it('voilier fantôme : éteint par défaut, un réglage par mode, ?fantome= force les deux', () => {
    expect(chooseGhost(parseGameSettings(null), '')).toEqual({ normal: false, regatta: false });
    const s = parseGameSettings({ fantomeRegate: true });
    expect(chooseGhost(s, '')).toEqual({ normal: false, regatta: true });
    expect(chooseGhost(s, '?fantome=1')).toEqual({ normal: true, regatta: true });
    expect(chooseGhost(s, '?fantome=0')).toEqual({ normal: false, regatta: false });
  });
});
