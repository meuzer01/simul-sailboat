import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@/core/frame';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { COUNTDOWN, LINE_CENTRE, LINE_LENGTH, REGATTA_COURSE, markPassage } from './course';
import { Regatta, formatRaceTime } from './regatta';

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
const south: Vec2 = { x: LINE_CENTRE.x, y: LINE_CENTRE.y - 30 };
const north: Vec2 = { x: LINE_CENTRE.x, y: LINE_CENTRE.y + 30 };

/** Départ régulier : approche, attente du zéro, franchissement vers le Nord. Renvoie l'instant. */
function regularStart(r: Regatta): number {
  let t = sail(r, [{ x: -90, y: 430 }, south], 0);
  expect(r.state.phase).toBe('compte');
  t = wait(r, south, t, COUNTDOWN + 1);
  expect(r.state.phase).toBe('depart');
  t = sail(r, [south, north], t);
  expect(r.state.phase).toBe('course');
  return t;
}

describe('régate : parcours', () => {
  it('ligne de 50 m Ouest-Est, en eau libre et profonde', () => {
    expect(Math.hypot(C.lineB.x - C.lineA.x, C.lineB.y - C.lineA.y)).toBeCloseTo(LINE_LENGTH);
    expect(C.lineA.y).toBe(C.lineB.y);
    const lake = getForetOrientLake();
    for (const p of [C.lineA, C.lineB, LINE_CENTRE]) {
      expect(lake.depthAt(p)).toBeGreaterThan(5);
      expect(lake.zoneAt(p)).toBeNull();
      expect(lake.shoreDistance!(p)).toBeGreaterThan(150);
    }
  });

  it('bouées dans le sens horaire depuis la ligne : Ouest, Nord, Est', () => {
    expect(C.marks.map((m) => m.name)).toEqual(['Ouest', 'Nord', 'Est']);
    const bearing = (p: Vec2): number => (Math.atan2(p.x - C.centre.x, p.y - C.centre.y) + 2 * Math.PI) % (2 * Math.PI);
    const b = [LINE_CENTRE, ...C.marks.map((m) => m.position)].map(bearing);
    // Relèvements croissants (sens horaire) en partant de la ligne, au sud.
    let total = 0;
    for (let i = 0; i < b.length; i++) total += (b[(i + 1) % b.length]! - b[i]! + 2 * Math.PI) % (2 * Math.PI);
    expect(total).toBeCloseTo(2 * Math.PI);
  });

  it('passer à l’extérieur dans le bon sens valide la bouée ; à l’intérieur, non', () => {
    const w = C.marks[0]!;
    // Bouée Ouest : en la laissant à l'extérieur, on remonte vers le nord à l'ouest d'elle.
    const out = outside(0, 60);
    const a = { x: out.x, y: out.y - 80 };
    const b = { x: out.x, y: out.y + 80 };
    expect(markPassage(C, w, a, b)).toBe(1);
    // En sens inverse : −1.
    expect(markPassage(C, w, b, a)).toBe(-1);
    // Même trajet, mais entre la bouée et le centre du triangle : rien.
    const ins = { x: w.position.x - w.outward.x * 60, y: w.position.y - w.outward.y * 60 };
    expect(markPassage(C, w, { x: ins.x, y: ins.y - 80 }, { x: ins.x, y: ins.y + 80 })).toBe(0);
  });
});

describe('régate : déroulé', () => {
  it('approche puis compte à rebours à moins de 50 m de la ligne', () => {
    const r = new Regatta();
    sail(r, [{ x: -90, y: 430 }, { x: -200, y: 560 }], 0);
    expect(r.state.phase).toBe('approche');
    sail(r, [{ x: -200, y: 560 }, { x: -250, y: 610 }], 100);
    expect(r.state.phase).toBe('compte');
    expect(r.state.countdownLeft).toBeGreaterThan(COUNTDOWN - 3);
  });

  it('franchir la ligne avant zéro : régate perdue', () => {
    const r = new Regatta();
    const t = sail(r, [{ x: -90, y: 430 }, south], 0);
    wait(r, south, t, 10);
    sail(r, [south, north], t + 10);
    expect(r.state.phase).toBe('perdue');
    expect(r.state.lostReason).toMatch(/anticipé/);
  });

  it('repasser la ligne vers le sud pendant le compte à rebours est permis', () => {
    const r = new Regatta();
    let t = sail(r, [{ x: -250, y: 900 }, north], 0); // arrive par le nord
    expect(r.state.phase).toBe('compte');
    t = sail(r, [north, south], t);
    expect(r.state.phase).toBe('compte');
    t = wait(r, south, t, COUNTDOWN);
    sail(r, [south, north], t);
    expect(r.state.phase).toBe('course');
  });

  it('tour complet par l’extérieur : arrivée avec un temps valide', () => {
    const r = new Regatta();
    const t0 = regularStart(r);
    expect(r.state.elapsed).toBeLessThan(5);
    const t1 = sail(r, [north, outside(0), outside(1), outside(2), north, south], t0);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(true);
    expect(r.state.nextMark).toBe(3);
    expect(r.state.result!.timeS).toBeGreaterThan(100);
    expect(r.state.result!.timeS).toBeLessThanOrEqual(t1 - t0 + 3);
  });

  it('couper par l’intérieur du triangle : arrivée sans score', () => {
    const r = new Regatta();
    const t0 = regularStart(r);
    // Ouest et Est par l'extérieur, mais la Nord laissée à l'extérieur… par l'intérieur.
    const inside = { x: C.marks[1]!.position.x - C.marks[1]!.outward.x * 80, y: C.marks[1]!.position.y - C.marks[1]!.outward.y * 80 };
    sail(r, [north, outside(0), inside, outside(2), north, south], t0);
    expect(r.state.phase).toBe('arrivee');
    expect(r.state.result?.valid).toBe(false);
    expect(r.state.result?.missedMark).toBe('Nord');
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

describe('régate : chrono', () => {
  it('format minutes:secondes,dixièmes', () => {
    expect(formatRaceTime(0)).toBe('0:00,0');
    expect(formatRaceTime(59.96)).toBe('0:59,9');
    expect(formatRaceTime(754.25)).toBe('12:34,2');
  });
});
