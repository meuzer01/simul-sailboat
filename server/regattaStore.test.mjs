import { describe, expect, it } from 'vitest';
import { RegattaStore, JETON_DUREE_MS, TEMPS_MIN_S } from './regattaStore.mjs';

const T0 = Date.parse('2026-12-12T10:00:00Z');

describe('RegattaStore : comptes', () => {
  it('inscription puis connexion ; le mot de passe n’est jamais stocké', () => {
    const st = new RegattaStore();
    const r = st.inscription({ pseudo: '  Fab ', motDePasse: 'secret-1' }, T0);
    expect(r.status).toBe(201);
    expect(r.body.pseudo).toBe('Fab');
    expect(typeof r.body.jeton).toBe('string');
    expect(JSON.stringify(st)).not.toContain('secret-1');
    expect(JSON.stringify(st)).not.toContain(String(r.body.jeton));

    expect(st.connexion({ pseudo: 'fab', motDePasse: 'secret-1' }, T0).status).toBe(200);
    expect(st.connexion({ pseudo: 'fab', motDePasse: 'mauvais' }, T0).status).toBe(401);
    expect(st.connexion({ pseudo: 'inconnu', motDePasse: 'secret-1' }, T0).status).toBe(401);
    expect(st.compte(r.body.jeton, T0)?.pseudo).toBe('Fab');
    expect(st.compte(r.body.jeton, T0 + JETON_DUREE_MS + 1)).toBeNull();
  });

  it('pseudo unique (sans tenir compte des majuscules) et contrôlé', () => {
    const st = new RegattaStore();
    expect(st.inscription({ pseudo: 'Marin', motDePasse: 'abcd' }, T0).status).toBe(201);
    expect(st.inscription({ pseudo: 'MARIN', motDePasse: 'abcd' }, T0).status).toBe(409);
    expect(st.inscription({ pseudo: 'x', motDePasse: 'abcd' }, T0).status).toBe(400);
    expect(st.inscription({ pseudo: '<script>', motDePasse: 'abcd' }, T0).status).toBe(400);
    expect(st.inscription({ pseudo: 'Hélène', motDePasse: 'abc' }, T0).status).toBe(400);
    expect(st.inscription({ pseudo: 'Hélène', motDePasse: 'abcd' }, T0).status).toBe(201);
  });

  it('se recharge depuis son JSON', () => {
    const st = new RegattaStore();
    const { body } = st.inscription({ pseudo: 'Fab', motDePasse: 'secret-1' }, T0);
    const copy = new RegattaStore(JSON.parse(JSON.stringify(st)));
    expect(copy.compte(body.jeton, T0)?.pseudo).toBe('Fab');
    expect(copy.connexion({ pseudo: 'Fab', motDePasse: 'secret-1' }, T0).status).toBe(200);
    copy.deconnexion(body.jeton);
    expect(copy.compte(body.jeton, T0)).toBeNull();
  });
});

describe('RegattaStore : scores', () => {
  it('meilleur temps par pseudo, classé du plus rapide au plus lent', () => {
    const st = new RegattaStore();
    const a = st.inscription({ pseudo: 'Alice', motDePasse: 'abcd' }, T0).body.jeton;
    const b = st.inscription({ pseudo: 'Bob', motDePasse: 'abcd' }, T0).body.jeton;
    expect(st.resultat(a, { tempsS: 900 }, T0).body).toMatchObject({ rang: 1, record: true });
    expect(st.resultat(b, { tempsS: 800 }, T0).body).toMatchObject({ rang: 1, participants: 2 });
    expect(st.resultat(a, { tempsS: 950 }, T0).body).toMatchObject({ rang: 2, record: false });
    expect(st.resultat(a, { tempsS: 700.04 }, T0).body).toMatchObject({ rang: 1, record: true, tempsS: 700 });
    const s = st.scores(b, T0);
    expect(s.top.map((l) => [l.pseudo, l.tempsS, l.courses])).toEqual([['Alice', 700, 3], ['Bob', 800, 1]]);
    expect(s.moi).toMatchObject({ rang: 2, pseudo: 'Bob' });
    expect(st.scores(undefined, T0).moi).toBeNull();
  });

  it('refuse les temps impossibles et les jetons inconnus', () => {
    const st = new RegattaStore();
    const a = st.inscription({ pseudo: 'Alice', motDePasse: 'abcd' }, T0).body.jeton;
    expect(st.resultat(a, { tempsS: TEMPS_MIN_S - 1 }, T0).status).toBe(400);
    expect(st.resultat(a, { tempsS: 'vite' }, T0).status).toBe(400);
    expect(st.resultat('faux-jeton-0123456789', { tempsS: 900 }, T0).status).toBe(401);
    expect(st.scores().participants).toBe(0);
  });
});
