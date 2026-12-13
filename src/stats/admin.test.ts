import { describe, expect, it } from 'vitest';
import { parseRaceTime } from './admin';

describe('back-office : saisie d’un temps', () => {
  it('min:s,dixièmes', () => {
    expect(parseRaceTime('13:42,5')).toBeCloseTo(822.5, 6);
    expect(parseRaceTime('13:42.5')).toBeCloseTo(822.5, 6);
    expect(parseRaceTime(' 9:05 ')).toBe(545);
    expect(parseRaceTime('822,5')).toBeCloseTo(822.5, 6);
    expect(parseRaceTime('13:75')).toBeNull();
    expect(parseRaceTime('abc')).toBeNull();
  });
});
