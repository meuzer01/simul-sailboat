import { describe, expect, it } from 'vitest';
import { ficheAdmin, verifierAdmin } from './adminAuth.mjs';
import { RegattaStore } from './regattaStore.mjs';
import { debutSemaine } from './challenge.mjs';

const basic = (u, p) => `Basic ${Buffer.from(`${u}:${p}`).toString('base64')}`;

describe('back-office : accès', () => {
  const fiche = ficheAdmin('admin', 'un-secret');
  it('seul le bon couple identifiant / mot de passe passe', () => {
    expect(JSON.stringify(fiche)).not.toContain('un-secret');
    expect(verifierAdmin(fiche, basic('admin', 'un-secret'))).toBe(true);
    expect(verifierAdmin(fiche, basic('admin', 'faux'))).toBe(false);
    expect(verifierAdmin(fiche, basic('Admin', 'un-secret'))).toBe(false);
    expect(verifierAdmin(fiche, undefined)).toBe(false);
    expect(verifierAdmin(null, basic('admin', 'un-secret'))).toBe(false);
    expect(verifierAdmin(fiche, 'Bearer xyz')).toBe(false);
  });
});

describe('back-office : robots auto / manuel', () => {
  it('manuel : plus de temps automatiques, temps saisis acceptés ; retour en auto sans rafale', () => {
    const st = new RegattaStore({}, { rand: Math.random });
    const t0 = debutSemaine(1) + 3600_000;
    st.robots(t0); // programme de la semaine
    expect(st.modeRobots('manuel', t0).status).toBe(200);
    for (let t = t0; t < t0 + 3 * 86400_000; t += 60_000) st.robots(t);
    expect(st.resultats).toHaveLength(0);
    expect(st.tempsRobot({ pseudo: 'Erwan29', tempsS: 812.34 }, t0).body).toMatchObject({ pseudo: 'Erwan29', tempsS: 812.3, semaine: 1, rang: 1 });
    expect(st.tempsRobot({ pseudo: 'Fab', tempsS: 812 }, t0).status).toBe(400);
    expect(st.tempsRobot({ pseudo: 'Erwan29', tempsS: 10 }, t0).status).toBe(400);
    const t3 = t0 + 3 * 86400_000;
    st.modeRobots('auto', t3);
    st.robots(t3);
    expect(st.resultats).toHaveLength(1); // le programme passé est sauté
    expect(st.admin(t3).robots.mode).toBe('auto');
    expect(new RegattaStore(JSON.parse(JSON.stringify(st.modeRobots('manuel', t3) && st))).robotsMode).toBe('manuel');
  });
});

describe('back-office : vent de la prochaine course', () => {
  const t1 = debutSemaine(1) + 3600e3;
  it('auto par défaut : tirage normal', () => {
    const st = new RegattaStore({}, { rand: () => 0 });
    st.semaine(t1);
    expect(st.ventProchain.mode).toBe('auto');
    expect(st.semaines.get(2)).toBeUndefined();
    st.semaine(debutSemaine(2) + 1000);
    expect(st.semaines.get(2)?.manuel).toBeUndefined();
  });
  it('manuel : la course suivante prend le vent réglé, la course en cours ne change pas', () => {
    const st = new RegattaStore({}, { rand: () => 0 });
    const avant = { ...st.semaine(t1) };
    expect(st.reglerVentProchain({ mode: 'manuel', dirDeg: 270, forceKmh: 42 }).status).toBe(200);
    expect(st.semaine(t1).dirDeg).toBe(avant.dirDeg);
    const w2 = st.semaine(debutSemaine(2) + 1000);
    expect([w2.dirDeg, w2.forceKmh]).toEqual([270, 42]);
    // Gardé après redémarrage du service.
    const copie = new RegattaStore(JSON.parse(JSON.stringify(st)));
    expect(copie.ventProchain).toEqual({ mode: 'manuel', dirDeg: 270, forceKmh: 42 });
    expect(st.admin(debutSemaine(2) + 1000).ventProchain).toMatchObject({ mode: 'manuel', n: 3 });
    // Retour en auto : de nouveau le tirage.
    st.reglerVentProchain({ mode: 'auto' });
    const w3 = st.semaine(debutSemaine(3) + 1000);
    expect(w3.dirDeg === 270 && w3.forceKmh === 42).toBe(false);
  });
  it('refuse les valeurs invalides', () => {
    const st = new RegattaStore({});
    expect(st.reglerVentProchain({ mode: 'x' }).status).toBe(400);
    expect(st.reglerVentProchain({ mode: 'manuel', dirDeg: 360, forceKmh: 30 }).status).toBe(400);
    expect(st.reglerVentProchain({ mode: 'manuel', dirDeg: 10, forceKmh: 80 }).status).toBe(400);
    expect(st.reglerVentProchain({ mode: 'manuel', dirDeg: 10.5, forceKmh: 30 }).status).toBe(400);
    expect(st.ventProchain.mode).toBe('auto');
  });
});
