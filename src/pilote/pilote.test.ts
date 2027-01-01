import { describe, expect, it } from 'vitest';
import { degToRad, knotsToMs, radToDeg } from '@/core/units';
import { adviseTrim, apparentWindAngle, sheetLabel, trimForApparentWind } from './advice';
import { schoolTrim, sheetsFromAdvice } from './school';
import { AlertWatch } from './alerts';
import { headingFromEvent } from './compass';
import { SpeedEstimator } from './gps';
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

describe('mode école', () => {
  const at = (twa: number, change: Partial<ReturnType<typeof sheetsFromAdvice>> = {}) => {
    const a = deg(twa);
    return schoolTrim(a.awa, a.tack === 'tribord' ? 1 : -1, { ...sheetsFromAdvice(a), ...change });
  };

  it('démarre sur le bon réglage, des deux bords', () => {
    for (const d of [45, 60, 90, 120, 140, -45, -90, -140]) {
      const t = at(d);
      expect([d, t.main.verdict, t.jib.verdict, t.holding]).toEqual([d, 'bon', 'bon', null]);
      expect(t.main.angle).toBeCloseTo(deg(d).sails.main.angle, 2);
      expect(t.jib.angle).toBeCloseTo(deg(d).sails.jib.angle, 2);
    }
    expect(at(176).jib.verdict).toBe('ciseaux');
    expect(at(-176).jib.verdict).toBe('ciseaux');
  });

  it('dit de border une voile trop choquée et de choquer une voile trop bordée', () => {
    expect(at(60, { main: 1, jibPort: 1 }).main.verdict).toBe('bordez');
    expect(at(60, { jibPort: 1 }).jib).toMatchObject({ verdict: 'bordez', telltales: 'battent' });
    expect(at(90, { main: 0 }).main.verdict).toBe('choquez');
    expect(at(90, { jibPort: 0 }).jib).toMatchObject({ verdict: 'choquez', telltales: 'sous-le-vent-agite' });
  });

  it('après un virement, l’ancienne écoute retient le génois à contre tant qu’on ne la choque pas', () => {
    const before = sheetsFromAdvice(deg(45));
    const after = deg(-45);
    const held = schoolTrim(after.awa, -1, before);
    expect(held.jib.verdict).toBe('contre');
    expect(held.holding).toBe('jibPort');
    const done = schoolTrim(after.awa, -1, { main: before.main, jibPort: 1, jibStarboard: before.jibPort });
    expect(done.jib.verdict).toBe('bon');
    expect(done.holding).toBeNull();
  });
});

describe('avertissements', () => {
  /** Joue une suite d'instants (1 s) et rend la dernière alerte. */
  const play = (w: AlertWatch, from: number, seconds: number, twa: number, heel = 0, knots: number | null = 4) => {
    for (let t = from; t <= from + seconds; t++) w.update({ time: t, twa: degToRad(twa), side: twa >= 0 ? 1 : -1, heel: degToRad(heel), speed: knots === null ? null : knotsToMs(knots) });
    return w.current;
  };

  it('risque d’empannage : cap stable près du plein vent arrière, des deux bords', () => {
    const w = new AlertWatch();
    expect(play(w, 0, 5, 165)).toBeNull();
    expect(play(w, 6, 10, 171)).toBe('risque-empannage');
    expect(play(w, 17, 5, 168)).toBe('risque-empannage');
    expect(play(w, 23, 5, 165)).toBeNull();
    expect(play(new AlertWatch(), 0, 5, -172)).toBe('risque-empannage');
  });
  it('empannage à préparer : le cap dérive vers le vent arrière, ou l’a dépassé', () => {
    for (const side of [1, -1] as const) {
      const turn = (rate: number, from: number, seconds: number) => {
        const w = new AlertWatch();
        for (let t = 0; t <= seconds; t += 0.3) w.update({ time: t, twa: degToRad(side * (from + rate * t)), side, heel: 0, speed: 2 });
        return w.current;
      };
      expect(turn(4, 142, 4)).toBe('empannage');
      // Même position, mais le cap s'écarte du danger.
      expect(turn(-2, 180, 4)).toBe('risque-empannage');
      // Lente abattée encore loin du vent arrière.
      expect(turn(3, 120, 5)).toBeNull();
    }
    const lee = new AlertWatch();
    for (let t = 0; t < 5; t++) lee.update({ time: t, twa: degToRad(-175), side: 1, heel: 0, speed: 2 });
    expect(lee.current).toBe('empannage');
  });
  it('gîte : bateau trop couché', () => {
    const w = new AlertWatch();
    expect(play(w, 0, 0, 50, 22)).toBeNull();
    expect(play(w, 1, 0, 50, -27)).toBe('gite');
    expect(play(w, 2, 0, 50, 22)).toBe('gite');
  });
  it('bout au vent : prévient si l’on y reste, pas pendant un virement', () => {
    expect(play(new AlertWatch(), 0, 20, 45)).toBeNull();
    const tack = new AlertWatch();
    expect(play(tack, 0, 3, 20)).toBeNull();
    expect(play(tack, 4, 5, -50)).toBeNull();
    expect(play(new AlertWatch(), 0, 6, 33)).toBe('serre');
    expect(play(new AlertWatch(), 0, 6, 33, 0, null)).toBe('serre');
  });
  it('bout au vent sous 0,6 nœud : alerte forte, et plus tôt', () => {
    const w = new AlertWatch();
    expect(play(w, 0, 2, 30, 0, 0.5)).toBe('arrete');
    expect(play(w, 3, 0, 30, 0, 0.8)).toBe('arrete');
    expect(play(w, 4, 1, 60, 0, 0.5)).toBeNull();
    expect(play(new AlertWatch(), 0, 5, 90, 0, 0.3)).toBeNull();
  });
});

describe('vitesse GPS', () => {
  const fix = (time: number, speed: number | null, metres = 0) => ({ time, latitude: 48.3 + metres / 111_195, longitude: 4.3, accuracy: 5, speed });
  it('lisse la vitesse donnée par le téléphone et l’oublie quand elle est vieille', () => {
    const e = new SpeedEstimator();
    for (let t = 0; t < 10; t++) e.add(fix(t, 2));
    expect(e.at(10)).toBeCloseTo(2);
    expect(e.at(25)).toBeNull();
  });
  it('la calcule avec les positions quand le téléphone ne la donne pas', () => {
    const e = new SpeedEstimator();
    for (let t = 0; t < 20; t++) e.add(fix(t, null, 1.5 * t));
    expect(e.at(20)).toBeCloseTo(1.5, 1);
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
