import { describe, expect, it } from 'vitest';
import { cleanSummary, RateLimiter, StatsStore, UPDATE_WINDOW_MS } from './statsStore.mjs';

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
