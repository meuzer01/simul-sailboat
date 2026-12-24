import { describe, expect, it } from 'vitest';
import { createSimModules } from '@/modules';
import { Simulation } from '@/sim/simulation';
import { degToRad } from '@/core/units';
import { pickHint, posToSheet, readTrim, rudderFromTouch, sheetForAngle, sheetToPos } from './touchMath';

describe('commandes tactiles', () => {
  it('course des écoutes : réversible, bornée, plus fine près du bordé', () => {
    for (const v of [0, 0.05, 0.3, 1]) expect(posToSheet(sheetToPos(v))).toBeCloseTo(v, 9);
    expect(posToSheet(-1)).toBe(0);
    expect(posToSheet(2)).toBe(1);
    expect(posToSheet(0.1)).toBeLessThan(posToSheet(1) - posToSheet(0.9));
  });

  it('barre : zone morte, sens et butées', () => {
    expect(rudderFromTouch(0.05)).toBe(0);
    expect(rudderFromTouch(1.4)).toBe(1);
    expect(rudderFromTouch(-1)).toBe(-1);
    expect(rudderFromTouch(0.5)).toBeGreaterThan(0);
    expect(rudderFromTouch(0.5)).toBeLessThan(0.5);
  });

  it('écoute pour un angle de voile : butées de chaque voile', () => {
    expect(sheetForAngle('main', 0)).toBe(0);
    expect(sheetForAngle('jib', degToRad(10))).toBeCloseTo(0, 9);
    expect(sheetForAngle('main', degToRad(-80))).toBeCloseTo(1, 9);
  });
});

describe('consigne du pupitre', () => {
  const make = (): Simulation => {
    const sim = new Simulation(createSimModules(42), 42);
    const s = sim.state;
    s.telemetry.trueWindAngle = degToRad(70);
    s.telemetry.apparentWindAngle = degToRad(50);
    s.boat.sailAngles = { main: 0, jib: 0 };
    return sim;
  };

  it('dit de choquer une GV trop bordée, et rien pendant la régate', () => {
    const s = make().state;
    s.boat.sailAngles.main = degToRad(-2);
    s.boat.sailAngles.jib = readTrim(s).ideal.jib;
    expect(pickHint(s, readTrim(s))?.text).toContain('GV trop bordée');
    s.regatta = {} as never;
    expect(pickHint(s, readTrim(s))).toBeNull();
  });

  it('dit de border une GV trop choquée', () => {
    const s = make().state;
    s.boat.sailAngles.main = degToRad(-79);
    expect(pickHint(s, readTrim(s))?.text).toContain('GV trop choquée');
  });

  it('signale le vent debout avant le réglage des voiles', () => {
    const s = make().state;
    s.telemetry.trueWindAngle = degToRad(10);
    expect(pickHint(s, readTrim(s))?.text).toContain('Face au vent');
  });
});
