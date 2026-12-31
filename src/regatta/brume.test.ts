import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@/core/frame';
import { coursePath } from '@/ui/regatta/coursePlan';
import { formatMiles } from '@/ui/raceInstruments/raceInstruments';
import { LINE_CENTRE } from './course';
import { BRUME_COURSE, courseFor } from './gates';
import { Regatta } from './regatta';
import { FIRST_SIGNAL_DELAY, PROCEDURE_COUNTDOWN } from './startProcedure';

const COUNTDOWN = FIRST_SIGNAL_DELAY + PROCEDURE_COUNTDOWN;

const west: Vec2 = { x: LINE_CENTRE.x - 30, y: LINE_CENTRE.y };
const east: Vec2 = { x: LINE_CENTRE.x + 30, y: LINE_CENTRE.y };
const outside = (i: number, d = 40): Vec2 => {
  const m = BRUME_COURSE.marks[i]!;
  return { x: m.position.x + m.outward.x * d, y: m.position.y + m.outward.y * d };
};

function race(): { r: Regatta; go: (...pts: Vec2[]) => void; wait: (s: number) => void } {
  const r = new Regatta(courseFor('brume'), 'brume');
  let t = 0;
  let at = west;
  return {
    r,
    go: (...pts) => {
      for (const b of pts) {
        const a = at;
        const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 5));
        for (let k = 1; k <= n; k++) {
          const p = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
          r.step(at, p, t, t + 0.5);
          at = p;
          t += 0.5;
        }
      }
    },
    wait: (s) => {
      for (const end = t + s; t < end; t += 0.5) r.step(at, at, t, t + 0.5);
    },
  };
}

describe('course « brume » : le tour classique à l’envers', () => {
  it('Est, Nord puis Ouest ; la classique ne change pas', () => {
    expect(BRUME_COURSE.marks.map((m) => m.name)).toEqual(['Est', 'Nord', 'Ouest']);
    expect(courseFor('classique').marks.map((m) => m.name)).toEqual(['Ouest', 'Nord', 'Est']);
  });

  it('ligne franchie d’ouest en est, tour complet valable, milles comptés depuis la ligne', () => {
    const { r, go, wait } = race();
    wait(COUNTDOWN + 1);
    expect(r.state.phase).toBe('depart');
    expect(r.state.distance).toBe(0);
    go(east);
    expect(r.state.phase).toBe('course');
    expect(r.state.distance).toBeCloseTo(30, 3);
    go(outside(0), outside(1), outside(2), west);
    expect(r.state.nextMark).toBe(3);
    const before = r.state.distance;
    go(east);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(true);
    expect(r.state.distance).toBeCloseTo(before + 30, 3);
  });

  it('partir d’est en ouest ne compte pas ; avant zéro vers l’est, rappel', () => {
    const a = race();
    a.go(east);
    expect(a.r.state.recalled).toBe(true);
    const b = race();
    b.wait(1);
    b.go({ x: west.x, y: west.y - 90 }, { x: east.x, y: east.y - 90 }, east);
    b.wait(COUNTDOWN);
    b.go(west);
    expect(b.r.state.phase).toBe('depart');
  });

  it('tourner dans le sens de la classique ne valide pas les bouées', () => {
    const { r, go, wait } = race();
    wait(COUNTDOWN + 1);
    go(east, { x: east.x, y: east.y - 150 }, { x: west.x, y: west.y - 150 }, outside(2), outside(1), outside(0), east, west);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(false);
    expect(r.state.result?.missedMark).toBe('Est');
  });

  it('le trajet dessiné sur le plan est une course valable', () => {
    const { r, go, wait } = race();
    wait(COUNTDOWN + 1);
    go(east, ...coursePath('brume').slice(2, -2), west, east);
    expect(r.state.result?.valid).toBe(true);
  });

  it('milles marins au centième', () => {
    expect(formatMiles(0)).toBe('0,00');
    expect(formatMiles(1852)).toBe('1,00');
    expect(formatMiles(2000)).toBe('1,07');
  });
});
