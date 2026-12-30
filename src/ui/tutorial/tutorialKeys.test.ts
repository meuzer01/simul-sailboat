import { describe, expect, it } from 'vitest';
import { DEMO_PERIOD, TUTORIAL_KEYS, demoPose, keyToDemo } from './tutorialKeys';

describe('tutoriel : touches', () => {
  it('chaque touche du clavier mène à une seule démo', () => {
    const all = TUTORIAL_KEYS.flatMap((k) => k.keys);
    expect(new Set(all).size).toBe(all.length);
    expect(keyToDemo('A')).toBe('gv');
    expect(keyToDemo('ArrowLeft')).toBe('barre');
    expect(keyToDemo(' ')).toBe('pause');
    expect(keyToDemo('x')).toBeNull();
  });

  it('couvre toutes les touches de KeyboardInput', () => {
    for (const k of ['arrowleft', 'arrowright', 'a', 'q', 'z', 's', 'e', 'd', 'f', 'p', 'm', ' ', 'b', 'g', 'arrowup', 'arrowdown', 'n', 'r', 't', 'c', 'v', 'o', 'h']) {
      expect(keyToDemo(k), k).not.toBeNull();
    }
  });

  it('les poses restent dans les bornes des commandes', () => {
    for (const k of TUTORIAL_KEYS) {
      for (let t = 0; t < DEMO_PERIOD * 2; t += 0.05) {
        const p = demoPose(k.id, t);
        for (const v of [p.mainSheet, p.jibSheet, p.jibFurl, p.opacity]) {
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        expect(Math.abs(p.rudder)).toBeLessThanOrEqual(1);
        expect(p.reef).toBeGreaterThanOrEqual(0);
        expect(p.reef).toBeLessThanOrEqual(4);
        expect(p.pressed).toBeLessThan(k.caps.length);
      }
    }
  });

  it('barre : la flèche de droite fait tourner à droite', () => {
    // Quart de période : barre à fond à droite, cap en train d'augmenter.
    const a = demoPose('barre', DEMO_PERIOD / 4);
    const b = demoPose('barre', DEMO_PERIOD / 4 + 0.1);
    expect(a.rudder).toBeGreaterThan(0.5);
    expect(b.heading).toBeGreaterThan(a.heading);
    expect(TUTORIAL_KEYS.find((k) => k.id === 'barre')!.caps[a.pressed]).toBe('→');
  });
});
