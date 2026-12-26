import { describe, expect, it } from 'vitest';
import { SettingsStore } from './settingsStore.mjs';

describe('réglages du back-office', () => {
  it('mouettes activées par défaut, fichier vide ou illisible', () => {
    expect(new SettingsStore().public()).toEqual({ mouettes: true, ciel: 'jour' });
    expect(new SettingsStore({ mouettes: 'non' }).mouettes).toBe(true);
  });
  it('désactiver puis relire depuis le fichier', () => {
    const s = new SettingsStore();
    expect(s.regler({ mouettes: false })).toEqual({ status: 200, body: { mouettes: false, ciel: 'jour' } });
    expect(s.dirty).toBe(true);
    const relu = new SettingsStore(JSON.parse(JSON.stringify(s)));
    expect(relu.mouettes).toBe(false);
  });
  it('coucher de soleil : changé seul, sans toucher aux mouettes, et relu', () => {
    const s = new SettingsStore({ mouettes: false });
    expect(s.ciel).toBe('jour'); // ancien fichier sans ce réglage
    expect(s.regler({ ciel: 'couchant' })).toEqual({ status: 200, body: { mouettes: false, ciel: 'couchant' } });
    expect(s.dirty).toBe(true);
    expect(new SettingsStore(JSON.parse(JSON.stringify(s))).ciel).toBe('couchant');
    expect(s.regler({ ciel: 'nuit' }).status).toBe(400);
    expect(s.regler({}).status).toBe(400);
    expect(s.ciel).toBe('couchant');
  });
  it('refuse une valeur qui n’est pas un booléen', () => {
    const s = new SettingsStore();
    expect(s.regler({ mouettes: 1 }).status).toBe(400);
    expect(s.regler(null).status).toBe(400);
    expect(s.mouettes).toBe(true);
  });
});
