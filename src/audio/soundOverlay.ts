/**
 * SON DU JEU (demande de fab) : vent, clapot le long de la coque, voiles qui
 * faseyent ou claquent, mouettes. Relie l'état du jeu à SoundDirector (ce qu'on
 * entend) et à SoundVoices (Web Audio), et porte le bouton qui coupe tous les sons, orage compris.
 */
import './sound.css';
import * as THREE from 'three';
import { DOCK_WRECK_SPEED_KNOTS, isDock } from '@/contracts';
import { clamp } from '@/core/units';
import type { BoatSpecs, BoatState, CollisionEvent, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { worldToThree } from '@/core/frame';
import { Rng } from '@/core/rng';
import type { Seagulls } from '@/fx/seagulls';
import type { GullPose } from '@/fx/seagullsModel';
import type { SeaOverlay } from '@/sea/seaOverlay';
import { REGATTA_COURSE } from '@/regatta/course';
import type { SimState } from '@/sim/state';
import { gameAudio } from './audioEngine';
import { SoundDirector, soundScene, spotFrom, type Spot } from './soundDirector';
import { SoundVoices } from './soundVoices';

const ICON = (off: boolean): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/>${off ? '<path d="M17 9.5l5 5 M22 9.5l-5 5"/>' : '<path d="M16.5 9a4 4 0 0 1 0 6 M19 6.5a8 8 0 0 1 0 11"/>'}</svg>`;

export class SoundOverlay implements SceneOverlay {
  private readonly engine = gameAudio();
  private readonly director: SoundDirector;
  private voices: { ctx: AudioContext; play: SoundVoices } | null = null;
  private button: HTMLButtonElement | null = null;
  private leave: (() => void) | null = null;
  private regatta: unknown = null;
  /** Coups de corne déjà joués dans la régate en cours. */
  private horns = 0;
  private torn: number | null = null;
  private ripped: SimState['sailTorn'] = null;
  private hit: CollisionEvent | null = null;
  /** Mouettes qui se sont envolées depuis la dernière image. */
  private readonly departures: GullPose[] = [];
  private readonly right = new THREE.Vector3();

  constructor(seed: number, private readonly gulls: Seagulls, private readonly sea: SeaOverlay) {
    this.director = new SoundDirector(new Rng(seed).fork('son'));
    gulls.onTakeOff = (pose) => this.departures.push(pose);
  }

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    this.leave = this.engine.onReady((audio, out) => {
      this.voices = { ctx: audio, play: new SoundVoices(audio, out) };
    });
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'sound-button';
    const show = (): void => {
      const off = this.engine.muted;
      b.innerHTML = ICON(off);
      b.title = off ? 'Remettre le son' : 'Couper le son';
      b.setAttribute('aria-label', b.title);
    };
    b.addEventListener('click', () => {
      this.engine.setMuted(!this.engine.muted);
      show();
      b.blur(); // la barre d'espace doit rester la touche pause
    });
    show();
    this.button = b;
    (ctx.renderer.domElement.parentElement ?? document.body).append(b);
  }

  update(boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo, ctx: RenderContext): void {
    if (state.regatta !== this.regatta) {
      this.regatta = state.regatta;
      this.horns = 0;
      this.director.jump(); // au départ d'une régate, le bateau est replacé
    }
    const ear = ctx.camera.position;
    this.right.setFromMatrixColumn(ctx.camera.matrixWorld, 0);
    const spot = (p: Readonly<GullPose>): Spot => spotFrom(ear, this.right, worldToThree(p, p.alt));
    const at = worldToThree(boat.position, 2);
    const scene = soundScene(boat, state, frame.frameDt, Math.hypot(at.x - ear.x, at.y - ear.y, at.z - ear.z));
    scene.sea = this.sea.level;
    scene.slam = this.sea.takeSlam();
    scene.tear = state.spinnakerTorn !== null && this.torn === null;
    if (state.sailTorn && state.sailTorn !== this.ripped) scene.tear = true;
    this.ripped = state.sailTorn;
    this.torn = state.spinnakerTorn;
    const horns = state.regatta?.horns ?? [];
    if (horns.length > this.horns) {
      const { position } = REGATTA_COURSE.committee;
      scene.horns = { kinds: horns.slice(this.horns), from: spotFrom(ear, this.right, worldToThree(position, 2)) };
      this.horns = horns.length;
    }
    const hit = state.lastCollision;
    if (hit && hit !== this.hit && isDock(hit.kind)) scene.bump = clamp(hit.speedKnots / DOCK_WRECK_SPEED_KNOTS, 0, 1);
    this.hit = hit;
    const sound = this.director.step(scene, {
      departures: this.departures.map(spot),
      flocks: this.gulls.flockLeaders().map((p) => p && spot(p)),
    });
    this.departures.length = 0;
    if (this.voices && this.engine.running) this.voices.play.play(sound, this.voices.ctx.currentTime);
  }

  reset(): void {
    this.director.jump();
  }

  dispose(): void {
    this.leave?.();
    this.voices?.play.dispose();
    this.button?.remove();
  }
}
