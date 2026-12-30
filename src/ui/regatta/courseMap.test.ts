import { describe, expect, it } from 'vitest';
import { courseLegs } from './courseMap';

describe('carte de course : bords du parcours', () => {
  it('4 bords, de la ligne à la ligne, avec allure selon le vent', () => {
    const legs = courseLegs(0);
    expect(legs.map((l) => `${l.from}→${l.to}`)).toEqual(['Départ→Bouée Ouest', 'Bouée Ouest→Bouée Nord', 'Bouée Nord→Bouée Est', 'Bouée Est→Arrivée']);
    for (const l of legs) {
      expect(l.length).toBeGreaterThan(300);
      expect(l.bearing).toBeGreaterThanOrEqual(0);
      expect(l.bearing).toBeLessThan(360);
      expect(l.twa).toBeGreaterThanOrEqual(0);
      expect(l.twa).toBeLessThanOrEqual(180);
    }
    // Vent du Nord : Ouest → Nord se remonte (vent debout), Nord → Est se descend.
    expect(legs[1]!.twa).toBeLessThan(40);
    expect(legs[1]!.allure).toMatch(/louvoyer/);
    expect(legs[2]!.twa).toBeGreaterThan(130);
  });
  it('tour à l’envers (tempête) : Est, Nord puis Ouest', () => {
    expect(courseLegs(0, 'tempete').map((l) => l.to)).toEqual(['Bouée Est', 'Bouée Nord', 'Bouée Ouest', 'Arrivée']);
  });
  it('le vent du Sud inverse les allures', () => {
    const n = courseLegs(0);
    const s = courseLegs(180);
    n.forEach((l, i) => expect(s[i]!.twa).toBeCloseTo(180 - l.twa, 6));
  });
});
