/**
 * Interface TÉLÉPHONE (maquette 1 choisie par fab : portrait, pupitre en bas).
 *
 *  - en haut : vitesse, vent, gîte, allure ; rose des vents ; carte, vue, pause ;
 *  - pupitre : conseil, barre au pouce gauche, écoutes GV et génois au pouce
 *    droit (tirer vers le bas = border, pousser vers le haut = choquer) ;
 *  - tiroir « Voiles et vent » : ris, enrouleur, vent (panneaux de l'ordinateur réutilisés) ;
 *  - écran de pause : reprendre, régate, aide, réinitialiser.
 *
 * Chargé seulement sur téléphone (import dynamique dans main.ts) : la version
 * ordinateur ne reçoit ni ce code ni sa feuille de style.
 */
import './mobile.css';
import type { CommandSink, ControlInput, SailId, UiLayer } from '@/contracts';
import { MAIN_LOWERED, POINT_OF_SAIL_LABEL } from '@/contracts';
import { clamp, msToKmh, msToKnots, radToDeg } from '@/core/units';
import { NO_GO_HALF_ANGLE_TRUE } from '@/physics/trimGuide';
import type { SimState } from '@/sim/state';
import { CollisionUi } from '@/ui/collision/collisionUi';
import { MiniMap } from '@/ui/miniMap';
import { ReefPanel } from '@/ui/reef/reefPanel';
import { RegattaUi } from '@/ui/regatta/regattaUi';
import { ResetConfirm } from '@/ui/reset/resetConfirm';
import { StrandingUi } from '@/ui/stranding/strandingUi';
import { isTypingTarget } from '@/ui/typing';
import { hullPath, sailPath, WindPanel } from '@/ui/wind/windPanel';
import { TouchInput, TouchTargets } from './touchInput';
import { pickHint, posToSheet, readTrim, rudderFromTouch, sheetForAngle, sheetToPos, type Hint, type TrimReading } from './touchMath';

/** Un nouveau conseil doit tenir ce temps (ms) avant de s'afficher : pas de clignotement dans les rafales. */
const HINT_HOLD_MS = 600;
const TEXT_PERIOD_MS = 150;

const ICONS = {
  carte: '<path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14"/>',
  vue: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  pause: '<path d="M8 5v14 M16 5v14"/>',
  fermer: '<path d="M6 6l12 12 M18 6L6 18"/>',
};
const icon = (k: keyof typeof ICONS): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>`;

/** Bateau vu de dessus (repère du cadran du panneau vent : centre 100, 100) : bleu = idéal, rouge = actuel. */
const BOAT = `<path class="m-hull" d="${hullPath()}"/>
  <path class="m-ideal" data-ideal="jib"/><path class="m-ideal" data-ideal="main"/>
  <path class="m-now" data-now="jib"/><path class="m-now" data-now="main"/>`;

const noGoPath = ((): string => {
  const a = NO_GO_HALF_ANGLE_TRUE;
  const x = 88 * Math.sin(a);
  const y = 100 - 88 * Math.cos(a);
  return `M 100 100 L ${100 - x} ${y} A 88 88 0 0 1 ${100 + x} ${y} Z`;
})();

const SHEETS: Record<SailId, { label: string; full: string; key: 'mainSheet' | 'jibSheet' }> = {
  main: { label: 'GV', full: 'Grand-voile', key: 'mainSheet' },
  jib: { label: 'Génois', full: 'Génois', key: 'jibSheet' },
};

const sheetHtml = (id: SailId): string => `
  <div class="m-sheet" data-sheet="${id}">
    <b>${SHEETS[id].label}</b>
    <div class="m-track" role="slider" aria-label="Écoute de ${id === 'main' ? 'grand-voile' : 'génois'}" aria-valuemin="0" aria-valuemax="100">
      <span class="m-cap">choquer</span><i class="m-rail"></i><i class="m-mark"></i>
      <div class="m-knob"><i></i><span></span></div>
    </div>
    <span class="m-foot">↓ border</span>
  </div>`;

export class MobileUi implements UiLayer {
  private commands!: CommandSink;
  private host!: HTMLElement;
  private scene!: HTMLElement;
  private deck!: HTMLElement;
  private drawer!: HTMLElement;
  private aide!: HTMLElement;
  private pause!: HTMLElement;
  private turn!: HTMLElement;

  private readonly windPanel = new WindPanel();
  private readonly reefPanel = new ReefPanel();

  private state: Readonly<SimState> | null = null;
  private drawerOpen = false;
  private mapOpen = false;
  private landscape = false;
  /** Pause demandée par le téléphone tourné : à lever quand on le redresse. */
  private pausedByTurn = false;
  /** À faire une fois la simulation relancée (régate et réinitialisation mémorisent l'état de pause). */
  private afterResume: (() => void) | null = null;
  private dragging: SailId | null = null;
  private hintShown = '';
  private hintWanted = '';
  private hintSince = 0;
  private lastText = 0;

  constructor(
    private readonly targets: TouchTargets,
    private readonly map: MiniMap | undefined,
    private readonly regatta: RegattaUi | undefined,
    private readonly resetConfirm: ResetConfirm | undefined,
  ) {}

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    this.host = hudRoot.parentElement ?? document.body;
    this.scene = this.add('m-scene', `
      <div class="m-info">
        <div><b data-v="speed"></b><span>Vitesse</span></div><div><b data-v="wind"></b><span>Vent</span></div>
        <div><b data-v="heel"></b><span>Gîte</span></div><div class="wide"><b data-v="point"></b><span>Allure</span></div>
      </div>
      <div class="m-side">
        <button type="button" class="m-rose" data-act="tiroir" aria-label="Rose des vents : régler les voiles et le vent">
          <svg viewBox="0 0 200 200" aria-hidden="true">
            <circle class="m-ring" cx="100" cy="100" r="94"/><path class="m-nogo" d="${noGoPath}"/>
            <text x="100" y="32">N</text><text x="100" y="186">S</text>
            <g class="m-boat"><g transform="translate(100 100) scale(1.4) translate(-100 -100)">${BOAT}</g></g>
            <path class="m-wind" d="M 95 8 L 105 8 L 105 34 L 114 34 L 100 52 L 86 34 L 95 34 Z"/>
          </svg>
        </button>
        <button type="button" data-act="carte" aria-label="Carte du lac">${icon('carte')}</button>
        <button type="button" data-act="vue" aria-label="Changer de vue">${icon('vue')}</button>
        <button type="button" data-act="pause" aria-label="Pause">${icon('pause')}</button>
      </div>
      <div class="m-bubble" aria-hidden="true">
        <svg viewBox="52 58 96 84"><g>${BOAT}</g></svg>
        <span class="m-bubble-name"></span><b class="m-bubble-val"></b><span class="m-bubble-tip"></span>
      </div>
      <div class="m-map"></div>`);
    this.deck = this.add('m-deck', `
      <div class="m-hint" aria-live="polite"></div>
      <div class="m-controls">
        <div class="m-left">
          <div class="m-chips">
            <button type="button" data-act="tiroir"><span>Ris</span><b data-v="reef"></b></button>
            <button type="button" data-act="tiroir"><span>Enrouleur</span><b data-v="furl"></b></button>
          </div>
          <div class="m-helm" role="slider" aria-label="Barre" aria-valuemin="-100" aria-valuemax="100"><i>◂</i><i>▸</i><div class="m-tiller">Barre</div></div>
        </div>
        ${sheetHtml('main')}${sheetHtml('jib')}
      </div>`);
    this.drawer = this.add('m-drawer', `
      <header><h2>Voiles et vent</h2><button type="button" data-act="tiroir" aria-label="Fermer">${icon('fermer')}</button></header>
      <div class="m-reef"><i></i></div>
      <h3>Enrouleur de génois</h3>
      <div class="m-furl" role="slider" aria-label="Enrouleur de génois" aria-valuemin="0" aria-valuemax="100"><i></i><div></div></div>
      <div class="m-ends"><span>déroulé</span><span>enroulé</span></div>
      <div class="m-windbox"><i></i></div>`);
    this.pause = this.add('m-screen m-pause', `
      <div class="m-card"><h1>Pause</h1>
        <button type="button" class="main" data-act="reprendre">Reprendre</button>
        <button type="button" class="race" data-act="regate">⚑ Régate</button>
        <button type="button" data-act="aide">Aide</button>
        <button type="button" data-act="vitesse"></button>
        <button type="button" data-act="reset">Réinitialiser</button>
      </div>`);
    this.aide = this.add('m-screen m-aide', `
      <div class="m-card"><h1>Bienvenue à bord</h1>
        <p>Vous naviguez sur le lac de la Forêt d’Orient.</p>
        <ul>
          <li><b>Barre</b> (pouce gauche) : glissez à gauche ou à droite pour tourner. Elle revient au centre quand vous lâchez.</li>
          <li><b>Écoutes</b> (pouce droit) : tirez vers le bas pour <b>border</b>, poussez vers le haut pour <b>choquer</b>.</li>
          <li><b class="blue">Trait bleu</b> : le réglage idéal. Amenez-y le curseur de chaque voile.</li>
          <li><b>Ris, enrouleur et vent</b> : touchez leur case ou la rose des vents.</li>
          <li><b>Caméra</b> : glissez un doigt sur l’image pour tourner, écartez deux doigts pour zoomer.</li>
        </ul>
        <button type="button" class="main" data-act="reprendre">Commencer</button>
      </div>`);
    this.turn = this.add('m-screen m-turn', '<div class="m-card"><h1>Tournez votre téléphone</h1><p>Le simulateur se joue en portrait.</p></div>');

    // Panneaux de l'ordinateur, posés dans le tiroir (ils s'accrochent au parent du point donné).
    this.reefPanel.attach(this.drawer.querySelector('.m-reef i')!, commands);
    this.windPanel.attach(this.drawer.querySelector('.m-windbox i')!, commands);
    // Carte : version agrandie, dans la zone de l'image ; un appui la referme.
    const box = this.scene.querySelector<HTMLElement>('.m-map')!;
    const map = this.host.querySelector<HTMLElement>('.mini-map');
    if (map) {
      map.click();
      box.appendChild(map);
    }
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setMap(false);
    }, true);

    for (const root of [this.scene, this.deck, this.drawer, this.pause, this.aide, this.turn]) {
      root.addEventListener('click', this.onClick);
      // Les doigts posés sur l'interface ne tournent pas la tête en vue cockpit (écouteurs sur window).
      for (const t of ['pointermove', 'pointerup'] as const) root.addEventListener(t, (e) => e.stopPropagation());
    }
    this.bindHelm();
    this.bindSheet('main');
    this.bindSheet('jib');
    this.bindFurl();
    // Pas de zoom de la page par pincement (Safari ignore user-scalable=no).
    document.addEventListener('gesturestart', (e) => e.preventDefault());
    document.addEventListener('contextmenu', (e) => {
      if (!isTypingTarget(e.target)) e.preventDefault();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'hidden') return;
      this.targets.release();
      if (this.state && !this.state.paused) this.open('pause');
    });
    window.addEventListener('resize', () => this.checkTurn());

    this.open('aide');
    this.checkTurn();
  }

  private add(cls: string, html: string): HTMLElement {
    const el = document.createElement('div');
    el.className = cls;
    el.innerHTML = html;
    this.host.appendChild(el);
    return el;
  }

  // ------------------------------------------------------------------ gestes

  /** Suit un doigt posé sur `el` jusqu'à ce qu'il soit levé ; les autres doigts restent libres. */
  private track(el: HTMLElement, h: { down: (e: PointerEvent) => void; move: (e: PointerEvent) => void; up: () => void }): void {
    let id: number | null = null;
    el.addEventListener('pointerdown', (e) => {
      if (id !== null) return;
      id = e.pointerId;
      el.setPointerCapture(id);
      e.preventDefault();
      h.down(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId === id) h.move(e);
    });
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== id) return;
      id = null;
      h.up();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  private bindHelm(): void {
    const helm = this.deck.querySelector<HTMLElement>('.m-helm')!;
    const move = (e: PointerEvent): void => {
      const b = helm.getBoundingClientRect();
      this.targets.rudder = rudderFromTouch((e.clientX - (b.left + b.width / 2)) / (b.width / 2 - b.height / 2));
    };
    this.track(helm, {
      down: (e) => {
        helm.classList.add('on');
        move(e);
      },
      move,
      up: () => {
        helm.classList.remove('on');
        this.targets.rudder = null;
      },
    });
  }

  private bindSheet(id: SailId): void {
    const root = this.deck.querySelector<HTMLElement>(`[data-sheet="${id}"]`)!;
    const track = root.querySelector<HTMLElement>('.m-track')!;
    const knob = root.querySelector<HTMLElement>('.m-knob')!;
    const key = SHEETS[id].key;
    let y0 = 0;
    let p0 = 0;
    this.track(track, {
      // Glissement relatif : poser le doigt ne fait pas sauter l'écoute.
      down: (e) => {
        y0 = e.clientY;
        p0 = sheetToPos(this.targets[key] ?? this.state?.controls.sails[key] ?? 0);
        this.dragging = id;
        root.classList.add('on');
      },
      move: (e) => {
        const travel = Math.max(1, track.clientHeight - knob.offsetHeight);
        this.targets[key] = posToSheet(clamp(p0 + (y0 - e.clientY) / travel, 0, 1));
      },
      up: () => {
        root.classList.remove('on');
        if (this.dragging === id) this.dragging = null;
      },
    });
  }

  private bindFurl(): void {
    const el = this.drawer.querySelector<HTMLElement>('.m-furl')!;
    const move = (e: PointerEvent): void => {
      const b = el.getBoundingClientRect();
      this.targets.jibFurl = clamp((e.clientX - b.left - b.height / 2) / (b.width - b.height), 0, 1);
    };
    this.track(el, { down: move, move, up: () => {} });
  }

  private onClick = (e: Event): void => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')?.dataset.act;
    switch (act) {
      case 'tiroir':
        this.setDrawer(!this.drawerOpen);
        break;
      case 'carte':
        this.setMap(!this.mapOpen);
        break;
      case 'vue':
        this.commands.dispatch({ type: 'toggleOption', option: 'cockpitView' });
        break;
      case 'pause':
      case 'aide':
        this.open(act);
        break;
      case 'reprendre':
        this.resume();
        break;
      case 'vitesse':
        this.commands.dispatch({ type: 'toggleOption', option: 'speedFactor' });
        this.commands.dispatch({ type: 'step' }); // appliqué tout de suite, même en pause
        break;
      case 'regate':
        this.resume(() => {
          this.regatta?.show();
          // Pas de clavier qui surgit : on lit d'abord la fenêtre.
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        });
        break;
      case 'reset':
        this.resume(() => this.resetConfirm?.show());
        break;
      default:
        break;
    }
  };

  // ------------------------------------------------------------------ écrans

  private setDrawer(on: boolean): void {
    this.drawerOpen = on;
    this.drawer.classList.toggle('open', on);
  }

  private setMap(on: boolean): void {
    this.mapOpen = on;
    this.scene.classList.toggle('map-open', on);
  }

  private open(screen: 'aide' | 'pause'): void {
    this.targets.release();
    this.commands.dispatch({ type: 'pause', paused: true });
    this.aide.classList.toggle('open', screen === 'aide');
    this.pause.classList.toggle('open', screen === 'pause');
  }

  private resume(then: (() => void) | null = null): void {
    this.aide.classList.remove('open');
    this.pause.classList.remove('open');
    this.setDrawer(false);
    this.setMap(false);
    this.aide.querySelector('.main')!.textContent = 'Reprendre';
    this.afterResume = then;
    if (!this.landscape) this.commands.dispatch({ type: 'pause', paused: false });
  }

  /** Téléphone à l'horizontale : pause et invitation à le redresser (sauf pendant une saisie : le clavier réduit la hauteur). */
  private checkTurn(): void {
    const on = window.innerWidth > window.innerHeight && !isTypingTarget(document.activeElement);
    if (on === this.landscape) return;
    this.landscape = on;
    this.turn.classList.toggle('open', on);
    if (on) {
      this.pausedByTurn = !(this.state?.paused ?? true);
      this.targets.release();
      if (this.pausedByTurn) this.commands.dispatch({ type: 'pause', paused: true });
    } else if (this.pausedByTurn) {
      this.pausedByTurn = false;
      this.commands.dispatch({ type: 'pause', paused: false });
    }
  }

  // ------------------------------------------------------------------ affichage

  update(s: Readonly<SimState>): void {
    this.state = s;
    if (this.afterResume && !s.paused) {
      const f = this.afterResume;
      this.afterResume = null;
      f();
    }
    const racing = s.regatta !== null;
    this.host.classList.toggle('m-racing', racing);
    const trim = readTrim(s);

    // Boutons et voiles : à chaque image.
    const q = <T extends Element>(root: Element, sel: string): T => root.querySelector<T>(sel)!;
    q<HTMLElement>(this.deck, '.m-tiller').style.setProperty('--x', s.controls.rudder.toFixed(3));
    q(this.deck, '.m-helm').setAttribute('aria-valuenow', String(Math.round(s.controls.rudder * 100)));
    for (const id of ['main', 'jib'] as const) this.drawSheet(s, id, trim);
    this.drawBoat(s, trim);
    if (this.drawerOpen) {
      this.windPanel.update(s);
      this.reefPanel.update(s);
      const furl = this.targets.jibFurl ?? s.controls.sails.jibFurl;
      q<HTMLElement>(this.drawer, '.m-furl').style.setProperty('--p', furl.toFixed(3));
      q(this.drawer, '.m-furl').setAttribute('aria-valuenow', String(Math.round(furl * 100)));
    }

    const now = performance.now();
    this.drawHint(pickHint(s, trim), now);
    if (now - this.lastText < TEXT_PERIOD_MS) return;
    this.lastText = now;
    const set = (k: string, html: string): void => {
      this.host.querySelectorAll(`[data-v="${k}"]`).forEach((el) => {
        if (el.innerHTML !== html) el.innerHTML = html;
      });
    };
    set('speed', `${msToKnots(s.telemetry.speedThroughWater).toFixed(1).replace('.', ',')}<small> nd</small>`);
    set('wind', `${msToKmh(s.wind.speed).toFixed(0)}<small> km/h</small>`);
    set('heel', `${Math.abs(radToDeg(s.boat.heel)).toFixed(0)}°`);
    set('point', POINT_OF_SAIL_LABEL[s.telemetry.pointOfSail]);
    const reef = s.controls.sails.mainReef ?? 0;
    set('reef', reef <= 0 ? 'Aucun' : reef >= MAIN_LOWERED ? 'Affalée' : reef === 1 ? '1er ris' : `${reef}e ris`);
    const furl = s.controls.sails.jibFurl;
    set('furl', furl < 0.02 ? 'Déroulé' : furl > 0.95 ? 'Enroulé' : `${Math.round(furl * 100)} %`);
    q(this.pause, '[data-act="vitesse"]').textContent = `Déplacement ×${s.options.speedFactor}`;
    q<HTMLButtonElement>(this.pause, '[data-act="vitesse"]').disabled = racing;
    q<HTMLButtonElement>(this.pause, '[data-act="regate"]').disabled = racing;
  }

  private drawSheet(s: Readonly<SimState>, id: SailId, trim: TrimReading): void {
    const root = this.deck.querySelector<HTMLElement>(`[data-sheet="${id}"]`)!;
    const key = SHEETS[id].key;
    const v = this.targets[key] ?? s.controls.sails[key];
    const track = root.querySelector<HTMLElement>('.m-track')!;
    track.style.setProperty('--p', sheetToPos(v).toFixed(4));
    track.style.setProperty('--ideal', sheetToPos(sheetForAngle(id, trim.ideal[id], s.specs)).toFixed(4));
    track.setAttribute('aria-valuenow', String(Math.round(v * 100)));
    root.classList.toggle('good', trim.action[id] === 'ok');
    root.classList.toggle('nomark', trim.action[id] === 'aucune');
    const label = root.querySelector('.m-knob span')!;
    const text = `${Math.round(v * 100)} %`;
    if (label.textContent !== text) label.textContent = text;

    if (this.dragging !== id) return;
    const b = this.scene.querySelector('.m-bubble')!;
    b.querySelector('.m-bubble-name')!.textContent = SHEETS[id].full;
    b.querySelector('.m-bubble-val')!.textContent = text;
    const tip = b.querySelector<HTMLElement>('.m-bubble-tip')!;
    const act = s.regatta ? 'aucune' : trim.action[id];
    tip.textContent = act === 'ok' ? 'C’est bon !' : act === 'border' ? 'Borde ↓' : act === 'choquer' ? 'Choque ↑' : '';
    tip.classList.toggle('ok', act === 'ok');
  }

  private drawBoat(s: Readonly<SimState>, trim: TrimReading): void {
    this.scene.classList.toggle('dragging', this.dragging !== null);
    const lee = s.telemetry.apparentWindAngle >= 0 ? -1 : 1;
    const down: Record<SailId, boolean> = { main: (s.controls.sails.mainReef ?? 0) >= MAIN_LOWERED, jib: s.controls.sails.jibFurl > 0.95 };
    for (const id of ['main', 'jib'] as const) {
      const now = down[id] ? '' : sailPath(id, s.boat.sailAngles[id], lee);
      const ideal = down[id] ? '' : sailPath(id, trim.ideal[id], lee);
      this.scene.querySelectorAll(`[data-now="${id}"]`).forEach((p) => p.setAttribute('d', now));
      this.scene.querySelectorAll(`[data-ideal="${id}"]`).forEach((p) => p.setAttribute('d', ideal));
    }
    const wind = radToDeg(s.wind.from).toFixed(1);
    this.scene.querySelector('.m-boat')!.setAttribute('transform', `rotate(${radToDeg(s.boat.heading).toFixed(1)} 100 100)`);
    this.scene.querySelector('.m-wind')!.setAttribute('transform', `rotate(${wind} 100 100)`);
    this.scene.querySelector('.m-nogo')!.setAttribute('transform', `rotate(${wind} 100 100)`);
  }

  private drawHint(h: Hint | null, now: number): void {
    const html = h ? `<span class="${h.tone}">${h.text}${h.mark ? ` <b>${h.mark}</b>` : ''}</span>` : '';
    if (html !== this.hintWanted) {
      this.hintWanted = html;
      this.hintSince = now;
    }
    if (html === this.hintShown || (this.hintShown && now - this.hintSince < HINT_HOLD_MS)) return;
    this.hintShown = html;
    this.deck.querySelector('.m-hint')!.innerHTML = html;
  }
}

/**
 * Prépare la page et renvoie l'interface du téléphone. On garde de l'ordinateur
 * la carte, la régate, les fins de partie et la confirmation de réinitialisation ;
 * MobileUi passe en dernier (les autres calques ont alors l'état de pause à jour).
 */
export function createMobileUi(desktop: readonly UiLayer[]): { ui: UiLayer[]; inputs: ControlInput[] } {
  document.documentElement.classList.add('phone');
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover');
  const find = <T extends UiLayer>(c: abstract new (...a: never[]) => T): T | undefined => desktop.find((u): u is T => u instanceof c);
  const map = find(MiniMap);
  const regatta = find(RegattaUi);
  const reset = find(ResetConfirm);
  const targets = new TouchTargets();
  const kept = [map, regatta, find(CollisionUi), find(StrandingUi), reset].filter((u) => u !== undefined);
  return { ui: [...kept, new MobileUi(targets, map, regatta, reset)], inputs: [new TouchInput(targets)] };
}
