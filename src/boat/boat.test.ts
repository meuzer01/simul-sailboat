import { DEFAULT_OPTIONS } from '@/sim/state';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { FIRST_265, FIRST_265_GEOMETRY as G, emptyTelemetry, defaultControls } from '@/contracts';
import { degToRad } from '@/core/units';
import { buildHullGeometry, buildDeckGeometry, buildCoachroofGeometry, halfBeamAt, hullStations, keelLineAt } from './hullShape';
import { buildFoilGeometry } from './foils';
import { camberLine, sailPoint, targetFillSide, type SailTrim } from './sailShape';
import { telltaleShape, TELLTALE_LENGTH, type TelltaleCoord } from './telltales';
import { First265View } from './first265View';

const trim = (over: Partial<SailTrim> = {}): SailTrim => ({
  angle: 0,
  side: 1,
  camber: 0.1,
  draftPosition: 0.45,
  twist: 0,
  luffing: 0,
  furl: 0,
  time: 0,
  ...over,
});

describe('coque', () => {
  it('a la longueur, le bau et la flottaison du First 265', () => {
    const g = buildHullGeometry();
    g.computeBoundingBox();
    const box = g.boundingBox!;
    // Repère Three : X = tribord, Y = haut, Z = arrière.
    expect(box.max.z - box.min.z).toBeCloseTo(FIRST_265.lengthOverall, 1);
    expect(box.max.x - box.min.x).toBeGreaterThan(FIRST_265.beam - 0.06);
    expect(box.max.x - box.min.x).toBeLessThan(FIRST_265.beam + 0.06);
    expect(box.min.y).toBeCloseTo(-G.canoeBodyDraft, 1);
    expect(box.max.y).toBeLessThan(1.1);
  });

  it('a une flottaison proche de la longueur annoncée', () => {
    // Longueur de la partie immergée de la ligne de quille.
    const st = hullStations(400);
    const wet = st.filter((s) => keelLineAt(s) < 0);
    const lwl = wet[wet.length - 1]! - wet[0]!;
    expect(Math.abs(lwl - FIRST_265.waterlineLength)).toBeLessThan(0.35);
  });

  it('le pont, le rouf et les appendices produisent des maillages valides', () => {
    for (const geo of [buildDeckGeometry(), buildCoachroofGeometry().roof, buildFoilGeometry(G.keel), buildFoilGeometry(G.rudder)]) {
      const pos = geo.attributes.position!;
      expect(pos.count).toBeGreaterThan(10);
      for (let i = 0; i < pos.count; i++) expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
    }
    const keel = buildFoilGeometry(G.keel);
    keel.computeBoundingBox();
    expect(keel.boundingBox!.min.y).toBeCloseTo(-FIRST_265.draft, 1);
  });

  it('est plus large au milieu qu’aux extrémités', () => {
    expect(halfBeamAt(3.5)).toBeGreaterThan(halfBeamAt(0));
    expect(halfBeamAt(3.5)).toBeGreaterThan(halfBeamAt(7.5));
  });
});

describe('forme des voiles', () => {
  const main = G.sails.main;

  it('la cambrure est nulle aux bords et maximale à la position du creux', () => {
    expect(camberLine(0, 0.4)).toBe(0);
    expect(camberLine(1, 0.4)).toBe(0);
    expect(camberLine(0.4, 0.4)).toBeCloseTo(1, 6);
    expect(camberLine(0.2, 0.4)).toBeLessThan(1);
  });

  it('la voile se creuse du côté indiqué', () => {
    const stbd = sailPoint(main, trim({ side: 1 }), 0.45, 0.5);
    const port = sailPoint(main, trim({ side: -1 }), 0.45, 0.5);
    expect(stbd.y).toBeGreaterThan(0.1);
    expect(port.y).toBeCloseTo(-stbd.y, 6);
  });

  it("la bordure suit l'angle de bôme et la tête s'ouvre avec le vrillage", () => {
    const a = degToRad(30);
    const clew = sailPoint(main, trim({ angle: a, camber: 0 }), 1, 0);
    const dx = clew.x - main.tack.x;
    expect(Math.atan2(clew.y, -dx)).toBeCloseTo(a, 2);
    const headNoTwist = sailPoint(main, trim({ angle: a, camber: 0 }), 1, 0.9);
    const headTwist = sailPoint(main, trim({ angle: a, camber: 0, twist: degToRad(15) }), 1, 0.9);
    expect(headTwist.y).toBeGreaterThan(headNoTwist.y);
  });

  it('le faseyement fait onduler la toile dans le temps', () => {
    const p0 = sailPoint(main, trim({ luffing: 1, time: 0 }), 0.3, 0.5);
    const p1 = sailPoint(main, trim({ luffing: 1, time: 0.07 }), 0.3, 0.5);
    expect(Math.abs(p0.y - p1.y)).toBeGreaterThan(0.01);
    const calm0 = sailPoint(main, trim({ luffing: 0, time: 0 }), 0.3, 0.5);
    const calm1 = sailPoint(main, trim({ luffing: 0, time: 0.07 }), 0.3, 0.5);
    expect(calm0.y).toBeCloseTo(calm1.y, 9);
  });

  it("l'enroulement raccourcit le génois vers l'étai", () => {
    const jib = G.sails.jib;
    const open = sailPoint(jib, trim({ camber: 0 }), 1, 0);
    const furled = sailPoint(jib, trim({ camber: 0, furl: 0.5 }), 1, 0);
    expect(furled.x).toBeGreaterThan(open.x);
    expect(furled.x - jib.tack.x).toBeCloseTo((open.x - jib.tack.x) / 2, 3);
  });

  it('le creux part sous le vent, quelle que soit l’amure', () => {
    // Près bâbord amures (vent de bâbord), voile à tribord : creux à tribord.
    expect(targetFillSide(degToRad(-35), degToRad(10))).toBeGreaterThan(0.5);
    // Près tribord amures, voile à bâbord : creux à bâbord.
    expect(targetFillSide(degToRad(35), degToRad(-10))).toBeLessThan(-0.5);
    // Vent arrière, GV à tribord : la toile se gonfle vers l'avant (côté +).
    expect(targetFillSide(degToRad(175), degToRad(80))).toBeGreaterThan(0.5);
    // Génois à contre (tenu au vent) : il se creuse quand même sous le vent.
    expect(targetFillSide(degToRad(35), degToRad(15))).toBeLessThan(-0.5);
  });
});

describe('penons', () => {
  const coords: TelltaleCoord[] = [];
  const tip = (r: number, kind: 'windward' | 'leeward' | 'leech', time = 1.3): TelltaleCoord => {
    telltaleShape(r, time, 0.5, kind, coords);
    return { ...coords[coords.length - 1]! };
  };

  it('filent vers l’arrière quand l’écoulement est sain', () => {
    for (const kind of ['windward', 'leeward', 'leech'] as const) {
      const t = tip(0, kind);
      expect(t.t).toBeGreaterThan(TELLTALE_LENGTH * 0.9);
      expect(Math.abs(t.up)).toBeLessThan(0.05);
    }
  });

  it('le penon au vent se lève quand il est perturbé', () => {
    let up = 0;
    for (let k = 0; k < 20; k++) up += tip(1, 'windward', k * 0.37).up;
    expect(up / 20).toBeGreaterThan(0.08);
  });

  it('le brin de chute passe sous le vent quand la GV est trop bordée', () => {
    let n = 0;
    for (let k = 0; k < 20; k++) n += tip(1, 'leech', k * 0.37).n;
    expect(n / 20).toBeGreaterThan(0.12);
    expect(tip(0, 'leech').n).toBeLessThan(0.05);
  });

  it('restent du bon côté de la toile', () => {
    for (let k = 0; k < 50; k++) {
      telltaleShape(k / 49, k * 0.21, 1.1, k % 2 ? 'leeward' : 'windward', coords);
      for (const c of coords) expect(c.n).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('vue First 265 (sans WebGL)', () => {
  it('se construit et se met à jour sans erreur', () => {
    const view = new First265View();
    const scene = new THREE.Scene();
    view.attach({ scene } as never, FIRST_265);
    const t = emptyTelemetry();
    t.apparentWindSpeed = 5;
    t.apparentWindAngle = degToRad(40);
    t.sails.jib.luffing = 0.6;
    t.sails.jib.telltales = { windward: 1, leeward: 0 };
    const controls = defaultControls();
    controls.sails.advanced = { traveller: 0.5, vang: 0.8, cunningham: 0.5 };
    view.setOptions({ ...DEFAULT_OPTIONS, advancedControls: true });
    const boat = {
      position: { x: 10, y: 20 },
      velocity: { x: 0, y: 0 },
      heading: 1,
      yawRate: 0,
      heel: 0.2,
      heelRate: 0,
      sailAngles: { main: degToRad(-15), jib: degToRad(-12) },
      rudderAngle: 0.1,
    };
    for (let i = 0; i < 5; i++) view.update(boat, t, controls, { alpha: 0, frameDt: 1 / 60, simTime: i / 60 });
    expect(view.object.position.x).toBe(10);
    expect(view.object.position.z).toBe(-20);
    // Écoute de génois tendue côté bâbord (point d'écoute à bâbord).
    expect(view.anchors.jibSheet.position.x).toBeLessThan(0);
    // Chariot déplacé vers tribord.
    expect(view.anchors.traveller.position.x).toBeGreaterThan(0.3);
    view.dispose();
    expect(scene.children).not.toContain(view.object);
  });
});
