/**
 * Panneau VENT (lot « Pédagogie/UI ») : rend le vent visible et réglable.
 *
 *  - Rose des vents (Nord en haut) : la grosse flèche orange est la CONSIGNE
 *    (direction moyenne d'où vient le vent), on la tourne à la souris ou à la
 *    molette (pas au clavier, réservé à la barre). La flèche blanche est le
 *    vent INSTANTANÉ au bateau (bascules comprises).
 *  - Au centre, le bateau vu de dessus, orienté selon son cap, avec ses voiles
 *    telles qu'elles sont (ROUGE) et telles qu'il faudrait les régler (BLEU,
 *    voir physics/trimGuide.ts). Le secteur hachuré est la zone vent debout
 *    (±40° du vent réel) : impossible d'y naviguer à la voile.
 *  - Curseur de force : la pastille orange est la force MOYENNE réglée, le
 *    trait blanc la force instantanée (rafales, molles, abri des rives).
 *
 * Le vent reste tiré au hasard au départ ; les rafales et bascules continuent
 * autour de la consigne. Toute modification passe par SimCommand « wind ».
 */
import type { CommandSink, SailId, UiLayer } from '@/contracts';
import { FIRST_265_GEOMETRY, MAIN_LOWERED, allSailsDown } from '@/contracts';
import { idealSailAngles, NO_GO_HALF_ANGLE_TRUE } from '@/physics/trimGuide';
import { FOOT_CHORD, idealSpinnakerTrim, POLE_LENGTH, spinnakerActions } from '@/physics/spinnaker';
import type { SimState } from '@/sim/state';
import type { MetersPerSecond, Radians } from '@/core/units';
import { clamp, degToRad, kmhToMs, msToKmh, msToKnots, radToDeg, wrapAngle2Pi } from '@/core/units';
import {
  beaufort,
  beaufortLabel,
  cardinal16,
  cardinal8Name,
  formatBearing,
  fromName,
  screenPointToBearing,
  snapBearing,
} from './windFormat';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Borne haute du curseur de force (km/h) : du calme au coup de vent (force 8). */
const SPEED_MAX_KMH = 70;
/** Pas de la direction : 5° à la souris, 1° avec Maj. */
const DIR_STEP_DEG = 5;
/** Écart relatif instantané/moyen au-delà duquel on parle de rafale ou de molle. */
const GUST_THRESHOLD = 0.12;
/** Écart (rad) entre voile réelle et idéale en dessous duquel on la dit bien réglée. */
const TRIM_TOLERANCE = degToRad(5);

/** Géométrie du cadran (unités SVG). */
const C = 100;
const R_RING = 88;
const R_LABEL = 72;
/** Échelle du bateau dessiné (unités SVG par mètre) et centre de la coque (m). */
const K = 9;
const G = FIRST_265_GEOMETRY;
const X_MID = (G.bowX + G.sternX) / 2;

/** Point du repère bateau (x avant, y tribord, m) → cadran, bateau étrave en haut. */
function boatPt(x: number, y: number): string {
  return `${(C + y * K).toFixed(2)} ${(C - (x - X_MID) * K).toFixed(2)}`;
}

/** Contour de coque du First 265 vu de dessus (approché : bau 2,87 m, tableau 2,3 m). */
export function hullPath(): string {
  const b = 1.43;
  const t = 1.15;
  const bow = G.bowX;
  const st = G.sternX;
  return [
    `M ${boatPt(bow, 0)}`,
    `C ${boatPt(bow - 1.0, 0.95)} ${boatPt(1.2, b)} ${boatPt(0, b)}`,
    `C ${boatPt(-1.8, b)} ${boatPt(st + 0.7, 1.35)} ${boatPt(st, t)}`,
    `L ${boatPt(st, -t)}`,
    `C ${boatPt(st + 0.7, -1.35)} ${boatPt(-1.8, -b)} ${boatPt(0, -b)}`,
    `C ${boatPt(1.2, -b)} ${boatPt(bow - 1.0, -0.95)} ${boatPt(bow, 0)} Z`,
  ].join(' ');
}

/** Pivot et longueur de bordure de chaque voile (m). */
const SAIL_FOOT: Record<SailId, { x: number; length: number }> = {
  main: { x: G.sails.main.tack.x, length: G.sails.main.tack.x - G.sails.main.clew.x },
  jib: { x: G.sails.jib.tack.x, length: G.sails.jib.tack.x - G.sails.jib.clew.x },
};

/**
 * Côté où la voile se creuse (+1 = vers sa normale tribord (sin a, cos a)) : toujours
 * à l'opposé du vent apparent `awa` (rad, + = vent venant de tribord), comme la voile
 * 3D (targetFillSide). Ne dépend pas du signe de l'angle : une voile bordée à fond
 * (angle ≈ 0) restée du côté au vent se creuse quand même sous le vent.
 */
export function sailFillSide(angle: number, awa: number): number {
  const dot = Math.cos(awa) * Math.sin(angle) + Math.sin(awa) * Math.cos(angle);
  if (Math.abs(dot) > 1e-6) return dot > 0 ? -1 : 1;
  return awa >= 0 ? -1 : 1;
}

/** Bordure d'une voile orientée à `angle` (rad, + = tribord), creusée sous le vent apparent `awa`. */
export function sailPath(id: SailId, angle: number, awa: number): string {
  const f = SAIL_FOOT[id];
  const dx = -Math.cos(angle);
  const dy = Math.sin(angle);
  const ex = f.x + f.length * dx;
  const ey = f.length * dy;
  const side = sailFillSide(angle, awa);
  const belly = 0.13 * f.length;
  // Creux perpendiculaire à la bordure : normale side·(sin a, cos a).
  const cx = f.x + 0.45 * f.length * dx + side * belly * Math.sin(angle);
  const cy = 0.45 * f.length * dy + side * belly * Math.cos(angle);
  return `M ${boatPt(f.x, 0)} Q ${boatPt(cx, cy)} ${boatPt(ex, ey)}`;
}

/** Spi vu de dessus : tangon (du mât au point d'amure) puis bordure creusée vers l'avant et sous le vent. */
export function spinnakerPath(side: number, poleAngle: number, clewAngle: number): string {
  const tack = { x: G.mast.step.x + POLE_LENGTH * Math.cos(poleAngle), y: side * POLE_LENGTH * Math.sin(poleAngle) };
  const at = (u: number, depth: number): string =>
    boatPt(
      tack.x - u * FOOT_CHORD * Math.cos(clewAngle) + depth * Math.sin(clewAngle),
      tack.y - side * (u * FOOT_CHORD * Math.sin(clewAngle) + depth * Math.cos(clewAngle)),
    );
  return `M ${boatPt(G.mast.step.x, 0)} L ${at(0, 0)} C ${at(0.05, 2.2)} ${at(0.95, 2.2)} ${at(1, 0)}`;
}

/** Tracés du spi (actuel, idéal) quand il est en l'air ; sinon null. */
export function spinnakerPaths(s: Readonly<SimState>): { now: string; ideal: string } | null {
  const spi = s.boat.spinnaker;
  if (!spi || !s.controls.sails.spinnaker?.up) return null;
  const side = spi.side >= 0 ? 1 : -1;
  const ideal = idealSpinnakerTrim(s.telemetry.apparentWindAngle);
  return { now: spinnakerPath(side, spi.poleAngle, spi.clewAngle), ideal: spinnakerPath(side, ideal.poleAngle, ideal.clewAngle) };
}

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
  private noGo!: SVGPathElement;
  private sailNow!: Record<SailId, SVGPathElement>;
  private sailIdeal!: Record<SailId, SVGPathElement>;
  private boat!: SVGGElement;
  // Curseur
  private track!: HTMLElement;
  private thumb!: HTMLElement;
  private liveMark!: HTMLElement;
  // Textes
  private dirSet!: HTMLElement;
  private trimHint!: HTMLElement;
  private hintText = '';
  private racing = false;
  private dirLive!: HTMLElement;
  private speedSet!: HTMLElement;
  private speedLive!: HTMLElement;

  /** Valeurs choisies par l'utilisateur, affichées tant que la simulation ne les a pas appliquées (pause). */
  private pendingFrom: Radians | null = null;
  private pendingSpeed: MetersPerSecond | null = null;
  private dragging: 'dial' | 'speed' | null = null;
  /** Régate en cours : vent verrouillé, cadran et curseur ne règlent plus rien. */
  private locked = false;
  private lockNote!: HTMLElement;
  private textAcc = 0;
  private lastTime = performance.now();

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

    this.lockNote = html('div', 'wind-lock', root, '🔒 Régate : vent fixé à 30 km/h du Nord');
    const body = html('div', 'wind-body', root);
    this.buildDial(body);
    const legend = html('div', 'wind-legend', body);
    legend.innerHTML =
      '<span><i class="k now"></i>voiles actuelles</span><span class="ideal-key"><i class="k ideal"></i>réglage idéal</span>' +
      '<span><i class="k nogo"></i>vent debout (±40° du vent réel)</span>';
    this.trimHint = html('div', 'wind-trim', body);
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
      if (this.locked) return;
      this.pendingFrom = this.pendingSpeed = null;
      this.commands?.dispatch({ type: 'randomizeWind' });
    });

    // Le clavier sert TOUJOURS à piloter le bateau (flèches = barre, Espace =
    // pause) : le panneau se règle à la souris et ne garde jamais le focus.
    root.addEventListener('pointerdown', (e) => e.preventDefault());
    root.addEventListener('click', () => {
      const a = document.activeElement;
      if (a instanceof HTMLElement && root.contains(a)) a.blur();
    });
  }

  // ---------------------------------------------------------------- cadran

  private buildDial(parent: HTMLElement): void {
    const dial = svg('svg', { viewBox: '0 0 200 200', class: 'wind-dial', role: 'slider' });
    parent.appendChild(dial);
    dial.setAttribute('aria-label', "Direction d'où vient le vent");
    dial.setAttribute('aria-valuemin', '0');
    dial.setAttribute('aria-valuemax', '359');
    this.dial = dial;

    svg('circle', { cx: C, cy: C, r: R_RING + 8, class: 'dial-bg' }, dial);
    svg('circle', { cx: C, cy: C, r: R_RING, class: 'dial-ring' }, dial);

    // Hachures de la zone vent debout.
    const defs = svg('defs', {}, dial);
    const pat = svg('pattern', { id: 'nogo-hatch', width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    svg('rect', { width: 6, height: 6, fill: 'rgba(255,255,255,0.06)' }, pat);
    svg('line', { x1: 0, y1: 0, x2: 0, y2: 6, stroke: 'rgba(255,255,255,0.35)', 'stroke-width': 2 }, pat);
    this.noGo = svg('path', { class: 'dial-nogo' }, dial);
    const a = NO_GO_HALF_ANGLE_TRUE;
    const p0 = polar(-a, R_RING - 2);
    const p1 = polar(a, R_RING - 2);
    this.noGo.setAttribute('d', `M ${C} ${C} L ${p0.x} ${p0.y} A ${R_RING - 2} ${R_RING - 2} 0 0 1 ${p1.x} ${p1.y} Z`);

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

    // Bateau au centre (étrave vers le haut à cap 0), tourné selon le cap,
    // avec ses voiles : bleu = réglage idéal (dessous), rouge = réglage actuel.
    this.boat = svg('g', { class: 'dial-boat' }, dial);
    svg('path', { class: 'hull', d: hullPath() }, this.boat);
    svg('circle', { class: 'mast', cx: C, cy: C - (G.mast.step.x - X_MID) * K, r: 1.8 }, this.boat);
    this.sailIdeal = {
      jib: svg('path', { class: 'sail ideal' }, this.boat),
      main: svg('path', { class: 'sail ideal' }, this.boat),
    };
    this.sailNow = {
      jib: svg('path', { class: 'sail now' }, this.boat),
      main: svg('path', { class: 'sail now' }, this.boat),
    };

    // Vent instantané : flèche fine, de la couronne vers le bateau.
    this.liveArrow = svg('g', { class: 'arrow-live' }, dial);
    svg('line', { x1: C, y1: C - R_RING + 4, x2: C, y2: C - 58 }, this.liveArrow);
    svg('path', { d: `M ${C - 5} ${C - 60} L ${C} ${C - 50} L ${C + 5} ${C - 60} Z` }, this.liveArrow);

    // Consigne : grosse flèche avec une poignée sur la couronne.
    this.setArrow = svg('g', { class: 'arrow-set' }, dial);
    svg('path', {
      class: 'shaft',
      d: `M ${C - 4} ${C - R_RING + 4} L ${C + 4} ${C - R_RING + 4} L ${C + 4} ${C - 64} L ${C + 9} ${C - 64} L ${C} ${C - 52} L ${C - 9} ${C - 64} L ${C - 4} ${C - 64} Z`,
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
  }

  private currentFrom(): Radians {
    return this.pendingFrom ?? this.lastSettingsFrom;
  }
  private lastSettingsFrom: Radians = 0;

  private setFrom(from: Radians): void {
    if (this.locked) return;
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
  }

  private setSpeed(speed: MetersPerSecond): void {
    if (this.locked) return;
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
    if (s.windLocked !== this.locked) {
      this.locked = s.windLocked;
      this.root.classList.toggle('locked', this.locked);
      this.pendingFrom = this.pendingSpeed = null;
      if (this.locked) {
        const w = s.windSettings;
        this.lockNote.textContent = `🔒 Régate : vent fixé à ${Math.round(msToKmh(w.meanSpeed))} km/h ${fromName(w.meanFrom)}`;
      }
    }
    // En régate, pas de conseil de réglage (demande de fab) : ni consigne écrite,
    // ni voiles bleues du réglage idéal. Le reste du panneau ne bouge pas.
    const racing = s.regatta !== null;
    if (racing !== this.racing) {
      this.racing = racing;
      this.root.classList.toggle('racing', racing);
    }
    const ws = s.windSettings;
    this.lastSettingsFrom = ws.meanFrom;
    // La simulation a appliqué la valeur choisie : on revient à l'état réel.
    if (this.pendingFrom !== null && this.dragging !== 'dial' && Math.abs(wrapAngle2Pi(ws.meanFrom - this.pendingFrom + Math.PI) - Math.PI) < 1e-6) this.pendingFrom = null;
    if (this.pendingSpeed !== null && this.dragging !== 'speed' && Math.abs(ws.meanSpeed - this.pendingSpeed) < 1e-6) this.pendingSpeed = null;

    const setFrom = this.pendingFrom ?? ws.meanFrom;
    const setSpeed = this.pendingSpeed ?? ws.meanSpeed;

    // Graphismes : à chaque image, pour que les flèches vivent avec le vent.
    this.drawSetArrow(setFrom);
    const windDeg = radToDeg(s.wind.from).toFixed(2);
    this.liveArrow.setAttribute('transform', `rotate(${windDeg} ${C} ${C})`);
    this.noGo.setAttribute('transform', `rotate(${windDeg} ${C} ${C})`);
    this.boat.setAttribute('transform', `rotate(${radToDeg(s.boat.heading).toFixed(2)} ${C} ${C})`);
    this.drawSails(s);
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

  /** Voiles actuelles (rouge) et idéales (bleu) sur le bateau du cadran. */
  private drawSails(s: Readonly<SimState>): void {
    const t = s.telemetry;
    const awa = t.apparentWindAngle;
    const guide = idealSailAngles(s.specs, s.boat, t);
    const spi = spinnakerPaths(s);
    const down: Record<SailId, boolean> = { main: s.controls.sails.mainReef >= MAIN_LOWERED, jib: s.controls.sails.jibFurl > 0.95 };
    for (const id of ['main', 'jib'] as const) {
      // Spi en l'air : il prend la place du génois sur le cadran.
      if (id === 'jib' && spi) {
        this.sailNow.jib.style.display = this.sailIdeal.jib.style.display = '';
        this.sailNow.jib.setAttribute('d', spi.now);
        this.sailIdeal.jib.setAttribute('d', spi.ideal);
        continue;
      }
      const furled = down[id];
      this.sailNow[id].style.display = furled ? 'none' : '';
      this.sailIdeal[id].style.display = furled ? 'none' : '';
      if (furled) continue;
      this.sailNow[id].setAttribute('d', sailPath(id, s.boat.sailAngles[id], awa));
      this.sailIdeal[id].setAttribute('d', sailPath(id, guide[id].ideal, awa));
    }

    // Consigne en une ligne : « GV : borde · Génois : choque ».
    let hint: string;
    if (allSailsDown(s.controls.sails)) {
      hint = 'Voiles affalées';
    } else if (Math.abs(t.trueWindAngle) < NO_GO_HALF_ANGLE_TRUE) {
      hint = '<b class="alert">Vent debout</b> : abats pour sortir de la zone hachurée';
    } else {
      const parts: string[] = [];
      for (const id of ['main', 'jib'] as const) {
        if (down[id]) continue;
        const d = Math.abs(guide[id].ideal) - Math.abs(s.boat.sailAngles[id]);
        if (Math.abs(d) < TRIM_TOLERANCE) continue;
        parts.push(`${id === 'main' ? 'GV' : 'Génois'} : <b>${d < 0 ? 'borde' : 'choque'}</b>`);
      }
      const st = t.spinnaker;
      if (spi && st) {
        const a = spinnakerActions(st);
        if (a.sheet !== 'ok') parts.push(`Spi : <b>${a.sheet === 'border' ? 'borde' : 'choque'}</b>`);
        else if (a.guy !== 'ok') parts.push(`Tangon : <b>${a.guy === 'avancer' ? 'avance' : 'recule'}</b>`);
      }
      hint = parts.length ? parts.join(' · ') : '<b class="ok">Voiles bien réglées</b>';
    }
    if (hint !== this.hintText) {
      this.hintText = hint;
      this.trimHint.innerHTML = `<span>${hint}</span>`;
    }
  }

  dispose(): void {
    this.root?.remove();
    this.root = null;
  }
}
