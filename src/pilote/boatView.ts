/**
 * BATEAU VU DE DESSUS (application « pilote ») : coque, voiles, penons, flèche du
 * vent et filets d'air. L'étrave est toujours vers le haut du téléphone, comme à bord.
 */
import { FIRST_265_GEOMETRY as G, type SailId } from '@/contracts';
import { clamp, lerp, type Radians } from '@/core/units';
import { crosses, SailFlow, type Pt } from './flow';

/** Demi-largeur du pont du First 265, du tableau à l'étrave (mêmes cotes que boat/hullShape.ts, qui dépend de Three.js). */
const DECK: ReadonlyArray<readonly [number, number]> = [
  [0, 1.12], [1, 1.3], [2, 1.395], [3, 1.435], [3.8, 1.43], [5, 1.35], [6, 1.14], [7, 0.74], [7.6, 0.36], [7.93, 0.03],
];
const CENTRE_Y = (G.bowX + G.sternX) / 2;
const PANELS = 14;
const PARTICLES = 150;
const TRAIL = 16;
/** Vitesse d'affichage de l'air (m à l'écran par seconde). */
const AIR_SPEED = 3.4;

export interface BoatScene {
  twa: Radians;
  awa: Radians;
  flapping: boolean;
  sails: Record<SailId, { angle: Radians; stall: number; /** Penon sous le vent retombé. */ droop: boolean }>;
}

interface Particle {
  trail: Pt[];
  life: number;
}

export class TopView {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  /** Pixels par mètre. */
  private k = 1;
  private flow = new SailFlow();
  private particles: Particle[] = [];
  /** État affiché, qui rejoint en douceur l'état demandé. */
  private shown: { main: number; jib: number; stallMain: number; stallJib: number } | null = null;
  private time = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  resize(): void {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    this.w = this.canvas.clientWidth;
    this.h = this.canvas.clientHeight;
    this.canvas.width = Math.round(this.w * ratio);
    this.canvas.height = Math.round(this.h * ratio);
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    // Toute la coque, et les voiles grandes ouvertes.
    this.k = Math.min(this.h / 8.9, this.w / 10.6);
    this.particles = [];
  }

  private sx = (x: number): number => this.w / 2 + x * this.k;
  private sy = (y: number): number => this.h / 2 - (y - CENTRE_Y) * this.k;

  draw(scene: BoatScene, dt: number): void {
    if (!this.w || !this.h) return;
    this.time += dt;
    const { main, jib } = scene.sails;
    const ease = 1 - Math.exp(-dt / 0.3);
    const s = (this.shown ??= { main: main.angle, jib: jib.angle, stallMain: main.stall, stallJib: jib.stall });
    s.main = lerp(s.main, main.angle, ease);
    s.jib = lerp(s.jib, jib.angle, ease);
    s.stallMain = lerp(s.stallMain, main.stall, ease);
    s.stallJib = lerp(s.stallJib, jib.stall, ease);

    const mainLine = this.sailLine('main', s.main, scene.flapping);
    const jibLine = this.sailLine('jib', s.jib, scene.flapping);
    const wind = { x: -Math.sin(scene.awa), y: -Math.cos(scene.awa) };
    // Voiles qui battent : elles sont dans le lit du vent et ne dévient pas l'air.
    this.flow.solve(
      scene.flapping ? [] : [{ points: jibLine, stall: clamp(s.stallJib, 0, 1) }, { points: mainLine, stall: clamp(s.stallMain, 0, 1) }],
      wind,
    );

    this.ctx.clearRect(0, 0, this.w, this.h);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    this.drawHull();
    this.drawAir(dt, wind, [mainLine, jibLine]);
    this.drawSail(mainLine, 6);
    this.drawSail(jibLine, 6);
    this.drawMast();
    this.drawTelltales(jibLine, mainLine, scene);
    this.drawWind(scene.twa);
  }

  /** Voile du guindant à la chute, creusée sous le vent ; elle ondule quand elle bat. */
  private sailLine(id: SailId, angle: Radians, flapping: boolean): Pt[] {
    const { tack, clew } = G.sails[id];
    const length = tack.x - clew.x;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const side = Math.sign(angle) || 1;
    const out: Pt[] = [];
    for (let i = 0; i <= PANELS; i++) {
      const u = i / PANELS;
      const belly = flapping
        ? 0.07 * u * Math.sin(7 * u - 13 * this.time + (id === 'main' ? 1.5 : 0))
        : side * 0.1 * 4 * Math.pow(u, 0.8) * (1 - Math.pow(u, 0.8));
      const along = u * length;
      const off = belly * length;
      // Corde vers l'arrière, tournée vers tribord de `angle` ; creux perpendiculaire.
      out.push({ x: along * sin + off * cos, y: tack.x - along * cos + off * sin });
    }
    return out;
  }

  private path(points: Pt[]): void {
    const c = this.ctx;
    c.beginPath();
    points.forEach((p, i) => (i ? c.lineTo(this.sx(p.x), this.sy(p.y)) : c.moveTo(this.sx(p.x), this.sy(p.y))));
  }

  private drawHull(): void {
    const c = this.ctx;
    const deck = [
      ...DECK.map(([s, b]) => ({ x: b, y: G.sternX + s })),
      ...[...DECK].reverse().map(([s, b]) => ({ x: -b, y: G.sternX + s })),
    ];
    this.path(deck);
    c.closePath();
    c.fillStyle = '#ffffff';
    c.fill();
    c.strokeStyle = '#0a1c2a';
    c.lineWidth = 3;
    c.stroke();
    // Roof et cockpit, pour reconnaître l'avant et l'arrière.
    const box = (y0: number, y1: number, a: number, b: number, fill: string): void => {
      this.path([{ x: -a, y: y0 }, { x: a, y: y0 }, { x: b, y: y1 }, { x: -b, y: y1 }]);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    box(-1.5, 1.7, 0.85, 0.5, '#e3ebf0');
    box(-4.1, -1.7, 0.6, 0.75, '#ead9bd');
  }

  private drawMast(): void {
    const c = this.ctx;
    c.beginPath();
    c.arc(this.sx(0), this.sy(G.mast.step.x), 5, 0, 2 * Math.PI);
    c.fillStyle = '#0a1c2a';
    c.fill();
  }

  private drawSail(line: Pt[], width: number): void {
    const c = this.ctx;
    this.path(line);
    c.strokeStyle = '#ffffff';
    c.lineWidth = width + 4;
    c.stroke();
    c.strokeStyle = '#0b4fd6';
    c.lineWidth = width;
    c.stroke();
  }

  private spawn(wind: Pt, anywhere: boolean): Particle {
    const halfW = this.w / 2 / this.k + 1;
    const halfH = this.h / 2 / this.k + 1;
    let x = (Math.random() * 2 - 1) * halfW;
    let y = CENTRE_Y + (Math.random() * 2 - 1) * halfH;
    if (!anywhere) {
      // Entrée par les bords au vent, à proportion de ce qui les traverse.
      const viaSide = Math.abs(wind.x) * halfH;
      const viaEnd = Math.abs(wind.y) * halfW;
      if (Math.random() * (viaSide + viaEnd) < viaSide) x = -Math.sign(wind.x) * halfW;
      else y = CENTRE_Y - Math.sign(wind.y) * halfH;
    }
    return { trail: [{ x, y }], life: 5 + Math.random() * 5 };
  }

  private drawAir(dt: number, wind: Pt, sails: Pt[][]): void {
    const c = this.ctx;
    const halfW = this.w / 2 / this.k + 1.2;
    const halfH = this.h / 2 / this.k + 1.2;
    while (this.particles.length < PARTICLES) this.particles.push(this.spawn(wind, true));
    c.lineWidth = 2.2;
    for (let i = 0; i < this.particles.length; i++) {
      let p = this.particles[i]!;
      const from = p.trail[p.trail.length - 1]!;
      const v = this.flow.velocity(from.x, from.y, this.time);
      const to = { x: from.x + v.x * AIR_SPEED * dt, y: from.y + v.y * AIR_SPEED * dt };
      p.life -= dt;
      const out = Math.abs(to.x) > halfW || Math.abs(to.y - CENTRE_Y) > halfH;
      if (out || p.life < 0 || sails.some((line) => crosses(from, to, line))) {
        p = this.particles[i] = this.spawn(wind, !out);
        continue;
      }
      p.trail.push(to);
      if (p.trail.length > TRAIL) p.trail.shift();
      // Plus l'air va vite, plus le filet est foncé.
      const speed = Math.hypot(v.x, v.y);
      const alpha = clamp(0.25 + 0.4 * speed, 0.25, 0.95) * clamp(p.life / 0.6, 0, 1);
      c.strokeStyle = `rgba(38, 104, 148, ${alpha.toFixed(2)})`;
      this.path(p.trail);
      c.stroke();
    }
  }

  /** Brins de laine : deux sur le génois (vert tribord, rouge bâbord), un en chute de GV. */
  private drawTelltales(jib: Pt[], main: Pt[], scene: BoatScene): void {
    const yarn = (from: Pt, dir: Pt, colour: string, length: number, shake: number, phase: number): void => {
      const c = this.ctx;
      c.beginPath();
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const wave = shake * u * Math.sin(6 * u - 14 * this.time + phase);
        const x = this.sx(from.x + (dir.x * u - dir.y * wave) * length);
        const y = this.sy(from.y + (dir.y * u + dir.x * wave) * length);
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.strokeStyle = '#ffffff';
      c.lineWidth = 6;
      c.stroke();
      c.strokeStyle = colour;
      c.lineWidth = 3.5;
      c.stroke();
    };
    const tangent = (a: Pt, b: Pt): Pt => {
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    };
    const a = jib[2]!;
    const dir = tangent(a, jib[6]!);
    // Normale vers tribord : (−dir.y, dir.x), car la corde va vers l'arrière.
    const n = { x: -dir.y, y: dir.x };
    const windSide = scene.awa >= 0 ? 1 : -1;
    for (const side of [1, -1] as const) {
      const lee = side !== windSide;
      const shake = scene.flapping ? 0.5 : lee && scene.sails.jib.droop ? 0.55 : 0.07;
      yarn({ x: a.x + n.x * side * 0.28, y: a.y + n.y * side * 0.28 }, dir, side > 0 ? '#0b8a3c' : '#d3222a', 1.1, shake, side);
    }
    const end = main[PANELS]!;
    const mainShake = scene.flapping ? 0.5 : scene.sails.main.droop ? 0.55 : 0.07;
    yarn(end, tangent(main[PANELS - 3]!, end), '#d35400', 0.8, mainShake, 2);
  }

  /** Grosse flèche au bord de l'écran, du côté d'où vient le vent réel. */
  private drawWind(twa: Radians): void {
    const c = this.ctx;
    const dx = Math.sin(twa);
    const dy = -Math.cos(twa);
    const inset = 12;
    const r = Math.min((this.w / 2 - inset) / Math.max(1e-6, Math.abs(dx)), (this.h / 2 - inset) / Math.max(1e-6, Math.abs(dy)));
    c.save();
    c.translate(this.w / 2 + dx * r, this.h / 2 + dy * r);
    c.rotate(twa);
    // Pointe vers le bateau.
    c.beginPath();
    for (const [x, y] of [[-9, 0], [9, 0], [9, 28], [22, 28], [0, 56], [-22, 28], [-9, 28]] as const) c.lineTo(x, y);
    c.closePath();
    c.fillStyle = '#d35400';
    c.strokeStyle = '#ffffff';
    c.lineWidth = 3;
    c.stroke();
    c.fill();
    c.restore();
  }
}
