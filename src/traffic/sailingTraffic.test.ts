import { describe, expect, it } from 'vitest';
import { Rng } from '@/core/rng';
import type { Vec2 } from '@/core/frame';
import { windFromToVector } from '@/core/frame';
import { degToRad, kmhToMs, wrapAnglePi } from '@/core/units';
import type { BoatState, TrafficManeuver, WindSample } from '@/contracts';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { placeFishingBoats, withFishingBoats } from '@/world/fishingBoats';
import { SailingTraffic, placeTraffic, withTraffic } from './sailingTraffic';

const baseLake = getForetOrientLake();
const fishing = placeFishingBoats(baseLake, new Rng(7).fork('peche'));
const lake = withFishingBoats(baseLake, fishing);

function steadyWind(fromDeg: number, kmh: number): WindSample {
  const from = degToRad(fromDeg);
  const speed = kmhToMs(kmh);
  return { from, speed, velocity: windFromToVector(from, speed) };
}

function farPlayer(): BoatState {
  return {
    position: { x: 1e6, y: 1e6 },
    velocity: { x: 0, y: 0 },
    heading: 0,
    yawRate: 0,
    heel: 0,
    heelRate: 0,
    sailAngles: { main: 0, jib: 0 },
    rudderAngle: 0,
  };
}

function makeTraffic(seed = 7) {
  const rng = new Rng(seed).fork('voiliers');
  const seeds = placeTraffic(lake, rng.fork('placement'), { avoid: fishing.map((f) => f.position) });
  return { seeds, traffic: new SailingTraffic(lake, seeds, rng.fork('circuits')) };
}

describe('voiliers du trafic : placement', () => {
  const { seeds } = makeTraffic();
  it('une dizaine de voiliers, moitié travers, moitié remontée, reproductible', () => {
    expect(seeds.length).toBe(10);
    expect(seeds.filter((s) => s.pattern === 'travers').length).toBe(5);
    expect(seeds.filter((s) => s.pattern === 'remontee').length).toBe(5);
    expect(makeTraffic().seeds.map((s) => s.position)).toEqual(seeds.map((s) => s.position));
  });
  it('en eau libre, loin des rives, hors zones et loin du départ', () => {
    for (const s of seeds) {
      expect(baseLake.shoreDistance(s.position)).toBeGreaterThanOrEqual(280);
      expect(baseLake.zoneAt(s.position)).toBeNull();
      expect(Math.hypot(s.position.x - lake.spawn.position.x, s.position.y - lake.spawn.position.y)).toBeGreaterThan(450);
    }
  });
});

describe('voiliers du trafic : navigation', () => {
  /** Fait tourner `seconds` de simulation à 30 Hz en collectant les manœuvres et les écarts. */
  function run(traffic: SailingTraffic, wind: () => WindSample, seconds: number, player = farPlayer()) {
    const dt = 1 / 30;
    const maneuvers = traffic.boats.map(() => new Set<TrafficManeuver>());
    let minShore = Infinity;
    let inZone = 0;
    const starts: Vec2[] = traffic.boats.map((b) => ({ ...b.state.position }));
    let maxDrift = 0;
    for (let t = 0; t < seconds; t += dt) {
      traffic.step({ dt, simTime: t, windAt: () => wind(), player, advanceFactor: 2 });
      traffic.boats.forEach((b, i) => {
        maneuvers[i]!.add(b.maneuver);
        const p = b.state.position;
        minShore = Math.min(minShore, baseLake.shoreDistance(p));
        if (baseLake.zoneAt(p)) inZone++;
        maxDrift = Math.max(maxDrift, Math.hypot(p.x - starts[i]!.x, p.y - starts[i]!.y));
      });
    }
    return { maneuvers, minShore, inZone, maxDrift };
  }

  it('20 minutes au vent du Nord à 30 km/h : virements, empannages, sans toucher la rive', () => {
    const { traffic } = makeTraffic();
    const wind = steadyWind(0, 30);
    const r = run(traffic, () => wind, 1200);
    expect(r.minShore).toBeGreaterThan(5);
    expect(r.inZone).toBe(0);
    traffic.boats.forEach((b, i) => {
      const m = r.maneuvers[i]!;
      if (b.pattern === 'travers') {
        expect(m.has('virement')).toBe(true);
        expect(m.has('empannage')).toBe(true);
      } else {
        expect(m.has('virement')).toBe(true);
        expect(m.has('abattee')).toBe(true);
        expect(m.has('empannage')).toBe(true);
      }
    });
    // Ils tournent en rond dans leur coin du lac, sans traverser tout le plan d'eau.
    expect(r.maxDrift).toBeLessThan(2500);
  });

  it('suit le vent réglé par l’utilisateur (bascule au Ouest)', () => {
    const { traffic } = makeTraffic();
    let wind = steadyWind(0, 25);
    run(traffic, () => wind, 60);
    wind = steadyWind(270, 25);
    run(traffic, () => wind, 90);
    for (const b of traffic.boats) {
      if (b.maneuver !== 'route') continue;
      const twa = Math.abs(wrapAnglePi(wind.from - b.state.heading));
      expect(twa).toBeGreaterThan(degToRad(38));
    }
  });

  it('voiles sous le vent et gîte du bon côté', () => {
    const { traffic } = makeTraffic();
    const wind = steadyWind(0, 30);
    run(traffic, () => wind, 30);
    for (const b of traffic.boats) {
      if (b.maneuver !== 'route') continue;
      const awa = b.telemetry.apparentWindAngle;
      if (Math.abs(awa) < degToRad(40)) continue;
      // Vent de tribord (awa > 0) → bôme à bâbord (angle < 0) et gîte sur bâbord (< 0).
      expect(Math.sign(b.state.sailAngles.main)).toBe(-Math.sign(awa));
      if (Math.abs(b.telemetry.trueWindAngle) < degToRad(120)) expect(Math.sign(b.state.heel)).toBe(-Math.sign(awa));
    }
  });

  it('s’écarte du voilier du joueur posé droit devant', () => {
    const { traffic } = makeTraffic();
    const wind = steadyWind(0, 30);
    run(traffic, () => wind, 5);
    const b = traffic.boats.find((x) => x.maneuver === 'route')!;
    const player = farPlayer();
    // Le joueur, immobile, 60 m devant l'étrave.
    player.position = {
      x: b.state.position.x + Math.sin(b.state.heading) * 60,
      y: b.state.position.y + Math.cos(b.state.heading) * 60,
    };
    let closest = Infinity;
    for (let t = 0; t < 30; t += 1 / 30) {
      traffic.step({ dt: 1 / 30, simTime: t, windAt: () => wind, player, advanceFactor: 2 });
      closest = Math.min(closest, Math.hypot(b.state.position.x - player.position.x, b.state.position.y - player.position.y));
    }
    expect(closest).toBeGreaterThan(8);
  });

  it('le joueur voit les voiliers comme des obstacles mobiles', () => {
    const { traffic } = makeTraffic();
    traffic.step({ dt: 1 / 30, simTime: 0, windAt: () => steadyWind(0, 20), player: farPlayer(), advanceFactor: 1 });
    const world = withTraffic(lake, traffic);
    const p = traffic.boats[0]!.state.position;
    expect(world.isNavigable(p, 1.5)).toBe(false);
    expect(world.shoreDistance!(p)).toBeLessThan(0);
    expect(world.isNavigable({ x: p.x + 40, y: p.y + 40 }, 1.5)).toBe(true);
  });
});

describe('voiliers du trafic : regroupés sur le plan d’eau de la régate', () => {
  it('placés dans la zone et y restent (vent qui tourne)', async () => {
    const { courseArea } = await import('@/regatta/course');
    const area = courseArea();
    const seeds = placeTraffic(lake, new Rng(3).fork('placement'), { avoid: fishing.map((f) => f.position), area });
    expect(seeds).toHaveLength(10);
    const inside = (p: Vec2, m = 0) => p.x >= area.min.x - m && p.x <= area.max.x + m && p.y >= area.min.y - m && p.y <= area.max.y + m;
    for (const s of seeds) expect(inside(s.position)).toBe(true);
    const traffic = new SailingTraffic(lake, seeds, new Rng(3).fork('circuits'), area);
    const player = farPlayer();
    let out = 0;
    let samples = 0;
    for (const fromDeg of [0, 135, 250]) {
      for (let t = 0; t < 600; t += 1 / 30) {
        traffic.step({ dt: 1 / 30, simTime: t, windAt: () => steadyWind(fromDeg, 30), player, advanceFactor: 2 });
        if (Math.round(t * 30) % 30 === 0) {
          for (const b of traffic.boats) {
            samples++;
            if (!inside(b.state.position, 250)) out++;
          }
        }
      }
    }
    expect(out / samples).toBeLessThan(0.02);
  });
});
