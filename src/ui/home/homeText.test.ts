import { describe, expect, it } from 'vitest';
import type { Scores } from '@/regatta/api';
import { firstView, gapText, lastFinishedWeek, weekRange } from './homeText';

const at = (semaine: number): Scores => ({ challenge: { semaine } }) as Scores;

describe('accueil', () => {
  it('montre la semaine qui précède la course en cours', () => {
    expect(lastFinishedWeek(at(3))).toBe(2);
    expect(lastFinishedWeek(at(1))).toBe(0); // semaine d'essai
    expect(lastFinishedWeek(at(0))).toBeNull();
  });

  it('ouvre sur la course de la semaine dès qu’un temps existe', () => {
    expect(firstView({ top: [] as unknown } as Scores)).toBe('course');
    expect(firstView({ top: [{ tempsS: 1163.5 }] as unknown } as Scores)).toBe('semaine');
  });

  it('écrit les écarts au premier', () => {
    expect(gapText(844.2, 844.2)).toBe('');
    expect(gapText(848.4, 844.2)).toBe('+4,2 s');
    expect(gapText(912.8, 844.2)).toBe('+1:08,6');
    expect(gapText(904.2, 844.2)).toBe('+1:00,0');
  });

  it('écrit la semaine de lundi à dimanche', () => {
    expect(weekRange('2026-12-21T03:00:00.000Z', '2026-12-28T03:00:00.000Z')).toBe('du 21 au 27 décembre');
    expect(weekRange('2026-12-28T03:00:00.000Z', '2027-01-04T03:00:00.000Z')).toBe('du 28 décembre au 3 janvier');
    expect(weekRange(null, '2026-12-14T03:00:00.000Z')).toBe('');
  });
});
