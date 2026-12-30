/**
 * WorldView du lac de la Forêt d'Orient : assemble ciel, terrain, eau,
 * végétation, villages, port et bouées.
 */
import * as THREE from 'three';
import type { FrameInfo, RenderContext, WindSample, WorldView } from '@/contracts';
import type { ForetOrientLake } from '../foretOrientLake';
import { TerrainModel } from './terrainModel';
import { buildTerrain } from './terrain3d';
import { LakeWater } from './water3d';
import { SkyAndLight } from './sky3d';
import { buildScatter } from './scatter3d';
import { buildNauticalBases } from './bases3d';
import { buildPort } from './port3d';
import { breakwaterShape, breakwaterWaterline, buildBreakwater } from './breakwater3d';
import { Buoys3d } from './buoys3d';
import { createShoreFoam } from '@/fx/shoreFoam';
import { browserIsPhone } from '@/ui/mobile/phone';
import type { Ambiance, Weather } from '@/settings/gameSettings';
import type { FishingBoatsView } from './fishingBoats3d';

export class ForetOrientView implements WorldView {
  private readonly root = new THREE.Group();
  /** Ciel affiché, et ceux déjà construits (un par météo rencontrée). */
  private sky: SkyAndLight | null = null;
  private readonly skies = new Map<Weather, SkyAndLight>();
  private ctx: RenderContext | null = null;
  private shown: Weather;
  private water: LakeWater | null = null;
  private buoys: Buoys3d | null = null;
  private foam: ReturnType<typeof createShoreFoam> | null = null;
  private time = 0;
  private stormy = false;

  constructor(
    private readonly lake: ForetOrientLake,
    readonly fishing: FishingBoatsView | null = null,
    private readonly ambiance: Ambiance = 'jour',
    private readonly weather: Weather = 'normal',
  ) {
    this.shown = weather;
    this.root.name = 'foret-d-orient';
  }

  attach(ctx: RenderContext): void {
    const t0 = performance.now();
    this.ctx = ctx;
    this.sky = new SkyAndLight(this.ambiance, this.weather);
    this.skies.set(this.weather, this.sky);
    const lights = this.sky.attach(ctx);

    const model = new TerrainModel(this.lake);
    const terrain = buildTerrain(model);
    this.water = new LakeWater(this.lake, this.sky.sunDir, this.sky.mood, this.ambiance, this.weather);
    this.buoys = new Buoys3d(this.lake.buoys);

    const breakwater = breakwaterShape();
    this.foam = createShoreFoam(breakwaterWaterline(breakwater));

    this.root.add(terrain.group, this.water.mesh, buildScatter(model, terrain.heightAt), buildPort(terrain.heightAt, buildBreakwater(breakwater)), this.foam.mesh, buildNauticalBases(terrain.heightAt, (p) => model.inland(p)), this.buoys.group);
    if (this.fishing) this.root.add(this.fishing.group);
    ctx.scene.add(this.root, ...lights);
    console.info(`[univers] lac de la Forêt d'Orient construit en ${Math.round(performance.now() - t0)} ms`);
  }

  update(frame: FrameInfo, ctx: RenderContext, wind: Readonly<WindSample>): void {
    // Horloge propre (temps réel) : l'eau et les bouées bougent même en pause.
    this.time += frame.frameDt;
    this.sky?.update(ctx.camera, frame.frameDt);
    this.water?.update(frame.frameDt, wind, ctx.camera.position);
    this.buoys?.setRaceBuoys(this.lake.raceBuoys);
    this.buoys?.update(this.time);
    if (this.foam) this.foam.material.uniforms.uTime!.value = this.time;
    this.fishing?.update(this.time);
  }

  /** Change le temps en cours de partie (course « brume ») : ciel, lumière, brume et eau. */
  setWeather(weather: Weather): void {
    if (weather === this.shown || !this.ctx || !this.sky) return;
    this.shown = weather;
    const { scene } = this.ctx;
    scene.remove(...this.sky.objects);
    let sky = this.skies.get(weather);
    if (sky) sky.apply(scene);
    else {
      sky = new SkyAndLight(this.ambiance, weather, this.weather === 'normal');
      sky.attach(this.ctx);
      this.skies.set(weather, sky);
    }
    scene.add(...sky.objects);
    this.sky = sky;
    this.water?.setWeather(sky.mood, this.ambiance, weather);
  }

  /** Course « tempête » : couvre peu à peu le beau temps (`level` 0..1), nuages venant du relèvement `front` ; null = c'est fini. */
  setStorm(level: number | null, front = 0): void {
    if (level === null) {
      if (!this.stormy) return;
      this.stormy = false;
      this.sky?.setCover(0, front);
      this.water?.endStorm();
      return;
    }
    if (!this.sky) return;
    this.stormy = true;
    this.sky.setCover(level, front);
    this.water?.setStorm(level, this.sky.storm, this.ambiance, browserIsPhone() ? 96 : 160);
  }

  /** Éclair (météo) : `level` 0..1, `azimuth` = relèvement compas de l'éclair (rad). */
  setLightning(level: number, azimuth: number): void {
    this.sky?.setLightning(level, azimuth);
    this.water?.setLightning(level);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        mesh.geometry.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mats.forEach((m) => m.dispose());
      }
    });
    this.skies.forEach((s) => s.dispose());
    this.water?.dispose();
    this.buoys?.dispose();
    this.fishing?.dispose();
  }
}
