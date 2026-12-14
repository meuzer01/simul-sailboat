import { describe, expect, it } from 'vitest';
import { SettingsStore } from './settingsStore.mjs';

describe('réglages du back-office', () => {
  it('mouettes activées par défaut, fichier vide ou illisible', () => {
    expect(new SettingsStore().public()).toEqual({ mouettes: true });
    expect(new SettingsStore({ mouettes: 'non' }).mouettes).toBe(true);
  });
  it('désactiver puis relire depuis le fichier', () => {
    const s = new SettingsStore();
    expect(s.regler({ mouettes: false })).toEqual({ status: 200, body: { mouettes: false } });
    expect(s.dirty).toBe(true);
    const relu = new SettingsStore(JSON.parse(JSON.stringify(s)));
    expect(relu.mouettes).toBe(false);
  });
  it('refuse une valeur qui n’est pas un booléen', () => {
    const s = new SettingsStore();
    expect(s.regler({ mouettes: 1 }).status).toBe(400);
    expect(s.regler(null).status).toBe(400);
    expect(s.mouettes).toBe(true);
  });
});
