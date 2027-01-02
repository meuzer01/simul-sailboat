import { describe, expect, it } from 'vitest';
import { SLOW_HANDICAP } from '../src/regatta/speed.ts';
import { STORM_START_WIND } from '../src/regatta/storm.ts';
import { HANDICAP_X1, RegattaStore, JETON_DUREE_MS, TEMPS_MIN_S } from './regattaStore.mjs';

const T0 = Date.parse('2026-12-12T10:00:00Z');

describe('RegattaStore : comptes', () => {
  it('inscription puis connexion ; le mot de passe n’est jamais stocké', () => {
    const st = new RegattaStore();
    const r = st.inscription({ email: 'j5@test.fr', pseudo: '  Fab ', motDePasse: 'secret-1' }, T0);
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
    expect(st.inscription({ email: 'j6@test.fr', pseudo: 'Marin', motDePasse: 'abcd' }, T0).status).toBe(201);
    expect(st.inscription({ email: 'j7@test.fr', pseudo: 'MARIN', motDePasse: 'abcd' }, T0).status).toBe(409);
    expect(st.inscription({ email: 'j8@test.fr', pseudo: 'x', motDePasse: 'abcd' }, T0).status).toBe(400);
    expect(st.inscription({ email: 'j9@test.fr', pseudo: '<script>', motDePasse: 'abcd' }, T0).status).toBe(400);
    expect(st.inscription({ email: 'j10@test.fr', pseudo: 'Hélène', motDePasse: 'abc' }, T0).status).toBe(400);
    expect(st.inscription({ email: 'j11@test.fr', pseudo: 'Hélène', motDePasse: 'abcd' }, T0).status).toBe(201);
  });

  it('se recharge depuis son JSON', () => {
    const st = new RegattaStore();
    const { body } = st.inscription({ email: 'j12@test.fr', pseudo: 'Fab', motDePasse: 'secret-1' }, T0);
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
    const a = st.inscription({ email: 'j13@test.fr', pseudo: 'Alice', motDePasse: 'abcd' }, T0).body.jeton;
    const b = st.inscription({ email: 'j14@test.fr', pseudo: 'Bob', motDePasse: 'abcd' }, T0).body.jeton;
    expect(st.resultat(a, { tempsS: 900 }, T0).body).toMatchObject({ rang: 1, record: true });
    expect(st.resultat(b, { tempsS: 800 }, T0).body).toMatchObject({ rang: 1, participants: 2 });
    expect(st.resultat(a, { tempsS: 950 }, T0).body).toMatchObject({ rang: 2, record: false });
    expect(st.resultat(a, { tempsS: 700.04 }, T0).body).toMatchObject({ rang: 1, record: true, tempsS: 700 });
    const s = st.scores(b, T0);
    expect(s.top.map((l) => [l.pseudo, l.tempsS, l.courses])).toEqual([['Alice', 700, 3], ['Bob', 800, 1]]);
    expect(s.moi).toMatchObject({ rang: 2, pseudo: 'Bob' });
    expect(st.scores(undefined, T0).moi).toBeNull();
  });

  it('temps couru en ×1 : enregistré et classé en équivalent ×2 (moitié + 3,5 %)', () => {
    const st = new RegattaStore();
    const a = st.inscription({ email: 'x1@test.fr', pseudo: 'Puriste', motDePasse: 'abcd' }, T0).body.jeton;
    const b = st.inscription({ email: 'x2@test.fr', pseudo: 'Normal', motDePasse: 'abcd' }, T0).body.jeton;
    expect(st.resultat(b, { tempsS: 870, vitesse: 2 }, T0).body).toMatchObject({ tempsS: 870, rang: 1 });
    expect(st.resultat(a, { tempsS: 1696, vitesse: 1 }, T0).body).toMatchObject({ tempsS: 877.7, rang: 2 });
    expect(st.scores(undefined, T0).top.map((l) => [l.pseudo, l.tempsS])).toEqual([['Normal', 870], ['Puriste', 877.7]]);
    expect(HANDICAP_X1).toBe(SLOW_HANDICAP); // même règle dans le jeu et sur le serveur
    expect(st.resultats[1]).toMatchObject({ vitesse: 1, tempsReelS: 1696 });
    expect(st.resultat(a, { tempsS: 900, vitesse: 3 }, T0).status).toBe(400);
    expect(st.resultat(a, { vitesse: 1 }, T0).status).toBe(400);
  });

  it('refuse les temps impossibles et les jetons inconnus', () => {
    const st = new RegattaStore();
    const a = st.inscription({ email: 'j15@test.fr', pseudo: 'Alice', motDePasse: 'abcd' }, T0).body.jeton;
    expect(st.resultat(a, { tempsS: TEMPS_MIN_S - 1 }, T0).status).toBe(400);
    expect(st.resultat(a, { tempsS: 'vite' }, T0).status).toBe(400);
    expect(st.resultat('faux-jeton-0123456789', { tempsS: 900 }, T0).status).toBe(401);
    expect(st.scores().participants).toBe(0);
  });
});

describe('RegattaStore : e-mail, info personnelle et validation', () => {
  const fauxMailer = () => {
    /** @type {{ email: string, lien: string }[]} */
    const envois = [];
    return { envois, pret: () => true, envoyerValidation: (/** @type {string} */ email, /** @type {string} */ _p, /** @type {string} */ lien) => (envois.push({ email, lien }), true) };
  };

  it('inscription : e-mail obligatoire et bien formé, unique ; info facultative', () => {
    const st = new RegattaStore();
    expect(st.inscription({ pseudo: 'Sans', motDePasse: 'abcd' }, T0).status).toBe(400);
    expect(st.inscription({ email: 'pas-un-mail', pseudo: 'Sans', motDePasse: 'abcd' }, T0).status).toBe(400);
    expect(st.inscription({ email: 'a@b', pseudo: 'Sans', motDePasse: 'abcd' }, T0).status).toBe(400);
    const r = st.inscription({ email: ' Anne.Marin@Exemple.FR ', pseudo: 'Anne', motDePasse: 'abcd', info: 'Club de Mesnil' }, T0);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ pseudo: 'Anne', emailManquant: false, aValider: false, peutCourir: true });
    expect(JSON.stringify(r.body)).not.toContain('exemple');
    expect(st.inscription({ email: 'anne.marin@exemple.fr', pseudo: 'Autre', motDePasse: 'abcd' }, T0).status).toBe(409);
    expect(st.inscription({ email: 'x@y.fr', pseudo: 'Info', motDePasse: 'abcd', info: 'x'.repeat(301) }, T0).status).toBe(400);
    const compte = st.admin(T0).listeComptes.find((c) => c.pseudo === 'Anne');
    expect(compte).toMatchObject({ email: 'anne.marin@exemple.fr', info: 'Club de Mesnil', emailValide: false });
  });

  it('connexion avec le pseudo ou l’e-mail', () => {
    const st = new RegattaStore();
    st.inscription({ email: 'bob@test.fr', pseudo: 'Bob', motDePasse: 'abcd' }, T0);
    expect(st.connexion({ pseudo: 'BOB@test.fr', motDePasse: 'abcd' }, T0).status).toBe(200);
    expect(st.connexion({ pseudo: 'bob', motDePasse: 'abcd' }, T0).body.pseudo).toBe('Bob');
    expect(st.connexion({ pseudo: 'bob@test.fr', motDePasse: 'faux' }, T0).status).toBe(401);
  });

  it('les e-mails n’apparaissent jamais dans les tableaux publics', () => {
    const st = new RegattaStore();
    const j = st.inscription({ email: 'secret@test.fr', pseudo: 'Cachou', motDePasse: 'abcd' }, T0).body.jeton;
    st.resultat(j, { tempsS: 600 }, T0);
    expect(JSON.stringify(st.scores(j, T0))).not.toContain('secret@');
  });

  it('compte d’avant l’e-mail : ne peut plus courir tant qu’il ne l’a pas ajouté', () => {
    const st0 = new RegattaStore();
    st0.inscription({ email: 'tmp@test.fr', pseudo: 'Vieux', motDePasse: 'abcd' }, T0);
    const json = JSON.parse(JSON.stringify(st0));
    for (const c of json.comptes) if (c.pseudo === 'Vieux') { delete c.email; delete c.emailValide; delete c.info; }
    const st = new RegattaStore(json);
    const r = st.connexion({ pseudo: 'Vieux', motDePasse: 'abcd' }, T0);
    expect(r.body).toMatchObject({ emailManquant: true, peutCourir: false });
    const j = r.body.jeton;
    expect(st.resultat(j, { tempsS: 600 }, T0).status).toBe(403);
    expect(st.ajouterEmail(j, { email: 'faux' }, T0).status).toBe(400);
    st.inscription({ email: 'pris@test.fr', pseudo: 'Autre', motDePasse: 'abcd' }, T0);
    expect(st.ajouterEmail(j, { email: 'pris@test.fr' }, T0).status).toBe(409);
    const ok = st.ajouterEmail(j, { email: 'vieux@test.fr', info: 'Laser' }, T0);
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ emailManquant: false, peutCourir: true });
    expect(st.resultat(j, { tempsS: 600 }, T0).status).toBe(201);
  });

  it('validation par e-mail : refusée sans envoi configuré, désactivée par défaut', () => {
    const st = new RegattaStore();
    expect(st.validationEmail).toBe(false);
    expect(st.reglerValidationEmail(true).status).toBe(409);
    expect(st.validationEmail).toBe(false);
  });

  it('validation activée : lien à usage unique, compte non validé ne peut pas courir', () => {
    const m = fauxMailer();
    const st = new RegattaStore({}, { mailer: m, siteUrl: 'https://jeu.test/' });
    expect(st.reglerValidationEmail(true).body).toMatchObject({ actif: true });
    const r = st.inscription({ email: 'val@test.fr', pseudo: 'Val', motDePasse: 'abcd' }, T0);
    expect(r.body).toMatchObject({ aValider: true, peutCourir: false });
    expect(m.envois).toHaveLength(1);
    expect(m.envois[0].lien).toMatch(/^https:\/\/jeu\.test\/api\/regate\/valider\?jeton=/);
    const j = r.body.jeton;
    expect(st.resultat(j, { tempsS: 600 }, T0).status).toBe(403);
    const jl = new URL(m.envois[0].lien).searchParams.get('jeton');
    expect(JSON.stringify(st)).not.toContain(jl);
    expect(st.valider('mauvais-jeton-0123456789', T0).ok).toBe(false);
    expect(st.valider(jl, T0 + 1000)).toEqual({ ok: true, pseudo: 'Val' });
    expect(st.valider(jl, T0 + 2000).ok).toBe(false); // usage unique
    expect(st.etat('val').peutCourir).toBe(true);
    expect(st.resultat(j, { tempsS: 600 }, T0).status).toBe(201);
    // Le réglage survit au rechargement.
    expect(new RegattaStore(JSON.parse(JSON.stringify(st)), { mailer: m }).validationEmail).toBe(true);
  });

  it('lien expiré au bout de 7 jours, puis renvoyé', () => {
    const m = fauxMailer();
    const st = new RegattaStore({ validationEmail: true }, { mailer: m });
    const j = st.inscription({ email: 'lent@test.fr', pseudo: 'Lent', motDePasse: 'abcd' }, T0).body.jeton;
    const jl = new URL(m.envois[0].lien).searchParams.get('jeton');
    expect(st.valider(jl, T0 + 8 * 24 * 3600e3).ok).toBe(false);
    expect(st.renvoyerLien(j, T0).body).toMatchObject({ envoye: true });
    expect(m.envois).toHaveLength(2);
    expect(st.valider(new URL(m.envois[1].lien).searchParams.get('jeton'), T0).ok).toBe(true);
  });
});

describe('type de la prochaine régate (back-office)', () => {
  const T1 = Date.parse('2026-12-15T10:00:00Z');
  const T2 = Date.parse('2026-12-22T10:00:00Z');
  it('classique par défaut ; le choix ne vaut qu’à partir du reset suivant, et survit au redémarrage', () => {
    const st = new RegattaStore({});
    expect(st.scores(undefined, T1).semaine.parcours).toBe('classique');
    expect(st.reglerParcoursProchain({ parcours: 'portes' }).status).toBe(200);
    expect(st.scores(undefined, T1).semaine.parcours).toBe('classique');
    const copie = new RegattaStore(JSON.parse(JSON.stringify(st)));
    expect(copie.scores(undefined, T2).semaine.parcours).toBe('portes');
    expect(copie.scores(undefined, T2, 1).semaine.parcours).toBe('classique');
    expect(copie.admin(T2).parcoursProchain).toBe('portes');
  });
  it('refuse un type inconnu et le temps d’un autre parcours', () => {
    const st = new RegattaStore({});
    expect(st.reglerParcoursProchain({ parcours: 'x' }).status).toBe(400);
    st.reglerParcoursProchain({ parcours: 'portes' });
    const jeton = st.inscription({ email: 'a@exemple.fr', pseudo: 'Alice', motDePasse: 'secret' }, T1).body.jeton;
    expect(st.resultat(jeton, { tempsS: 700 }, T2).status).toBe(409);
    expect(st.resultat(jeton, { tempsS: 700, parcours: 'portes' }, T2).status).toBe(201);
  });
  it('tempête : son vent de départ en auto, celui de fab en manuel', () => {
    const vent = (/** @type {'auto' | 'manuel'} */ mode) => {
      const st = new RegattaStore({ rand: () => 0.5 });
      st.semaine(T1);
      st.reglerParcoursProchain({ parcours: 'tempete' });
      st.reglerVentProchain({ mode, dirDeg: 200, forceKmh: 40 });
      const { dirDeg, forceKmh } = st.semaine(T2);
      return { dirDeg, forceKmh };
    };
    expect(vent('auto')).toEqual({ dirDeg: STORM_START_WIND.fromDeg, forceKmh: STORM_START_WIND.speedKmh });
    expect(vent('manuel')).toEqual({ dirDeg: 200, forceKmh: 40 });
  });
  it.each(['brume', 'tempete', 'ponts'])('accepte la course « %s »', (type) => {
    const st = new RegattaStore({});
    expect(st.scores(undefined, T1).semaine.parcours).toBe('classique');
    expect(st.reglerParcoursProchain({ parcours: type }).status).toBe(200);
    expect(st.scores(undefined, T2).semaine.parcours).toBe(type);
  });
});
