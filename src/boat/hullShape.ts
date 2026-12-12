/**
 * Forme de coque du First 265, décrite par des tables le long de la coque.
 * `s` = distance depuis le tableau arrière (m), 0 → 7,93 m (étrave).
 * Hauteurs `z` par rapport à la flottaison. Les fonctions sont pures et testées.
 */
import * as THREE from 'three';
import { FIRST_265_GEOMETRY as G } from '@/contracts';
import { b3, table } from './coords';

/** Abscisse bateau de la station s. */
export const S0 = -G.sternX;
export const HULL_LENGTH = G.bowX - G.sternX;
export const sToX = (s: number): number => s - S0;

/** Demi-largeur au pont. */
const HALF_BEAM: ReadonlyArray<readonly [number, number]> = [
  [0, 1.12], [1, 1.3], [2, 1.395], [3, 1.435], [3.8, 1.43], [5, 1.35], [6, 1.14], [7, 0.74], [7.6, 0.36], [7.93, 0.03],
];
/** Demi-largeur au bouchain (haut des fonds, un peu au-dessus de l'eau). */
const BILGE_HALF_BEAM: ReadonlyArray<readonly [number, number]> = [
  [0, 0.98], [1, 1.17], [2, 1.28], [3, 1.32], [3.8, 1.31], [5, 1.2], [6, 0.95], [7, 0.54], [7.6, 0.14], [7.93, 0.02],
];
/** Fond de coque dans l'axe (sans quille). */
const KEEL_LINE: ReadonlyArray<readonly [number, number]> = [
  [0, 0.03], [0.6, -0.06], [1.5, -0.2], [2.5, -0.32], [3.5, -0.39], [4.3, -0.4], [5.2, -0.37], [6.2, -0.27], [7, -0.15], [7.6, 0], [7.93, 0.95],
];
/** Hauteur du bouchain. */
const BILGE_Z: ReadonlyArray<readonly [number, number]> = [
  [0, 0.16], [2, 0.08], [4, 0.05], [6, 0.08], [7.6, 0.16], [7.93, 0.97],
];
/** Tonture : hauteur du livet (bord du pont). */
const SHEER: ReadonlyArray<readonly [number, number]> = [
  [0, G.freeboard.stern], [1.5, 0.735], [3.5, G.freeboard.mid], [5.5, 0.88], [7.93, G.freeboard.bow],
];

export const halfBeamAt = (s: number): number => Math.max(0.005, table(HALF_BEAM, s));
export const bilgeHalfBeamAt = (s: number): number => Math.max(0.004, table(BILGE_HALF_BEAM, s));
export const keelLineAt = (s: number): number => table(KEEL_LINE, s, false);
export const bilgeZAt = (s: number): number => table(BILGE_Z, s, false);
export const sheerAt = (s: number): number => table(SHEER, s);

/** Bouge du pont (bombé au centre). */
export const DECK_CAMBER = 0.05;
export function deckZ(s: number, y: number): number {
  const b = halfBeamAt(s);
  const r = Math.min(1, Math.abs(y) / b);
  return sheerAt(s) + DECK_CAMBER * (1 - r * r);
}

const LOW_POINTS = 12;
const TOP_POINTS = 5;
/** Nombre de points d'une demi-section (axe → livet). */
export const SECTION_POINTS = LOW_POINTS + TOP_POINTS + 1;

/**
 * Demi-section tribord à la station s : points (y, z) du fond (y = 0) au livet.
 * Fonds en super-ellipse jusqu'au bouchain, puis muraille légèrement bombée.
 */
export function hullHalfSection(s: number): Array<[number, number]> {
  const b = halfBeamAt(s);
  const bc = Math.min(bilgeHalfBeamAt(s), b);
  const zb = keelLineAt(s);
  const h = sheerAt(s);
  const zt = Math.min(Math.max(bilgeZAt(s), zb + 0.01), h - 0.005);
  const e = 2 / 2.6;
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= LOW_POINTS; i++) {
    const th = (i / LOW_POINTS) * (Math.PI / 2);
    pts.push([bc * Math.pow(Math.sin(th), e), zt - (zt - zb) * Math.pow(Math.cos(th), e)]);
  }
  for (let i = 1; i <= TOP_POINTS; i++) {
    const w = i / TOP_POINTS;
    pts.push([bc + (b - bc) * w + 0.025 * Math.sin(Math.PI * w), zt + (h - zt) * w]);
  }
  return pts;
}

/** Stations de calcul, resserrées vers l'étrave. */
export function hullStations(n = 56): number[] {
  const out: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push(HULL_LENGTH * (t + 0.18 * Math.sin(Math.PI * t) * t));
  }
  return out;
}

/**
 * Bordé de coque (sans pont) + tableau arrière. Attribut `band` : hauteur sous
 * le livet (m), pour peindre le liseré de tonture dans le shader.
 */
export function buildHullGeometry(): THREE.BufferGeometry {
  const stations = hullStations();
  const cols = SECTION_POINTS * 2 - 1; // bâbord livet → axe → tribord livet
  const pos: number[] = [];
  const band: number[] = [];
  const v = new THREE.Vector3();
  for (const s of stations) {
    const half = hullHalfSection(s);
    const h = sheerAt(s);
    for (let c = 0; c < cols; c++) {
      const k = c - (SECTION_POINTS - 1);
      const [y, z] = half[Math.abs(k)]!;
      b3(sToX(s), k < 0 ? -y : y, z, v);
      pos.push(v.x, v.y, v.z);
      band.push(z - h);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < stations.length - 1; i++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = i * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  // Tableau arrière : éventail depuis le centre de la section 0.
  const transom = buildTransom();
  const base = pos.length / 3;
  pos.push(...transom.pos);
  band.push(...transom.band);
  idx.push(...transom.idx.map((i) => i + base));

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('band', new THREE.Float32BufferAttribute(band, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function buildTransom(): { pos: number[]; band: number[]; idx: number[] } {
  const half = hullHalfSection(0);
  const h = sheerAt(0);
  const pos: number[] = [];
  const band: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  const zc = (half[0]![1] + h) / 2;
  b3(sToX(0), 0, zc, v);
  pos.push(v.x, v.y, v.z);
  band.push(zc - h);
  const ring: Array<[number, number]> = [
    ...half.map(([y, z]) => [-y, z] as [number, number]).reverse(),
    ...half.slice(1),
    [0, h + DECK_CAMBER],
  ];
  for (const [y, z] of ring) {
    b3(sToX(0), y, z, v);
    pos.push(v.x, v.y, v.z);
    band.push(z - h);
  }
  for (let i = 1; i <= ring.length; i++) {
    const j = i === ring.length ? 1 : i + 1;
    idx.push(0, j, i); // face vers l'arrière (+Z)
  }
  return { pos, band, idx };
}

/** Limites du cockpit (stations) et demi-largeur intérieure. */
export const COCKPIT = { sAft: 0.4, sFwd: 2.55, halfWidth: 0.8, floorZ: 0.42 } as const;

/**
 * Pont : deux demi-surfaces (bâbord, tribord) qui laissent ouvert le puits de cockpit.
 */
export function buildDeckGeometry(): THREE.BufferGeometry {
  const base = hullStations(70);
  // Stations doublées aux limites du cockpit pour un bord net.
  const st: Array<{ s: number; inner: number }> = [];
  for (const s of base) {
    if (s > COCKPIT.sAft && st.length && st[st.length - 1]!.s < COCKPIT.sAft) {
      st.push({ s: COCKPIT.sAft, inner: 0 }, { s: COCKPIT.sAft, inner: COCKPIT.halfWidth });
    }
    if (s > COCKPIT.sFwd && st.length && st[st.length - 1]!.s < COCKPIT.sFwd) {
      st.push({ s: COCKPIT.sFwd, inner: COCKPIT.halfWidth }, { s: COCKPIT.sFwd, inner: 0 });
    }
    const inCockpit = s > COCKPIT.sAft && s < COCKPIT.sFwd;
    st.push({ s, inner: inCockpit ? COCKPIT.halfWidth : 0 });
  }
  const K = 10;
  const pos: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  for (const side of [-1, 1]) {
    const start = pos.length / 3;
    for (const { s, inner } of st) {
      const b = halfBeamAt(s);
      const a = Math.min(inner, b);
      for (let k = 0; k <= K; k++) {
        const y = side * (a + (b - a) * (k / K));
        b3(sToX(s), y, deckZ(s, y), v);
        pos.push(v.x, v.y, v.z);
      }
    }
    for (let i = 0; i < st.length - 1; i++) {
      for (let k = 0; k < K; k++) {
        const a = start + i * (K + 1) + k;
        const b = a + 1;
        const d = a + K + 1;
        const e = d + 1;
        if (side > 0) idx.push(a, d, b, b, d, e);
        else idx.push(a, b, d, b, e, d);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Roof (rouf) : de l'avant du cockpit à l'avant du mât. */
export const COACHROOF = { sAft: COCKPIT.sFwd, sFwd: 5.85, height: 0.42 } as const;

function roofHalfWidth(s: number): number {
  return table([[COACHROOF.sAft, 0.92], [4.2, 0.9], [5.2, 0.74], [5.85, 0.36]], s);
}

/**
 * Rouf : sections trapézoïdales bombées, fermées à l'avant et à l'arrière.
 * Renvoie aussi les hublots (bandes sombres posées sur les flancs).
 */
export function buildCoachroofGeometry(): { roof: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const n = 24;
  const stations: number[] = [];
  for (let i = 0; i <= n; i++) stations.push(COACHROOF.sAft + ((COACHROOF.sFwd - COACHROOF.sAft) * i) / n);
  const section = (s: number): Array<[number, number]> => {
    const wb = roofHalfWidth(s);
    const wt = wb - 0.12;
    const zd = deckZ(s, wb) - 0.02;
    const t = (s - COACHROOF.sAft) / (COACHROOF.sFwd - COACHROOF.sAft);
    const zr = sheerAt(s) + COACHROOF.height - 0.06 * t - 0.12 * Math.pow(t, 6);
    const pts: Array<[number, number]> = [[-wb, zd], [-wt, zr]];
    for (let k = 1; k < 6; k++) {
      const y = -wt + (2 * wt * k) / 6;
      pts.push([y, zr + 0.04 * (1 - (y / wt) ** 2)]);
    }
    pts.push([wt, zr], [wb, zd]);
    return pts;
  };
  const cols = section(stations[0]!).length;
  const pos: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  for (const s of stations) for (const [y, z] of section(s)) pos.push(...b3(sToX(s), y, z, v).toArray());
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = i * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  // Fermetures avant et arrière (éventails).
  for (const [i, flip] of [[0, true], [n, false]] as const) {
    const s = stations[i]!;
    const sec = section(s);
    const center = pos.length / 3;
    const zMid = sec.reduce((m, p) => m + p[1], 0) / sec.length;
    pos.push(...b3(sToX(s), 0, zMid, v).toArray());
    for (let c = 0; c < cols - 1; c++) {
      const a = i * cols + c;
      if (flip) idx.push(center, a, a + 1);
      else idx.push(center, a + 1, a);
    }
    if (flip) idx.push(center, i * cols + cols - 1, i * cols);
    else idx.push(center, i * cols, i * cols + cols - 1);
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  roof.setIndex(idx);
  roof.computeVertexNormals();

  // Hublots : bande sur chaque flanc, de s = 3,0 à 4,9, entre 30 % et 75 % de la hauteur du flanc.
  const wpos: number[] = [];
  const widx: number[] = [];
  const m = 10;
  for (const side of [-1, 1]) {
    const start = wpos.length / 3;
    for (let i = 0; i <= m; i++) {
      const s = 3.0 + (1.9 * i) / m;
      const sec = section(s);
      const lo = side < 0 ? sec[0]! : sec[sec.length - 1]!;
      const hi = side < 0 ? sec[1]! : sec[sec.length - 2]!;
      for (const f of [0.32, 0.74]) {
        const y = lo[0] + (hi[0] - lo[0]) * f + side * 0.006;
        const z = lo[1] + (hi[1] - lo[1]) * f;
        wpos.push(...b3(sToX(s), y, z, v).toArray());
      }
    }
    for (let i = 0; i < m; i++) {
      const a = start + i * 2;
      if (side > 0) widx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      else widx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const windows = new THREE.BufferGeometry();
  windows.setAttribute('position', new THREE.Float32BufferAttribute(wpos, 3));
  windows.setIndex(widx);
  windows.computeVertexNormals();
  return { roof, windows };
}

/** Hauteur du dessus du rouf à la station s (pour poser le mât et les accastillages). */
export function roofTopZ(s: number): number {
  const t = (s - COACHROOF.sAft) / (COACHROOF.sFwd - COACHROOF.sAft);
  return sheerAt(s) + COACHROOF.height - 0.06 * t - 0.12 * Math.pow(t, 6) + 0.04;
}
