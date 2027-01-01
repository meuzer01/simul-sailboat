/**
 * AIR AUTOUR DES VOILES, vu de dessus (application « pilote »).
 *
 * Chaque voile est une plaque mince portant des tourbillons, calculés pour que
 * l'air ne traverse pas la toile (méthode des singularités). Quand l'air glisse,
 * on impose qu'il quitte la chute proprement (condition de Kutta) : il accélère
 * alors tout seul sous le vent de la voile et dans le couloir génois / GV.
 * Quand il décolle (stall → 1), on annule la portance et on ajoute derrière la
 * voile une zone lente et tourbillonnante.
 *
 * Repère : mètres, x = tribord, y = vers l'étrave. Vent ressenti = vitesse 1.
 */
export interface Pt {
  x: number;
  y: number;
}
export interface FlowSail {
  /** Du guindant à la chute. */
  points: Pt[];
  stall: number;
}

/** Rayon de lissage (m) : évite les vitesses infinies sur la toile. */
const CORE = 0.16;
const MAX_SPEED = 2.2;

export class SailFlow {
  private nodes: Pt[] = [];
  private gamma: number[] = [];
  private sails: FlowSail[] = [];
  private wind: Pt = { x: 0, y: -1 };

  /** @param wind direction OÙ VA l'air (vecteur unité) */
  solve(sails: FlowSail[], wind: Pt): void {
    this.sails = sails;
    this.wind = wind;
    this.nodes = sails.flatMap((s) => s.points);
    const n = this.nodes.length;
    const m: number[][] = [];
    let first = 0;
    for (const s of sails) {
      const count = s.points.length;
      for (let i = 0; i < count - 1; i++) {
        // L'air ne traverse pas la toile au milieu de chaque panneau.
        const a = s.points[i]!;
        const b = s.points[i + 1]!;
        const c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const nx = -(b.y - a.y);
        const ny = b.x - a.x;
        const row = this.nodes.map((v) => {
          const dx = c.x - v.x;
          const dy = c.y - v.y;
          return (-dy * nx + dx * ny) / (2 * Math.PI * (dx * dx + dy * dy));
        });
        row.push(-(wind.x * nx + wind.y * ny));
        m.push(row);
      }
      // Fermeture : sortie propre à la chute (attaché), portance nulle (décollé).
      const close = new Array<number>(n + 1).fill(0);
      for (let i = 0; i < count; i++) close[first + i] = s.stall / count;
      close[first + count - 1]! += 1 - s.stall;
      m.push(close);
      first += count;
    }
    this.gamma = gauss(m);
  }

  velocity(x: number, y: number, t = 0): Pt {
    let vx = this.wind.x;
    let vy = this.wind.y;
    for (let i = 0; i < this.nodes.length; i++) {
      const v = this.nodes[i]!;
      const dx = x - v.x;
      const dy = y - v.y;
      const k = this.gamma[i]! / (2 * Math.PI * (dx * dx + dy * dy + CORE * CORE));
      vx -= dy * k;
      vy += dx * k;
    }
    for (const s of this.sails) {
      const w = s.stall * this.wake(s, x, y);
      if (w <= 0) continue;
      // Zone abritée : l'air y est lent et tourne sur lui-même.
      const sx = 0.55 * Math.sin(1.9 * y + 2.1 * t) + 0.25 * this.wind.x;
      const sy = 0.55 * Math.sin(1.9 * x - 1.7 * t) + 0.25 * this.wind.y;
      vx += (sx - vx) * w;
      vy += (sy - vy) * w;
    }
    const speed = Math.hypot(vx, vy);
    if (speed > MAX_SPEED) {
      vx *= MAX_SPEED / speed;
      vy *= MAX_SPEED / speed;
    }
    return { x: vx, y: vy };
  }

  /** 1 juste derrière la voile, 0 en dehors de son ombre. */
  private wake(s: FlowSail, x: number, y: number): number {
    const a = s.points[0]!;
    const b = s.points[s.points.length - 1]!;
    const cx = b.x - a.x;
    const cy = b.y - a.y;
    const w = this.wind;
    const det = cx * w.y - cy * w.x;
    if (Math.abs(det) < 0.3) return 0;
    // Point = a + u·corde + d·vent : u le long de la voile, d = distance derrière.
    const px = x - a.x;
    const py = y - a.y;
    const u = (px * w.y - py * w.x) / det;
    const d = (cx * py - cy * px) / det;
    if (u < 0 || u > 1 || d < 0) return 0;
    const edge = Math.min(1, Math.min(u, 1 - u) / 0.15);
    return edge * Math.max(0, 1 - d / (1.1 * Math.hypot(cx, cy)));
  }
}

/** Résout le système (matrice augmentée) par pivot de Gauss. */
function gauss(m: number[][]): number[] {
  const n = m.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    [m[c], m[p]] = [m[p]!, m[c]!];
    const pivot = m[c]!;
    if (Math.abs(pivot[c]!) < 1e-9) continue;
    for (let r = c + 1; r < n; r++) {
      const row = m[r]!;
      const f = row[c]! / pivot[c]!;
      if (f !== 0) for (let k = c; k <= n; k++) row[k]! -= f * pivot[k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = m[r]![n]!;
    for (let k = r + 1; k < n; k++) s -= m[r]![k]! * x[k]!;
    x[r] = Math.abs(m[r]![r]!) < 1e-9 ? 0 : s / m[r]![r]!;
  }
  return x;
}

/** Vrai si le segment p→q traverse la ligne brisée. */
export function crosses(p: Pt, q: Pt, line: Pt[]): boolean {
  const side = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    if (side(a, b, p) * side(a, b, q) < 0 && side(p, q, a) * side(p, q, b) < 0) return true;
  }
  return false;
}
