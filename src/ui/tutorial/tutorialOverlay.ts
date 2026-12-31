/**
 * TUTORIEL de démarrage (lot « Pédagogie/UI ») : fenêtre affichée au lancement,
 * simulation en pause derrière. Au centre, un bateau-schéma animé ; autour,
 * les touches. Survoler, cliquer ou appuyer une touche montre son effet sur le
 * schéma. Le gros bouton « Commencer la simulation » ferme la fenêtre et lance
 * la simulation. On la rouvre avec H ou le bouton « ? ».
 *
 * Tant que la fenêtre est ouverte, le clavier sert au tutoriel et n'agit pas
 * sur le vrai bateau. Comme les autres panneaux, aucun bouton ne garde le
 * focus clavier (sinon Espace « cliquerait » le bouton au lieu de mettre en pause).
 */
import type { CommandSink, UiLayer } from '@/contracts';
import type { SimState } from '@/sim/state';
import { AboutDialog } from '../about/aboutDialog';
import { isTypingTarget } from '../typing';
import { DEMO_PERIOD, TUTORIAL_KEYS, demoPose, keyToDemo, type DemoPose, type TutorialKeyId } from './tutorialKeys';

/** Adresse de contact affichée dans l'aide (demandée par fab, site public). */
const CONTACT_EMAIL = 'fabrice.meuzeret@gmail.com';

const SVG_NS = 'http://www.w3.org/2000/svg';
const DEG = Math.PI / 180;

/** Bandes de ris (m) et échelle de la vue de côté (unités SVG par mètre), cf. BoatGeometry.mainReefs. */
const REEF_BANDS_M = [0, 1.25, 2.5, 3.6];
const SIDE_SCALE = 22;

/** Bateau-schéma vu de dessus (étrave en haut) et de côté. */
const SCHEMA = `
<defs>
  <marker id="tuto-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
    <path d="M0 0 L10 5 L0 10 z" fill="#7cc4e4"/>
  </marker>
</defs>
<g class="t-water"></g>
<polyline class="t-track" points=""/>
<g class="t-wind" transform="translate(-150 -150)">
  <line x1="-22" y1="-22" x2="22" y2="22" marker-end="url(#tuto-arrow)"/>
  <text x="-6" y="-26">vent</text>
</g>
<g class="t-top">
  <g class="t-boat">
    <line class="t-headline" x1="0" y1="-128" x2="0" y2="-420"/>
    <polygon class="t-cone" points="-22,78 -150,-260 80,-260"/>
    <g class="t-foam">
      <ellipse cx="-24" cy="-92" rx="5" ry="16" transform="rotate(-18 -24 -92)"/>
      <ellipse cx="24" cy="-92" rx="5" ry="16" transform="rotate(18 24 -92)"/>
      <ellipse cx="0" cy="118" rx="18" ry="9"/>
      <ellipse cx="0" cy="140" rx="13" ry="7"/>
    </g>
    <line class="t-blade" x1="0" y1="100" x2="0" y2="124"/>
    <path class="t-hull" d="M0 -128 C30 -88 40 -20 37 52 L31 102 L-31 102 L-37 52 C-40 -20 -30 -88 0 -128 Z"/>
    <path class="t-deck" d="M0 -116 C24 -82 32 -20 30 50 L25 94 L-25 94 L-30 50 C-32 -20 -24 -82 0 -116 Z"/>
    <rect class="t-cockpit" x="-19" y="50" width="38" height="44" rx="6"/>
    <rect class="t-roof" x="-17" y="-34" width="34" height="78" rx="9"/>
    <line class="t-tiller" x1="0" y1="100" x2="0" y2="50"/>
    <line class="t-forestay" x1="0" y1="-118" x2="0" y2="-35"/>
    <line class="t-furl" x1="0" y1="-118" x2="0" y2="-60"/>
    <line class="t-jibsheet" x1="0" y1="0" x2="30" y2="60"/>
    <path class="t-jib" d=""/>
    <line class="t-pole" x1="0" y1="-35" x2="0" y2="-120"/>
    <path class="t-spi" d=""/>
    <line class="t-mainsheet" x1="0" y1="0" x2="0" y2="92"/>
    <line class="t-boom" x1="0" y1="-35" x2="0" y2="70"/>
    <path class="t-main" d=""/>
    <circle class="t-mast" cx="0" cy="-35" r="4.5"/>
    <circle class="t-head" cx="-22" cy="78" r="7"/>
    <g class="t-labels">
      <text class="t-lab-main" x="0" y="0">grand-voile</text>
      <text class="t-lab-jib" x="0" y="0">génois</text>
      <text class="t-lab-tiller" x="0" y="0">barre</text>
      <text class="t-lab-blade" x="0" y="0">safran</text>
    </g>
  </g>
</g>
<g class="t-side">
  <line class="t-sea" x1="-190" y1="72" x2="190" y2="72"/>
  <path class="t-hull" d="M-92 60 L96 60 C86 72 70 80 40 82 L-80 82 C-88 78 -92 70 -92 60 Z"/>
  <path class="t-keel" d="M-6 82 L20 82 L14 122 L-4 122 Z"/>
  <path class="t-roof" d="M-30 60 L-26 50 L30 50 L44 60 Z"/>
  <polygon class="t-jib" points="96,60 20,-150 -26,56"/>
  <polygon class="t-main" points=""/>
  <g class="t-reefpoints"></g>
  <rect class="t-bundle" x="-53" y="34" width="73" height="6" rx="3"/>
  <line class="t-mast" x1="20" y1="60" x2="20" y2="-175"/>
  <line class="t-boom" x1="20" y1="38" x2="-55" y2="38"/>
  <text class="t-reeflabel" x="-180" y="-150"></text>
  <text class="t-sidelab t-sidelab-main" x="-120" y="0">grand-voile</text>
  <text class="t-sidelab" x="50" y="-20">génois</text>
  <text class="t-sidelab t-sidelab-bundle" x="-150" y="30">voile ferlée</text>
</g>
<g class="t-pause" transform="translate(150 -150)">
  <rect x="-14" y="-18" width="10" height="36" rx="2"/><rect x="4" y="-18" width="10" height="36" rx="2"/>
</g>
<text class="t-badge" x="0" y="185"></text>`;

interface Streak { x: number; y: number; len: number }

export class TutorialOverlay implements UiLayer {
  private commands: CommandSink | null = null;
  private backdrop!: HTMLElement;
  private helpButton!: HTMLButtonElement;
  private startButton!: HTMLButtonElement;
  private about!: AboutDialog;
  private svg!: SVGSVGElement;
  private titleEl!: HTMLElement;
  private explainEl!: HTMLElement;
  private keyButtons = new Map<TutorialKeyId, HTMLButtonElement>();

  private open = false;
  private everClosed = false;
  /** La simulation était-elle déjà en pause quand on a ouvert l'aide ? */
  private wasPaused = false;
  private simPaused = false;

  /** Démo affichée ; `auto` : on fait défiler toutes les touches tant que personne n'a choisi. */
  private demo: TutorialKeyId = TUTORIAL_KEYS[0]!.id;
  private auto = true;
  private demoStart = 0;
  private raf = 0;
  private lastNow = 0;

  /** Petit monde du schéma : position du bateau sur l'eau (unités SVG) et sa trace. */
  private pos = { x: 0, y: 0 };
  private trail: { x: number; y: number }[] = [];
  private trailAcc = 0;
  private lastStepSecond = -1;
  private streaks: Streak[] = [];

  attach(hudRoot: HTMLElement, commands: CommandSink): void {
    this.commands = commands;
    const host = hudRoot.parentElement ?? document.body;

    // Bouton « ? » permanent.
    const help = document.createElement('button');
    help.type = 'button';
    help.className = 'help-button';
    help.textContent = '?';
    help.title = 'Aide : les touches et ce qu’elles font (touche H)';
    help.setAttribute('aria-label', 'Aide');
    noFocus(help);
    help.addEventListener('click', () => this.show());
    host.appendChild(help);
    this.helpButton = help;

    const backdrop = document.createElement('div');
    backdrop.className = 'tuto-backdrop';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');
    backdrop.setAttribute('aria-labelledby', 'tuto-title');
    backdrop.innerHTML = `
      <div class="tuto">
        <header>
          <h1 id="tuto-title">Bienvenue à bord du First 27</h1>
          <p>Vous naviguez sur le lac de la Forêt d’Orient. Survolez ou cliquez une touche pour voir ce qu’elle fait sur le bateau ; vous pouvez aussi l’appuyer au clavier.</p>
          <button type="button" class="tuto-about">À propos</button>
        </header>
        <div class="tuto-body">
          <section class="tuto-col" data-group="reglages"><h2>Régler le bateau</h2></section>
          <figure class="tuto-stage">
            <svg viewBox="-200 -200 400 400" aria-hidden="true"></svg>
            <figcaption><b class="tuto-demo-title"></b><span class="tuto-demo-explain"></span></figcaption>
          </figure>
          <section class="tuto-col" data-group="simulation"><h2>Simulation et affichage</h2></section>
        </div>
        <p class="tuto-mouse"><b>Souris :</b> cliquer-glisser pour tourner autour du bateau, molette pour zoomer. Le vent (en bas à droite), les ris et le moteur (en bas à gauche) se règlent aussi à la souris.</p>
        <p class="tuto-regatta"><span class="tuto-regatta-badge">⚑ Régate</span> Le bouton <b>« Régate »</b>, en haut de l’écran à côté du « ? », permet de participer à une régate sur le lac.</p>
        <p class="tuto-dev">🚧 Simulateur en cours de développement, pour toutes questions ou remarques, envoyez un mail à <a href="mailto:${CONTACT_EMAIL}" tabindex="-1">${CONTACT_EMAIL}</a>.</p>
        <footer>
          <button type="button" class="tuto-start">Commencer la simulation</button>
          <span class="tuto-hint">Touche <kbd>H</kbd> ou bouton <b>?</b> pour revoir cette aide · <kbd>Entrée</kbd> pour commencer</span>
        </footer>
      </div>`;
    host.appendChild(backdrop);
    this.backdrop = backdrop;

    this.svg = backdrop.querySelector('svg')!;
    this.svg.innerHTML = SCHEMA;
    this.titleEl = backdrop.querySelector('.tuto-demo-title')!;
    this.explainEl = backdrop.querySelector('.tuto-demo-explain')!;
    this.startButton = backdrop.querySelector('.tuto-start')!;
    noFocus(this.startButton);
    this.startButton.addEventListener('click', () => this.hide());
    // Créée avant l'écoute du clavier ci-dessous : ouverte, elle reçoit les touches en premier.
    this.about = new AboutDialog(host);
    const aboutButton = backdrop.querySelector<HTMLButtonElement>('.tuto-about')!;
    noFocus(aboutButton);
    aboutButton.addEventListener('click', () => this.about.show());

    for (const k of TUTORIAL_KEYS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'tuto-key';
      b.dataset.id = k.id;
      noFocus(b);
      const caps = k.caps.map((c) => `<kbd>${c}</kbd>`).join('');
      b.innerHTML = `<span class="caps">${caps}</span><span class="what"><b>${k.title}</b>${k.caps.length > 1 ? `<small>${k.caps.map((c, i) => `${c} ${k.roles[i]}`).join(' · ')}</small>` : ''}</span>`;
      b.addEventListener('pointerenter', () => this.select(k.id));
      b.addEventListener('click', () => this.select(k.id));
      backdrop.querySelector(`.tuto-col[data-group="${k.group}"]`)!.appendChild(b);
      this.keyButtons.set(k.id, b);
    }

    // Eau : quelques rides réparties au hasard (déterministe).
    let s = 12345;
    const rnd = (): number => ((s = (s * 1103515245 + 12345) >>> 0) / 2 ** 32);
    for (let i = 0; i < 46; i++) this.streaks.push({ x: rnd() * 400 - 200, y: rnd() * 400 - 200, len: 6 + rnd() * 10 });
    const water = this.svg.querySelector('.t-water')!;
    for (let i = 0; i < this.streaks.length; i++) water.appendChild(document.createElementNS(SVG_NS, 'line'));

    // Capture : passe avant KeyboardInput (écouteur window en phase de bouillonnement).
    window.addEventListener('keydown', this.onKeyDown, true);

    this.show();
  }

  update(s: Readonly<SimState>): void {
    this.simPaused = s.paused;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown, true);
    cancelAnimationFrame(this.raf);
    this.about?.dispose();
    this.backdrop?.remove();
    this.helpButton?.remove();
  }

  get isOpen(): boolean {
    return this.open;
  }

  show(): void {
    if (this.open) return;
    this.open = true;
    this.wasPaused = this.simPaused;
    this.commands?.dispatch({ type: 'pause', paused: true });
    this.startButton.textContent = this.everClosed ? 'Reprendre la simulation' : 'Commencer la simulation';
    this.backdrop.classList.add('open');
    this.helpButton.classList.add('hidden');
    this.auto = true;
    this.select(TUTORIAL_KEYS[0]!.id, false);
    this.lastNow = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    this.everClosed = true;
    this.backdrop.classList.remove('open');
    this.helpButton.classList.remove('hidden');
    cancelAnimationFrame(this.raf);
    const a = document.activeElement;
    if (a instanceof HTMLElement) a.blur();
    if (!this.wasPaused) this.commands?.dispatch({ type: 'pause', paused: false });
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (isTypingTarget(e.target)) return; // saisie (pseudo de régate…)
    const k = e.key.toLowerCase();
    if (!this.open) {
      if (k === 'h' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        this.show();
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || k === 'tab' || /^f\d+$/.test(k)) return; // raccourcis du navigateur
    e.preventDefault();
    e.stopImmediatePropagation(); // le vrai bateau ne bouge pas pendant l'aide
    if (k === 'enter' || k === 'escape' || (k === 'h' && !e.repeat)) {
      this.hide();
      return;
    }
    const id = keyToDemo(k);
    if (id && !e.repeat) this.select(id);
  };

  private select(id: TutorialKeyId, byUser = true): void {
    if (byUser) this.auto = false;
    if (id === this.demo && byUser && this.demoStart > 0) return;
    this.demo = id;
    this.demoStart = performance.now();
    this.trail = [];
    const k = TUTORIAL_KEYS.find((d) => d.id === id)!;
    this.titleEl.textContent = k.title;
    this.explainEl.textContent = k.explain;
    this.keyButtons.forEach((b, kid) => {
      b.classList.toggle('active', kid === id);
      b.querySelectorAll('kbd').forEach((kb) => kb.classList.remove('down'));
    });
  }

  private tick = (now: number): void => {
    if (!this.open) return;
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (now - this.lastNow) / 1000);
    this.lastNow = now;
    let t = (now - this.demoStart) / 1000;
    if (this.auto && t >= DEMO_PERIOD) {
      const i = TUTORIAL_KEYS.findIndex((d) => d.id === this.demo);
      this.select(TUTORIAL_KEYS[(i + 1) % TUTORIAL_KEYS.length]!.id, false);
      t = 0;
    }
    this.draw(demoPose(this.demo, t), t, dt);
  };

  /** Met le schéma dans l'état `p`. */
  private draw(p: DemoPose, t: number, dt: number): void {
    const q = <T extends Element>(sel: string): T => this.svg.querySelector(sel) as T;
    const set = (el: Element, attrs: Record<string, string | number>): void => {
      for (const [a, v] of Object.entries(attrs)) el.setAttribute(a, String(v));
    };

    // Déplacement sur l'eau (unités SVG / s), vers l'étrave.
    const h = p.heading * DEG;
    let move = p.flow * 38 * dt;
    if (p.stepping) {
      const sec = Math.floor(t);
      move = sec !== this.lastStepSecond ? 9 : 0;
      this.lastStepSecond = sec;
    }
    if (p.opacity < 0.05) {
      this.pos = { x: 0, y: 0 };
      this.trail = [];
    }
    this.pos.x += Math.sin(h) * move;
    this.pos.y -= Math.cos(h) * move;
    this.trailAcc += dt;
    if (move !== 0 && this.trailAcc > 0.08) {
      this.trailAcc = 0;
      // Trace au tableau arrière (pas au centre du bateau).
      this.trail.push({ x: this.pos.x - Math.sin(h) * 100, y: this.pos.y + Math.cos(h) * 100 });
      if (this.trail.length > 90) this.trail.shift();
    }

    // Eau qui défile.
    const lines = this.svg.querySelectorAll('.t-water line');
    const wrap = (v: number): number => ((((v + 200) % 400) + 400) % 400) - 200;
    this.streaks.forEach((s, i) => {
      const x = wrap(s.x - this.pos.x);
      const y = wrap(s.y - this.pos.y);
      set(lines[i]!, { x1: x - s.len / 2, y1: y, x2: x + s.len / 2, y2: y });
    });
    q('.t-track').setAttribute('points', this.trail.map((pt) => `${(pt.x - this.pos.x).toFixed(1)},${(pt.y - this.pos.y).toFixed(1)}`).join(' '));
    q('.t-track').classList.toggle('hidden', !p.track);

    q('.t-top').classList.toggle('hidden', p.side);
    q('.t-side').classList.toggle('hidden', !p.side);
    q('.t-wind').classList.toggle('hidden', p.side);
    q('.t-pause').classList.toggle('hidden', !p.paused);
    q('.t-badge').textContent = p.badge === '?' ? '' : p.badge;
    // Touche « enfoncée » dans la liste, au rythme de l'animation.
    this.keyButtons.get(this.demo)?.querySelectorAll('kbd').forEach((kb, i) => kb.classList.toggle('down', i === p.pressed));

    if (p.side) this.drawSide(p, set, q);
    else this.drawTop(p, t, set, q);
  }

  private drawTop(
    p: DemoPose, t: number,
    set: (el: Element, a: Record<string, string | number>) => void,
    q: <T extends Element>(sel: string) => T,
  ): void {
    const boat = q<SVGGElement>('.t-top .t-boat');
    set(boat, { transform: `rotate(${p.heading.toFixed(2)})`, opacity: p.opacity.toFixed(2) });

    // Barre et safran : le safran part du côté du virage, la barre (franche) à l'opposé.
    const d = p.rudder * 35 * DEG;
    set(q('.t-top .t-blade'), { x2: (Math.sin(d) * 24).toFixed(1), y2: (100 + Math.cos(d) * 24).toFixed(1) });
    const tx = -Math.sin(d) * 50, ty = 100 - Math.cos(d) * 50;
    set(q('.t-top .t-tiller'), { x2: tx.toFixed(1), y2: ty.toFixed(1) });

    // Grand-voile : la bôme s'écarte de l'axe quand on choque.
    const mast = { x: 0, y: -35 };
    const am = (6 + 72 * p.mainSheet) * DEG;
    const boomLen = 105;
    const be = { x: mast.x + Math.sin(am) * boomLen, y: mast.y + Math.cos(am) * boomLen };
    set(q('.t-top .t-boom'), { x1: mast.x, y1: mast.y, x2: be.x.toFixed(1), y2: be.y.toFixed(1) });
    q('.t-top .t-main').setAttribute('d', bellied(mast, be, 16 - 4 * p.reef));
    q('.t-top .t-main').classList.toggle('hidden', p.reef > 3);
    set(q('.t-top .t-mainsheet'), { x1: be.x.toFixed(1), y1: be.y.toFixed(1), x2: 0, y2: 92 });

    // Génois : le point d'écoute s'écarte quand on choque, se rapproche de l'étai quand on enroule.
    const tack = { x: 0, y: -118 };
    const aj = (9 + 62 * p.jibSheet) * DEG;
    const jl = 112 * (1 - 0.88 * p.jibFurl);
    const clew = { x: tack.x + Math.sin(aj) * jl, y: tack.y + Math.cos(aj) * jl };
    q('.t-top .t-jib').setAttribute('d', bellied(tack, clew, 14 * (1 - p.jibFurl)));
    q('.t-top .t-jib').classList.toggle('hidden', p.jibFurl > 0.97);
    set(q('.t-top .t-jibsheet'), { x1: clew.x.toFixed(1), y1: clew.y.toFixed(1), x2: 30, y2: 62 });
    set(q('.t-top .t-furl'), { 'stroke-width': (1.5 + p.jibFurl * 6).toFixed(1), y2: (-118 + 30 + 50 * p.jibFurl).toFixed(1) });

    // Spi : le tangon part du mât au vent (à gauche ici), la toile se creuse vers l'avant.
    q('.t-top .t-spi').classList.toggle('hidden', !p.spi);
    q('.t-top .t-pole').classList.toggle('hidden', !p.spi);
    q('.t-top .t-jibsheet').classList.toggle('hidden', p.spi !== null);
    if (p.spi) {
      const ap = (8 + 67 * p.spi.guy) * DEG;
      const ac = (5 + 100 * p.spi.sheet) * DEG;
      const st = { x: mast.x - Math.sin(ap) * 98, y: mast.y - Math.cos(ap) * 98 };
      const at = (u: number, depth: number): string =>
        `${(st.x + Math.sin(ac) * 150 * u + Math.cos(ac) * depth).toFixed(1)} ${(st.y + Math.cos(ac) * 150 * u - Math.sin(ac) * depth).toFixed(1)}`;
      set(q('.t-top .t-pole'), { x1: mast.x, y1: mast.y, x2: st.x.toFixed(1), y2: st.y.toFixed(1) });
      q('.t-top .t-spi').setAttribute('d', `M ${at(0, 0)} C ${at(0.05, 75)} ${at(0.95, 75)} ${at(1, 0)}`);
    }

    // Étiquettes utiles selon la démo.
    const labels: Record<string, { show: boolean; x: number; y: number }> = {
      '.t-lab-main': { show: this.demo === 'gv', x: (mast.x + be.x) / 2 + 16, y: (mast.y + be.y) / 2 },
      '.t-lab-jib': { show: this.demo === 'genois' || this.demo === 'enrouleur', x: (tack.x + clew.x) / 2 + 16, y: (tack.y + clew.y) / 2 - 4 },
      '.t-lab-tiller': { show: this.demo === 'barre', x: tx + (tx < 0 ? -40 : 6), y: ty },
      '.t-lab-blade': { show: this.demo === 'barre', x: Math.sin(d) * 24 + 8, y: 136 },
    };
    for (const [sel, l] of Object.entries(labels)) {
      const el = q(sel);
      el.classList.toggle('hidden', !l.show);
      set(el, { x: l.x.toFixed(1), y: l.y.toFixed(1), transform: `rotate(${-p.heading.toFixed(2)} ${l.x.toFixed(1)} ${l.y.toFixed(1)})` });
    }

    q('.t-headline').classList.toggle('hidden', !p.headingLine);
    q('.t-cone').classList.toggle('hidden', !p.cockpit);
    q('.t-head').classList.toggle('hidden', !p.cockpit);
    const foam = q('.t-foam');
    foam.classList.toggle('hidden', !p.wake || p.flow === 0 && !p.stepping);
    foam.setAttribute('opacity', (0.55 + 0.25 * Math.sin(t * 7)).toFixed(2));
  }

  private drawSide(
    p: DemoPose,
    set: (el: Element, a: Record<string, string | number>) => void,
    q: <T extends Element>(sel: string) => T,
  ): void {
    // Vue de côté, étrave à droite. GV : guindant le long du mât (x = 20), bordure sur la bôme (y = 38).
    // Cran au-delà du dernier ris : GV affalée (plus de triangle, tout est sur la bôme).
    const lowered = p.reef >= REEF_BANDS_M.length;
    const band = REEF_BANDS_M[Math.min(p.reef, REEF_BANDS_M.length - 1)]! * SIDE_SCALE;
    const boomY = 38, luffX = 20, clewX = -53;
    const headY = -167 + band;
    q('.t-side .t-main').setAttribute('points', `${luffX},${boomY} ${luffX},${headY.toFixed(1)} ${clewX + 4},${boomY}`);
    q('.t-side .t-main').classList.toggle('hidden', lowered);
    q('.t-sidelab-main').classList.toggle('hidden', lowered);
    const bundleH = lowered ? 15 : p.reef * 3;
    set(q('.t-side .t-bundle'), { height: bundleH.toFixed(1), y: (boomY - bundleH).toFixed(1) });
    q('.t-side .t-bundle').classList.toggle('hidden', p.reef === 0);
    q('.t-sidelab-bundle').classList.toggle('hidden', p.reef === 0);
    q('.t-sidelab-main').setAttribute('y', ((headY + boomY) / 2 + 20).toFixed(1));
    // Bandes de ris encore disponibles, dessinées sur la voile.
    const g = q('.t-side .t-reefpoints');
    g.replaceChildren();
    for (let k = p.reef + 1; k < REEF_BANDS_M.length; k++) {
      const y = boomY - (REEF_BANDS_M[k]! - REEF_BANDS_M[p.reef]!) * SIDE_SCALE;
      const frac = (y - headY) / (boomY - headY); // largeur du triangle à cette hauteur
      const line = document.createElementNS(SVG_NS, 'line');
      set(line, { x1: luffX, y1: y.toFixed(1), x2: (luffX + (clewX + 4 - luffX) * frac).toFixed(1), y2: y.toFixed(1) });
      g.appendChild(line);
    }
    q('.t-side .t-reeflabel').textContent = lowered
      ? 'Grand-voile affalée'
      : p.reef === 0 ? 'Grand-voile haute' : `${p.reef === 1 ? '1er' : `${p.reef}e`} ris`;
  }
}

/** Voile vue de dessus : courbe creusée vers l'extérieur (sous le vent). */
function bellied(a: { x: number; y: number }, b: { x: number; y: number }, depth: number): string {
  const dx = b.x - a.x, dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  // Normale « côté bâbord → tribord » : (dy, -dx) pointe sous le vent pour une voile à tribord.
  const cx = (a.x + b.x) / 2 + (dy / len) * depth * 1.3;
  const cy = (a.y + b.y) / 2 - (dx / len) * depth * 1.3;
  return `M${a.x.toFixed(1)} ${a.y.toFixed(1)} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
}

/** Un bouton qui se clique à la souris sans jamais prendre le focus clavier. */
function noFocus(b: HTMLButtonElement): void {
  b.tabIndex = -1;
  b.addEventListener('pointerdown', (e) => e.preventDefault());
  b.addEventListener('click', () => b.blur());
}
