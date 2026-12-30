/**
 * MÉTÉO (curseur du back-office : normal, brouillard, forte pluie). Le ciel, la
 * lumière et l'eau sont réglés dans src/world/view/ (sky3d.ts, water3d.ts) ; ici,
 * ce qui bouge en plus : pluie, éclairs, tonnerre (la houle est dans src/sea/). Image et son seulement : le
 * vent et la marche du bateau ne changent pas.
 *
 * Course « brume » (src/regatta/gates.ts) : le brouillard est imposé le temps de la
 * régate, quel que soit le réglage du back-office, puis le temps d'avant revient.
 *
 * Course « tempête » (src/regatta/storm.ts) : beau temps au départ, puis `state.storm.sky` mène le ciel,
 * la pluie et l'orage de 0 à 1 et retour.
 */
import * as THREE from 'three';
import type { BoatSpecs, BoatState, FrameInfo, RenderContext, SceneOverlay } from '@/contracts';
import { Rng } from '@/core/rng';
import type { Weather } from '@/settings/gameSettings';
import type { SimState } from '@/sim/state';
import { browserIsPhone } from '@/ui/mobile/phone';
import { rainLevel } from '@/world/view/water3d';
import { Bolt3d } from './bolt3d';
import { fadeInFog } from './fadeInFog';
import { Rain3d } from './rain3d';
import { FLASH_DURATION, StormClock, flashLevel, type Strike } from './storm';
import { StormSound } from './stormSound';

const DROPS = 20000;
const DROPS_PHONE = 9000;

/** Le ciel et l'eau du lac : changent avec le temps, s'illuminent avec l'éclair. */
export interface WeatherTarget {
  setWeather(weather: Weather): void;
  setLightning(level: number, azimuth: number): void;
  /** Course « tempête » : ciel qui se couvre (0..1), nuages venant du relèvement `front` ; null = fini. */
  setStorm(level: number | null, front?: number): void;
}

interface Storm {
  rain: Rain3d;
  bolt: Bolt3d;
  clock: StormClock;
  sound: StormSound;
}

export class WeatherOverlay implements SceneOverlay {
  private readonly fogDensity = { value: 0 };
  private readonly forward = new THREE.Vector3();
  private storm: Storm | null = null;
  private strike: Strike | null = null;
  private racing = false;
  private sinceStrike = 0;
  /** Coups de tonnerre en route : temps restant et distance. */
  private thunders: { wait: number; distance: number }[] = [];
  /** « Réduire les animations » (réglage du système) : éclairs très adoucis. */
  private readonly flashScale = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.2 : 1;

  constructor(
    private readonly weather: Weather,
    private readonly seed: number,
    private readonly target: WeatherTarget,
  ) {}

  attach(ctx: RenderContext, _specs: BoatSpecs): void {
    fadeInFog(ctx.scene, this.fogDensity);
    if (this.weather === 'pluie') this.startStorm(ctx);
  }

  private startStorm(ctx: RenderContext): void {
    const rng = new Rng(this.seed).fork('orage');
    const phone = browserIsPhone();
    const storm: Storm = {
      rain: new Rain3d(rng.fork('gouttes'), phone ? DROPS_PHONE : DROPS),
      bolt: new Bolt3d(rng.fork('foudre')),
      clock: new StormClock(rng.fork('rythme')),
      sound: new StormSound(),
    };
    this.storm = storm;
    ctx.scene.add(storm.rain.mesh, storm.bolt.mesh);
  }

  /** Départ d'une course « tempête » : tout est préparé d'avance, pour ne pas saccader quand l'orage arrive. */
  private prepare(ctx: RenderContext): void {
    if (!this.storm) this.startStorm(ctx);
    this.target.setStorm(0.01, 0);
    void ctx.renderer.compileAsync(ctx.scene, ctx.camera).catch(() => undefined);
  }

  update(_boat: Readonly<BoatState>, state: Readonly<SimState>, frame: FrameInfo, ctx: RenderContext): void {
    const mist = state.regatta?.course === 'brume';
    const race = state.storm;
    const weather = mist ? 'brouillard' : race ? 'normal' : this.weather;
    this.target.setWeather(weather);
    if (race && !this.racing) this.prepare(ctx);
    this.racing = race !== null;
    this.target.setStorm(race ? race.sky : null, race?.seaFrom);
    const level = race ? rainLevel(race.sky) : this.weather === 'pluie' ? 1 : 0;
    // Temps normal : 0, les effets restent exactement comme sans météo.
    const fogged = race ? race.sky : weather !== 'normal' ? 1 : 0;
    this.fogDensity.value = fogged > 0 && ctx.scene.fog instanceof THREE.FogExp2 ? ctx.scene.fog.density * fogged : 0;
    const st = this.storm;
    if (!st) return;
    // Pas d'orage pendant la course « brume » : tout le monde court dans le même brouillard.
    const dry = mist || level <= 0;
    st.rain.mesh.visible = !dry;
    st.rain.setLevel(level);
    st.sound.setLevel(dry ? 0 : level);
    if (dry) {
      if (this.strike) this.target.setLightning(0, this.strike.azimuth);
      st.bolt.setLevel(0);
      this.strike = null;
      this.thunders = [];
      return;
    }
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
      this.target.setLightning(flash, this.strike.azimuth);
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
  }
}
