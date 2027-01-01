/**
 * BATEAU VU DE DESSUS (application « pilote ») : coque, voiles, penons, flèche du
 * vent et filets d'air. L'étrave est toujours vers le haut du téléphone, comme à bord.
 */
import { FIRST_265_GEOMETRY as G, type SailId } from '@/contracts';
import { clamp, lerp, type Radians } from '@/core/units';
import { NO_GO_HALF_ANGLE_TRUE } from '@/physics/trimGuide';
import type { TelltaleState } from './advice';
import { SAFE_RUN, type Alert } from './alerts';
import { crosses, SailFlow, type Pt } from './flow';

/** Demi-largeur du pont du First 265, du tableau à l'étrave (mêmes cotes que boat/hullShape.ts, qui dépend de Three.js). */
const DECK: ReadonlyArray<readonly [number, number]> = [
  [0, 1.12], [1, 1.3], [2, 1.395], [3, 1.435], [3.8, 1.43], [5, 1.35], [6, 1.14], [7, 0.74], [7.6, 0.36], [7.93, 0.03],
];
const CENTRE_Y = (G.bowX + G.sternX) / 2;
const PANELS = 14;
const SAIL = '#0b4fd6';
const SAFE = '#0b8a3c';
const DANGER = '#c4121a';
/** Filets d'air : écart entre deux filets (m), pas de calcul (s, à la vitesse 1) et longueur. */
const LINE_GAP = 0.85;
const LINE_STEP = 0.22;
const LINE_POINTS = 90;
/** Un trait foncé tous les `PULSE` points glisse le long de chaque filet, `PULSE_RATE` points par seconde. */
const PULSE = 16;
const PULSE_LENGTH = 6;
const PULSE_RATE = 14;

export interface SailScene {
  angle: Radians;
  stall: number;
  /** Voile dans le lit du vent : elle bat. */
  flapping: boolean;
  telltales: TelltaleState;
  /** Côté du creux, s'il n'est pas celui de la voile (génois à contre). */
  belly?: 1 | -1;
}

export interface BoatScene {
  /** Danger à montrer : balayage de la bôme, GV en rouge (à choquer) ou secteur où l'on n'avance pas. */
  alert?: Alert;
  twa: Radians;
  awa: Radians;
  sails: Record<SailId, SailScene>;
}

/** Penons qui s'agitent sur le dessin, pour chaque lecture. */
const AGITATED: Record<TelltaleState, ReadonlyArray<'windward' | 'lee'>> = {
  filent: [],
  'au-vent-agite': ['windward'],
  'sous-le-vent-agite': ['lee'],
  'sous-le-vent-tombe': ['lee'],
  battent: ['windward', 'lee'],
  illisibles: ['lee'],
};

export class TopView {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  /** Pixels par mètre. */
  private k = 1;
  private flow = new SailFlow();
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
    this.k = Math.min(this.h / 9.4, this.w / 10.6);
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

    const mainLine = this.sailLine('main', s.main, main);
    const jibLine = this.sailLine('jib', s.jib, jib);
    const wind = { x: -Math.sin(scene.awa), y: -Math.cos(scene.awa) };
    // Voiles qui battent : elles sont dans le lit du vent et ne dévient pas l'air.
    this.flow.solve(
      [
        ...(jib.flapping ? [] : [{ points: jibLine, stall: clamp(s.stallJib, 0, 1) }]),
        ...(main.flapping ? [] : [{ points: mainLine, stall: clamp(s.stallMain, 0, 1) }]),
      ],
      wind,
    );

    this.ctx.clearRect(0, 0, this.w, this.h);
    this.ctx.lineCap = 'round';
    this.ctx.lineJoin = 'round';
    // L'air passe SOUS le bateau à l'écran : rien ne croise les voiles ni le pont.
    this.drawAir(wind, [mainLine, jibLine]);
    this.drawHull();
    if (scene.alert === 'serre' || scene.alert === 'arrete') this.drawNoGo(scene.twa);
    if (scene.alert === 'empannage') this.drawBoomSweep(s.main);
    this.drawSail(mainLine, 9, scene.alert === 'empannage' || scene.alert === 'gite' ? DANGER : SAIL);
    this.drawSail(jibLine, 9, SAIL);
    this.drawMast();
    this.drawTelltales(jibLine, mainLine, scene);
    this.drawWind(scene.twa);
    if (scene.alert === 'risque-empannage') this.drawSafeHeading(scene.twa + Math.sign(scene.sails.main.angle) * SAFE_RUN);
  }

  /** Voile du guindant à la chute, creusée sous le vent ; elle ondule quand elle bat. */
  private sailLine(id: SailId, angle: Radians, sail: SailScene): Pt[] {
    const { tack, clew } = G.sails[id];
    const length = tack.x - clew.x;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const side = sail.belly ?? (Math.sign(angle) || 1);
    const out: Pt[] = [];
    for (let i = 0; i <= PANELS; i++) {
      const u = i / PANELS;
      const belly = sail.flapping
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
    c.fillStyle = 'rgba(255, 255, 255, 0.72)';
    c.fill();
    c.strokeStyle = '#0a1c2a';
    c.lineWidth = 2.5;
    c.stroke();
    // Roof et cockpit, pour reconnaître l'avant et l'arrière.
    const box = (y0: number, y1: number, a: number, b: number, fill: string): void => {
      this.path([{ x: -a, y: y0 }, { x: a, y: y0 }, { x: b, y: y1 }, { x: -b, y: y1 }]);
      c.closePath();
      c.fillStyle = fill;
      c.fill();
    };
    box(-1.5, 1.7, 0.85, 0.5, 'rgba(205, 219, 228, 0.5)');
    box(-4.1, -1.7, 0.6, 0.75, 'rgba(226, 203, 160, 0.55)');
  }

  /** Secteur face au vent où le bateau n'avance pas : l'étrave doit en sortir. */
  private drawNoGo(twa: Radians): void {
    const c = this.ctx;
    const r = 6 * this.k;
    const mid = twa - Math.PI / 2;
    c.beginPath();
    c.moveTo(this.sx(0), this.sy(CENTRE_Y));
    c.arc(this.sx(0), this.sy(CENTRE_Y), r, mid - NO_GO_HALF_ANGLE_TRUE, mid + NO_GO_HALF_ANGLE_TRUE);
    c.closePath();
    c.fillStyle = `rgba(196, 18, 26, ${(0.2 + 0.08 * Math.sin(5 * this.time)).toFixed(2)})`;
    c.fill();
    c.setLineDash([7, 7]);
    c.strokeStyle = DANGER;
    c.lineWidth = 3;
    c.stroke();
    c.setLineDash([]);
  }

  /** Cap conseillé, vu du bateau : il rejoint l'étrave quand on a assez tourné. */
  private drawSafeHeading(turn: Radians): void {
    const c = this.ctx;
    const at = (r: number, a: number): [number, number] => [this.sx(r * Math.sin(a)), this.sy(CENTRE_Y + r * Math.cos(a))];
    // Flèche verte sur le pont avant, vers le cap sûr.
    for (const [colour, width] of [['#ffffff', 11], [SAFE, 6]] as const) {
      c.strokeStyle = colour;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(...at(1.3, turn));
      c.lineTo(...at(3.6, turn));
      c.moveTo(...at(2.8, turn - 0.22));
      c.lineTo(...at(3.6, turn));
      c.lineTo(...at(2.8, turn + 0.22));
      c.stroke();
    }
  }

  /** Zone que la bôme balaie en passant d'un bord à l'autre. */
  private drawBoomSweep(angle: Radians): void {
    const c = this.ctx;
    const { tack, clew } = G.sails.main;
    const x = this.sx(0);
    const y = this.sy(tack.x);
    const r = (tack.x - clew.x) * this.k;
    const a = Math.abs(angle);
    c.beginPath();
    c.moveTo(x, y);
    c.arc(x, y, r, Math.PI / 2 - a, Math.PI / 2 + a);
    c.closePath();
    c.fillStyle = `rgba(196, 18, 26, ${(0.24 + 0.1 * Math.sin(5 * this.time)).toFixed(2)})`;
    c.fill();
    c.setLineDash([7, 7]);
    c.strokeStyle = DANGER;
    c.lineWidth = 3;
    c.stroke();
    c.setLineDash([]);
  }

  private drawMast(): void {
    const c = this.ctx;
    c.beginPath();
    c.arc(this.sx(0), this.sy(G.mast.step.x), 5, 0, 2 * Math.PI);
    c.fillStyle = '#0a1c2a';
    c.fill();
  }

  private drawSail(line: Pt[], width: number, colour: string): void {
    const c = this.ctx;
    this.path(line);
    c.strokeStyle = '#ffffff';
    c.lineWidth = width + 7;
    c.stroke();
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.stroke();
  }

  /**
   * Filets réguliers, comme en soufflerie : lignes fines et pâles, sur lesquelles
   * glissent des traits plus foncés. Ils se serrent et accélèrent là où l'air va vite.
   */
  private drawAir(wind: Pt, sails: Pt[][]): void {
    const c = this.ctx;
    const reach = Math.hypot(this.w, this.h) / 2 / this.k + 0.5;
    const count = Math.ceil(reach / LINE_GAP);
    for (let n = -count; n <= count; n++) {
      // Départ au vent, à intervalles réguliers en travers du vent.
      let p = { x: -wind.x * reach - wind.y * n * LINE_GAP, y: CENTRE_Y - wind.y * reach + wind.x * n * LINE_GAP };
      const line = [p];
      for (let i = 0; i < LINE_POINTS; i++) {
        const v = this.flow.velocity(p.x, p.y);
        const q = { x: p.x + v.x * LINE_STEP, y: p.y + v.y * LINE_STEP };
        if (sails.some((s) => crosses(p, q, s))) break;
        line.push(q);
        p = q;
      }
      this.path(line);
      c.strokeStyle = 'rgba(70, 135, 175, 0.22)';
      c.lineWidth = 1.5;
      c.stroke();
      // Décalage d'un filet à l'autre, pour éviter un front qui avance d'un bloc.
      const offset = (this.time * PULSE_RATE + (((n * 7) % PULSE) + PULSE)) % PULSE;
      c.strokeStyle = 'rgba(50, 115, 158, 0.6)';
      c.lineWidth = 2;
      for (let from = offset - PULSE; from < line.length - 1; from += PULSE) {
        const part = slice(line, from, from + PULSE_LENGTH);
        if (part.length < 2) continue;
        this.path(part);
        c.stroke();
      }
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
    const state = scene.sails.jib.telltales;
    for (const side of [1, -1] as const) {
      const lee = side !== windSide;
      const shake = AGITATED[state].includes(lee ? 'lee' : 'windward') ? 0.55 : 0.07;
      yarn({ x: a.x + n.x * side * 0.28, y: a.y + n.y * side * 0.28 }, dir, side > 0 ? '#0b8a3c' : '#d3222a', 1.1, shake, side);
    }
    const end = main[PANELS]!;
    const mainShake = AGITATED[scene.sails.main.telltales].length ? 0.55 : 0.07;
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

/** Portion d'une ligne entre deux positions fractionnaires (en nombre de points). */
function slice(line: Pt[], from: number, to: number): Pt[] {
  const a = Math.max(0, from);
  const b = Math.min(line.length - 1, to);
  if (b <= a) return [];
  const at = (u: number): Pt => {
    const i = Math.min(line.length - 2, Math.floor(u));
    return { x: lerp(line[i]!.x, line[i + 1]!.x, u - i), y: lerp(line[i]!.y, line[i + 1]!.y, u - i) };
  };
  return [at(a), ...line.slice(Math.floor(a) + 1, Math.ceil(b)), at(b)];
}
