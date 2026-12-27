import { describe, expect, it } from 'vitest';
import { FIRST_265, defaultControls, type BoatState, type BoatTelemetry } from '@/contracts';
import { clamp, degToRad, kmhToMs, knotsToMs, msToKnots, radToDeg } from '@/core/units';
import { DT, OPEN_WATER, sailAtTwa, sheetFor, steadyWind } from './harness';
import { SailboatPhysics } from './sailboatPhysics';
import { idealSpinnakerControls, idealSpinnakerTrim, spinnakerActions, spinnakerCoefficients } from './spinnaker';
import { SpinnakerCrew } from './spinnakerCrew';

const RUN = { duration: 60, alphaMain: 0.4, alphaJib: 0.3 };
const run = (twa: number, kn: number, spinnaker?: boolean | { sheet?: number; guy?: number }) => sailAtTwa(degToRad(twa), knotsToMs(kn), { ...RUN, spinnaker });

/** Bateau sous spi réglé ; `during` peut dérégler les commandes et change le vent. */
function sail(twaDeg: number, kmh: (t: number) => number, seconds: number, tweak: (t: number, c: ReturnType<typeof defaultControls>, tel: BoatTelemetry) => void = () => {}): { state: BoatState; tel: BoatTelemetry; maxHeel: number; minTwa: number } {
  const physics = new SailboatPhysics();
  const state = physics.createInitialState(FIRST_265, OPEN_WATER);
  const c = defaultControls();
  const crew = new SpinnakerCrew();
  state.heading = -degToRad(twaDeg);
  let tel!: BoatTelemetry;
  let maxHeel = 0;
  let minTwa = twaDeg;
  for (let i = 0; i < seconds / DT; i++) {
    const t = i * DT;
    tel = physics.step(state, { dt: DT, simTime: t, specs: FIRST_265, controls: c, wind: steadyWind(0, kmhToMs(kmh(t))), world: OPEN_WATER });
    c.rudder = clamp(2.5 * (tel.trueWindAngle - degToRad(twaDeg)) - 1.5 * state.yawRate, -1, 1);
    c.sails.mainSheet = sheetFor(FIRST_265, 'main', tel.apparentWindAngle, 0.3);
    c.sails.jibSheet = sheetFor(FIRST_265, 'jib', tel.apparentWindAngle, 0.3);
    if (i === Math.round(15 / DT)) crew.set(c, true, tel.apparentWindAngle);
    crew.step(c, state, DT);
    if (c.sails.spinnaker) Object.assign(c.sails.spinnaker, idealSpinnakerControls(tel.apparentWindAngle));
    tweak(t, c, tel);
    if (t > 35) {
      maxHeel = Math.max(maxHeel, Math.abs(radToDeg(state.heel)));
      minTwa = Math.min(minTwa, radToDeg(tel.trueWindAngle));
    }
  }
  return { state, tel, maxHeel, minTwa };
}

describe('spi : réglage idéal', () => {
  it('le tangon est perpendiculaire au vent apparent, sans dépasser l’étai ni les haubans', () => {
    for (const awa of [100, 120, 150]) expect(radToDeg(idealSpinnakerTrim(degToRad(awa)).poleAngle)).toBeCloseTo(awa - 90, 5);
    expect(radToDeg(idealSpinnakerTrim(degToRad(75)).poleAngle)).toBeCloseTo(8, 5);
    expect(radToDeg(idealSpinnakerTrim(degToRad(-178)).poleAngle)).toBeCloseTo(65, 5);
  });

  it('reprend les coefficients de l’ORC', () => {
    expect(spinnakerCoefficients(degToRad(100)).cl).toBeCloseTo(0.92, 3);
    expect(spinnakerCoefficients(degToRad(-150)).cd).toBeCloseTo(0.65, 3);
  });
});

describe('spi : marche du bateau', () => {
  it('fait gagner de la vitesse au portant, pas au travers', () => {
    for (const kn of [8, 16]) {
      for (const twa of [135, 150, 170]) expect(run(twa, kn, true).meanSpeed - run(twa, kn).meanSpeed, `${twa}° ${kn} nds`).toBeGreaterThan(knotsToMs(0.25));
    }
    const beam = run(90, 16, true);
    const genoa = run(90, 16);
    expect(beam.meanSpeed - genoa.meanSpeed).toBeLessThan(knotsToMs(0.2));
  });

  it('gîte plus que le génois au largue', () => {
    expect(Math.abs(run(110, 16, true).state.heel)).toBeGreaterThan(Math.abs(run(110, 16).state.heel) + degToRad(6));
  });

  it('mal réglé, il va moins vite : écoute trop bordée, tangon trop en avant', () => {
    const best = msToKnots(run(150, 10, true).meanSpeed);
    expect(msToKnots(run(150, 10, { sheet: -0.3 }).meanSpeed)).toBeLessThan(best - 0.15);
    expect(msToKnots(run(150, 10, { guy: -0.5 }).meanSpeed)).toBeLessThan(best - 0.15);
  });

  it('même comportement sur les deux amures', () => {
    const a = run(140, 12, true);
    const b = run(-140, 12, true);
    expect(a.meanSpeed).toBeCloseTo(b.meanSpeed, 1);
    expect(a.state.heel).toBeCloseTo(-b.state.heel, 1);
  });
});

describe('spi : gonflage', () => {
  it('trop choqué il se dégonfle, et il faut reborder pour le regonfler', () => {
    const seen: Record<string, number> = {};
    sail(140, () => 20, 60, (t, c, tel) => {
      const ideal = idealSpinnakerControls(tel.apparentWindAngle).sheet;
      const spi = c.sails.spinnaker;
      if (!spi) return;
      if (t > 35 && t < 42) spi.sheet = ideal + 0.25;
      if (t >= 42 && t < 48) spi.sheet = ideal + 0.07; // rebordé, mais pas assez
      if (t >= 48) spi.sheet = ideal - 0.05;
      const down = tel.spinnaker?.collapsed ? 1 : 0;
      if (Math.abs(t - 41) < DT) seen.eased = down;
      if (Math.abs(t - 47) < DT) seen.half = down;
      if (Math.abs(t - 55) < DT) seen.sheeted = down;
    });
    expect(seen).toEqual({ eased: 1, half: 1, sheeted: 0 });
  });

  it('ne porte pas au près', () => {
    const r = sail(60, () => 20, 45);
    expect(r.tel.spinnaker!.tooClose).toBe(true);
    expect(r.state.spinnaker!.collapse).toBeGreaterThan(0.8);
  });

  it('empannage : le tangon change de bord et le spi repart', () => {
    const r = sail(170, () => 20, 40);
    const c = defaultControls();
    c.sails.jibFurl = 1;
    c.sails.spinnaker = { up: true, ...idealSpinnakerControls(degToRad(165)) };
    c.sails.mainSheet = 0.9;
    expect(r.state.spinnaker!.side).toBe(1);
    const physics = new SailboatPhysics();
    let tel = r.tel;
    for (let i = 0; i < 20 / DT; i++) {
      c.rudder = clamp(2.5 * Math.atan2(Math.sin(tel.trueWindAngle + degToRad(160)), Math.cos(tel.trueWindAngle + degToRad(160))) - 1.5 * r.state.yawRate, -1, 1);
      Object.assign(c.sails.spinnaker, idealSpinnakerControls(tel.apparentWindAngle));
      tel = physics.step(r.state, { dt: DT, simTime: i * DT, specs: FIRST_265, controls: c, wind: steadyWind(0, kmhToMs(20)), world: OPEN_WATER });
    }
    expect(r.state.spinnaker!.side).toBe(-1);
    expect(r.state.spinnaker!.collapse).toBeLessThan(0.1);
  });
});

describe('spi : départ au lof', () => {
  const rise = (to: number) => (t: number): number => 25 + (to - 25) * clamp((t - 35) / 10, 0, 1);

  it('tient au largue à 30 km/h, part au lof à 50 km/h', () => {
    const ok = sail(110, rise(30), 75);
    expect(ok.minTwa).toBeGreaterThan(95);
    const broach = sail(110, rise(50), 75);
    expect(broach.maxHeel).toBeGreaterThan(35);
    expect(broach.minTwa).toBeLessThan(60);
  });

  it('vent arrière, il tient encore à 50 km/h', () => {
    expect(sail(165, rise(50), 75).minTwa).toBeGreaterThan(145);
  });
});

describe('spi : équipage', () => {
  it('enroule le génois après l’envoi et le rend comme il était après l’affalage', () => {
    const c = defaultControls();
    c.sails.jibFurl = 0.3;
    const crew = new SpinnakerCrew();
    const physics = new SailboatPhysics();
    const state = physics.createInitialState(FIRST_265, OPEN_WATER);
    state.heading = degToRad(210);
    const go = (seconds: number): void => {
      for (let i = 0; i < seconds / DT; i++) {
        physics.step(state, { dt: DT, simTime: 0, specs: FIRST_265, controls: c, wind: steadyWind(0, 5), world: OPEN_WATER });
        crew.step(c, state, DT);
      }
    };
    crew.set(c, true, degToRad(150));
    go(1);
    expect(c.sails.jibFurl).toBe(0.3);
    go(10);
    expect(c.sails.jibFurl).toBe(1);
    expect(state.spinnaker!.hoist).toBe(1);
    crew.set(c, false, 0);
    go(8);
    expect(c.sails.jibFurl).toBeCloseTo(0.3, 5);
    expect(state.spinnaker).toBeUndefined();
  });
});

describe('spi : consignes', () => {
  const t = { idealSheet: 0.5, idealGuy: 0.5, sheetError: 0, poleError: 0, tooClose: false, collapsed: false, force: 0 };
  it('dit quoi faire', () => {
    expect(spinnakerActions(t)).toEqual({ sheet: 'ok', guy: 'ok' });
    expect(spinnakerActions({ ...t, sheetError: 0.15 }).sheet).toBe('border');
    expect(spinnakerActions({ ...t, sheetError: -0.4 }).sheet).toBe('choquer');
    expect(spinnakerActions({ ...t, poleError: 0.3 }).guy).toBe('avancer');
    expect(spinnakerActions({ ...t, poleError: -0.3 }).guy).toBe('reculer');
  });
});
