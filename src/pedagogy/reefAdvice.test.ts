import { describe, expect, it } from 'vitest';
import { degToRad, kmhToMs } from '@/core/units';
import { reefAdvice } from './reefAdvice';

describe('Conseils de ris', () => {
  it('gîte excessive : propose de prendre un ris', () => {
    expect(reefAdvice(degToRad(30), kmhToMs(30), 0, 0)?.id).toBe('ris-prendre');
    expect(reefAdvice(degToRad(30), kmhToMs(30), 2, 0)?.id).toBe('ris-prendre');
  });
  it('au 3e ris, propose de réduire le génois', () => {
    expect(reefAdvice(degToRad(30), kmhToMs(40), 3, 0)?.message).toMatch(/génois/);
  });
  it('gîte raisonnable : rien à dire', () => {
    expect(reefAdvice(degToRad(18), kmhToMs(30), 0, 0)).toBeNull();
    expect(reefAdvice(degToRad(18), kmhToMs(30), 1, 0)).toBeNull();
  });
  it('vent molli avec un ris : propose de le larguer', () => {
    expect(reefAdvice(degToRad(5), kmhToMs(10), 1, 0)?.id).toBe('ris-larguer');
    expect(reefAdvice(degToRad(5), kmhToMs(10), 0, 0)).toBeNull();
  });
});
