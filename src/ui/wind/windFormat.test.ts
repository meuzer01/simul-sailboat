import { describe, expect, it } from 'vitest';
import { degToRad, knotsToMs } from '@/core/units';
import {
  beaufort,
  beaufortLabel,
  cardinal16,
  cardinal8Name,
  formatBearing,
  screenPointToBearing,
  snapBearing,
} from './windFormat';

describe('windFormat', () => {
  it('donne le point cardinal le plus proche', () => {
    expect(cardinal16(0)).toBe('N');
    expect(cardinal16(degToRad(11))).toBe('N');
    expect(cardinal16(degToRad(12))).toBe('NNE');
    expect(cardinal16(degToRad(90))).toBe('E');
    expect(cardinal16(degToRad(225))).toBe('SO');
    expect(cardinal16(degToRad(355))).toBe('N');
    expect(cardinal8Name(degToRad(300))).toBe('Nord-Ouest');
  });

  it('formate le relèvement sur trois chiffres', () => {
    expect(formatBearing(degToRad(5))).toBe('005°');
    expect(formatBearing(degToRad(359.7))).toBe('000°');
    expect(formatBearing(degToRad(-90))).toBe('270°');
  });

  it('calcule la force Beaufort', () => {
    expect(beaufort(0)).toBe(0);
    expect(beaufort(knotsToMs(5))).toBe(2);
    expect(beaufort(knotsToMs(8))).toBe(3);
    expect(beaufort(knotsToMs(20))).toBe(5);
    expect(beaufort(knotsToMs(70))).toBe(12);
    expect(beaufortLabel(3)).toBe('petite brise');
  });

  it('convertit un point du cadran en direction compas (Nord en haut, sens horaire)', () => {
    const deg = (dx: number, dy: number): number => Math.round((screenPointToBearing(dx, dy) * 180) / Math.PI);
    expect(deg(0, -1)).toBe(0);
    expect(deg(1, 0)).toBe(90);
    expect(deg(0, 1)).toBe(180);
    expect(deg(-1, 0)).toBe(270);
  });

  it('arrondit la direction au pas demandé', () => {
    expect(snapBearing(degToRad(13), 5)).toBeCloseTo(degToRad(15));
    expect(snapBearing(degToRad(358), 5)).toBeCloseTo(0);
  });
});
