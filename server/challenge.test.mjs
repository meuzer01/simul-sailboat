import { describe, expect, it } from 'vitest';
import { classementChallenge, debutSemaine, places, ecartAngle, heureParis, semaineA, tirerVent, ventAutorise, VENT_FORCES_KMH } from './challenge.mjs';
import { RegattaStore } from './regattaStore.mjs';

const iso = (t) => new Date(t).toISOString();

describe('Semaines du challenge (lundi 4 h, heure de Paris)', () => {
  it('course 1 = lundi 14 décembre 2026 à 4 h (3 h UTC en hiver)', () => {
    expect(iso(debutSemaine(1))).toBe('2026-12-14T03:00:00.000Z');
    expect(iso(debutSemaine(2))).toBe('2026-12-21T03:00:00.000Z');
    expect(iso(debutSemaine(8))).toBe('2027-02-01T03:00:00.000Z');
  });
  it('heure d’été : lundi 4 h = 2 h UTC', () => {
    expect(iso(heureParis(2027, 3, 29, 4))).toBe('2027-03-29T02:00:00.000Z');
    expect(iso(heureParis(2027, 3, 22, 4))).toBe('2027-03-22T03:00:00.000Z');
    expect(iso(debutSemaine(16))).toBe('2027-03-29T02:00:00.000Z');
  });
  it('numéro de semaine', () => {
    expect(semaineA(Date.parse('2026-12-13T08:00:00Z'))).toBe(0);
    expect(semaineA(Date.parse('2026-12-14T02:59:59Z'))).toBe(0);
    expect(semaineA(Date.parse('2026-12-14T03:00:00Z'))).toBe(1);
    expect(semaineA(Date.parse('2026-12-21T02:59:00Z'))).toBe(1);
    expect(semaineA(Date.parse('2026-12-21T03:00:00Z'))).toBe(2);
    expect(semaineA(Date.parse('2027-02-08T03:00:00Z'))).toBe(9);
    expect(semaineA(Date.parse('2027-03-29T02:30:00Z'))).toBe(16);
  });
});

describe('Vent de la semaine', () => {
  it('direction à au moins 30° de la précédente, force parmi 15/30/55/70', () => {
    let prev = 0;
    for (let i = 0; i < 2000; i++) {
      const v = tirerVent(prev, Math.random);
      expect(ecartAngle(v.dirDeg, prev)).toBeGreaterThanOrEqual(30);
      expect(VENT_FORCES_KMH).toContain(v.forceKmh);
      expect(v.dirDeg).toBeGreaterThanOrEqual(0);
      expect(v.dirDeg).toBeLessThan(360);
      expect(v.dirDeg < 45 || (v.dirDeg > 145 && v.dirDeg < 240) || v.dirDeg > 300).toBe(true);
      prev = v.dirDeg;
    }
  });
  it('bornes du tirage', () => {
    expect(ecartAngle(tirerVent(0, () => 0).dirDeg, 0)).toBe(30);
    expect(ecartAngle(tirerVent(0, () => 0.999999).dirDeg, 0)).toBe(30);
    expect(tirerVent(350, () => 0.999999).forceKmh).toBe(70);
  });
  it('jamais de vent d’Est (45°-145°) ni d’Ouest (240°-300°), bornes comprises', () => {
    expect(ventAutorise(40)).toBe(true);
    expect(ventAutorise(45)).toBe(false);
    expect(ventAutorise(100)).toBe(false);
    expect(ventAutorise(145)).toBe(false);
    expect(ventAutorise(150)).toBe(true);
    expect(ventAutorise(235)).toBe(true);
    expect(ventAutorise(240)).toBe(false);
    expect(ventAutorise(270)).toBe(false);
    expect(ventAutorise(300)).toBe(false);
    expect(ventAutorise(305)).toBe(true);
    for (const prev of [0, 15, 100, 160, 270, 330]) {
      for (let i = 0; i < 300; i++) expect(ventAutorise(tirerVent(prev, Math.random).dirDeg)).toBe(true);
    }
    // Après un vent de 15° : 0° à 40° trop proches, 45° à 145° exclus → 1er choix 150°.
    expect(tirerVent(15, () => 0).dirDeg).toBe(150);
  });
});

describe('Points du challenge', () => {
  const ordres = {
    1: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
    2: ['b', 'a'],
    3: ['g'],
  };
  const course = (cles) => cles.map((cle, i) => ({ cle, tempsS: 600 + i }));
  const tab = classementChallenge((s) => course(ordres[s] ?? []), 4);
  const get = (k) => tab.find((l) => l.cle === k);
  it('50/40/30/20/10 puis 5 ; -5 par course ratée, jamais sous 0', () => {
    // a : 50 + 40 - 5 = 85 ; b : 40 + 50 - 5 = 85 ; c : 30 - 5 - 5 = 20 ; f : 5 - 5 - 5 = 0 ; g : 5 - 5 + 50 (seul, 1er) = 50
    expect(get('a').points).toBe(85);
    expect(get('b').points).toBe(85);
    expect(get('c').points).toBe(20);
    expect(get('f').points).toBe(0);
    expect(get('g').points).toBe(50);
    expect(get('g').courues).toBe(2);
    expect(get('a').parCourse.slice(0, 4).map((p) => p && p.points)).toEqual([50, 40, -5, null]);
    expect(get('f').parCourse[2]).toEqual({ absent: true, points: 0 });
  });
  it('la semaine en cours compte comme courue mais ses points sont provisoires', () => {
    const t = classementChallenge((s) => (s === 1 ? course(['x']) : []), 1);
    expect(t[0]).toMatchObject({ cle: 'x', points: 0, courues: 1 });
    expect(t[0].parCourse[0]).toEqual({ rang: 1, points: 50, provisoire: true });
  });
  it('après la 8e course, le total ne bouge plus', () => {
    const t = classementChallenge((s) => course(s <= 8 ? ['x'] : ['y']), 12);
    expect(t).toHaveLength(1);
    expect(t[0].points).toBe(400);
    expect(t[0].courues).toBe(8);
  });
});

describe('Égalité de points', () => {
  const classer = (courses, courante) => classementChallenge((s) => Object.entries(courses[s] ?? {}).map(([cle, tempsS]) => ({ cle, tempsS })).sort((x, y) => x.tempsS - y.tempsS), courante);
  it('le plus petit temps cumulé passe devant, course en cours non comptée', () => {
    // a et b : 50 + 40 = 90 points chacun ; b a le cumul le plus court.
    const t = classer({ 1: { a: 600, b: 610 }, 2: { b: 700.1, a: 750.2 }, 3: { a: 500 } }, 3);
    expect(t.map((l) => [l.cle, l.rang, l.points, l.tempsCumuleS])).toEqual([['b', 1, 90, 1310.1], ['a', 2, 90, 1350.2]]);
  });
  it('même temps cumulé = même place ; aucune course terminée = après les autres', () => {
    const t = classer({ 1: { a: 600.1, b: 610.2 }, 2: { b: 600.1, a: 610.2 }, 3: { c: 500 } }, 3);
    expect(t.map((l) => [l.cle, l.rang])).toEqual([['a', 1], ['b', 1], ['c', 3]]);
    const z = classer({ 1: { a: 1, b: 2, c: 3, d: 4, e: 5, f: 600 }, 3: { n: 500 } }, 3);
    expect(z.filter((l) => l.points === 0).map((l) => [l.cle, l.tempsCumuleS])).toEqual([['f', 600], ['n', null]]);
  });
  it('le temps cumulé n’est envoyé que pour les ex æquo', () => {
    const cles = ['a', 'b', 'c'];
    const res = (cle, semaine, tempsS) => ({ cle, semaine, tempsS, le: '2026-12-15T09:00:00.000Z' });
    const st = new RegattaStore({
      comptes: cles.map((p) => ({ pseudo: p, sel: '00', hash: '00' })),
      resultats: [res('a', 1, 600), res('b', 1, 610), res('c', 1, 620), res('b', 2, 700), res('a', 2, 750), res('c', 2, 800)],
    });
    const l = st.scores(undefined, Date.parse('2026-12-29T09:00:00Z')).classement.lignes;
    expect(l.map((x) => [x.pseudo, x.rang, x.tempsCumuleS])).toEqual([['b', 1, 1310], ['a', 2, 1350], ['c', 3, null]]);
  });
});

describe('Égalité de temps', () => {
  it('même place et mêmes points', () => {
    const tab = [{ cle: 'a', tempsS: 600 }, { cle: 'b', tempsS: 610.3 }, { cle: 'c', tempsS: 610.3 }, { cle: 'd', tempsS: 620 }];
    expect(places(tab)).toEqual([1, 2, 2, 4]);
    const t = classementChallenge((s) => (s === 1 ? tab : []), 2);
    expect(t.map((l) => [l.cle, l.points])).toEqual([['a', 50], ['b', 40], ['c', 40], ['d', 20]]);
  });
});

describe('RegattaStore et semaines', () => {
  const T0 = Date.parse('2026-12-13T09:00:00Z'); // semaine d'essai
  const T1 = Date.parse('2026-12-15T09:00:00Z'); // course 1
  const T2 = Date.parse('2026-12-22T09:00:00Z'); // course 2

  it('tableau par semaine, vent tiré au reset, points et cumul', () => {
    const st = new RegattaStore({}, { rand: () => 0.5 });
    const ja = st.inscription({ email: 'j3@test.fr', pseudo: 'Anne', motDePasse: 'abcd' }, T0).body.jeton;
    const jb = st.inscription({ email: 'j4@test.fr', pseudo: 'Bob', motDePasse: 'abcd' }, T0).body.jeton;
    expect(st.resultat(ja, { tempsS: 900 }, T0).status).toBe(201);
    let sc = st.scores(ja, T0);
    expect(sc.semaine).toMatchObject({ n: 0, vent: { dirDeg: 0, forceKmh: 30 } });
    expect(sc.top).toHaveLength(1);
    expect(sc.classement.lignes).toHaveLength(0);

    sc = st.scores(undefined, T1);
    expect(sc.semaine.n).toBe(1);
    expect(sc.top).toHaveLength(0); // nouvelle semaine : tableau vide
    expect(ecartAngle(sc.semaine.vent.dirDeg, 0)).toBeGreaterThanOrEqual(30);
    expect(sc.semaine.fin).toBe('2026-12-21T03:00:00.000Z');

    expect(st.resultat(ja, { tempsS: 1000, semaine: 1 }, T1).status).toBe(201);
    expect(st.resultat(jb, { tempsS: 950, semaine: 1 }, T1).body.rang).toBe(1);
    expect(st.resultat(jb, { tempsS: 950, semaine: 0 }, T1).status).toBe(409);
    // Plusieurs essais dans la semaine : seul le meilleur temps compte.
    expect(st.resultat(ja, { tempsS: 1200, semaine: 1 }, T1).status).toBe(201);
    expect(st.resultat(ja, { tempsS: 980, semaine: 1 }, T1).body.rang).toBe(2);

    sc = st.scores(jb, T2);
    expect(sc.semaine.n).toBe(2);
    expect(ecartAngle(sc.semaine.vent.dirDeg, st.semaines.get(1).dirDeg)).toBeGreaterThanOrEqual(30);
    expect(sc.classement.lignes.map((l) => [l.pseudo, l.points, l.courues])).toEqual([
      ['Bob', 50, 1],
      ['Anne', 40, 1],
    ]);
    expect(sc.classement.moi.pseudo).toBe('Bob');
    const s1 = st.scores(undefined, T2, 1);
    expect(s1.semaine).toMatchObject({ n: 1, enCours: false });
    expect(s1.top.map((l) => [l.pseudo, l.points])).toEqual([['Bob', 50], ['Anne', 40]]);

    // Vent et résultats gardés au rechargement
    const st2 = new RegattaStore(JSON.parse(JSON.stringify(st)));
    expect(st2.semaines.get(1)).toEqual(st.semaines.get(1));
    expect(st2.scores(undefined, T2).classement.lignes).toHaveLength(2);
  });

  it('les anciens résultats sans semaine sont rangés d’après leur date', () => {
    const st = new RegattaStore({ comptes: [{ pseudo: 'fabM', sel: '00', hash: '00' }], resultats: [{ cle: 'fabm', tempsS: 940.6, le: '2026-12-12T20:00:00.000Z' }] });
    expect(st.resultats[0].semaine).toBe(0);
    expect(st.scores(undefined, T0).top[0].pseudo).toBe('fabM');
    expect(st.scores(undefined, T1).top).toHaveLength(0);
  });
});
