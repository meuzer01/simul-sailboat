import { describe, expect, it } from 'vitest';
import { FIRST_265 } from './boat';
import { FIRST_265_GEOMETRY as G, sailAreaAndCentroid, sailCentreOfEffort } from './boatGeometry';
import { degToRad } from '@/core/units';

describe('géométrie du First 265', () => {
  it('les surfaces de voiles dessinées correspondent aux surfaces annoncées (±4 %)', () => {
    for (const id of ['main', 'jib'] as const) {
      const { area } = sailAreaAndCentroid(G.sails[id]);
      expect(Math.abs(area - FIRST_265.sails[id].area) / FIRST_265.sails[id].area).toBeLessThan(0.04);
    }
  });

  it('respecte les cotes I, J, P, E du constructeur', () => {
    const jib = G.sails.jib;
    expect(G.mast.hounds.z - G.freeboard.bow).toBeCloseTo(9.55, 2); // I
    expect(G.bowX - G.mast.step.x).toBeGreaterThan(3.07); // J (étrave un peu devant l'amure)
    expect(jib.tack.x - G.mast.step.x).toBeCloseTo(3.07, 2);
    expect(G.sails.main.head.z - G.sails.main.tack.z).toBeCloseTo(9.3, 2); // P
    expect(G.sails.main.tack.x - G.sails.main.clew.x).toBeCloseTo(3.3, 2); // E
    expect(G.bowX - G.sternX).toBeCloseTo(FIRST_265.lengthOverall, 2);
    expect(-G.keel.tipLeadingEdge.z).toBeCloseTo(FIRST_265.draft, 2);
  });

  it('le centre vélique est en avant du centre de dérive (bateau légèrement ardent)', () => {
    const main = sailAreaAndCentroid(G.sails.main);
    const jib = sailAreaAndCentroid(G.sails.jib);
    const ce = (main.centroid.x * main.area + jib.centroid.x * jib.area) / (main.area + jib.area);
    const lead = ce - G.lateralResistanceCentre.x;
    expect(lead / FIRST_265.waterlineLength).toBeGreaterThan(0.05);
    expect(lead / FIRST_265.waterlineLength).toBeLessThan(0.25);
  });

  it("le centre vélique pivote du côté où part la voile et se rapproche de l'étai quand on enroule", () => {
    const axis = sailCentreOfEffort(G.sails.main, 0);
    const stbd = sailCentreOfEffort(G.sails.main, degToRad(40));
    const port = sailCentreOfEffort(G.sails.main, degToRad(-40));
    expect(axis.y).toBeCloseTo(0, 6);
    expect(stbd.y).toBeGreaterThan(0.5);
    expect(port.y).toBeCloseTo(-stbd.y, 6);
    expect(stbd.x).toBeGreaterThan(axis.x);
    const furled = sailCentreOfEffort(G.sails.jib, 0, 0.6);
    expect(furled.x).toBeGreaterThan(sailCentreOfEffort(G.sails.jib, 0).x);
  });
});
