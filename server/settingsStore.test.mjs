import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, SettingsStore } from './settingsStore.mjs';

describe('réglages du back-office', () => {
  it('mouettes activées par défaut, fichier vide ou illisible', () => {
    expect(new SettingsStore().public()).toEqual({ mouettes: true, ciel: 'jour', meteo: 'normal', fantomeNormal: false, fantomeRegate: false });
    expect(new SettingsStore({ mouettes: 'non' }).public().mouettes).toBe(true);
  });
  it('désactiver puis relire depuis le fichier', () => {
    const s = new SettingsStore();
    expect(s.regler({ mouettes: false })).toEqual({ status: 200, body: { ...DEFAULT_SETTINGS, mouettes: false } });
    expect(s.dirty).toBe(true);
    const relu = new SettingsStore(JSON.parse(JSON.stringify(s)));
    expect(relu.public().mouettes).toBe(false);
  });
  it('coucher de soleil : changé seul, sans toucher aux mouettes, et relu', () => {
    const s = new SettingsStore({ mouettes: false });
    expect(s.public().ciel).toBe('jour'); // ancien fichier sans ce réglage
    expect(s.regler({ ciel: 'couchant' })).toEqual({ status: 200, body: { ...DEFAULT_SETTINGS, mouettes: false, ciel: 'couchant' } });
    expect(s.dirty).toBe(true);
    expect(new SettingsStore(JSON.parse(JSON.stringify(s))).public().ciel).toBe('couchant');
    expect(s.regler({ ciel: 'nuit' }).status).toBe(400);
    expect(s.regler({}).status).toBe(400);
    expect(s.public().ciel).toBe('couchant');
  });
  it('météo : trois positions, indépendante du coucher de soleil, et relue', () => {
    const s = new SettingsStore({ ciel: 'couchant' });
    expect(s.public().meteo).toBe('normal'); // ancien fichier sans ce réglage
    for (const meteo of ['brouillard', 'pluie']) {
      expect(s.regler({ meteo })).toEqual({ status: 200, body: { ...DEFAULT_SETTINGS, ciel: 'couchant', meteo } });
      expect(new SettingsStore(JSON.parse(JSON.stringify(s))).public().meteo).toBe(meteo);
    }
    expect(s.regler({ meteo: 'neige' }).status).toBe(400);
    expect(s.public().meteo).toBe('pluie');
  });
  it('voilier fantôme : éteint par défaut, activé séparément en navigation libre et en régate', () => {
    const s = new SettingsStore({ mouettes: false });
    s.regler({ fantomeRegate: true });
    expect(s.public()).toEqual({ mouettes: false, ciel: 'jour', meteo: 'normal', fantomeNormal: false, fantomeRegate: true });
    expect(new SettingsStore(JSON.parse(JSON.stringify(s))).public().fantomeRegate).toBe(true);
    expect(s.regler({ fantomeNormal: 'oui' }).status).toBe(400);
  });
  it('refuse une valeur qui n’est pas un booléen', () => {
    const s = new SettingsStore();
    expect(s.regler({ mouettes: 1 }).status).toBe(400);
    expect(s.regler(null).status).toBe(400);
    expect(s.public().mouettes).toBe(true);
  });
});
