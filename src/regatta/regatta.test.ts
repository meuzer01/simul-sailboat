import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@/core/frame';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { COUNTDOWN, LINE_CENTRE, LINE_LENGTH, REGATTA_COURSE, markPassage } from './course';
import { Regatta, formatRaceTime } from './regatta';
import { FIRST_SIGNAL_DELAY, PROCEDURE_COUNTDOWN } from './startProcedure';

/** Du lancement au départ (s). */
const TOP = FIRST_SIGNAL_DELAY + PROCEDURE_COUNTDOWN;

const C = REGATTA_COURSE;

/** Fait suivre au bateau une polyligne, par pas de `stepM` mètres, `dt` secondes par pas. */
function sail(r: Regatta, pts: Vec2[], t0: number, stepM = 5, dt = 0.5): number {
  let t = t0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / stepM));
    for (let k = 0; k < n; k++) {
      const p0 = { x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n };
      const p1 = { x: a.x + ((b.x - a.x) * (k + 1)) / n, y: a.y + ((b.y - a.y) * (k + 1)) / n };
      r.step(p0, p1, t, t + dt);
      t += dt;
    }
  }
  return t;
}

/** Attend sur place (petits allers-retours au sud de la ligne). */
function wait(r: Regatta, p: Vec2, t0: number, seconds: number, dt = 0.5): number {
  let t = t0;
  while (t < t0 + seconds) {
    r.step(p, p, t, t + dt);
    t += dt;
  }
  return t;
}

/** Point à `d` m de la bouée i, vers l'extérieur. */
const outside = (i: number, d = 40): Vec2 => {
  const m = C.marks[i]!;
  return { x: m.position.x + m.outward.x * d, y: m.position.y + m.outward.y * d };
};
/** Côté départ (est) et côté parcours (ouest) de la ligne. */
const south: Vec2 = { x: LINE_CENTRE.x + 30, y: LINE_CENTRE.y };
const north: Vec2 = { x: LINE_CENTRE.x - 30, y: LINE_CENTRE.y };
const approach: Vec2 = { x: LINE_CENTRE.x + 250, y: LINE_CENTRE.y - 120 };
/** À l'est de la ligne : on y revient après la bouée Est pour la refranchir vers l'ouest. */
const southOfWest: Vec2 = { x: LINE_CENTRE.x + 70, y: LINE_CENTRE.y };

/** Départ régulier : approche, attente du zéro, franchissement d'est en ouest. Renvoie l'instant. */
function regularStart(r: Regatta): number {
  let t = sail(r, [approach, south], 0);
  expect(r.state.phase).toBe('compte');
  t = wait(r, south, t, TOP + 1 - t);
  expect(r.state.phase).toBe('depart');
  t = sail(r, [south, north], t);
  expect(r.state.phase).toBe('course');
  return t;
}

describe('régate : parcours', () => {
  it('ligne de 50 m qui part de la bouée Sud vers le sud, jusqu’au comité, en eau libre', () => {
    expect(Math.hypot(C.lineB.x - C.lineA.x, C.lineB.y - C.lineA.y)).toBeCloseTo(LINE_LENGTH);
    expect(C.lineA.x).toBe(C.lineB.x);
    expect(C.lineA.y).toBeLessThan(C.lineB.y);
    const sud = C.startMark.position;
    expect(C.startMark.name).toBe('Sud');
    expect(C.lineB.x).toBe(sud.x);
    expect(sud.y - C.lineB.y).toBeGreaterThan(2.6); // la bouée (rayon 2,6 m) touche la ligne sans la couvrir
    expect(sud.y - C.lineB.y).toBeLessThan(4);
    // Comité au bout sud, sans couvrir la ligne.
    expect(C.committee.position.x).toBe(C.lineA.x);
    expect(C.lineA.y - C.committee.position.y).toBeGreaterThan(C.committee.length / 2);
    const lake = getForetOrientLake();
    for (const p of [C.lineA, C.lineB, LINE_CENTRE]) {
      expect(lake.depthAt(p)).toBeGreaterThan(5);
      expect(lake.zoneAt(p)).toBeNull();
    }
    // Le bout nord touche la bouée Sud (elle-même un obstacle).
    for (const p of [C.lineA, LINE_CENTRE]) expect(lake.shoreDistance!(p)).toBeGreaterThan(20); // la bouée Sud compte comme obstacle
  });

  it('bouées dans le sens horaire depuis la ligne (bouée Sud) : Ouest, Nord, Est', () => {
    expect(C.marks.map((m) => m.name)).toEqual(['Ouest', 'Nord', 'Est']);
    const bearing = (p: Vec2): number => (Math.atan2(p.x - C.centre.x, p.y - C.centre.y) + 2 * Math.PI) % (2 * Math.PI);
    const b = [LINE_CENTRE, ...C.marks.map((m) => m.position)].map(bearing);
    // Relèvements croissants (sens horaire) en partant de la ligne, au sud.
    let total = 0;
    for (let i = 0; i < b.length; i++) total += (b[(i + 1) % b.length]! - b[i]! + 2 * Math.PI) % (2 * Math.PI);
    expect(total).toBeCloseTo(2 * Math.PI);
  });

  it('passer à l’extérieur dans le bon sens valide la bouée ; à l’intérieur, non', () => {
    const n = C.marks[1]!;
    // Bouée Nord : en la laissant à l'extérieur, on passe au nord d'elle d'ouest en est.
    const out = outside(1, 60);
    const a = { x: out.x - 80, y: out.y };
    const b = { x: out.x + 80, y: out.y };
    expect(markPassage(C, n, a, b)).toBe(1);
    // En sens inverse : −1.
    expect(markPassage(C, n, b, a)).toBe(-1);
    // Même trajet, mais entre la bouée et le centre du triangle : rien.
    const ins = { x: n.position.x - n.outward.x * 60, y: n.position.y - n.outward.y * 60 };
    expect(markPassage(C, n, { x: ins.x - 80, y: ins.y }, { x: ins.x + 80, y: ins.y })).toBe(0);
  });
});

describe('régate : déroulé', () => {
  it('portes : approche puis compte à rebours à moins de 50 m de la ligne', () => {
    const r = new Regatta(C, 'portes');
    const near = { x: LINE_CENTRE.x + 40, y: LINE_CENTRE.y };
    sail(r, [approach, { x: near.x + 30, y: near.y }], 0);
    expect(r.state.phase).toBe('approche');
    sail(r, [{ x: near.x + 30, y: near.y }, near], 100);
    expect(r.state.phase).toBe('compte');
    expect(r.state.countdownLeft).toBeGreaterThan(COUNTDOWN - 3);
    expect(r.state.countdownLeft).toBeLessThanOrEqual(COUNTDOWN);
    expect(r.state.signal).toBeNull();
  });

  it('portes : franchir la ligne avant zéro, régate perdue', () => {
    const r = new Regatta(C, 'portes');
    const t = sail(r, [approach, south], 0);
    wait(r, south, t, 10);
    sail(r, [south, north], t + 10);
    expect(r.state.phase).toBe('perdue');
    expect(r.state.lostReason).toMatch(/anticipé/);
  });

  it('tour complet par l’extérieur : arrivée avec un temps valide', () => {
    const r = new Regatta();
    const t0 = regularStart(r);
    // Chrono parti au top départ (1 s avant la fin de l'attente), puis le temps de rejoindre la ligne.
    const late = r.state.elapsed;
    expect(late).toBeGreaterThan(0);
    expect(late).toBeLessThan(15);
    const t1 = sail(r, [north, outside(0), outside(1), outside(2), southOfWest, north], t0);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(true);
    expect(r.state.nextMark).toBe(3);
    expect(r.state.result!.timeS).toBeGreaterThan(100);
    expect(r.state.result!.timeS).toBeLessThanOrEqual(t1 - t0 + late + 3);
  });

  it('couper par l’intérieur du triangle : arrivée sans score', () => {
    const r = new Regatta();
    const t0 = regularStart(r);
    // L'Ouest par l'extérieur, la Nord coupée par l'intérieur du triangle, puis l'Est.
    const inside = { x: C.marks[1]!.position.x - C.marks[1]!.outward.x * 80, y: C.marks[1]!.position.y - C.marks[1]!.outward.y * 80 };
    sail(r, [north, outside(0), inside, outside(2), southOfWest, north], t0);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(false);
    expect(r.state.result?.missedMark).toBe('Nord');
  });

  it('bouées faites : recouper la ligne vers l’est ne termine pas, vers l’ouest oui', () => {
    const r = new Regatta();
    const t0 = regularStart(r);
    const t1 = sail(r, [north, outside(0), outside(1), outside(2), { x: LINE_CENTRE.x - 200, y: LINE_CENTRE.y + 100 }, { x: LINE_CENTRE.x - 30, y: LINE_CENTRE.y }, south], t0);
    expect(r.state.phase).toBe('course');
    sail(r, [south, north], t1);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(true);
  });

  it('juste après le départ, recouper la ligne ne termine pas la course', () => {
    const r = new Regatta();
    const t0 = regularStart(r);
    sail(r, [north, south, north], t0);
    expect(r.state.phase).toBe('course');
  });

  it('réinitialiser le bateau pendant la course : perdue', () => {
    const r = new Regatta();
    regularStart(r);
    r.noteBoatReset();
    expect(r.state.phase).toBe('perdue');
  });
});

describe('procédure de départ (classique, brume, tempête)', () => {
  it('signaux à 10 s, puis 2 min, 1 min, 30 s et zéro : pavillons L et P, corne à chaque fois', () => {
    const r = new Regatta();
    const seen: unknown[] = [];
    let last = r.state.signal;
    // Loin de la ligne : la procédure n'attend pas qu'on s'approche.
    for (let t = 100; t < 100 + TOP + 5; t += 0.5) {
      r.step(approach, approach, t, t + 0.5);
      const s = r.state.signal;
      if (s !== last) seen.push([t + 0.5 - 100, s!.flagL, s!.flagP, r.state.phase]);
      last = s;
    }
    expect(seen).toEqual([
      [10, true, false, 'compte'],
      [70, true, true, 'compte'],
      [100, true, false, 'compte'],
      [130, false, false, 'depart'],
    ]);
    expect(r.state.horns).toEqual(['corne', 'corne', 'corneLongue', 'corne']);
  });

  it('départ anticipé : corne de 3 s, rappel jusqu’au retour du côté départ, puis nouveau départ possible', () => {
    const r = new Regatta();
    let t = wait(r, south, 0, 30);
    t = sail(r, [south, north], t);
    expect(r.state.recalled).toBe(true);
    expect(r.state.horns.at(-1)).toBe('corneRappel');
    t = wait(r, north, t, TOP - t + 5);
    // Zéro passé, toujours du mauvais côté : le chrono tourne, mais la course ne commence pas.
    expect(r.state.phase).toBe('depart');
    expect(r.state.recalled).toBe(true);
    t = sail(r, [north, south], t);
    expect(r.state.recalled).toBe(false);
    expect(r.state.phase).toBe('depart');
    sail(r, [south, north], t);
    expect(r.state.phase).toBe('course');
    expect(r.state.elapsed).toBeGreaterThan(5);
  });

  it('ligne coupée juste avant zéro, dans le même pas que le départ : rappel quand même', () => {
    const r = new Regatta();
    wait(r, south, 0, TOP - 0.5);
    r.step({ x: LINE_CENTRE.x + 0.1, y: LINE_CENTRE.y }, { x: LINE_CENTRE.x - 5, y: LINE_CENTRE.y }, TOP - 0.5, TOP);
    expect(r.state.phase).toBe('depart');
    expect(r.state.recalled).toBe(true);
  });

  it('l’autre règle se choisit d’un mot : départ anticipé = perdue', () => {
    const r = new Regatta(C, 'classique', undefined, 'perdue');
    const t = wait(r, south, 0, 30);
    sail(r, [south, north], t);
    expect(r.state.phase).toBe('perdue');
    expect(r.state.horns.at(-1)).toBe('corneRappel');
  });
});

describe('régate : chrono', () => {
  it('format minutes:secondes,dixièmes', () => {
    expect(formatRaceTime(0)).toBe('0:00,0');
    expect(formatRaceTime(59.96)).toBe('0:59,9');
    expect(formatRaceTime(754.25)).toBe('12:34,2');
  });
});

describe('régate : chrono au top départ', () => {
  it('le chrono part à la fin du compte à rebours, pas au passage de la ligne', () => {
    const r = new Regatta();
    let t = sail(r, [approach, south], 0);
    t = wait(r, south, t, TOP + 20 - t); // 20 s de retard sur la ligne
    expect(r.state.phase).toBe('depart');
    expect(r.state.elapsed).toBeGreaterThan(19);
    sail(r, [south, north], t);
    expect(r.state.phase).toBe('course');
    expect(r.state.elapsed).toBeGreaterThan(20);
  });
});

describe('beamReach (lancement de régate)', () => {
  it('met le cap à 90° du vent, du côté de la ligne, voiles sous le vent', async () => {
    const { beamReach } = await import('@/sim/simulation');
    const { LINE_CENTRE } = await import('./course');
    const boat = {
      position: { x: LINE_CENTRE.x + 300, y: LINE_CENTRE.y },
      velocity: { x: 0, y: 4 },
      heading: 0,
      yawRate: 0.2,
      heel: 0.3,
      heelRate: 0.1,
      sailAngles: { main: 0.4, jib: 0.5 },
      rudderAngle: 0.2,
    };
    beamReach(boat, 0, LINE_CENTRE); // vent du Nord, ligne à l'ouest
    expect(boat.heading).toBeCloseTo((3 * Math.PI) / 2, 6); // cap Ouest
    expect(boat.velocity.x).toBeCloseTo(-4, 6);
    expect(boat.velocity.y).toBeCloseTo(0, 6);
    // Cap Ouest, vent du Nord : vent sur tribord → voiles à bâbord.
    expect(boat.sailAngles.main).toBeLessThan(0);
    expect(boat.sailAngles.jib).toBeLessThan(0);
    expect(boat.yawRate).toBe(0);
    expect(boat.rudderAngle).toBe(0);
  });
});
