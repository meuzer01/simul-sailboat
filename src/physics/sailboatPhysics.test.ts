import { describe, expect, it } from 'vitest';
import type { BoatControls, BoatState, BoatTelemetry, WorldQuery } from '@/contracts';
import { FIRST_265, defaultControls } from '@/contracts';
import { degToRad, knotsToMs, msToKnots, radToDeg, wrapAnglePi } from '@/core/units';
import { DT, OPEN_WATER, bestSpeedAtTwa, sailAtTwa, sheetFor, steadyWind } from './harness';
import { FIRST_265_POLAR, SIM_POLAR } from './polars';
import { SailboatPhysics } from './sailboatPhysics';

const KN6 = knotsToMs(6);
const KN10 = knotsToMs(10);

/** Petit pilote automatique : tient le cap `target`. */
const holdHeading = (target: number) => (_t: BoatTelemetry, s: BoatState, c: BoatControls) => {
  c.rudder = Math.max(-1, Math.min(1, 2.5 * wrapAnglePi(target - s.heading) - 1.5 * s.yawRate));
};

/** Simule `seconds` secondes avec des commandes fixes (ou modifiées par `each`). */
function simulate(
  opts: { heading: number; windFrom?: number; tws?: number; controls?: BoatControls; world?: WorldQuery; state?: BoatState; physics?: SailboatPhysics },
  seconds: number,
  each?: (t: BoatTelemetry, s: BoatState, c: BoatControls) => void,
) {
  const physics = opts.physics ?? new SailboatPhysics();
  const world = opts.world ?? OPEN_WATER;
  const state = opts.state ?? physics.createInitialState(FIRST_265, world);
  if (!opts.state) state.heading = opts.heading;
  const controls = opts.controls ?? defaultControls();
  const wind = steadyWind(opts.windFrom ?? 0, opts.tws ?? KN10);
  let telemetry!: BoatTelemetry;
  for (let i = 0; i < seconds / DT; i++) {
    telemetry = physics.step(state, { dt: DT, simTime: i * DT, specs: FIRST_265, controls, wind, world });
    each?.(telemetry, state, controls);
  }
  return { state, telemetry, physics, controls };
}

/** Commandes bien réglées pour un angle de vent apparent donné. */
function trimmed(awa: number): BoatControls {
  const c = defaultControls();
  c.sails.jibSheet = sheetFor(FIRST_265, 'jib', awa, degToRad(16));
  c.sails.mainSheet = sheetFor(FIRST_265, 'main', awa, degToRad(20));
  return c;
}

describe('SailboatPhysics : vent et allures', () => {
  it('calcule vent réel et apparent : au travers, le vent apparent refuse et forcit', () => {
    const r = sailAtTwa(degToRad(90), KN10);
    const t = r.telemetry;
    expect(t.trueWindAngle).toBeCloseTo(degToRad(90), 1);
    expect(t.apparentWindAngle).toBeLessThan(t.trueWindAngle); // le vent apparent vient plus de l'avant
    expect(t.apparentWindSpeed).toBeGreaterThan(t.trueWindSpeed);
    expect(t.pointOfSail).toBe('travers');
    expect(t.tack).toBe('tribord');
  });

  it('VMG positive au près, négative au portant', () => {
    expect(sailAtTwa(degToRad(45), KN10).telemetry.vmg).toBeGreaterThan(1);
    expect(sailAtTwa(degToRad(150), KN10).telemetry.vmg).toBeLessThan(-1);
  });

  it('accélère depuis l’arrêt avec de l’inertie (pas instantané)', () => {
    const speeds: number[] = [];
    const pilot = holdHeading(degToRad(-90));
    simulate({ heading: degToRad(-90), controls: trimmed(degToRad(70)) }, 40, (t, s, c) => {
      pilot(t, s, c);
      speeds.push(t.speedThroughWater);
    });
    expect(speeds[Math.round(1 / DT)]!).toBeLessThan(1); // après 1 s
    expect(speeds[speeds.length - 1]!).toBeGreaterThan(knotsToMs(5));
  });

  it('face au vent, le bateau s’arrête et les voiles faseyent', () => {
    const start = sailAtTwa(degToRad(60), KN10);
    const { telemetry } = simulate({ heading: 0, state: start.state, controls: trimmed(0) }, 0.01);
    expect(telemetry.speedThroughWater).toBeGreaterThan(2);
    start.state.heading = 0;
    start.state.yawRate = 0;
    const end = simulate({ heading: 0, state: start.state, controls: defaultControls() }, 45);
    expect(Math.abs(end.telemetry.speedThroughWater)).toBeLessThan(0.5);
    expect(end.telemetry.sails.jib.luffing).toBeGreaterThan(0.8);
    expect(end.telemetry.sails.main.luffing).toBeGreaterThan(0.8);
  });

  it('sans vent, rien ne bouge et rien ne devient NaN', () => {
    const { state, telemetry } = simulate({ heading: 1, tws: 0 }, 10);
    expect(state.velocity).toEqual({ x: 0, y: 0 });
    expect(Number.isFinite(telemetry.apparentWindAngle)).toBe(true);
    expect(Number.isFinite(state.heel)).toBe(true);
  });
});

describe('SailboatPhysics : réglages et penons', () => {
  it('voiles trop choquées au près : faseyement, penons au vent levés, bateau lent', () => {
    const good = sailAtTwa(degToRad(50), KN10, { duration: 40 });
    const c = defaultControls();
    c.sails.mainSheet = 1;
    c.sails.jibSheet = 1;
    const bad = sailAtTwa(degToRad(50), KN10, { duration: 40, alphaMain: null, alphaJib: null, controls: c });
    expect(bad.telemetry.sails.jib.luffing).toBeGreaterThan(0.8);
    expect(bad.telemetry.sails.jib.telltales.windward).toBeGreaterThan(0.8);
    expect(bad.meanSpeed).toBeLessThan(good.meanSpeed * 0.5);
  });

  it('voiles bordées à bloc au largue : décrochage, penons sous le vent perturbés, bateau plus lent', () => {
    const good = sailAtTwa(degToRad(120), KN10, { duration: 40 });
    const c = defaultControls();
    c.sails.mainSheet = 0;
    c.sails.jibSheet = 0;
    const bad = sailAtTwa(degToRad(120), KN10, { duration: 40, alphaMain: null, alphaJib: null, controls: c });
    expect(bad.telemetry.sails.jib.telltales.leeward).toBeGreaterThan(0.8);
    expect(bad.telemetry.sails.main.telltales.leeward).toBeGreaterThan(0.8);
    expect(bad.meanSpeed).toBeLessThan(good.meanSpeed * 0.85);
  });

  it('bien réglé au près : penons des deux côtés qui filent', () => {
    const r = sailAtTwa(degToRad(55), KN10, { alphaJib: degToRad(15), alphaMain: degToRad(15), duration: 40 });
    for (const id of ['main', 'jib'] as const) {
      expect(r.telemetry.sails[id].telltales.windward).toBeLessThan(0.2);
      expect(r.telemetry.sails[id].telltales.leeward).toBeLessThan(0.2);
      expect(r.telemetry.sails[id].luffing).toBe(0);
    }
  });

  it('les voiles passent sous le vent, avec un angle ≤ celui permis par l’écoute', () => {
    const c = trimmed(degToRad(60));
    const { state } = simulate({ heading: degToRad(-60), controls: c }, 10); // vent de tribord
    expect(state.sailAngles.main).toBeLessThan(0);
    expect(state.sailAngles.jib).toBeLessThan(0);
    const limit = FIRST_265.sails.jib.minSheetAngle + c.sails.jibSheet * (FIRST_265.sails.jib.maxSheetAngle - FIRST_265.sails.jib.minSheetAngle);
    expect(Math.abs(state.sailAngles.jib)).toBeLessThanOrEqual(limit + 1e-6);
  });

  it('génois enroulé : surface nulle et bateau plus lent', () => {
    const c = defaultControls();
    c.sails.jibFurl = 1;
    const r = sailAtTwa(degToRad(90), KN10, { controls: c, duration: 40 });
    expect(r.telemetry.sails.jib.effectiveArea).toBe(0);
    expect(r.meanSpeed).toBeLessThan(sailAtTwa(degToRad(90), KN10, { duration: 40 }).meanSpeed);
  });

  it('réglages avancés : hale-bas choqué au largue = moins de puissance ; sans option, rien ne change', () => {
    const base = sailAtTwa(degToRad(110), KN10, { duration: 40 });
    const c = defaultControls();
    c.sails.advanced = { traveller: 0, vang: 0, cunningham: 0 };
    const slack = sailAtTwa(degToRad(110), KN10, { controls: c, duration: 40 });
    expect(slack.meanSpeed).toBeLessThan(base.meanSpeed);
    expect(Number.isFinite(slack.meanSpeed)).toBe(true);
  });
});

describe('SailboatPhysics : gîte, dérive, barre', () => {
  it('le bateau gîte sous le vent, davantage quand le vent forcit', () => {
    const light = sailAtTwa(degToRad(50), KN6, { duration: 40 });
    const strong = sailAtTwa(degToRad(50), knotsToMs(14), { duration: 40 });
    expect(light.state.heel).toBeLessThan(0); // vent de tribord → gîte sur bâbord
    expect(strong.state.heel).toBeLessThan(light.state.heel);
    expect(radToDeg(Math.abs(strong.state.heel))).toBeGreaterThan(15);
    expect(radToDeg(Math.abs(strong.state.heel))).toBeLessThan(35);
  });

  it('dérive de quelques degrés au près, vers sous le vent ; quasi nulle au portant', () => {
    const upwind = sailAtTwa(degToRad(45), KN10, { duration: 40 });
    expect(radToDeg(upwind.telemetry.leeway)).toBeLessThan(-1);
    expect(radToDeg(upwind.telemetry.leeway)).toBeGreaterThan(-8);
    expect(Math.abs(radToDeg(sailAtTwa(degToRad(160), KN10, { duration: 40 }).telemetry.leeway))).toBeLessThan(1);
  });

  it('barre à tribord → le bateau tourne vers tribord ; sans vitesse, la barre est sans effet', () => {
    const moving = sailAtTwa(degToRad(90), KN10, { duration: 30 });
    const h0 = moving.state.heading;
    const c = trimmed(degToRad(90));
    c.rudder = 0.5;
    const after = simulate({ heading: 0, state: moving.state, controls: c, physics: moving.physics }, 2);
    expect(after.state.yawRate).toBeGreaterThan(0.05);
    expect(after.state.heading).not.toBeCloseTo(h0, 1);

    const still = defaultControls();
    still.rudder = 1;
    const parked = simulate({ heading: 0, tws: 0, controls: still }, 5);
    expect(Math.abs(parked.state.heading)).toBeLessThan(1e-6);
  });

  it('virement de bord : de tribord amures à bâbord amures, les voiles changent de côté', () => {
    const r = sailAtTwa(degToRad(50), KN10, { duration: 40 });
    expect(r.telemetry.tack).toBe('tribord');
    const c = trimmed(degToRad(30));
    let tacked: BoatTelemetry | null = null;
    simulate({ heading: 0, state: r.state, controls: c, physics: r.physics }, 15, (t, s, ctl) => {
      // On lofe franchement, puis on remet la barre droite une fois passé à 50° de l'autre bord.
      ctl.rudder = t.trueWindAngle > degToRad(-45) ? 1 : 0;
      if (t.tack === 'babord' && !tacked) tacked = t;
    });
    expect(tacked).not.toBeNull();
    expect(r.state.sailAngles.jib).toBeGreaterThan(0); // vent de bâbord → voiles à tribord
    expect(r.state.sailAngles.main).toBeGreaterThan(0);
    expect(msToKnots(r.telemetry.speedThroughWater)).toBeGreaterThan(1); // l'élan a suffi
  });

  it('empannage : la bôme ne passe qu’une fois le vent nettement sur la panne', () => {
    const r = sailAtTwa(degToRad(170), KN10, { duration: 30 });
    expect(r.state.sailAngles.main).toBeLessThan(0);
    // 5° sur la panne (vent venant du même côté que la bôme) : la bôme reste.
    r.state.heading = degToRad(175);
    r.state.yawRate = 0;
    simulate({ heading: 0, state: r.state, physics: r.physics, controls: trimmed(Math.PI) }, 0.5);
    expect(r.state.sailAngles.main).toBeLessThan(0);
    // 25° sur la panne : empannage.
    r.state.heading = degToRad(155);
    simulate({ heading: 0, state: r.state, physics: r.physics, controls: trimmed(Math.PI) }, 3);
    expect(r.state.sailAngles.main).toBeGreaterThan(0);
  });
});

describe('SailboatPhysics : monde et reproductibilité', () => {
  it('s’échoue sur la rive : arrêt net, ne traverse jamais la terre, peut repartir en marche arrière', () => {
    const shallow: WorldQuery = { ...OPEN_WATER, isNavigable: (p) => p.x > -30 };
    const pilot = holdHeading(degToRad(-90));
    let everGrounded = false;
    let minX = 0;
    const physics = new SailboatPhysics();
    simulate({ physics, heading: degToRad(-90), world: shallow, controls: trimmed(degToRad(80)) }, 60, (t, s, c) => {
      pilot(t, s, c);
      everGrounded ||= physics.grounded;
      minX = Math.min(minX, s.position.x);
    });
    expect(everGrounded).toBe(true);
    expect(minX).toBeGreaterThan(-30);
  });

  it('déterministe', () => {
    const a = sailAtTwa(degToRad(70), KN10, { duration: 20 });
    const b = sailAtTwa(degToRad(70), KN10, { duration: 20 });
    expect(a.state).toEqual(b.state);
  });
});

describe('SailboatPhysics : vitesses (bateau plus vif que le vrai First 265, demande de fab)', () => {
  const cases: [number, number][] = [
    [6, 52], [6, 90], [6, 150],
    [10, 52], [10, 90], [10, 120], [10, 150],
    [14, 75], [14, 120],
    [20, 52], [20, 110], [20, 150],
  ];
  for (const [tws, twa] of cases) {
    const real = FIRST_265_POLAR[tws]![twa]!;
    const sim = SIM_POLAR[tws]![twa]!;
    it(`${tws} nds de vent, ${twa}° : ≈ ${sim} nds (vrai First 265 : ${real})`, () => {
      const v = msToKnots(bestSpeedAtTwa(degToRad(twa), knotsToMs(tws)).meanSpeed);
      // Le tableau SIM_POLAR reflète bien le modèle (à régénérer si params.ts change)…
      expect(Math.abs(v - sim)).toBeLessThan(0.25);
      // …et le simulateur reste proche du vrai bateau : même forme, au plus +35 %.
      expect(v).toBeGreaterThan(real * 0.95);
      expect(v).toBeLessThan(real * 1.35);
    });
  }

  it('vitesse max ≈ 9 nœuds dans du vent fort, au travers / largue', () => {
    const v = msToKnots(bestSpeedAtTwa(degToRad(110), knotsToMs(20)).meanSpeed);
    expect(v).toBeGreaterThan(8.7);
    expect(v).toBeLessThan(9.6);
  });

  it('forme cohérente : le largue/travers est l’allure la plus rapide, la vitesse croît avec le vent', () => {
    for (const tws of [6, 10, 14, 20]) {
      const row = SIM_POLAR[tws]!;
      const best = Math.max(...Object.values(row));
      expect(Math.max(row[75]!, row[90]!, row[110]!)).toBe(best);
      expect(row[52]!).toBeLessThan(best);
      expect(row[150]!).toBeLessThan(best);
    }
    for (const twa of [52, 90, 150]) {
      expect(SIM_POLAR[6]![twa]!).toBeLessThan(SIM_POLAR[10]![twa]!);
      expect(SIM_POLAR[10]![twa]!).toBeLessThan(SIM_POLAR[20]![twa]!);
    }
  });
});
