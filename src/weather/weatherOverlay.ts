/**
 * MÉTÉO (curseur du back-office : normal, brouillard, forte pluie). Le ciel, la
 * lumière et l'eau sont réglés dans src/world/view/ (sky3d.ts, water3d.ts) ; ici,
 * ce qui bouge en plus : pluie, éclairs, tonnerre. Image et son seulement : le
 * vent et la marche du bateau ne changent pas. Rien n'est créé par temps normal.
 */
import './weather.css';
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { Rng } from '@/core/rng';
import type { Weather } from '@/settings/gameSettings';
import type { SimState } from '@/sim/state';
import { browserIsPhone } from '@/ui/mobile/phone';
import { Bolt3d } from './bolt3d';
import { fadeInFog } from './fadeInFog';
import { Rain3d } from './rain3d';
import { FLASH_DURATION, StormClock, flashLevel, type Strike } from './storm';
import { StormSound } from './stormSound';

const DROPS = 20000;
const DROPS_PHONE = 9000;

/** Ce que l'éclair illumine : le ciel et l'eau du lac. */
export interface LightningTarget {
  setLightning(level: number, azimuth: number): void;
}

const ICON = (off: boolean): string => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/>${off ? '<path d="M17 9.5l5 5 M22 9.5l-5 5"/>' : '<path d="M16.5 9a4 4 0 0 1 0 6 M19 6.5a8 8 0 0 1 0 11"/>'}</svg>`;

interface Storm {
  rain: Rain3d;
  bolt: Bolt3d;
  clock: StormClock;
  sound: StormSound;
  button: HTMLButtonElement;
}

export class WeatherOverlay implements SceneOverlay {
  private readonly fogDensity = { value: 0 };
  private readonly forward = new THREE.Vector3();
  private storm: Storm | null = null;
  private strike: Strike | null = null;
  private sinceStrike = 0;
  /** Coups de tonnerre en route : temps restant et distance. */
  private thunders: { wait: number; distance: number }[] = [];
  /** « Réduire les animations » (réglage du système) : éclairs très adoucis. */
  private readonly flashScale = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 1;

  constructor(
    private readonly weather: Exclude<Weather, 'normal'>,
    private readonly seed: number,
    private readonly lightning: LightningTarget,
  ) {}

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    fadeInFog(ctx.scene, this.fogDensity);
    if (this.weather !== 'pluie') return;
    const rng = new Rng(this.seed).fork('orage');
    const phone = browserIsPhone();
    const storm: Storm = {
      rain: new Rain3d(rng.fork('gouttes'), phone ? DROPS_PHONE : DROPS),
      bolt: new Bolt3d(rng.fork('foudre')),
      clock: new StormClock(rng.fork('rythme')),
      sound: new StormSound(),
      button: document.createElement('button'),
    };
    this.storm = storm;
    ctx.scene.add(storm.rain.mesh, storm.bolt.mesh);

    const b = storm.button;
    b.type = 'button';
    b.className = 'storm-sound';
    const show = (): void => {
      const off = storm.sound.muted;
      b.innerHTML = ICON(off);
      b.title = off ? 'Remettre le son de l’orage' : 'Couper le son de l’orage';
      b.setAttribute('aria-label', b.title);
    };
    b.addEventListener('click', () => {
      storm.sound.setMuted(!storm.sound.muted);
      show();
      b.blur(); // la barre d'espace doit rester la touche pause
    });
    show();
    (ctx.renderer.domElement.parentElement ?? document.body).append(b);
  }

  update(_boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo, ctx: RenderContext): void {
    if (ctx.scene.fog instanceof THREE.FogExp2) this.fogDensity.value = ctx.scene.fog.density;
    const st = this.storm;
    if (!st) return;
    // Temps réel, comme l'eau : l'orage continue pendant la pause.
    const dt = frame.frameDt;
    ctx.camera.getWorldDirection(this.forward);
    const strike = st.clock.step(dt, Math.atan2(this.forward.x, -this.forward.z));
    if (strike) {
      this.strike = strike;
      this.sinceStrike = 0;
      if (strike.bolt) st.bolt.strike(strike, ctx.camera.position);
      this.thunders.push({ wait: strike.thunderDelay, distance: strike.distance });
    }
    let flash = 0;
    if (this.strike) {
      this.sinceStrike += dt;
      flash = flashLevel(this.strike, this.sinceStrike) * this.flashScale;
      st.bolt.setLevel(this.strike.bolt ? flash : 0);
      this.lightning.setLightning(flash, this.strike.azimuth);
      if (this.sinceStrike > FLASH_DURATION) this.strike = null;
    }
    for (const t of this.thunders) {
      t.wait -= dt;
      if (t.wait <= 0) st.sound.thunder(t.distance);
    }
    this.thunders = this.thunders.filter((t) => t.wait > 0);
    st.rain.update(dt, state.wind, ctx.camera, ctx.renderer.domElement.height, flash);
  }

  dispose(): void {
    this.storm?.rain.dispose();
    this.storm?.bolt.dispose();
    this.storm?.sound.dispose();
    this.storm?.button.remove();
  }
}
