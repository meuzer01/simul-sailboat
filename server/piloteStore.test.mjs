import { describe, expect, it } from 'vitest';
import { LATE_WINDOW_MS, PiloteStore } from './piloteStore.mjs';

const T0 = Date.parse('2027-01-01T10:00:00Z');
const ID = 'a1b2c3d4-0000-4000-8000-000000000001';

describe('PiloteStore', () => {
  it('enregistre une visite et garde la plus longue durée reçue', () => {
    const st = new PiloteStore();
    expect(st.visit({ id: ID, durationS: 0 }, T0, '1.2.3.4')).toBe(true);
    st.visit({ id: ID, durationS: 125 }, T0 + 125000, '1.2.3.4');
    st.visit({ id: ID, durationS: 30, final: true }, T0 + 130000, '1.2.3.4');
    const d = st.dashboard(T0 + 200000);
    expect(d.totals).toMatchObject({ visits: 1, last24h: 1, distinctIps: 1, avgDurationS: 125, late: 0 });
    expect(d.visits[0]).toMatchObject({ ip: '1.2.3.4', durationS: 125, ended: true, startedAt: new Date(T0).toISOString() });
  });

  it("garde l'heure du téléphone pour une visite faite hors réseau, si elle est récente", () => {
    const st = new PiloteStore();
    const then = new Date(T0 - 3600_000).toISOString();
    st.visit({ id: ID, startedAt: then, durationS: 900, final: true, late: true }, T0, '1.2.3.4');
    expect(st.byId.get(ID)).toMatchObject({ startedAt: then, late: true, durationS: 900 });
    const id2 = ID.replace('0001', '0002');
    st.visit({ id: id2, startedAt: new Date(T0 - LATE_WINDOW_MS - 1).toISOString(), late: true }, T0, '1.2.3.4');
    expect(st.byId.get(id2)).toMatchObject({ startedAt: new Date(T0).toISOString(), late: false });
  });

  it('refuse un identifiant invalide et borne la durée', () => {
    const st = new PiloteStore();
    expect(st.visit({ id: '<x>' }, T0, '')).toBe(false);
    st.visit({ id: ID, durationS: 1e12 }, T0, '');
    expect(st.byId.get(ID).durationS).toBe(86400);
    expect(new PiloteStore(JSON.parse(JSON.stringify(st))).byId.size).toBe(1);
  });
});
