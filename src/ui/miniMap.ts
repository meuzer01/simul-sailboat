/**
 * MINI-CARTE du lac (lot « Pédagogie/UI »), en haut à droite : vue de dessus,
 * Nord en haut, avec la position et le cap du voilier, son sillage récent,
 * le vent (flèche), les zones réglementées et les bouées de régate. Un clic l'agrandit.
 *
 * Le fond (eau, îles, zones, port) est dessiné une seule fois ; seuls le
 * bateau, le sillage et la flèche de vent sont redessinés (~15 fois/s).
 */
import type { CommandSink, LakeZoneKind, UiLayer } from '@/contracts';
import type { Vec2 } from '@/core/frame';
import type { RegattaState } from '@/regatta/regatta';
import type { SimState } from '@/sim/state';
import { msToKnots } from '@/core/units';
import type { ForetOrientLake } from '@/world/foretOrientLake';
import { LANDMARKS, REGATTA_MARKS } from '@/world/features';
import { REGATTA_COURSE } from '@/regatta/course';
import { RACE_PIERS } from '@/regatta/piers';
import { GATES } from '@/regatta/gates';

const SMALL_WIDTH = 230;
const LARGE_WIDTH = 460;
const PADDING = 8;
/** Sillage : un point tous les 15 m, 400 points (≈ 6 km). */
const TRAIL_SPACING = 15;
const TRAIL_MAX = 400;

const ZONE_STYLE: Record<LakeZoneKind, { fill: string; stroke: string }> = {
  reserve: { fill: 'rgba(230, 80, 60, 0.30)', stroke: 'rgba(255, 120, 90, 0.9)' },
  baignade: { fill: 'rgba(255, 210, 60, 0.35)', stroke: 'rgba(255, 220, 90, 0.9)' },
  port: { fill: 'rgba(200, 210, 220, 0.25)', stroke: 'rgba(220, 230, 240, 0.7)' },
};

export class MiniMap implements UiLayer {
  private root: HTMLElement | null = null;
  private canvas!: HTMLCanvasElement;
  private ctx!: CanvasRenderingContext2D;
  private background: HTMLCanvasElement | null = null;
  private readonly min: Vec2;
  private readonly max: Vec2;
  private large = false;
  private width = SMALL_WIDTH;
  private height = SMALL_WIDTH;
  private scale = 1;
  private trail: Vec2[] = [];
  private acc = 0;
  private last = performance.now();
  private lastSeed = -1;

  constructor(
    private readonly lake: ForetOrientLake,
    /** Obstacles fixes à signaler (bateaux de pêche au mouillage). */
    private readonly fishing: readonly { position: Vec2 }[] = [],
  ) {
    // Cadrage sur la rive extérieure (premier anneau), avec une marge.
    const outer = lake.rings[0] ?? [];
    const xs = outer.map((p) => p.x);
    const ys = outer.map((p) => p.y);
    const m = 150;
    this.min = { x: Math.min(...xs) - m, y: Math.min(...ys) - m };
    this.max = { x: Math.max(...xs) + m, y: Math.max(...ys) + m };
  }

  attach(hudRoot: HTMLElement, _commands: CommandSink): void {
    const host = hudRoot.parentElement ?? document.body;
    const root = document.createElement('figure');
    root.className = 'mini-map';
    root.title = 'Carte du lac : cliquer pour agrandir ou réduire';
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Carte du lac de la Forêt d’Orient avec la position du voilier');
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Mini-carte : canvas 2D indisponible');
    this.ctx = ctx;
    root.appendChild(this.canvas);
    const legend = document.createElement('figcaption');
    legend.innerHTML = '<span class="k reserve"></span>réserve <span class="k baignade"></span>baignade <span class="k wind"></span>vent <span class="k regate"></span>bouée de régate';
    root.appendChild(legend);
    root.addEventListener('click', () => {
      this.large = !this.large;
      root.classList.toggle('large', this.large);
      this.resize();
    });
    host.appendChild(root);
    this.root = root;
    this.resize();
  }

  private resize(): void {
    const spanX = this.max.x - this.min.x;
    const spanY = this.max.y - this.min.y;
    let w = SMALL_WIDTH;
    if (this.large) {
      // Agrandie, la carte s'arrête au-dessus du panneau du vent pour ne pas le masquer.
      const panel = document.querySelector<HTMLElement>('.wind-panel');
      const freeH = window.innerHeight - 24 - 40 - (panel ? panel.offsetHeight + 12 : 0);
      w = Math.max(SMALL_WIDTH, Math.min(LARGE_WIDTH, (freeH - 2 * PADDING) * (spanX / spanY) + 2 * PADDING));
    }
    this.scale = (w - 2 * PADDING) / spanX;
    this.width = w;
    this.height = Math.round(spanY * this.scale + 2 * PADDING);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = this.canvas;
    c.width = Math.round(this.width * dpr);
    c.height = Math.round(this.height * dpr);
    c.style.width = `${this.width}px`;
    c.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.background = this.drawBackground(dpr);
    this.acc = Infinity; // redessine tout de suite
  }

  /** Monde (x Est, y Nord) → pixels de la carte (Nord en haut). */
  private px(p: Vec2): [number, number] {
    return [PADDING + (p.x - this.min.x) * this.scale, PADDING + (this.max.y - p.y) * this.scale];
  }

  private path(ctx: CanvasRenderingContext2D, pts: readonly Vec2[]): void {
    pts.forEach((p, i) => {
      const [x, y] = this.px(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }

  private drawBackground(dpr: number): HTMLCanvasElement {
    const bg = document.createElement('canvas');
    bg.width = Math.round(this.width * dpr);
    bg.height = Math.round(this.height * dpr);
    const ctx = bg.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Terre
    ctx.fillStyle = '#41583a';
    ctx.fillRect(0, 0, this.width, this.height);
    // Eau : rive extérieure moins les îles (règle pair-impair).
    ctx.beginPath();
    for (const ring of this.lake.rings) this.path(ctx, ring);
    ctx.fillStyle = '#3d7fa6';
    ctx.fill('evenodd');
    ctx.strokeStyle = 'rgba(230, 240, 245, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Zones réglementées
    for (const z of this.lake.zones) {
      const st = ZONE_STYLE[z.kind];
      ctx.beginPath();
      this.path(ctx, z.polygon);
      ctx.fillStyle = st.fill;
      ctx.fill();
      ctx.setLineDash(z.kind === 'port' ? [] : [3, 2]);
      ctx.strokeStyle = st.stroke;
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Bateaux de pêche au mouillage : petits points orangés.
    ctx.fillStyle = '#ffb347';
    ctx.strokeStyle = 'rgba(20, 30, 35, 0.7)';
    ctx.lineWidth = 1;
    for (const f of this.fishing) {
      const [x, y] = this.px(f.position);
      ctx.beginPath();
      ctx.arc(x, y, this.large ? 2.6 : 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Port : petit repère
    const port = LANDMARKS.find((l) => l.id === 'port');
    if (port) {
      const [x, y] = this.px(port.position);
      ctx.fillStyle = '#f2f6f8';
      ctx.font = `${this.large ? 12 : 10}px system-ui, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('⚓ port', x + 6, y);
    }

    // Nord
    ctx.fillStyle = 'rgba(242, 246, 248, 0.85)';
    ctx.font = `bold ${this.large ? 13 : 11}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('N ↑', this.width - 18, 14);

    // Échelle : 1 km
    const km = 1000 * this.scale;
    const y0 = this.height - 10;
    ctx.strokeStyle = 'rgba(242, 246, 248, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(10, y0);
    ctx.lineTo(10 + km, y0);
    ctx.stroke();
    ctx.font = `${this.large ? 11 : 9}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('1 km', 14 + km, y0);
    return bg;
  }

  update(s: Readonly<SimState>): void {
    if (!this.root || !this.background) return;

    // Sillage : remis à zéro à chaque réinitialisation ou téléportation.
    const p = s.boat.position;
    const lastPt = this.trail[this.trail.length - 1];
    if (s.seed !== this.lastSeed || (lastPt && Math.hypot(p.x - lastPt.x, p.y - lastPt.y) > 300)) {
      this.trail = [];
      this.lastSeed = s.seed;
    }
    const tail = this.trail[this.trail.length - 1];
    if (!tail || Math.hypot(p.x - tail.x, p.y - tail.y) >= TRAIL_SPACING) {
      this.trail.push({ x: p.x, y: p.y });
      if (this.trail.length > TRAIL_MAX) this.trail.shift();
    }

    const now = performance.now();
    this.acc += (now - this.last) / 1000;
    this.last = now;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    this.draw(s);
  }

  private draw(s: Readonly<SimState>): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.drawImage(this.background!, 0, 0, this.width, this.height);

    // Sillage
    if (this.trail.length > 1) {
      ctx.beginPath();
      this.trail.forEach((q, i) => {
        const [x, y] = this.px(q);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Bouées de régate « Mesnil » : triangles rose vif (cerclés pour ressortir sur
    // l'eau), comme sur le plan. Régate « portes » : seulement la bouée Sud, les portes suivent.
    const tr = this.large ? 6 : 4.5;
    ctx.lineJoin = 'round';
    for (const b of REGATTA_MARKS) {
      if (s.regatta?.course === 'ponts') break; // ni bouées ni ligne
      if (s.regatta?.course === 'portes' && b.id !== REGATTA_COURSE.startMark.id) continue;
      const [x, y] = this.px(b.position);
      ctx.beginPath();
      ctx.moveTo(x, y - tr);
      ctx.lineTo(x + tr * 0.9, y + tr * 0.6);
      ctx.lineTo(x - tr * 0.9, y + tr * 0.6);
      ctx.closePath();
      ctx.fillStyle = '#ff2f8e';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    ctx.lineJoin = 'miter';

    const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 250);
    if (s.regatta?.course === 'ponts') this.drawPiers(s.regatta, pulse);

    // Régate en cours : ligne de départ (rouge) et cercle autour de la prochaine bouée.
    if (s.regatta && s.regatta.course !== 'ponts') {
      const c = REGATTA_COURSE;
      const [ax, ay] = this.px(c.lineA);
      const [bx2, by2] = this.px(c.lineB);
      const half = this.large ? 6 : 4; // la ligne (50 m) est grossie pour rester visible
      const lx = (ax + bx2) / 2;
      const ly = (ay + by2) / 2;
      ctx.strokeStyle = '#ff2a2a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(lx - half, ly);
      ctx.lineTo(lx + half, ly);
      ctx.stroke();
      // Où aller : la prochaine bouée pendant la course, sinon la ligne (départ, puis arrivée).
      const ph = s.regatta.phase;
      const portes = s.regatta.course === 'portes';
      const next = ph === 'course' && !portes ? c.marks[s.regatta.nextMark] : undefined;
      const over = ph === 'arrivee' || ph === 'perdue';
      const rings: [number, number][] = [];
      if (portes) {
        // Portes : trait et flèche de sens (jaune = à passer, vert = passée) ; toutes les portes restantes sont cerclées.
        GATES.forEach((g, i) => {
          const done = s.regatta!.gatesDone[i] === true;
          const [gx, gy] = this.px(g.centre);
          const k = this.large ? 1.5 : 1;
          ctx.save();
          ctx.translate(gx, gy);
          ctx.rotate((g.headingDeg * Math.PI) / 180);
          ctx.strokeStyle = ctx.fillStyle = done ? '#2ee66b' : '#ffd400';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(-5 * k, 0);
          ctx.lineTo(5 * k, 0);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, -9 * k);
          ctx.lineTo(3.5 * k, -3 * k);
          ctx.lineTo(-3.5 * k, -3 * k);
          ctx.fill();
          ctx.restore();
          if (ph === 'course' && !done) rings.push([gx, gy]);
        });
      }
      if (next) rings.push(this.px(next.position));
      if (!over && !rings.length) rings.push([lx, ly]);
      for (const ring of rings) this.drawRing(ring, pulse);
    }

    // Autres voiliers : petits triangles bleu clair orientés selon leur cap (turquoise vif pour le fantôme).
    const ts = this.large ? 5.5 : 4;
    ctx.strokeStyle = 'rgba(13, 27, 38, 0.8)';
    ctx.lineWidth = 1;
    for (const t of s.traffic) {
      ctx.fillStyle = t.pattern === 'fantome' ? '#19e0c2' : '#9fd3ff';
      const [tx, ty] = this.px(t.state.position);
      ctx.save();
      ctx.translate(tx, ty);
      ctx.rotate(t.state.heading);
      ctx.beginPath();
      ctx.moveTo(0, -ts);
      ctx.lineTo(ts * 0.55, ts * 0.75);
      ctx.lineTo(-ts * 0.55, ts * 0.75);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Voilier : triangle orienté selon le cap (taille fixe à l'écran).
    const [bx, by] = this.px(s.boat.position);
    const h = s.boat.heading;
    const size = this.large ? 9 : 7;
    ctx.save();
    ctx.translate(bx, by);
    ctx.rotate(h);
    ctx.beginPath();
    ctx.moveTo(0, -size);
    ctx.lineTo(size * 0.55, size * 0.75);
    ctx.lineTo(-size * 0.55, size * 0.75);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0d1b26';
    ctx.lineWidth = 1.5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Vent : flèche dans le coin haut gauche, pointant là où VA le vent.
    const r = this.large ? 18 : 13;
    const cx = 10 + r;
    const cy = 10 + r;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(13, 27, 38, 0.55)';
    ctx.beginPath();
    ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.rotate(s.wind.from + Math.PI);
    ctx.strokeStyle = '#7cc4e4';
    ctx.fillStyle = '#7cc4e4';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, r);
    ctx.lineTo(0, -r + 5);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(4.5, -r + 7);
    ctx.lineTo(-4.5, -r + 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = 'rgba(242, 246, 248, 0.9)';
    ctx.font = `${this.large ? 11 : 9}px system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${msToKnots(s.wind.speed).toFixed(0)} nd`, cx + r + 6, cy);
  }

  /** Où aller : cercle blanc qui bat. */
  private drawRing([x, y]: readonly [number, number], pulse: number): void {
    const ctx = this.ctx;
    ctx.strokeStyle = `rgba(255, 255, 255, ${0.5 + 0.5 * pulse})`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, (this.large ? 10 : 7) + pulse * 2, 0, Math.PI * 2);
    ctx.stroke();
  }

  /** Tour des ponts : un drapeau par place imposée (jaune = à faire, vert = faite). */
  private drawPiers(r: Readonly<RegattaState>, pulse: number): void {
    const ctx = this.ctx;
    const k = this.large ? 1.5 : 1;
    const over = r.phase === 'arrivee' || r.phase === 'perdue';
    for (const { berth } of RACE_PIERS) {
      const done = r.piersDone.includes(berth.id);
      const [x, y] = this.px(berth.position);
      if (!done && !over) this.drawRing([x, y], pulse);
      ctx.fillStyle = done ? '#2ee66b' : '#ffd400';
      ctx.strokeStyle = 'rgba(13, 27, 38, 0.9)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - 1 * k, y + 5 * k);
      ctx.lineTo(x - 1 * k, y - 6 * k);
      ctx.lineTo(x + 6 * k, y - 3 * k);
      ctx.lineTo(x + 0.5 * k, y - 0.5 * k);
      ctx.lineTo(x + 0.5 * k, y + 5 * k);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  dispose(): void {
    this.root?.remove();
    this.root = null;
  }
}
