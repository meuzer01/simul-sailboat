import { describe, expect, it } from 'vitest';
import { defaultControls, emptyTelemetry, FIRST_265 } from '@/contracts';
import { knotsToMs, kmhToMs } from '@/core/units';
import { StatsRecorder, type RecorderInput } from './recorder';
import { POINTS_OF_SAIL } from './summary';

function input(): RecorderInput {
  const telemetry = emptyTelemetry();
  telemetry.speedThroughWater = knotsToMs(5);
  telemetry.trueWindSpeed = kmhToMs(20);
  telemetry.pointOfSail = 'travers';
  return {
    paused: false,
    specs: FIRST_265,
    boat: { position: { x: 0, y: 0 }, heel: 0 },
    telemetry,
    controls: defaultControls(),
    options: { cockpitView: false, speedFactor: 1 },
  };
}

describe('StatsRecorder', () => {
  it('fait des moyennes pondérées par le temps et ignore la pause', () => {
    const r = new StatsRecorder();
    const s = input();
    s.controls.sails.jibFurl = 0.5;
    for (let i = 0; i < 100; i++) {
      s.boat.position = { x: i * 0.25, y: 0 };
      r.sample(s, 0.1);
    }
    s.paused = true;
    s.telemetry.speedThroughWater = knotsToMs(30);
    for (let i = 0; i < 50; i++) r.sample(s, 0.1);
    const sum = r.summary();
    expect(sum.durationS).toBe(15);
    expect(sum.sailingS).toBe(10);
    expect(sum.avgSpeedKn).toBeCloseTo(5, 1);
    expect(sum.maxSpeedKn).toBeCloseTo(5, 1);
    expect(sum.avgWindKmh).toBeCloseTo(20, 1);
    expect(sum.avgJibPct).toBe(50);
    expect(sum.avgJibM2).toBeCloseTo(FIRST_265.sails.jib.area / 2, 1);
    expect(sum.distanceNm).toBeCloseTo(24.75 / 1852, 2);
    expect(sum.posPct[POINTS_OF_SAIL.indexOf('travers')]).toBe(100);
  });

  it('compte les ris pris, les virements et les réinitialisations', () => {
    const r = new StatsRecorder();
    const s = input();
    r.sample(s, 0.1);
    s.controls.sails.mainReef = 2;
    r.sample(s, 0.1);
    s.controls.sails.mainReef = 1;
    r.sample(s, 0.1);
    s.controls.sails.mainReef = 2;
    r.sample(s, 0.1);
    s.telemetry.tack = 'babord';
    r.sample(s, 0.1);
    s.telemetry.speedThroughWater = 0; // trop lent : ne compte pas
    s.telemetry.tack = 'tribord';
    r.sample(s, 0.1);
    r.noteReset();
    s.boat.position = { x: 5000, y: 0 }; // téléportation : pas de distance
    r.sample(s, 0.1);
    const sum = r.summary();
    expect(sum.reefsTaken).toBe(3);
    expect(sum.maxReef).toBe(2);
    expect(sum.tacks).toBe(1);
    expect(sum.resets).toBe(1);
    expect(sum.distanceNm).toBe(0);
    expect(sum.avgMainPct).toBeLessThan(100);
  });

  it('reste petit une fois sérialisé', () => {
    const r = new StatsRecorder();
    r.sample(input(), 0.1);
    expect(JSON.stringify(r.summary()).length).toBeLessThan(600);
  });
});

describe('StatsRecorder : spi', () => {
  it('mesure le temps sous spi et compte les envois', () => {
    const r = new StatsRecorder();
    const s = input();
    for (let i = 0; i < 10; i++) r.sample(s, 0.1); // 1 s sans spi
    s.boat.spinnaker = { hoist: 1 };
    for (let i = 0; i < 30; i++) r.sample(s, 0.1); // 3 s sous spi
    s.boat.spinnaker = { hoist: 0 };
    r.sample(s, 0.1);
    s.boat.spinnaker = { hoist: 1 };
    r.sample(s, 0.1);
    const sum = r.summary();
    expect(sum.spiSets).toBe(2);
    expect(sum.spiS).toBe(3);
    expect(sum.spiPct).toBe(74);
  });
});

describe('StatsRecorder : régates', () => {
  it('compte chaque lancement, abandons compris, et chaque arrivée une fois', () => {
    const r = new StatsRecorder();
    const s = input();
    const a = { phase: 'approche' };
    s.regatta = a;
    r.sample(s, 0.1);
    a.phase = 'course';
    r.sample(s, 0.1);
    s.regatta = null; // abandon
    r.sample(s, 0.1);
    const b = { phase: 'course' };
    s.regatta = b;
    r.sample(s, 0.1);
    b.phase = 'arrivee';
    r.sample(s, 0.1);
    r.sample(s, 0.1);
    const sum = r.summary();
    expect(sum.regattas).toBe(2);
    expect(sum.regattasFinished).toBe(1);
  });
});

describe('StatsRecorder : moteur et accostages', () => {
  it('compte les démarrages quand le diesel a pris', () => {
    const r = new StatsRecorder();
    const s = input();
    for (const running of [false, true, true, false, false, true]) {
      s.boat.engine = { running };
      r.sample(s, 0.1);
    }
    delete s.boat.engine; // coupé net
    r.sample(s, 0.1);
    expect(r.summary().engineStarts).toBe(2);
  });

  it("compte un accostage par arrivée, pas le coup de moteur qui réamarre sur place", () => {
    const r = new StatsRecorder();
    const s = input();
    const a = { position: { x: 100, y: 0 } };
    const b = { position: { x: 104, y: 0 } };
    const at = (x: number, berth: typeof a | null) => {
      s.boat.position = { x, y: 0 };
      s.mooring = berth && { berth };
      r.sample(s, 0.1);
    };
    at(100, a);
    at(100, a);
    at(98, null); // coup de moteur sur place
    at(100, a);
    expect(r.summary().dockings).toBe(1);
    at(102, null);
    at(104, b); // la place d'à côté
    expect(r.summary().dockings).toBe(2);
    at(60, null); // reparti pour de bon
    at(104, b);
    expect(r.summary().dockings).toBe(3);
  });
});
