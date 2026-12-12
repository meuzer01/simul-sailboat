/**
 * Panneau VENT (lot « Pédagogie/UI ») : rend le vent visible et réglable.
 *
 *  - Rose des vents (Nord en haut) : la grosse flèche orange est la CONSIGNE
 *    (direction moyenne d'où vient le vent), on la tourne à la souris, à la
 *    molette ou au clavier. La flèche bleue est le vent INSTANTANÉ au bateau
 *    (bascules comprises), l'arc pâle la plage des bascules. Le bateau, au
 *    centre, montre son cap : on voit d'un coup d'œil l'angle au vent.
 *  - Curseur de force : la pastille orange est la force MOYENNE réglée, le
 *    trait bleu la force instantanée (rafales, molles, abri des rives).
 *
 * Le vent reste tiré au hasard au départ ; les rafales et bascules continuent
 * autour de la consigne. Toute modification passe par SimCommand « wind ».
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import type { MetersPerSecond, Radians } from '@/core/units';
import { clamp, degToRad, kmhToMs, msToKmh, msToKnots, radToDeg, wrapAngle2Pi } from '@/core/units';
import {
  beaufort,
  beaufortLabel,
  cardinal16,
  cardinal8Name,
  formatBearing,
  screenPointToBearing,
  snapBearing,
} from './windFormat';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Bornes du curseur de force (km/h) : du calme au gros temps pour un lac. */
const SPEED_MAX_KMH = 40;
/** Pas de la direction : 5° à la souris, 1° avec Maj. */
const DIR_STEP_DEG = 5;
/** Écart relatif instantané/moyen au-delà duquel on parle de rafale ou de molle. */
const GUST_THRESHOLD = 0.12;

/** Géométrie du cadran (unités SVG). */
const C = 100;
const R_RING = 88;
const R_LABEL = 72;

function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  parent?.appendChild(el);
  return el;
}

function html<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent?: Element,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  parent?.appendChild(el);
  return el;
}

/** Point du cercle de rayon r pour une direction compas (Nord en haut). */
function polar(bearing: Radians, r: number): { x: number; y: number } {
  return { x: C + r * Math.sin(bearing), y: C - r * Math.cos(bearing) };
}

export class WindPanel implements UiLayer {
  private commands: CommandSink | null = null;
  private root: HTMLElement | null = null;

  // Cadran
  private dial!: SVGSVGElement;
  private setArrow!: SVGGElement;
  private liveArrow!: SVGGElement;
  private shiftArc!: SVGPathElement;
  private boat!: SVGGElement;
  // Curseur
  private track!: HTMLElement;
  private thumb!: HTMLElement;
  private liveMark!: HTMLElement;
  // Textes
  private dirSet!: HTMLElement;
  private dirLive!: HTMLElement;
  private speedSet!: HTMLElement;
  private speedLive!: HTMLElement;

  /** Valeurs choisies par l'utilisateur, affichées tant que la simulation ne les a pas appliquées (pause). */
  private pendingFrom: Radians | null = null;
  private pendingSpeed: MetersPerSecond | null = null;
  private dragging: 'dial' | 'speed' | null = null;
  private textAcc = 0;
  private lastTime = performance.now();
  private lastShift = -1;

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    const host = hudRoot.parentElement ?? document.body;
    const root = html('section', 'wind-panel', host);
    root.setAttribute('aria-label', 'Réglage du vent');
    this.root = root;

    const head = html('header', 'wind-head', root);
    html('h2', '', head, 'Vent');
    const collapse = html('button', 'wind-collapse', head, '▾');
    collapse.type = 'button';
    collapse.title = 'Replier / déplier le panneau';
    collapse.addEventListener('click', () => {
      root.classList.toggle('collapsed');
      collapse.textContent = root.classList.contains('collapsed') ? '▸' : '▾';
    });

    const body = html('div', 'wind-body', root);
    this.buildDial(body);
    const dirText = html('div', 'wind-readout', body);
    this.dirSet = html('div', 'set', dirText);
    this.dirLive = html('div', 'live', dirText);

    this.buildSpeed(body);
    const speedText = html('div', 'wind-readout', body);
    this.speedSet = html('div', 'set', speedText);
    this.speedLive = html('div', 'live', speedText);

    const actions = html('div', 'wind-actions', body);
    const random = html('button', '', actions, 'Vent au hasard');
    random.type = 'button';
    random.title = 'Tire un nouveau vent de lac (Nord, 5 à 15 km/h)';
    random.addEventListener('click', () => {
      this.pendingFrom = this.pendingSpeed = null;
      this.commands?.dispatch({ type: 'randomizeWind' });
    });

    // Les flèches du clavier pilotent la barre : quand un réglage du panneau
    // a le focus, on garde ses touches pour lui.
    const stop = (e: KeyboardEvent): void => {
      if (e.target !== root && root.contains(e.target as Node) && e.key !== 'Tab') e.stopPropagation();
    };
    root.addEventListener('keydown', stop);
    root.addEventListener('keyup', stop);
  }

  // ---------------------------------------------------------------- cadran

  private buildDial(parent: HTMLElement): void {
    const dial = svg('svg', { viewBox: '0 0 200 200', class: 'wind-dial', tabindex: 0, role: 'slider' });
    parent.appendChild(dial);
    dial.setAttribute('aria-label', "Direction d'où vient le vent");
    dial.setAttribute('aria-valuemin', '0');
    dial.setAttribute('aria-valuemax', '359');
    this.dial = dial;

    svg('circle', { cx: C, cy: C, r: R_RING + 8, class: 'dial-bg' }, dial);
    svg('circle', { cx: C, cy: C, r: R_RING, class: 'dial-ring' }, dial);

    this.shiftArc = svg('path', { class: 'dial-shift' }, dial);

    // Graduations : tous les 10°, plus longues tous les 30° et aux points cardinaux.
    for (let d = 0; d < 360; d += 10) {
      const b = degToRad(d);
      const len = d % 90 === 0 ? 10 : d % 30 === 0 ? 7 : 4;
      const a = polar(b, R_RING);
      const z = polar(b, R_RING - len);
      svg('line', { x1: a.x, y1: a.y, x2: z.x, y2: z.y, class: d % 90 === 0 ? 'tick major' : 'tick' }, dial);
    }
    const labels: [number, string][] = [
      [0, 'N'], [90, 'E'], [180, 'S'], [270, 'O'], [45, 'NE'], [135, 'SE'], [225, 'SO'], [315, 'NO'],
    ];
    for (const [d, t] of labels) {
      const p = polar(degToRad(d), d % 90 === 0 ? R_LABEL : R_LABEL + 2);
      const el = svg('text', { x: p.x, y: p.y, class: d % 90 === 0 ? 'card major' : 'card' }, dial);
      el.textContent = t;
    }

    // Bateau au centre (étrave vers le haut à cap 0), tourné selon le cap.
    this.boat = svg('g', { class: 'dial-boat' }, dial);
    svg('path', { d: `M ${C} ${C - 20} C ${C + 8} ${C - 10} ${C + 7} ${C + 10} ${C + 5} ${C + 16} L ${C - 5} ${C + 16} C ${C - 7} ${C + 10} ${C - 8} ${C - 10} ${C} ${C - 20} Z` }, this.boat);

    // Vent instantané : flèche fine, de la couronne vers le centre.
    this.liveArrow = svg('g', { class: 'arrow-live' }, dial);
    svg('line', { x1: C, y1: C - R_RING + 6, x2: C, y2: C - 30 }, this.liveArrow);
    svg('path', { d: `M ${C - 6} ${C - 40} L ${C} ${C - 28} L ${C + 6} ${C - 40} Z` }, this.liveArrow);

    // Consigne : grosse flèche avec une poignée sur la couronne.
    this.setArrow = svg('g', { class: 'arrow-set' }, dial);
    svg('path', {
      class: 'shaft',
      d: `M ${C - 5} ${C - R_RING + 4} L ${C + 5} ${C - R_RING + 4} L ${C + 5} ${C - 46} L ${C + 12} ${C - 46} L ${C} ${C - 28} L ${C - 12} ${C - 46} L ${C - 5} ${C - 46} Z`,
    }, this.setArrow);
    svg('circle', { class: 'handle', cx: C, cy: C - R_RING, r: 9 }, this.setArrow);

    const onMove = (e: PointerEvent): void => {
      const box = dial.getBoundingClientRect();
      const dx = e.clientX - (box.left + box.width / 2);
      const dy = e.clientY - (box.top + box.height / 2);
      if (Math.hypot(dx, dy) < 4) return;
      this.setFrom(snapBearing(screenPointToBearing(dx, dy), e.shiftKey ? 1 : DIR_STEP_DEG));
    };
    dial.addEventListener('pointerdown', (e) => {
      this.dragging = 'dial';
      dial.setPointerCapture(e.pointerId);
      dial.classList.add('dragging');
      onMove(e);
      e.preventDefault();
    });
    dial.addEventListener('pointermove', (e) => {
      if (this.dragging === 'dial') onMove(e);
    });
    const end = (): void => {
      this.dragging = null;
      dial.classList.remove('dragging');
    };
    dial.addEventListener('pointerup', end);
    dial.addEventListener('pointercancel', end);
    dial.addEventListener('wheel', (e) => {
      e.preventDefault();
      const step = (e.shiftKey ? 1 : DIR_STEP_DEG) * Math.sign(e.deltaY || e.deltaX);
      this.setFrom(snapBearing(this.currentFrom() + degToRad(step), e.shiftKey ? 1 : DIR_STEP_DEG));
    }, { passive: false });
    dial.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 1 : DIR_STEP_DEG;
      const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (dir === undefined) return;
      e.preventDefault();
      this.setFrom(snapBearing(this.currentFrom() + degToRad(dir * step), step));
    });
  }

  private currentFrom(): Radians {
    return this.pendingFrom ?? this.lastSettingsFrom;
  }
  private lastSettingsFrom: Radians = 0;
  private lastSettingsSpeed: MetersPerSecond = 0;

  private setFrom(from: Radians): void {
    this.pendingFrom = wrapAngle2Pi(from);
    this.commands?.dispatch({ type: 'wind', patch: { meanFrom: this.pendingFrom } });
    this.drawSetArrow(this.pendingFrom);
  }

  private drawSetArrow(from: Radians): void {
    const deg = radToDeg(from);
    this.setArrow.setAttribute('transform', `rotate(${deg.toFixed(2)} ${C} ${C})`);
    this.dial.setAttribute('aria-valuenow', String(Math.round(deg) % 360));
    this.dial.setAttribute('aria-valuetext', `vent du ${cardinal8Name(from)}, ${formatBearing(from)}`);
  }

  /** Arc de la plage des bascules (± shiftAmplitude) autour de la consigne. */
  private drawShiftArc(from: Radians, amplitude: Radians): void {
    const a = Math.max(amplitude, degToRad(1));
    const key = Math.round(radToDeg(from) * 10) * 1000 + Math.round(radToDeg(a) * 10);
    if (key === this.lastShift) return;
    this.lastShift = key;
    const r = R_RING - 3;
    const p0 = polar(from - a, r);
    const p1 = polar(from + a, r);
    const large = 2 * a > Math.PI ? 1 : 0;
    this.shiftArc.setAttribute('d', `M ${C} ${C} L ${p0.x} ${p0.y} A ${r} ${r} 0 ${large} 1 ${p1.x} ${p1.y} Z`);
  }

  // ---------------------------------------------------------------- force

  private buildSpeed(parent: HTMLElement): void {
    const wrap = html('div', 'wind-speed', parent);
    html('div', 'wind-speed-title', wrap, 'Force moyenne (km/h)');
    const track = html('div', 'speed-track', wrap);
    this.track = track;
    html('div', 'speed-gradient', track);
    this.liveMark = html('div', 'speed-live', track);
    this.liveMark.title = 'Force instantanée au bateau';
    const thumb = html('div', 'speed-thumb', track);
    thumb.tabIndex = 0;
    thumb.setAttribute('role', 'slider');
    thumb.setAttribute('aria-label', 'Force moyenne du vent (km/h)');
    thumb.setAttribute('aria-valuemin', '0');
    thumb.setAttribute('aria-valuemax', String(SPEED_MAX_KMH));
    this.thumb = thumb;

    const scale = html('div', 'speed-scale', wrap);
    for (let k = 0; k <= SPEED_MAX_KMH; k += 10) {
      const t = html('span', '', scale, String(k));
      t.style.left = `${(k / SPEED_MAX_KMH) * 100}%`;
    }

    const onMove = (e: PointerEvent): void => {
      const box = track.getBoundingClientRect();
      const f = clamp((e.clientX - box.left) / box.width, 0, 1);
      // Pas de 0,5 km/h ; 0,1 km/h avec Maj (réglage fin).
      const step = e.shiftKey ? 0.1 : 0.5;
      this.setSpeed(kmhToMs(Math.round((f * SPEED_MAX_KMH) / step) * step));
    };
    track.addEventListener('pointerdown', (e) => {
      this.dragging = 'speed';
      track.setPointerCapture(e.pointerId);
      track.classList.add('dragging');
      thumb.focus({ preventScroll: true });
      onMove(e);
      e.preventDefault();
    });
    track.addEventListener('pointermove', (e) => {
      if (this.dragging === 'speed') onMove(e);
    });
    const end = (): void => {
      this.dragging = null;
      track.classList.remove('dragging');
    };
    track.addEventListener('pointerup', end);
    track.addEventListener('pointercancel', end);
    thumb.addEventListener('keydown', (e) => {
      const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (dir === undefined) return;
      e.preventDefault();
      const kmh = msToKmh(this.pendingSpeed ?? this.lastSettingsSpeed);
      this.setSpeed(kmhToMs(clamp(Math.round(kmh) + dir * (e.shiftKey ? 5 : 1), 0, SPEED_MAX_KMH)));
    });
  }

  private setSpeed(speed: MetersPerSecond): void {
    this.pendingSpeed = speed;
    this.commands?.dispatch({ type: 'wind', patch: { meanSpeed: speed } });
    this.drawThumb(speed);
  }

  private drawThumb(speed: MetersPerSecond): void {
    const kmh = msToKmh(speed);
    this.thumb.style.left = `${clamp(kmh / SPEED_MAX_KMH, 0, 1) * 100}%`;
    this.thumb.setAttribute('aria-valuenow', kmh.toFixed(1));
    this.thumb.setAttribute('aria-valuetext', `${kmh.toFixed(0)} km/h, ${msToKnots(speed).toFixed(0)} nœuds`);
  }

  // ---------------------------------------------------------------- mise à jour

  update(s: Readonly<SimState>): void {
    if (!this.root) return;
    const ws = s.windSettings;
    this.lastSettingsFrom = ws.meanFrom;
    this.lastSettingsSpeed = ws.meanSpeed;
    // La simulation a appliqué la valeur choisie : on revient à l'état réel.
    if (this.pendingFrom !== null && this.dragging !== 'dial' && Math.abs(wrapAngle2Pi(ws.meanFrom - this.pendingFrom + Math.PI) - Math.PI) < 1e-6) this.pendingFrom = null;
    if (this.pendingSpeed !== null && this.dragging !== 'speed' && Math.abs(ws.meanSpeed - this.pendingSpeed) < 1e-6) this.pendingSpeed = null;

    const setFrom = this.pendingFrom ?? ws.meanFrom;
    const setSpeed = this.pendingSpeed ?? ws.meanSpeed;

    // Graphismes : à chaque image, pour que les flèches vivent avec le vent.
    this.drawSetArrow(setFrom);
    this.drawShiftArc(setFrom, ws.shiftAmplitude);
    this.liveArrow.setAttribute('transform', `rotate(${radToDeg(s.wind.from).toFixed(2)} ${C} ${C})`);
    this.boat.setAttribute('transform', `rotate(${radToDeg(s.boat.heading).toFixed(2)} ${C} ${C})`);
    this.drawThumb(setSpeed);
    this.liveMark.style.left = `${clamp(msToKmh(s.wind.speed) / SPEED_MAX_KMH, 0, 1) * 100}%`;

    // Textes : 10 fois par seconde suffisent.
    const now = performance.now();
    this.textAcc += (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (this.textAcc < 0.1) return;
    this.textAcc = 0;

    this.dirSet.innerHTML = `<b>Vent du ${cardinal8Name(setFrom)}</b> · ${formatBearing(setFrom)} (${cardinal16(setFrom)})`;
    this.dirLive.innerHTML = `<i class="dot"></i>instantané ${formatBearing(s.wind.from)} (${cardinal16(s.wind.from)})`;

    const bf = beaufort(setSpeed);
    this.speedSet.innerHTML = `<b>${msToKmh(setSpeed).toFixed(0)} km/h · ${msToKnots(setSpeed).toFixed(1)} nd</b> · force ${bf} (${beaufortLabel(bf)})`;
    const rel = setSpeed > 0.1 ? s.wind.speed / setSpeed - 1 : 0;
    const tag = rel > GUST_THRESHOLD ? ' · <span class="gust">rafale</span>' : rel < -GUST_THRESHOLD ? ' · <span class="lull">molle</span>' : '';
    this.speedLive.innerHTML = `<i class="dot"></i>instantané ${msToKmh(s.wind.speed).toFixed(1)} km/h · ${msToKnots(s.wind.speed).toFixed(1)} nd${tag}`;
  }

  dispose(): void {
    this.root?.remove();
    this.root = null;
  }
}
