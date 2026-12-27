import { describe, expect, it } from 'vitest';
import { getForetOrientLake, sampleLine } from './foretOrientLake';
import { polygonArea } from './geometry';
import { REGATTA_MARKS, satPx } from './features';
import { BREAKWATER_TIP, CLUB_PORT, PONTOONS, PORT_SPAWN, QUAY_NORMAL, SMALL_PIERS, WAVE_BREAKER, quayPoint } from './port';
import { FIRST_265 } from '@/contracts';

const lake = getForetOrientLake();
const draft = FIRST_265.draft;

describe("Lac de la Forêt d'Orient", () => {
  it('a la surface réelle du lac (≈ 23 km²)', () => {
    const area = Math.abs(polygonArea(lake.rings[0]!));
    expect(area / 1e6).toBeGreaterThan(22);
    expect(area / 1e6).toBeLessThan(24);
  });

  it('mesure environ 7 km du nord au sud', () => {
    const ys = lake.rings[0]!.map((p) => p.y);
    const span = Math.max(...ys) - Math.min(...ys);
    expect(span).toBeGreaterThan(6500);
    expect(span).toBeLessThan(8000);
  });

  it('le départ est navigable et dans aucune zone interdite', () => {
    expect(lake.isNavigable(lake.spawn.position, draft)).toBe(true);
    expect(lake.zoneAt(lake.spawn.position)).toBeNull();
  });

  it('le milieu du lac est profond, la terre ne l’est pas', () => {
    expect(lake.depthAt(satPx(600, 1150))).toBeGreaterThan(8);
    expect(lake.depthAt(satPx(100, 600))).toBeLessThan(0); // forêt à l'ouest
    expect(lake.depthAt(satPx(1000, 1500))).toBeLessThan(0); // champs de Mesnil
  });

  it('les fonds vont de 0 m au bord à environ 18 m au centre (moyenne ≈ 9 m, volume réel)', () => {
    let sum = 0;
    let n = 0;
    for (let x = -3500; x < 3800; x += 100)
      for (let y = -1800; y < 6600; y += 100) {
        const d = lake.depthAt({ x, y });
        if (d > 0) {
          sum += d;
          n++;
        }
      }
    expect(sum / n).toBeGreaterThan(7);
    expect(sum / n).toBeLessThan(11);
    // Point le plus profond : grand bassin sud, loin des rives et des îles.
    expect(lake.depthAt({ x: -1350, y: 50 })).toBeGreaterThan(16);
    expect(lake.depthAt({ x: -1350, y: 50 })).toBeLessThan(18.5);
  });

  it('la distance à la rive est continue et cohérente avec la profondeur', () => {
    let prev = lake.shoreDistance({ x: -600, y: 300 });
    for (let x = -600; x < 1500; x += 2) {
      const d = lake.shoreDistance({ x, y: 300 });
      expect(Math.abs(d - prev)).toBeLessThan(3);
      expect(d > 0).toBe(lake.depthAt({ x, y: 300 }) > 0);
      prev = d;
    }
  });

  it('la normale de rive pointe vers le large', () => {
    // Perpendiculairement à la digue sud-ouest (rive rectiligne).
    for (const q of sampleLine([satPx(450, 1450), satPx(250, 1670)], 5)) {
      const d = lake.shoreDistance(q);
      if (d > 2 && d < 60) {
        const n = lake.shoreNormal(q);
        expect(lake.shoreDistance({ x: q.x + n.x * 3, y: q.y + n.y * 3 })).toBeGreaterThan(d + 1.5);
      }
    }
  });

  it('la digue et les pontons du port bloquent le passage', () => {
    expect(lake.isNavigable({ x: BREAKWATER_TIP.x - 3, y: BREAKWATER_TIP.y }, draft)).toBe(false);
    const p = PONTOONS[1]!;
    const mid = { x: p.root.x + p.dir.x * 50, y: p.root.y + p.dir.y * 50 };
    expect(lake.isNavigable(mid, draft)).toBe(false);
    // Mais on peut entrer dans le port : le chenal entre la digue et la rive est libre.
    expect(lake.isNavigable({ x: 70, y: 200 }, draft)).toBe(true);
    expect(lake.zoneAt({ x: 0, y: 0 })?.kind).toBe('port');
  });

  it('suit les corrections de fab : anse de Lusigny, îlot, mini-port des Grands Sillons', () => {
    // Anse nord de Lusigny en eau, pointe boisée du milieu à terre et boisée.
    expect(lake.depthAt({ x: -2366, y: 1896 })).toBeGreaterThan(2);
    expect(lake.depthAt({ x: -2406, y: 1337 })).toBeLessThan(0);
    expect(lake.woodedAt({ x: -2406, y: 1337 })).toBe(true);
    // Petit îlot au bout de la pointe nord : à terre, entouré d'eau.
    expect(lake.depthAt({ x: -1327, y: 1303 })).toBeLessThan(0);
    expect(lake.depthAt({ x: -1327, y: 1303 + 140 })).toBeGreaterThan(0);
    // Ponton du club et ses bateaux : obstacle.
    const p = CLUB_PORT.pontoon;
    const mid = { x: p.root.x + p.dir.x * 120, y: p.root.y + p.dir.y * 120 };
    expect(lake.isNavigable(mid, draft)).toBe(false);
  });

  it('on entre au port et on y navigue jusqu’au quai (1,50 m de tirant d’eau)', () => {
    const between = (t: number, k: number) => ({ x: quayPoint(t).x + QUAY_NORMAL.x * k, y: quayPoint(t).y + QUAY_NORMAL.y * k });
    // Départ → entrée nord-est → contournement du brise-vague → milieu du bassin → allée entre les pontons B et C → pied du quai.
    const route = [PORT_SPAWN.position, { x: 110, y: 230 }, { x: 10, y: 150 }, { x: 20, y: 40 }, between(99, 200), between(99, 6)];
    for (const q of sampleLine(route, 2)) expect(lake.isNavigable(q, draft), `(${q.x.toFixed(0)}, ${q.y.toFixed(0)})`).toBe(true);
    // Le long du brise-vague et au pied de la digue, côté bassin.
    for (const q of sampleLine([{ x: 60, y: 200 }, { x: -110, y: 60 }, { x: -30, y: -90 }], 2)) expect(lake.isNavigable(q, draft), `bassin (${q.x.toFixed(0)}, ${q.y.toFixed(0)})`).toBe(true);
    // Au ras de la digue, côté large, on ne s'échoue pas non plus (pas de haut-fond autour des ouvrages).
    expect(lake.isNavigable({ x: BREAKWATER_TIP.x, y: BREAKWATER_TIP.y + 15 }, draft)).toBe(true);
  });

  it('on accoste au ponton du club des Grands Sillons', () => {
    const p = CLUB_PORT.pontoon;
    const side = { x: -p.dir.y, y: p.dir.x };
    for (const s of [30, 60, 110, 150])
      for (const k of [-14, 14]) {
        const q = { x: p.root.x + p.dir.x * s + side.x * k, y: p.root.y + p.dir.y * s + side.y * k };
        expect(lake.isNavigable(q, draft), `s=${s} k=${k}`).toBe(true);
      }
  });

  it('les petits pontons partent de la rive, avancent dans l’eau et font obstacle', () => {
    expect(SMALL_PIERS.map((s) => s.id)).toEqual(['embarcadere-lusigny', 'ponton-picarde']);
    for (const s of SMALL_PIERS) {
      const root = s.segments[0]!.from;
      const end = s.segments[s.segments.length - 1]!.to;
      expect(lake.naturalShoreDistance(root), `${s.id} : pied à terre`).toBeLessThan(0);
      expect(lake.naturalShoreDistance(root), `${s.id} : pied au bord`).toBeGreaterThan(-15);
      expect(lake.naturalShoreDistance(end), `${s.id} : bout dans l’eau`).toBeGreaterThan(10);
      expect(lake.woodedAt(root), `${s.id} : pied dégagé`).toBe(false);
      for (const g of s.segments) expect(lake.shoreDistance({ x: (g.from.x + g.to.x) / 2, y: (g.from.y + g.to.y) / 2 })).toBeLessThan(0);
    }
  });

  it('le long ponton du nord du port est un brise-vague, pas un ponton d’accostage', () => {
    expect(WAVE_BREAKER.berthing).toBe(false);
    expect(PONTOONS.every((p) => p.berthing !== false)).toBe(true);
  });

  it('les quatre bouées de régate sont en eau profonde et font obstacle', () => {
    expect(lake.buoys.filter((b) => b.kind === 'regate')).toHaveLength(4);
    for (const m of REGATTA_MARKS) {
      expect(lake.isNavigable(m.position, draft)).toBe(false);
      expect(lake.isNavigable({ x: m.position.x + 6, y: m.position.y }, draft)).toBe(true);
      expect(lake.depthAt({ x: m.position.x + 6, y: m.position.y })).toBeGreaterThan(5);
    }
  });

  it('les berges boisées abritent du vent, le large non', () => {
    const open = satPx(600, 1150);
    expect(lake.windShelter(open, 0)).toBe(0);
    // Juste sous le vent de la forêt de la rive ouest, par vent d'ouest.
    let q = { x: -2700, y: 1284 };
    while (lake.shoreDistance(q) < 30) q = { x: q.x + 5, y: q.y };
    const west = (3 * Math.PI) / 2;
    expect(lake.windShelter(q, west)).toBeGreaterThan(0.2);
    // Le même point par vent d'est (venant du large) n'est pas abrité.
    expect(lake.windShelter(q, Math.PI / 2)).toBeLessThan(0.05);
  });

  it('un rideau d’arbres borde le lac, sauf côté port et plages', () => {
    // Liseré boisé juste derrière la rive ouest.
    let q = { x: -2700, y: 1284 };
    while (lake.shoreDistance(q) < 0) q = { x: q.x + 5, y: q.y };
    expect(lake.woodedAt({ x: q.x - 30, y: q.y }) || lake.woodedAt({ x: q.x - 45, y: q.y })).toBe(true);
    // Front de port de Mesnil : dégagé.
    expect(lake.woodedAt({ x: 250, y: 0 })).toBe(false);
    expect(lake.isOpenShore({ x: 580, y: 330 })).toBe(true);
  });

  it('balise la réserve, les baignades et l’entrée du port', () => {
    const kinds = new Set(lake.zones.map((z) => z.kind));
    expect(kinds).toEqual(new Set(['reserve', 'baignade', 'port']));
    expect(lake.zones.filter((z) => z.kind === 'baignade')).toHaveLength(3);
    expect(lake.buoys.filter((b) => b.zoneId === 'reserve-nord-est').length).toBeGreaterThan(5);
    expect(lake.buoys.some((b) => b.kind === 'mouillage')).toBe(true);
    for (const b of lake.buoys) if (b.kind !== 'regate') expect(lake.depthAt(b.position)).toBeGreaterThan(0); // la régate est un obstacle plein
    expect(lake.zoneAt(satPx(1300, 420))?.kind).toBe('reserve');
  });
});
