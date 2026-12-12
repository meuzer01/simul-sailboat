/**
 * Outils géométriques 2D du lot Univers (sans Three.js) : polygones, distance
 * aux segments, grilles scalaires et transformée de distance.
 */
import type { Vec2 } from '@/core/frame';

/** Anneau plat [x0, y0, x1, y1, …] → liste de points. */
export function ringToPoints(flat: readonly number[]): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) pts.push({ x: flat[i]!, y: flat[i + 1]! });
  return pts;
}

/** Test point dans polygone (règle pair-impair). */
export function pointInPolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Distance d'un point à un segment, et point le plus proche. */
export function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { d: number; x: number; y: number } {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  let t = len2 > 0 ? ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const x = a.x + abx * t;
  const y = a.y + aby * t;
  return { d: Math.hypot(p.x - x, p.y - y), x, y };
}

/** Distance à une polyligne ouverte, et point le plus proche. */
export function closestOnPolyline(p: Vec2, line: readonly Vec2[]): { d: number; x: number; y: number } {
  let best = { d: Infinity, x: 0, y: 0 };
  for (let i = 0; i + 1 < line.length; i++) {
    const c = closestOnSegment(p, line[i]!, line[i + 1]!);
    if (c.d < best.d) best = c;
  }
  return best;
}

/** Surface signée d'un polygone (> 0 si sens trigonométrique). */
export function polygonArea(poly: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    a += poly[j]!.x * poly[i]!.y - poly[i]!.x * poly[j]!.y;
  }
  return a / 2;
}

/**
 * Index spatial de segments (anneaux fermés) : distance exacte au bord le plus
 * proche et test d'appartenance exact, en ne visitant que les cases voisines.
 */
export class SegmentIndex {
  private readonly ax: Float64Array;
  private readonly ay: Float64Array;
  private readonly bx: Float64Array;
  private readonly by: Float64Array;
  private readonly cells = new Map<number, number[]>();
  private readonly rows = new Map<number, number[]>();
  private readonly minX: number;
  private readonly minY: number;

  constructor(
    rings: readonly (readonly Vec2[])[],
    private readonly cellSize = 50,
    private readonly rowSize = 20,
  ) {
    const segs: [Vec2, Vec2][] = [];
    for (const r of rings) for (let i = 0; i < r.length; i++) segs.push([r[i]!, r[(i + 1) % r.length]!]);
    const n = segs.length;
    this.ax = new Float64Array(n);
    this.ay = new Float64Array(n);
    this.bx = new Float64Array(n);
    this.by = new Float64Array(n);
    let minX = Infinity;
    let minY = Infinity;
    for (const [a, b] of segs) {
      minX = Math.min(minX, a.x, b.x);
      minY = Math.min(minY, a.y, b.y);
    }
    this.minX = minX;
    this.minY = minY;
    segs.forEach(([a, b], i) => {
      this.ax[i] = a.x;
      this.ay[i] = a.y;
      this.bx[i] = b.x;
      this.by[i] = b.y;
      const c0x = this.cx(Math.min(a.x, b.x));
      const c1x = this.cx(Math.max(a.x, b.x));
      const c0y = this.cy(Math.min(a.y, b.y));
      const c1y = this.cy(Math.max(a.y, b.y));
      for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) this.push(this.cells, key(cx, cy), i);
      const r0 = this.ry(Math.min(a.y, b.y));
      const r1 = this.ry(Math.max(a.y, b.y));
      for (let r = r0; r <= r1; r++) this.push(this.rows, r, i);
    });
  }

  private cx(x: number): number {
    return Math.floor((x - this.minX) / this.cellSize);
  }
  private cy(y: number): number {
    return Math.floor((y - this.minY) / this.cellSize);
  }
  private ry(y: number): number {
    return Math.floor((y - this.minY) / this.rowSize);
  }
  private push(m: Map<number, number[]>, k: number, i: number): void {
    const l = m.get(k);
    if (l) l.push(i);
    else m.set(k, [i]);
  }

  /** Vrai si p est à l'intérieur (pair-impair sur tous les anneaux). */
  contains(p: Vec2): boolean {
    const segs = this.rows.get(this.ry(p.y));
    if (!segs) return false;
    let inside = false;
    for (const i of segs) {
      const ay = this.ay[i]!;
      const by = this.by[i]!;
      if (ay > p.y !== by > p.y) {
        const ax = this.ax[i]!;
        const x = ((this.bx[i]! - ax) * (p.y - ay)) / (by - ay) + ax;
        if (p.x < x) inside = !inside;
      }
    }
    return inside;
  }

  /**
   * Point du bord le plus proche, cherché jusqu'à `maxDist` (au-delà : null).
   */
  nearest(p: Vec2, maxDist: number): { d: number; x: number; y: number } | null {
    const ccx = this.cx(p.x);
    const ccy = this.cy(p.y);
    const maxRing = Math.ceil(maxDist / this.cellSize) + 1;
    let best: { d: number; x: number; y: number } | null = null;
    for (let ring = 0; ring <= maxRing; ring++) {
      // Une case de l'anneau `ring` est au moins à (ring - 1) * cellSize de p.
      if (best && best.d < (ring - 1) * this.cellSize) break;
      for (let dy = -ring; dy <= ring; dy++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
          const segs = this.cells.get(key(ccx + dx, ccy + dy));
          if (!segs) continue;
          for (const i of segs) {
            const c = closestOnSegment(p, { x: this.ax[i]!, y: this.ay[i]! }, { x: this.bx[i]!, y: this.by[i]! });
            if (!best || c.d < best.d) best = c;
          }
        }
      }
    }
    return best && best.d <= maxDist ? best : null;
  }
}

function key(cx: number, cy: number): number {
  return (cy + 32768) * 65536 + (cx + 32768);
}

/** Grille scalaire régulière posée sur le plan du monde, échantillonnage bilinéaire. */
export class ScalarGrid {
  readonly data: Float32Array;

  constructor(
    readonly originX: number,
    readonly originY: number,
    readonly cell: number,
    readonly width: number,
    readonly height: number,
    data?: Float32Array,
  ) {
    this.data = data ?? new Float32Array(width * height);
  }

  /** Centre de la maille (i, j). */
  cellX(i: number): number {
    return this.originX + (i + 0.5) * this.cell;
  }
  cellY(j: number): number {
    return this.originY + (j + 0.5) * this.cell;
  }

  get(i: number, j: number): number {
    const ci = i < 0 ? 0 : i >= this.width ? this.width - 1 : i;
    const cj = j < 0 ? 0 : j >= this.height ? this.height - 1 : j;
    return this.data[cj * this.width + ci]!;
  }

  contains(p: Vec2): boolean {
    return (
      p.x >= this.originX &&
      p.y >= this.originY &&
      p.x < this.originX + this.width * this.cell &&
      p.y < this.originY + this.height * this.cell
    );
  }

  sample(p: Vec2): number {
    const fx = (p.x - this.originX) / this.cell - 0.5;
    const fy = (p.y - this.originY) / this.cell - 0.5;
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const tx = fx - i;
    const ty = fy - j;
    const a = this.get(i, j);
    const b = this.get(i + 1, j);
    const c = this.get(i, j + 1);
    const d = this.get(i + 1, j + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
  }
}

/**
 * Transformée de distance euclidienne exacte (Felzenszwalb & Huttenlocher) :
 * pour chaque maille, distance (en mailles) à la plus proche maille « source ».
 */
export function distanceTransform(source: Uint8Array, width: number, height: number): Float32Array {
  const INF = 1e20;
  const f = new Float64Array(Math.max(width, height));
  const d = new Float64Array(Math.max(width, height));
  const v = new Int32Array(Math.max(width, height));
  const z = new Float64Array(Math.max(width, height) + 1);
  const tmp = new Float64Array(width * height);
  for (let i = 0; i < width * height; i++) tmp[i] = source[i] ? 0 : INF;

  const pass1d = (n: number): void => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < n; q++) {
      let s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      while (s <= z[k]!) {
        k--;
        s = (f[q]! + q * q - (f[v[k]!]! + v[k]! * v[k]!)) / (2 * q - 2 * v[k]!);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1]! < q) k++;
      const dq = q - v[k]!;
      d[q] = dq * dq + f[v[k]!]!;
    }
  };

  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) f[y] = tmp[y * width + x]!;
    pass1d(height);
    for (let y = 0; y < height; y++) tmp[y * width + x] = d[y]!;
  }
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) f[x] = tmp[y * width + x]!;
    pass1d(width);
    for (let x = 0; x < width; x++) out[y * width + x] = Math.sqrt(d[x]!);
  }
  return out;
}

/** Bruit de valeur 2D déterministe, lissé, dans [0, 1] (décor procédural). */
export function valueNoise(x: number, y: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const tx = x - xi;
  const ty = y - yi;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
}

/** Bruit fractal (quelques octaves de valueNoise), dans [0, 1]. */
export function fbm(x: number, y: number, octaves = 4, seed = 0): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise(x * f, y * f, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    f *= 2.03;
  }
  return sum / norm;
}

/** Hachage entier → [0, 1[. */
export function hash2(x: number, y: number, seed = 0): number {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
