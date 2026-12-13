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
