import { describe, expect, it } from 'vitest';
import { BOTS, instantSemaine, planifier, tempsBoost, tempsNormal } from './bots.mjs';
import { RegattaStore } from './regattaStore.mjs';
import { debutSemaine } from './challenge.mjs';

const H = 3600_000;

describe('Robots : programme de la semaine', () => {
  it('2 à 4 régates par robot, du lundi au samedi soir, et un boost mercredi-jeudi', () => {
    for (let i = 0; i < 200; i++) {
      const plan = planifier(2, 0, Math.random);
      for (const p of BOTS) {
        const k = plan.filter((r) => r.pseudo === p && !r.boost).length;
        expect(k).toBeGreaterThanOrEqual(2);
        expect(k).toBeLessThanOrEqual(4);
      }
      for (const r of plan) {
        expect(r.at).toBeGreaterThanOrEqual(debutSemaine(2));
        expect(r.at).toBeLessThanOrEqual(instantSemaine(2, 5, 23));
      }
      const boosts = plan.filter((r) => r.boost);
      expect(boosts).toHaveLength(1);
      expect(boosts[0].at).toBeGreaterThanOrEqual(instantSemaine(2, 2, 12)); // mercredi midi
      expect(boosts[0].at).toBeLessThanOrEqual(instantSemaine(2, 3, 22)); // jeudi 22 h
    }
  });
  it('lancé en cours de semaine : rien dans le passé ; après samedi : rien', () => {
    const now = instantSemaine(3, 4, 10); // vendredi
    const plan = planifier(3, now, Math.random);
    expect(plan.every((r) => r.at >= now)).toBe(true);
    expect(plan.some((r) => r.boost)).toBe(true); // boost repoussé avant samedi soir
    expect(planifier(3, instantSemaine(3, 6, 1), Math.random)).toHaveLength(0);
  });
});

describe('Robots : temps', () => {
  const tab = [600, 610, 620, 630, 640, 650, 660, 670, 680, 690];
  it('entre le 1er et le 8e, sans battre le 1er', () => {
    for (let i = 0; i < 500; i++) {
      const t = tempsNormal(tab, Math.random);
      expect(t).toBeGreaterThan(600);
      expect(t).toBeLessThanOrEqual(670);
    }
  });
  it('boost : 2 à 7 s devant le premier', () => {
    for (let i = 0; i < 500; i++) {
      const t = tempsBoost(tab, Math.random);
      expect(600 - t).toBeGreaterThanOrEqual(2);
      expect(600 - t).toBeLessThanOrEqual(7);
    }
    expect(tempsBoost([], Math.random)).toBeNull();
  });
  it('peu de temps au tableau', () => {
    expect(tempsNormal([], () => 0)).toBe(780);
    expect(tempsNormal([], () => 0, 'portes')).toBeCloseTo(780 * 1.63, 6);
    expect(tempsNormal([700], () => 1)).toBe(790);
  });
});

describe('Robots dans le RegattaStore', () => {
  it('comptes non connectables, temps écrits à l’heure, points du challenge', () => {
    const st = new RegattaStore({}, { rand: Math.random });
    expect(st.connexion({ pseudo: 'Erwan29', motDePasse: '' }, 0).status).toBe(401);
    expect(st.connexion({ pseudo: 'erwan29', motDePasse: 'abcd' }, 0).status).toBe(401);
    expect(st.inscription({ email: 'j1@test.fr', pseudo: 'MarinDu77', motDePasse: 'abcd' }, 0).status).toBe(409);
    const t0 = debutSemaine(1) + H;
    const j = st.inscription({ email: 'j2@test.fr', pseudo: 'Fab', motDePasse: 'abcd' }, t0).body.jeton;
    st.robots(t0);
    expect(st.resultat(j, { tempsS: 900, semaine: 1 }, t0 + H).status).toBe(201);
    // Toute la semaine, minute par minute
    for (let t = t0; t < debutSemaine(2) - H; t += 60_000) st.robots(t);
    const plan = st.semaines.get(1).robots;
    expect(plan.every((r) => r.fait)).toBe(true);
    const sc = st.scores(j, debutSemaine(2) - H, 1);
    const pseudos = sc.top.map((l) => l.pseudo);
    for (const b of BOTS) expect(pseudos).toContain(b);
    // Le boost est passé devant Fab
    expect(sc.top[0].pseudo).not.toBe('Fab');
    expect(900 - sc.top[0].tempsS).toBeGreaterThanOrEqual(2);
    // Points du challenge la semaine suivante
    const s2 = st.scores(undefined, debutSemaine(2) + H);
    expect(s2.classement.lignes).toHaveLength(4);
    expect(s2.classement.lignes[0].points).toBe(50);
    // Rechargement : comptes robots non dupliqués
    const st2 = new RegattaStore(JSON.parse(JSON.stringify(st)));
    expect([...st2.comptes.values()].filter((c) => c.bot)).toHaveLength(3);
  });
  it('un pseudo déjà pris par un joueur reste au joueur', () => {
    const st = new RegattaStore({ comptes: [{ pseudo: 'Erwan29', sel: 'aa', hash: 'bb', creeLe: '' }] });
    expect(st.comptes.get('erwan29').bot).toBeUndefined();
  });
});
