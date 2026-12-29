import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@/core/frame';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { COUNTDOWN, LINE_CENTRE, REGATTA_COURSE } from './course';
import { GATES, gateBuoys, gatePassage, makeGate, portesBuoys, towards } from './gates';
import { Regatta } from './regatta';

/** Point à `d` m du centre de la porte, dans le sens de passage (négatif : avant la porte). */
const along = (i: number, d: number): Vec2 => {
  const g = GATES[i]!;
  const h = (g.headingDeg * Math.PI) / 180;
  return { x: g.centre.x + Math.sin(h) * d, y: g.centre.y + Math.cos(h) * d };
};

/** Régate « portes » lancée : top départ donné, ligne franchie. */
function started(): { r: Regatta; go: (a: Vec2, b: Vec2) => void } {
  const r = new Regatta(undefined, 'portes');
  let t = 0;
  const go = (a: Vec2, b: Vec2): void => r.step(a, b, t, (t += 1));
  const east = { x: LINE_CENTRE.x + 20, y: LINE_CENTRE.y };
  for (let i = 0; i <= COUNTDOWN + 1; i++) go(east, east);
  go(east, { x: LINE_CENTRE.x - 20, y: LINE_CENTRE.y });
  expect(r.state.phase).toBe('course');
  return { r, go };
}
const finish = (go: (a: Vec2, b: Vec2) => void): void => go({ x: LINE_CENTRE.x + 20, y: LINE_CENTRE.y }, { x: LINE_CENTRE.x - 20, y: LINE_CENTRE.y });

describe('régate de type « portes »', () => {
  it('le sens de passage suit le cap de la porte', () => {
    for (const cap of [0, 90, 200, 315]) {
      const g = makeGate('x', 'X', { x: 0, y: 0 }, cap);
      const d = { x: Math.sin((cap * Math.PI) / 180) * 10, y: Math.cos((cap * Math.PI) / 180) * 10 };
      const back = { x: -d.x, y: -d.y };
      expect(gatePassage(g, back, d)).toBe(1);
      expect(gatePassage(g, d, back)).toBe(-1);
      // Un pas qui s'arrête pile sur la porte ne compte qu'une fois.
      const c = { x: 0, y: 0 };
      expect([gatePassage(g, back, c), gatePassage(g, c, d)].filter((v) => v === 1).length).toBeLessThanOrEqual(1);
    }
    expect(towards(0)).toBe('vers le nord');
    expect(towards(92)).toBe('vers l’est');
  });
  it.each([[[0, 1]], [[1, 0]]])('ordre libre : %j est valable', (order) => {
    const { r, go } = started();
    for (const i of order) go(along(i, -10), along(i, 10));
    expect(r.state.gatesDone).toEqual([true, true]);
    finish(go);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(true);
  });
  it('à l’envers : ne compte pas, avertit, puis se rattrape', () => {
    const { r, go } = started();
    go(along(0, 10), along(0, -10));
    expect(r.state.gatesDone).toEqual([false, false]);
    expect(r.state.wrongGate).toBe(0);
    go(along(0, -10), along(0, 10));
    expect(r.state.gatesDone).toEqual([true, false]);
    expect(r.state.wrongGate).toBeNull();
  });
  it('recouper la ligne avec une porte manquante ne termine pas la régate', () => {
    const { r, go } = started();
    go(along(0, -10), along(0, 10));
    finish(go);
    expect(r.state.phase).toBe('course');
    go(along(1, -10), along(1, 10));
    finish(go);
    expect(r.state.phase).toBe('arrivee');
  });
  it('bouées des portes en eau navigable, solides seulement pendant la régate', () => {
    const lake = getForetOrientLake();
    for (const p of gateBuoys()) {
      expect(lake.isNavigable(p, 1.5)).toBe(true);
      expect(lake.zoneAt(p)).toBeNull();
      expect(lake.naturalShoreDistance(p)).toBeGreaterThan(80);
    }
    const nord = REGATTA_COURSE.marks[1]!.position;
    expect(lake.isNavigable(nord, 1.5)).toBe(false);
    lake.setRaceBuoys(portesBuoys());
    // Bouées du tour classique retirées, bouée Sud gardée.
    expect(lake.isNavigable(nord, 1.5)).toBe(true);
    expect(lake.isNavigable(REGATTA_COURSE.startMark.position, 1.5)).toBe(false);
    expect(lake.isNavigable(GATES[0]!.a, 1.5)).toBe(false);
    lake.setRaceBuoys(null);
    expect(lake.isNavigable(GATES[0]!.a, 1.5)).toBe(true);
  });
});
