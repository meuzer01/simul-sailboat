import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import { FIRST_STRIKE, FLASH_DURATION, STRIKE_DISTANCE, STRIKE_GAP, StormClock, flashLevel, type Strike } from './storm';

function strikes(seconds: number): { t: number; s: Strike }[] {
  const clock = new StormClock(new Rng(7));
  const out: { t: number; s: Strike }[] = [];
  for (let t = 0; t < seconds; t += 0.05) {
    const s = clock.step(0.05, 1);
    if (s) out.push({ t, s });
  }
  return out;
}

describe('orage', () => {
  const list = strikes(1800);
  it('foudre régulière, sans jamais deux éclairs rapprochés', () => {
    expect(list[0]!.t).toBeLessThanOrEqual(FIRST_STRIKE[1] + 0.1);
    for (let i = 1; i < list.length; i++) {
      const gap = list[i]!.t - list[i - 1]!.t;
      expect(gap).toBeGreaterThan(STRIKE_GAP[0] - 0.1);
      expect(gap).toBeLessThan(STRIKE_GAP[1] + 0.1);
    }
  });
  it('le tonnerre suit l’éclair de 3 s environ par kilomètre', () => {
    for (const { s } of list) {
      expect(s.distance).toBeGreaterThanOrEqual(STRIKE_DISTANCE[0]);
      expect(s.distance).toBeLessThanOrEqual(STRIKE_DISTANCE[1]);
      expect(s.thunderDelay / (s.distance / 1000)).toBeCloseTo(2.94, 2);
    }
  });
  it('au plus 3 flashs par seconde, et l’éclair est éteint à la fin', () => {
    for (const { s } of list) {
      expect(s.pulses.length).toBeLessThanOrEqual(3);
      expect(flashLevel(s, 0.04)).toBeCloseTo(1, 1);
      expect(flashLevel(s, FLASH_DURATION)).toBe(0);
    }
  });
});
