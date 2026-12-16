import { describe, expect, it } from 'vitest';
import { FIRST_265, MAIN_LOWERED, MAIN_REEF_COUNT, defaultControls, mainReefEffect, reefLabel, reefedMainPlanform, sailAreaAndCentroid } from '@/contracts';
import { degToRad, kmhToMs } from '@/core/units';
import { sailAtTwa } from './harness';

const G = FIRST_265.geometry;

/** Navigue 60 s au TWA donné, GV bordée comme un débutant (incidence 26°), avec `reef` ris. */
function sail(reef: number, twaDeg: number, kmh: number) {
  const c = defaultControls();
  c.sails.mainReef = reef;
  return sailAtTwa(degToRad(twaDeg), kmhToMs(kmh), { controls: c, alphaMain: 0.45, alphaJib: 0.3, duration: 60 });
}

describe('Prise de ris de la GV', () => {
  it('3 bandes de ris : surface et centre vélique baissent à chaque ris', () => {
    expect(G.mainReefs).toHaveLength(MAIN_REEF_COUNT);
    let prev = mainReefEffect(G, 0);
    expect(prev).toEqual({ areaRatio: 1, ceDrop: 0, chordRatio: 1 });
    for (let r = 1; r <= MAIN_REEF_COUNT; r++) {
      const e = mainReefEffect(G, r);
      expect(e.areaRatio).toBeLessThan(prev.areaRatio);
      expect(e.ceDrop).toBeGreaterThan(prev.ceDrop);
      prev = e;
    }
    // Ordres de grandeur usuels : 1er ris ≈ -20 %, 3e ris ≈ -50 % de surface.
    expect(mainReefEffect(G, 1).areaRatio).toBeCloseTo(0.8, 1);
    expect(mainReefEffect(G, 3).areaRatio).toBeCloseTo(0.5, 1);
  });

  it('la GV arisée garde son amure et sa bôme, sa tête descend', () => {
    const full = G.sails.main;
    const p = reefedMainPlanform(full, G.mainReefs[1]!);
    expect(p.tack).toEqual(full.tack);
    expect(p.clew.z).toBe(full.clew.z);
    expect(p.head.z).toBeCloseTo(full.head.z - G.mainReefs[1]!.luffDrop, 6);
    expect(sailAreaAndCentroid(p).area).toBeLessThan(sailAreaAndCentroid(full).area);
  });

  it('libellés', () => {
    expect(reefLabel(0)).toMatch(/pleine/);
    expect(reefLabel(1)).toBe('1er ris');
    expect(reefLabel(3)).toBe('3e ris');
    expect(reefLabel(MAIN_LOWERED)).toBe('GV affalée');
  });

  it('GV affalée (P après le 3e ris) : plus aucune force de la GV, le bateau avance au génois', () => {
    expect(mainReefEffect(G, MAIN_LOWERED).areaRatio).toBe(0);
    const third = sail(3, 90, 30);
    const down = sail(MAIN_LOWERED, 90, 30);
    expect(down.telemetry.sails.main.effectiveArea).toBe(0);
    expect(down.telemetry.sails.main.lift).toBe(0);
    expect(down.meanSpeed).toBeGreaterThan(1);
    expect(down.meanSpeed).toBeLessThan(third.meanSpeed);
    expect(Math.abs(down.state.heel)).toBeLessThan(Math.abs(third.state.heel));
  });

  it('par 30 km/h au près : chaque ris réduit la gîte et l’ardeur, la vitesse reste quasi égale', () => {
    const runs = [0, 1, 2, 3].map((r) => sail(r, 60, 30));
    for (let r = 1; r <= 3; r++) {
      const a = runs[r - 1]!;
      const b = runs[r]!;
      expect(Math.abs(b.state.heel)).toBeLessThan(Math.abs(a.state.heel));
      // Ardeur : vent de tribord, le bateau veut lofer → barre négative pour le tenir.
      expect(b.state.rudderAngle).toBeGreaterThan(a.state.rudderAngle);
      expect(b.meanSpeed).toBeGreaterThan(runs[0]!.meanSpeed * 0.96);
    }
    expect(Math.abs(runs[3]!.state.heel)).toBeLessThan(Math.abs(runs[0]!.state.heel) - degToRad(5));
  });

  it('par 40 km/h : GV haute bordée, le bateau part au lof ; avec un ris il reste manœuvrant', () => {
    const full = sail(0, 75, 40);
    const reefed = sail(1, 75, 40);
    expect(reefed.meanSpeed).toBeGreaterThan(full.meanSpeed);
    expect(Math.abs(reefed.state.rudderAngle)).toBeLessThan(FIRST_265.maxRudderAngle * 0.5);
  });
});
