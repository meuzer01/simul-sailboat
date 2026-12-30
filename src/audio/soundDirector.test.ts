import { describe, expect, it } from 'vitest';
import { MAIN_LOWERED } from '@/contracts';
import { Rng } from '@/core/rng';
import { degToRad, kmhToMs, wrapAnglePi } from '@/core/units';
import { createSimModules } from '@/modules';
import { idealSpinnakerControls } from '@/physics/spinnaker';
import { Simulation } from '@/sim/simulation';
import { SoundDirector, gullLoudness, soundScene, spotFrom, type Shot, type ShotKind, type SoundFrame, type SoundScene } from './soundDirector';

const DT = 1 / 60;
const FULL = { luff: 0, area: 1, angle: -0.4 };
const scene = (patch: Partial<SoundScene> = {}): SoundScene => ({
  dt: DT, paused: false, over: 'non', windSpeed: 8, windAngle: degToRad(60), boatSpeed: 2.5, distance: 20,
  sails: { main: { ...FULL }, jib: { ...FULL }, spi: { luff: 0, area: 0, angle: 0 } }, ...patch,
});
const sails = (main: Partial<typeof FULL>): SoundScene['sails'] => ({ ...scene().sails, main: { ...FULL, ...main } });
const director = (): SoundDirector => new SoundDirector(new Rng(1));
function run(d: SoundDirector, seconds: number, at: (t: number) => SoundScene): { shots: Shot[]; frames: SoundFrame[] } {
  const frames: SoundFrame[] = [];
  for (let t = 0; t < seconds; t += DT) frames.push(d.step(at(t)));
  return { frames, shots: frames.flatMap((f) => f.shots) };
}
const count = (shots: readonly Shot[], kind: ShotKind): number => shots.filter((s) => s.kind === kind).length;
const mean = (f: SoundFrame[], k: 'wind' | 'water'): number => f.reduce((s, x) => s + x[k].gain, 0) / f.length;

describe('vent et eau', () => {
  it('le souffle suit la force du vent', () => {
    const at = (kmh: number): number => mean(run(director(), 10, () => scene({ windSpeed: kmhToMs(kmh) })).frames, 'wind');
    expect(at(10)).toBeLessThan(at(30) / 2);
    expect(at(60)).toBeGreaterThan(at(30) * 2);
  });

  it('l’eau suit la vitesse ; à l’arrêt il reste un petit clapot irrégulier', () => {
    const still = run(director(), 30, () => scene({ boatSpeed: 0 }));
    const fast = run(director(), 30, () => scene({ boatSpeed: 4 }));
    expect(mean(still.frames, 'water')).toBe(0);
    expect(mean(fast.frames, 'water')).toBeGreaterThan(0.02);
    expect(count(still.shots, 'clapot')).toBeGreaterThan(15);
    expect(count(fast.shots, 'clapot')).toBeGreaterThan(count(still.shots, 'clapot'));
  });

  it('en pause : voiles muettes, vent et eau baissés', () => {
    const on = run(director(), 10, () => scene({ sails: sails({ luff: 1 }) }));
    const off = run(director(), 10, () => scene({ sails: sails({ luff: 1 }), paused: true }));
    expect(count(on.shots, 'battement')).toBeGreaterThan(40);
    expect(count(off.shots, 'battement')).toBe(0);
    expect(mean(off.frames, 'water')).toBeLessThan(mean(on.frames, 'water') / 2);
    expect(mean(off.frames, 'wind')).toBeLessThan(mean(on.frames, 'wind'));
  });
});

describe('moteur', () => {
  const at = (t: number): SoundScene => scene(t < 1 ? {} : t < 2.4 ? { engine: { phase: 'demarre', rev: 0 } } : t < 8 ? { engine: { phase: 'tourne', rev: t < 5 ? 0 : 1 } } : {});
  it('démarreur, ralenti, plein régime, puis arrêt : chaque bruit une fois', () => {
    const { frames, shots } = run(director(), 10, at);
    expect(count(shots, 'demarreur')).toBe(1);
    expect(count(shots, 'arret')).toBe(1);
    const f = (t: number): SoundFrame['engine'] => frames[Math.round(t / DT)]!.engine;
    expect(f(2).gain).toBe(0);
    expect(f(4).gain).toBeGreaterThan(0.03);
    expect(f(7).beat).toBeGreaterThan(2 * f(4).beat);
    expect(f(7).gain).toBeGreaterThan(f(4).gain);
    expect(f(9).gain).toBe(0);
  });
  it('partie remise à zéro : le moteur se tait sans bruit d’arrêt', () => {
    const d = director();
    run(d, 3, () => scene({ engine: { phase: 'tourne', rev: 0 } }));
    d.jump();
    expect(count(run(d, 1, () => scene()).shots, 'arret')).toBe(0);
  });
});

describe('coup de vent', () => {
  it('chaque choc d’étrave s’entend, plus fort s’il est violent', () => {
    const at = (slam: number): Shot[] => run(director(), 1, (t) => scene({ slam: t === 0 ? slam : 0 })).shots.filter((s) => s.kind === 'paquet');
    expect(at(0)).toHaveLength(0);
    expect(at(1)).toHaveLength(1);
    expect(at(1)[0]!.gain).toBeGreaterThan(at(0.2)[0]!.gain * 2);
  });

  it('le spi se déchire une fois', () => {
    expect(count(run(director(), 1, (t) => scene({ tear: t === 0 })).shots, 'dechirure')).toBe(1);
  });
});

describe('voiles', () => {
  it('silence quand la voile porte, est affalée ou enroulée', () => {
    expect(count(run(director(), 10, () => scene()).shots, 'battement')).toBe(0);
    expect(run(director(), 10, () => scene({ sails: sails({ luff: 1, area: 0 }) })).shots.filter((s) => s.kind !== 'clapot')).toHaveLength(0);
  });

  it('claque une seule fois quand elle se regonfle, pas quand elle oscille', () => {
    const { shots } = run(director(), 10, (t) => scene({ sails: sails({ luff: t > 4 && t < 6 ? 1 : 0 }) }));
    expect(count(shots, 'claquement')).toBe(1);
    const shaky = run(director(), 10, (t) => scene({ sails: sails({ luff: t % 1 < 0.5 ? 1 : 0 }) }));
    expect(count(shaky.shots, 'claquement')).toBeLessThanOrEqual(4);
  });

  it('pas de claquement après une réinitialisation, ni une fois la partie finie', () => {
    const d = director();
    run(d, 4, () => scene({ sails: sails({ luff: 1 }) }));
    d.jump();
    expect(count(run(d, 3, () => scene()).shots, 'claquement')).toBe(0);
    const wreck = run(director(), 5, (t) => scene({ over: 'naufrage', sails: sails({ luff: t < 3 ? 1 : 0 }) })).shots;
    expect(wreck.every((s) => s.kind === 'clapot')).toBe(true);
  });
});

describe('mouettes', () => {
  it('envol : ailes et cris près du bateau, rien au loin', () => {
    const d = director();
    const spot = { pan: 0.4, distance: 45 };
    const near = Array.from({ length: 5 }, () => d.step(scene(), { departures: [spot, spot], flocks: [] })).flatMap((f) => f.shots);
    expect(count(near, 'ailes')).toBe(10);
    expect(count(near, 'cri')).toBeGreaterThan(3);
    expect(near.find((s) => s.kind === 'ailes')!.pan).toBe(0.4);
    const far = d.step(scene(), { departures: [{ pan: 0, distance: 600 }], flocks: [{ pan: 0, distance: 600 }] }).shots;
    expect(count(far, 'ailes') + count(far, 'cri')).toBe(0);
  });

  it('distance et côté sont ceux vus de la caméra', () => {
    const ear = { x: 0, y: 5, z: 0 };
    expect(spotFrom(ear, { x: 1, y: 0, z: 0 }, { x: 50, y: 5, z: 0 })).toEqual({ distance: 50, pan: 0.85 });
    expect(spotFrom(ear, { x: 1, y: 0, z: 0 }, { x: 0, y: 5, z: -50 }).pan).toBe(0);
    expect(gullLoudness(20)).toBe(1);
    expect(gullLoudness(300)).toBe(0);
  });
});

/** Vraie simulation : un pilote tient l'angle au vent réel demandé, le bruiteur écoute. */
function sail(seconds: number, helm: (t: number) => number, sheets: (sim: Simulation, t: number) => void): { shots: (Shot & { t: number })[] } {
  const sim = new Simulation(createSimModules(5), 5);
  sim.state.options.speedFactor = 0.01; // presque sur place : pas de rive pendant l'essai
  sim.dispatch({ type: 'wind', patch: { meanSpeed: kmhToMs(30), gustiness: 0, shiftAmplitude: 0 } });
  const d = director();
  const shots: (Shot & { t: number })[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    const t = i / 60;
    const s = sim.state;
    const error = wrapAnglePi(s.telemetry.trueWindAngle - degToRad(helm(t)));
    s.controls.rudder = Math.max(-1, Math.min(1, 2.5 * error - 1.5 * s.boat.yawRate));
    sheets(sim, t);
    sim.loop.tick(DT);
    for (const shot of d.step(soundScene(s.boat, s, DT, 25)).shots) shots.push({ ...shot, t });
  }
  return { shots };
}
const trim = (main: number, jib: number) => (sim: Simulation): void => {
  sim.state.controls.sails.mainSheet = main;
  sim.state.controls.sails.jibSheet = jib;
};
const after = (s: readonly (Shot & { t: number })[], from: number, to = Infinity): (Shot & { t: number })[] => s.filter((x) => x.t >= from && x.t < to);

describe('avec la vraie physique', () => {
  it('travers bien réglé : ni battement ni claquement ; écoutes larguées : ça faseye', () => {
    const { shots } = sail(40, () => 90, (sim, t) => (t < 25 ? trim(0.45, 0.45) : trim(1, 1))(sim));
    expect(count(after(shots, 12, 25), 'battement')).toBe(0);
    expect(count(after(shots, 12, 25), 'claquement')).toBe(0);
    expect(count(after(shots, 30), 'battement')).toBeGreaterThan(60);
  });

  it('virement : ça bat dans le lit du vent, puis chaque voile claque une fois', () => {
    const { shots } = sail(45, (t) => (t < 20 ? 50 : -50), trim(0.08, 0.08));
    expect(count(after(shots, 20), 'battement')).toBeGreaterThan(5);
    const snaps = after(shots, 20).filter((s) => s.kind === 'claquement');
    expect(snaps.length).toBeGreaterThanOrEqual(1);
    expect(snaps.length).toBeLessThanOrEqual(2);
  });

  it('empannage : la bôme passe et claque', () => {
    const { shots } = sail(60, (t) => (t < 25 ? 155 : -155), trim(0.9, 0.9));
    const snaps = after(shots, 25).filter((s) => s.kind === 'claquement');
    expect(snaps.length).toBeGreaterThanOrEqual(1);
    expect(snaps.length).toBeLessThanOrEqual(4);
  });

  it('tout affalé : les voiles se taisent', () => {
    const { shots } = sail(20, () => 60, (sim) => {
      sim.state.controls.sails.mainReef = MAIN_LOWERED;
      sim.state.controls.sails.jibFurl = 1;
    });
    expect(after(shots, 1).every((s) => s.kind === 'clapot')).toBe(true);
  });

  it('spi : il bat à l’envoi, claque en se gonflant, puis se tait une fois réglé', () => {
    const { shots } = sail(60, () => 150, (sim, t) => {
      trim(0.85, 0.85)(sim);
      sim.state.controls.sails.jibFurl = 1;
      if (t === 20) sim.dispatch({ type: 'spinnaker', up: true });
      const spi = sim.state.controls.sails.spinnaker;
      if (spi && t > 20) Object.assign(spi, idealSpinnakerControls(sim.state.telemetry.apparentWindAngle));
    });
    expect(count(after(shots, 12, 20), 'battement')).toBe(0);
    expect(count(after(shots, 20, 35), 'battement')).toBeGreaterThan(10);
    expect(count(after(shots, 20, 40), 'claquement')).toBe(1);
    expect(count(after(shots, 45), 'battement')).toBe(0);
  });
});
