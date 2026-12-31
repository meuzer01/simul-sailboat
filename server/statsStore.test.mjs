import { describe, expect, it } from 'vitest';
import { cleanSummary, clientIp, RateLimiter, StatsStore, UPDATE_WINDOW_MS } from './statsStore.mjs';

const T0 = Date.parse('2026-12-12T10:00:00Z');
const ID = '3f2a9c1e-1111-4a2b-9c3d-0123456789ab';

describe('StatsStore', () => {
  it('enregistre une partie puis son résumé, sans rien garder de la requête', () => {
    const st = new StatsStore();
    expect(st.start({ id: ID, v: 1, windKmh: 30, windFromDeg: 10, ip: '1.2.3.4' }, T0)).toBe(true);
    expect(st.update({ id: ID, final: true, summary: { durationS: 600, sailingS: 500, avgSpeedKn: 4, posPct: [0, 50, 50] } }, T0 + 1000)).toBe(true);
    const saved = JSON.stringify(st);
    expect(saved).not.toContain('1.2.3.4');
    const d = st.dashboard(T0 + 2000);
    expect(d.totals.sessions).toBe(1);
    expect(d.totals.withSummary).toBe(1);
    expect(d.totals.avgDurationS).toBe(600);
    expect(d.totals.avgSpeedKn).toBe(4);
    expect(d.sessions[0].ended).toBe(true);
    expect(d.perDay.at(-1).count).toBe(1);
  });

  it('refuse les identifiants invalides, les inconnus et les résumés trop tardifs', () => {
    const st = new StatsStore();
    expect(st.start({ id: '<script>' }, T0)).toBe(false);
    expect(st.update({ id: ID, summary: {} }, T0)).toBe(false);
    st.start({ id: ID }, T0);
    expect(st.update({ id: ID, summary: {} }, T0 + UPDATE_WINDOW_MS + 1)).toBe(false);
  });

  it('borne les valeurs et ignore les clés inconnues', () => {
    const s = cleanSummary({ avgSpeedKn: 1e9, maxReef: -4, durationS: 'x', evil: 'a'.repeat(1000), posPct: [200, -1] });
    expect(s.avgSpeedKn).toBe(50);
    expect(s.maxReef).toBe(0);
    expect(s.durationS).toBe(0);
    expect(s).not.toHaveProperty('evil');
    expect(s.posPct).toEqual([100, 0, 0, 0, 0, 0, 0]);
  });

  it('se recharge depuis sa sauvegarde', () => {
    const st = new StatsStore();
    st.start({ id: ID }, T0);
    const again = new StatsStore(JSON.parse(JSON.stringify(st)).sessions);
    expect(again.byId.size).toBe(1);
  });
});

describe('RateLimiter', () => {
  it('bloque au-delà du maximum puis repart après la fenêtre', () => {
    const rl = new RateLimiter(2, 1000);
    expect(rl.allow('a', 0)).toBe(true);
    expect(rl.allow('a', 1)).toBe(true);
    expect(rl.allow('a', 2)).toBe(false);
    expect(rl.allow('b', 2)).toBe(true);
    expect(rl.allow('a', 1500)).toBe(true);
  });
});

describe('adresse IP', () => {
  it('est enregistrée avec la partie et regroupée sur le tableau de bord', () => {
    const st = new StatsStore();
    st.start({ id: ID, ip: '6.6.6.6' }, T0, '193.50.1.2');
    st.start({ id: ID.replace('1111', '2222') }, T0 + 1000, '193.50.1.2');
    st.start({ id: ID.replace('1111', '3333') }, T0 + 2000, '2001:db8::1');
    const d = st.dashboard(T0 + 3000);
    expect(d.sessions[0].ip).toBe('2001:db8::1');
    expect(JSON.stringify(st)).not.toContain('6.6.6.6');
    expect(d.totals.distinctIps).toBe(2);
    expect(d.byIp[0]).toMatchObject({ ip: '193.50.1.2', sessions: 2 });
  });

  it("ne croit X-Forwarded-For que derrière Apache en local, et seulement sa dernière valeur", () => {
    const req = (peer, xff) => ({ socket: { remoteAddress: peer }, headers: xff ? { 'x-forwarded-for': xff } : {} });
    expect(clientIp(req('127.0.0.1', '1.1.1.1, 193.50.1.2'))).toBe('193.50.1.2');
    expect(clientIp(req('::1', '193.50.1.2'))).toBe('193.50.1.2');
    expect(clientIp(req('::ffff:8.8.8.8', '1.1.1.1'))).toBe('8.8.8.8');
    expect(clientIp(req('127.0.0.1'))).toBe('127.0.0.1');
  });
});

describe('pseudo du joueur', () => {
  it("est noté au départ ou dès qu'il se connecte, et regroupé par IP", () => {
    const st = new StatsStore();
    const id2 = ID.replace('1111', '2222');
    st.start({ id: ID, pseudo: 'triche' }, T0, '193.50.1.2');
    expect(st.byId.get(ID).pseudo).toBe('');
    st.update({ id: ID, summary: { durationS: 60 } }, T0 + 1000, 'marin10');
    st.update({ id: ID, summary: { durationS: 90 } }, T0 + 2000);
    st.start({ id: id2 }, T0 + 3000, '193.50.1.2', 'Zoé');
    const d = st.dashboard(T0 + 4000);
    expect(st.byId.get(ID).pseudo).toBe('marin10');
    expect(d.byIp[0].pseudos).toEqual(['marin10', 'Zoé']);
    expect(JSON.stringify(st)).not.toContain('triche');
  });
});

describe('téléphone', () => {
  it('marque seulement les parties lancées sur téléphone (true strict)', () => {
    const st = new StatsStore();
    st.start({ id: ID, mobile: true }, T0);
    st.start({ id: ID.replace('1111', '2222') }, T0 + 1000);
    st.start({ id: ID.replace('1111', '3333'), mobile: 'oui' }, T0 + 2000);
    const d = st.dashboard(T0 + 3000);
    expect(d.sessions.map((x) => x.mobile)).toEqual([undefined, undefined, true]);
  });
});

describe('régates par joueur', () => {
  it('additionne les régates lancées et les arrivées par pseudo', () => {
    const st = new StatsStore();
    const id2 = ID.replace('1111', '2222');
    st.start({ id: ID }, T0, '1.1.1.1', 'Zoé');
    st.update({ id: ID, summary: { durationS: 60, sailingS: 50, regattas: 3, regattasFinished: 1, engineStarts: 2, dockings: 1 } }, T0 + 1000, 'Zoé');
    st.start({ id: id2 }, T0 + 2000, '1.1.1.1', 'Zoé');
    st.update({ id: id2, summary: { durationS: 60, sailingS: 40, regattas: 2, regattasFinished: 2, engineStarts: 1, dockings: 3 } }, T0 + 3000, 'Zoé');
    // Partie d'avant ces compteurs, sans compte : va dans la ligne commune.
    st.byId.set('ancienne', { id: 'ancienne', startedAt: new Date(T0).toISOString(), ip: '', pseudo: '', windKmh: 0, s: { durationS: 9, sailingS: 8, posPct: [] } });
    const d = st.dashboard(T0 + 4000);
    expect(d.noAccount).toMatchObject({ sessions: 1, sailingS: 8, regattas: 0, engineStarts: 0, dockings: 0 });
    expect(d.byPlayer).toEqual([{ pseudo: 'Zoé', sessions: 2, sailingS: 90, regattas: 5, regattasFinished: 3, engineStarts: 3, dockings: 4, lastAt: new Date(T0 + 2000).toISOString() }]);
    expect(d.totals.regattas).toBe(5);
  });
});
