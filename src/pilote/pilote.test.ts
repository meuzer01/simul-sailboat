import { describe, expect, it } from 'vitest';
import { degToRad, knotsToMs, radToDeg } from '@/core/units';
import { adviseTrim, apparentWindAngle, sheetLabel, trimForApparentWind } from './advice';
import { nextAlert } from './alerts';
import { headingFromEvent } from './compass';
import { crosses, SailFlow, type Pt } from './flow';
import { sailAtTwa } from '@/physics/harness';
import { FIRST_265 } from '@/contracts';
import { idealAngleOfAttack, idealSailAngles } from '@/physics/trimGuide';

const deg = (d: number, prev?: ReturnType<typeof adviseTrim>) => adviseTrim(degToRad(d), 'moyen', prev);

describe('conseil de réglage', () => {
  it('ouvre les voiles à mesure que l’on abat, sous le vent', () => {
    const open = [45, 60, 90, 120, 150].map((d) => -radToDeg(deg(d).sails.main.angle));
    for (let i = 1; i < open.length; i++) expect(open[i]).toBeGreaterThanOrEqual(open[i - 1]!);
    expect(open[0]).toBeLessThan(12);
    expect(open[4]).toBeGreaterThan(70);
  });

  it('est symétrique bâbord / tribord', () => {
    for (const d of [45, 90, 140, 175]) {
      for (const id of ['main', 'jib'] as const) expect(deg(d).sails[id].angle).toBeCloseTo(-deg(-d).sails[id].angle, 9);
    }
    expect(deg(90).tack).toBe('tribord');
  });

  it('fait filer les penons du près au travers, pas au grand largue', () => {
    for (const d of [45, 60, 90]) {
      expect(deg(d).sails.jib.telltales).toBe('filent');
      expect(deg(d).sails.main.telltales).toBe('filent');
    }
    expect(deg(150).sails.main.telltales).toBe('sous-le-vent-tombe');
    expect(deg(0).sails.jib.telltales).toBe('battent');
  });

  it('met le génois en ciseaux au vent arrière', () => {
    const a = deg(175);
    expect(a.wingOnWing).toBe(true);
    expect(Math.sign(a.sails.jib.angle)).toBe(-Math.sign(a.sails.main.angle));
  });

  it('donne le même réglage que le guide du jeu, à vent apparent égal', () => {
    for (const d of [50, 70, 90, 110]) {
      const r = sailAtTwa(degToRad(d), knotsToMs(12), { alphaJib: idealAngleOfAttack('jib'), alphaMain: idealAngleOfAttack('main'), duration: 40 });
      const guide = idealSailAngles(FIRST_265, r.state, r.telemetry);
      const mine = trimForApparentWind(r.telemetry.apparentWindAngle);
      for (const id of ['main', 'jib'] as const) expect(Math.abs(radToDeg(Math.abs(guide[id].ideal) - mine[id].open))).toBeLessThan(4);
    }
  });

  it('avance le vent ressenti vers l’étrave', () => {
    expect(radToDeg(apparentWindAngle(12, degToRad(90)))).toBeGreaterThan(50);
    expect(radToDeg(apparentWindAngle(12, degToRad(90)))).toBeLessThan(75);
  });

  it('ne clignote pas entre deux allures ni entre deux amures', () => {
    const travers = deg(104);
    expect(deg(106, travers).pointOfSail).toBe('travers');
    expect(deg(109, travers).pointOfSail).toBe('largue');
    const arriere = deg(176);
    expect(deg(-176, arriere).tack).toBe('tribord');
    expect(deg(-170, arriere).tack).toBe('babord');
  });

  it('décrit l’écoute en mots', () => {
    expect(sheetLabel(degToRad(-10))).toBe('Bordée à bloc');
    expect(sheetLabel(degToRad(80))).toBe('Choquée à fond');
  });
});

describe('avertissements', () => {
  const r = degToRad;
  it('prévient près du plein vent arrière, des deux bords, sans clignoter', () => {
    expect(nextAlert(null, r(160), 0)).toBeNull();
    expect(nextAlert(null, r(172), 0)).toBe('empannage');
    expect(nextAlert(null, r(-172), 0)).toBe('empannage');
    expect(nextAlert('empannage', r(168), 0)).toBe('empannage');
    expect(nextAlert(null, r(168), 0)).toBeNull();
  });
  it('prévient quand le bateau est trop couché, après l’empannage', () => {
    expect(nextAlert(null, r(50), r(22))).toBeNull();
    expect(nextAlert(null, r(50), r(-27))).toBe('gite');
    expect(nextAlert('gite', r(50), r(22))).toBe('gite');
    expect(nextAlert('gite', r(175), r(30))).toBe('empannage');
  });
});

describe('compas', () => {
  it('lit iPhone et Android, et refuse une mesure sans Nord', () => {
    expect(headingFromEvent({ alpha: 12, webkitCompassHeading: 90 }, 'deviceorientation')).toBeCloseTo(Math.PI / 2);
    expect(headingFromEvent({ alpha: 270 }, 'deviceorientationabsolute')).toBeCloseTo(Math.PI / 2);
    expect(headingFromEvent({ alpha: 270, absolute: false }, 'deviceorientation')).toBeNull();
    expect(headingFromEvent({ alpha: 1, webkitCompassHeading: 90, webkitCompassAccuracy: -1 }, 'deviceorientation')).toBeNull();
  });
});

describe('air autour des voiles', () => {
  const a = degToRad(15);
  // Voile dans l'axe, guindant en haut ; l'air vient de tribord avant.
  const line: Pt[] = Array.from({ length: 15 }, (_, i) => ({ x: 0, y: 2 - (4 * i) / 14 }));
  const wind = { x: -Math.sin(a), y: -Math.cos(a) };

  it('va plus vite sous le vent qu’au vent quand l’air glisse', () => {
    const f = new SailFlow();
    f.solve([{ points: line, stall: 0 }], wind);
    const lee = f.velocity(-0.4, 1);
    const windward = f.velocity(0.4, 1);
    expect(Math.hypot(lee.x, lee.y)).toBeGreaterThan(Math.hypot(windward.x, windward.y) + 0.2);
  });

  it('ralentit derrière une voile décollée', () => {
    const f = new SailFlow();
    f.solve([{ points: line, stall: 1 }], { x: -1, y: 0 });
    const v = f.velocity(-1, 0);
    expect(Math.hypot(v.x, v.y)).toBeLessThan(0.9);
  });

  it('détecte la traversée d’une voile', () => {
    expect(crosses({ x: 1, y: 0.1 }, { x: -1, y: 0.1 }, line)).toBe(true);
    expect(crosses({ x: 1, y: 3 }, { x: -1, y: 3 }, line)).toBe(false);
  });
});
