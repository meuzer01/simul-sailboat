/**
 * Orchestrateur : possède l'état, la boucle et l'ORDRE d'exécution des modules.
 *
 * Pas fixe (fixedUpdate) :
 *   1. commandes en attente (SimCommand)
 *   2. vent.update → vent.sample(position du bateau)
 *   3. manœuvre automatique éventuelle, copie boat → prevBoat, puis physics.step (sauf naufrage), trafic
 *   4. collisions entre bateaux (calage ou naufrage), puis contre les pontons, et amarrage
 *   5. face au vent sans vitesse : détection
 *   6. pédagogie (si l'échéance PEDAGOGY_RATE_HZ est atteinte)
 *
 * Image (render) :
 *   1. entrées → controls
 *   2. interpolation prevBoat → boat
 *   3. vues 3D (monde, bateau), caméra, rendu
 *   4. UI
 */
import type { Radians, Seconds } from '@/core/units';
import { degToRad, kmhToMs, knotsToMs, msToKnots, lerp, lerpAngle, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import { Rng } from '@/core/rng';
import type { Vec2 } from '@/core/frame';
import { bearingToUnit } from '@/core/frame';
import { EventBus } from '@/core/events';
import { SimulationLoop, type LoopOptions } from '@/core/loop';
import type {
  BoatPhysics,
  CollisionEvent,
  BoatSpecs,
  BoatState,
  CommandSink,
  RegattaWind,
  Pedagogy,
  SimCommand,
  TrafficModel,
  WindModel,
  WindSample,
  WindSettings,
  WorldQuery,
  WreckState,
} from '@/contracts';
import {
  MAIN_LOWERED,
  allSailsDown,
  sailsOut,
  DEFAULT_ADVANCED_CONTROLS,
  PEDAGOGY_RATE_HZ,
  cloneBoatState,
  defaultControls,
  emptyTelemetry,
  randomInitialWind,
  startupWind,
  REGATTA_WIND,
} from '@/contracts';
import { Regatta } from '@/regatta/regatta';
import { DEFAULT_RACE_SPEED, type RaceSpeed } from '@/regatta/speed';
import { STORM, STORM_START_WIND, raceStorm } from '@/regatta/storm';
import { StormDamage } from '@/regatta/stormDamage';
import { LINE_CENTRE, type RegattaCourse } from '@/regatta/course';
import { courseFor, portesBuoys, type CourseId } from '@/regatta/gates';
import { hasStartProcedure } from '@/regatta/startProcedure';
import { PLACE_SPEED_KNOTS, sheetsFor, startPlacement } from '@/regatta/startPlacement';
import { engineAllowed } from '@/regatta/piers';
import { DockCollisions } from '@/collisions/dockCollisions';
import { BoatCollisions, hullObstacles, sailboatHull, type Hull } from '@/collisions/boatCollisions';
import { engineOff } from '@/physics/engine';
import { SpinnakerCrew } from '@/physics/spinnakerCrew';
import { Mooring } from './mooring';
import { InIronsDetector, InIronsRescue, chooseSide, jibFurled, leaningSide } from './inIrons';
import { DEFAULT_OPTIONS, FAST_SPEED_FACTOR, type SimOptions, type SimState, type StrandedState } from './state';

export interface SimModules {
  specs: BoatSpecs;
  world: WorldQuery;
  /** Fabrique du modèle de vent, à partir des réglages initiaux et d'un Rng dédié. */
  createWind(initial: WindSettings, rng: Rng): WindModel;
  physics: BoatPhysics;
  pedagogy: Pedagogy;
  /** Autres voiliers qui naviguent sur le lac (facultatif). */
  traffic?: TrafficModel;
  /** Barques de pêche au mouillage (facultatif) : obstacles pour les collisions. */
  fishing?: readonly { position: Vec2; heading: Radians; length: number }[];
}

export interface SimEvents {
  [key: string]: unknown;
  reset: { seed: number };
  windChanged: WindSettings;
  optionsChanged: SimState['options'];
  regatta: 'start' | 'stop';
  /** Choc avec un autre bateau ou un ponton. */
  collision: CollisionEvent;
  /** Échouage sur un haut-fond : partie finie. */
  stranded: StrandedState;
}

/** Tempête : spi affalé, l'équipage ne déroule que la moitié du génois (entier, il se déchirerait aussitôt). */
const STORM_JIB_FURL = 0.5;

export interface FrameHandler {
  (alpha: number, frameDt: Seconds, sim: Simulation): void;
}

export class Simulation implements CommandSink {
  readonly state: SimState;
  readonly events = new EventBus<SimEvents>();
  readonly loop: SimulationLoop;
  wind: WindModel;

  private rng: Rng;
  private commands: SimCommand[] = [];
  private nextPedagogyTime: Seconds = 0;
  private frameHandler: FrameHandler | null = null;
  private regatta: Regatta | null = null;
  /** Vent d'avant la régate, rendu à la fin. */
  private windBeforeRegatta: WindSettings | null = null;
  /** Déplacement d'avant la régate (×1 ou ×2), rendu à la fin. */
  private speedBeforeRegatta: number | null = null;
  /** Course « tempête » : vent du départ, temps écoulé (s, au rythme d'une course en ×2) depuis son arrivée et depuis son départ. */
  private stormPlan: { base: WindSettings; since: Seconds | null; after: Seconds | null; damage: StormDamage } | null = null;
  private readonly collisions: BoatCollisions;
  private readonly docks: DockCollisions;
  private readonly mooring: Mooring;
  /** Le lac vu par la physique du joueur : les pontons y sont traités par `docks`. */
  private readonly playerWorld: WorldQuery;
  private readonly trafficHull: Hull;
  private readonly inIrons = new InIronsDetector();
  private rescue: InIronsRescue | null = null;
  private readonly crew = new SpinnakerCrew();

  constructor(private readonly modules: SimModules, seed: number, loopOptions?: LoopOptions) {
    this.rng = new Rng(seed);
    const windSettings = startupWind(this.rng.fork('wind-initial'));
    this.wind = modules.createWind(windSettings, this.rng.fork('wind'));
    const boat = launch(modules.physics.createInitialState(modules.specs, modules.world));
    this.state = {
      seed,
      simTime: 0,
      paused: false,
      timeScale: 1,
      specs: modules.specs,
      windSettings: { ...windSettings },
      wind: this.sampleWind(boat.position, 0),
      controls: defaultControls(),
      boat,
      prevBoat: cloneBoatState(boat),
      telemetry: emptyTelemetry(),
      advice: [],
      options: { ...DEFAULT_OPTIONS },
      traffic: modules.traffic?.boats ?? [],
      regatta: null,
      windLocked: false,
      storm: null,
      spinnakerTorn: null,
      sailTorn: null,
      wreck: null,
      lastCollision: null,
      mooring: null,
      stranded: null,
      inIrons: null,
      rescue: null,
      engineNotice: null,
    };
    this.trafficHull = sailboatHull(modules.specs);
    this.collisions = new BoatCollisions(sailboatHull(modules.specs));
    this.playerWorld = modules.world.withoutDocks?.() ?? modules.world;
    this.docks = new DockCollisions(sailboatHull(modules.specs), this.playerWorld === modules.world ? [] : (modules.world.docks ?? []));
    this.mooring = new Mooring(modules.world.berths ?? []);
    this.loop = new SimulationLoop(
      {
        fixedUpdate: (dt, t) => this.fixedUpdate(dt, t),
        render: (alpha, frameDt) => this.frameHandler?.(alpha, frameDt, this),
      },
      loopOptions,
    );
  }

  /** Branche le rendu (appelé une fois par image par la boucle). */
  onFrame(handler: FrameHandler): void {
    this.frameHandler = handler;
  }

  dispatch(cmd: SimCommand): void {
    // Pause / vitesse : effet immédiat, sinon une pause empêcherait leur propre traitement.
    if (cmd.type === 'pause') return this.setPaused(cmd.paused ?? !this.state.paused);
    if (cmd.type === 'timeScale') {
      this.state.timeScale = Math.max(0, cmd.value);
      this.applyTimeScale();
      return;
    }
    if (cmd.type === 'rescue') return cmd.action === 'start' ? this.startRescue() : this.stopRescue();
    if (cmd.type === 'step') return this.loop.stepOnce();
    if (cmd.type === 'reef') {
      // Commande du bateau, comme une écoute : effet immédiat, même en pause.
      const sails = this.state.controls.sails;
      const target = cmd.value ?? (sails.mainReef ?? 0) + (cmd.delta ?? 0);
      sails.mainReef = Math.max(0, Math.min(MAIN_LOWERED, Math.round(target)));
      return;
    }
    if (cmd.type === 'spinnaker') {
      const s = this.state;
      if (s.wreck || s.stranded || s.rescue) return;
      // Déchiré, il ne se renvoie plus : on peut seulement l'affaler.
      if (s.spinnakerTorn !== null && !s.controls.sails.spinnaker?.up) return;
      this.crew.set(s.controls, cmd.up ?? !s.controls.sails.spinnaker?.up, s.telemetry.apparentWindAngle);
      return;
    }
    if (cmd.type === 'engine') return this.setEngine(cmd.on);
    if (cmd.type === 'regatta') return cmd.action === 'start' ? this.startRegatta(cmd.wind, cmd.course, cmd.speed) : this.stopRegatta();
    this.commands.push(cmd);
  }

  /** Démarre ou arrête le moteur, toujours au point mort. Interdit en régate (sauf le tour des ponts), et tant qu'une voile est sortie (fab). */
  private setEngine(on?: boolean): void {
    const s = this.state;
    const wanted = on ?? !s.controls.engine?.on;
    if (wanted && (!engineAllowed(s.regatta) || s.wreck || s.stranded || s.rescue)) return;
    const sails = sailsOut(s.controls.sails, s.boat.spinnaker?.hoist);
    if (wanted && sails.length > 0) {
      s.engineNotice = { kind: 'refuse', sails };
      return;
    }
    s.engineNotice = null;
    s.controls.engine = { ...engineOff(), on: wanted };
  }

  /** Moteur ou voiles, jamais les deux : ressortir une voile l'arrête. */
  private stopEngineUnderSail(): void {
    const s = this.state;
    if (!s.controls.engine?.on) return;
    const sails = sailsOut(s.controls.sails, s.boat.spinnaker?.hoist);
    if (sails.length === 0) return;
    s.controls.engine = engineOff();
    s.engineNotice = { kind: 'coupe', sails };
  }

  /** Moteur coupé net, sans le bruit de l'arrêt (nouvelle partie, départ de régate, naufrage). */
  private cutEngine(): void {
    this.state.engineNotice = null;
    delete this.state.controls.engine;
    delete this.state.boat.engine;
    delete this.state.prevBoat.engine;
  }

  /**
   * Lance une régate : vent verrouillé (celui de la semaine du challenge, ou
   * 30 km/h du Nord par défaut), déplacement choisi avant le départ et bloqué ensuite (×2, ou ×1 : temps convertis, speed.ts).
   */
  private startRegatta(wind?: RegattaWind, course: CourseId = 'classique', speed: RaceSpeed = DEFAULT_RACE_SPEED): void {
    const s = this.state;
    this.stopRescue();
    if (course === 'tempete') wind ??= STORM_START_WIND;
    // Près d'un ponton, un tour des ponts commence sans toucher au bateau : lancé voiles hautes, il irait au choc.
    const asIs = course === 'ponts' && !s.mooring && this.nearBerth();
    // Amarré, on ne pourrait pas repartir sans moteur : la course part du large.
    if (s.mooring) Object.assign(s.boat, launch(this.modules.physics.createInitialState(s.specs, this.modules.world)));
    this.unmoor();
    if (!this.regatta) {
      this.windBeforeRegatta = { ...this.wind.settings };
      this.speedBeforeRegatta = s.options.speedFactor;
    }
    this.regatta = new Regatta(courseFor(course), course, undefined, undefined, speed);
    this.modules.world.setRaceBuoys?.(course === 'portes' ? portesBuoys() : course === 'ponts' ? [] : null);
    s.regatta = this.regatta.state;
    s.windLocked = true;
    this.wind.setSettings(
      wind && Number.isFinite(wind.fromDeg) && Number.isFinite(wind.speedKmh)
        ? { ...REGATTA_WIND, meanFrom: degToRad(((wind.fromDeg % 360) + 360) % 360), meanSpeed: kmhToMs(wind.speedKmh) }
        : REGATTA_WIND,
    );
    s.windSettings = { ...this.wind.settings };
    this.events.emit('windChanged', s.windSettings);
    this.stormPlan = course === 'tempete' ? { base: { ...s.windSettings }, since: null, after: null, damage: new StormDamage() } : null;
    s.storm = this.stormPlan && raceStorm(null, null, this.stormPlan.base);
    this.mendSails();
    // Même départ pour tous : moteur coupé, voiles en l'air, spi dans son sac.
    if (!asIs) {
      this.cutEngine();
      this.stowSpinnaker();
      if (allSailsDown(s.controls.sails)) Object.assign(s.controls.sails, { mainReef: 0, jibFurl: 0 });
      if (hasStartProcedure(course)) this.placeAtStart(this.regatta.course);
      else beamReach(s.boat, this.wind.settings.meanFrom, LINE_CENTRE);
    }
    copyBoatState(s.boat, s.prevBoat);
    this.setSpeedFactor(speed);
    this.events.emit('regatta', 'start');
  }

  /** Essais en local (trialStart.ts) : régate déjà partie, voilier en route à l'endroit voulu. */
  trialRace(course: CourseId, wind: RegattaWind | undefined, position: Vec2, heading: number, marksDone = 0): void {
    this.stopRegatta();
    this.startRegatta(wind, course);
    this.regatta?.skipStart(this.state.simTime, marksDone);
    this.launchAt(position, heading);
  }

  private setSpeedFactor(factor: number): void {
    const o = this.state.options;
    if (o.speedFactor === factor) return;
    o.speedFactor = factor;
    this.events.emit('optionsChanged', o);
  }

  /** Procédure de départ : le voilier est posé à 90 m de la ligne, lancé vers elle, voiles réglées pour porter. */
  private placeAtStart(course: RegattaCourse): void {
    const s = this.state;
    const { meanFrom } = this.wind.settings;
    const others = [...s.traffic.map((b) => b.state.position), ...(this.modules.fishing ?? []).map((f) => f.position)];
    const { position, heading } = startPlacement(course, meanFrom, others, (p) => this.playerWorld.isNavigable(p, s.specs.draft));
    this.launchAt(position, heading);
  }

  /** Pose le voilier en route à ce cap, voiles réglées pour porter. */
  launchAt(position: Vec2, heading: number): void {
    const s = this.state;
    const { meanFrom, meanSpeed } = this.wind.settings;
    const u = bearingToUnit(heading);
    const v = knotsToMs(PLACE_SPEED_KNOTS);
    // Vent apparent dans le repère du bateau : le vent réel, plus celui de la vitesse (de face).
    const twa = wrapAnglePi(meanFrom - heading);
    const awa = Math.atan2(meanSpeed * Math.sin(twa), meanSpeed * Math.cos(twa) + v);
    const sheets = sheetsFor(s.specs, awa);
    Object.assign(s.controls, { rudder: 0 });
    Object.assign(s.controls.sails, { mainSheet: sheets.main, jibSheet: sheets.jib, jibFurl: 0 });
    // Voiles sous le vent, déjà à leur place.
    const lee = awa >= 0 ? -1 : 1;
    const angle = (id: 'main' | 'jib'): number => {
      const sail = s.specs.sails[id];
      return lee * Math.min(Math.abs(awa), lerp(sail.minSheetAngle, sail.maxSheetAngle, sheets[id]));
    };
    Object.assign(s.boat, {
      position, heading, velocity: { x: u.x * v, y: u.y * v },
      yawRate: 0, heel: 0, heelRate: 0, rudderAngle: 0, sailAngles: { main: angle('main'), jib: angle('jib') },
    });
    this.collisions.clear();
    copyBoatState(s.boat, s.prevBoat);
  }

  /** Vrai à moins de NEAR_BERTH mètres d'une place d'amarrage. */
  private nearBerth(): boolean {
    const p = this.state.boat.position;
    return (this.modules.world.berths ?? []).some((b) => Math.hypot(p.x - b.position.x, p.y - b.position.y) < NEAR_BERTH);
  }

  private unmoor(): void {
    this.mooring.clear();
    this.state.mooring = null;
  }

  /** Voiles neuves. */
  private mendSails(): void {
    delete this.state.boat.tornSails;
    delete this.state.prevBoat.tornSails;
    this.state.sailTorn = null;
  }

  /** Spi rangé d'un coup (nouvelle partie, départ de régate), génois rendu comme avant l'envoi. */
  private stowSpinnaker(): void {
    this.crew.stow(this.state.controls);
    delete this.state.boat.spinnaker;
    delete this.state.prevBoat.spinnaker;
    this.state.spinnakerTorn = null;
  }

  /** Fin de régate (abandon ou résultat fermé) : on rend le vent et le déplacement d'avant. */
  private stopRegatta(): void {
    if (!this.regatta) return;
    const s = this.state;
    this.regatta = null;
    this.modules.world.setRaceBuoys?.(null);
    s.regatta = null;
    s.windLocked = false;
    this.stormPlan = null;
    s.storm = null;
    this.mendSails();
    if (s.spinnakerTorn !== null) this.stowSpinnaker();
    if (this.windBeforeRegatta) {
      this.wind.setSettings(this.windBeforeRegatta);
      s.windSettings = { ...this.wind.settings };
      this.windBeforeRegatta = null;
      this.events.emit('windChanged', s.windSettings);
    }
    if (this.speedBeforeRegatta !== null) this.setSpeedFactor(this.speedBeforeRegatta);
    this.speedBeforeRegatta = null;
    this.events.emit('regatta', 'stop');
  }

  /** État du bateau interpolé pour le rendu (alpha ∈ [0,1]). */
  interpolatedBoat(alpha: number, out?: BoatState): BoatState {
    const a = this.state.prevBoat;
    const b = this.state.boat;
    const o = out ?? cloneBoatState(b);
    o.position.x = lerp(a.position.x, b.position.x, alpha);
    o.position.y = lerp(a.position.y, b.position.y, alpha);
    o.velocity.x = lerp(a.velocity.x, b.velocity.x, alpha);
    o.velocity.y = lerp(a.velocity.y, b.velocity.y, alpha);
    o.heading = wrapAngle2Pi(lerpAngle(a.heading, b.heading, alpha));
    o.yawRate = lerp(a.yawRate, b.yawRate, alpha);
    o.heel = lerp(a.heel, b.heel, alpha);
    o.heelRate = lerp(a.heelRate, b.heelRate, alpha);
    o.sailAngles.main = lerp(a.sailAngles.main, b.sailAngles.main, alpha);
    o.sailAngles.jib = lerp(a.sailAngles.jib, b.sailAngles.jib, alpha);
    copyTorn(b, o);
    o.rudderAngle = lerp(a.rudderAngle, b.rudderAngle, alpha);
    copySpinnaker(b, o);
    copyEngine(b, o);
    return o;
  }

  private setPaused(paused: boolean): void {
    this.state.paused = paused;
    this.applyTimeScale();
  }

  private applyTimeScale(): void {
    const s = this.state;
    this.loop.timeScale = s.paused ? 0 : s.timeScale * (s.rescue?.timeFactor ?? 1);
  }

  /** « Fais-moi la manœuvre » : le programme tient barre et écoutes jusqu'à ce que le bateau ait repris de la vitesse. */
  private startRescue(): void {
    const s = this.state;
    if (s.regatta || s.wreck || s.stranded || s.mooring || this.rescue) return;
    const boats = [...s.traffic.map((b) => b.state.position), ...(this.modules.fishing ?? []).map((b) => b.position)];
    const lean = leaningSide(s.telemetry.trueWindAngle, s.boat.yawRate);
    const side = chooseSide(lean, s.boat.position, s.wind.from, this.modules.world, s.specs.draft, boats);
    // Sous spi, on ne repart pas : l'équipage l'affale pendant la manœuvre.
    this.crew.set(s.controls, false, 0);
    this.crew.clear();
    this.cutEngine();
    this.rescue = new InIronsRescue(side, s.wind.speed);
    s.rescue = this.rescue.state;
    this.applyTimeScale();
  }

  private stopRescue(): void {
    if (!this.rescue) return;
    this.rescue = null;
    this.state.rescue = null;
    this.applyTimeScale();
  }

  /** Vent réel au point p, atténué par l'abri des rives quand le monde le fournit. */
  private sampleWind(p: Vec2, simTime: Seconds): WindSample {
    const raw = this.wind.sample(p, simTime);
    const shelter = this.modules.world.windShelter?.(p, raw.from) ?? 0;
    if (shelter <= 0) return raw;
    const k = 1 - Math.min(1, shelter);
    return { from: raw.from, speed: raw.speed * k, velocity: { x: raw.velocity.x * k, y: raw.velocity.y * k } };
  }

  private fixedUpdate(dt: Seconds, simTime: Seconds): void {
    this.applyCommands();
    const s = this.state;
    const m = this.modules;
    this.stepStorm(dt);

    this.wind.update(dt, simTime);
    s.wind = this.sampleWind(s.boat.position, simTime);

    copyBoatState(s.boat, s.prevBoat);
    // Naufrage ou échouage : le voilier ne bouge plus (partie finie).
    const over = s.wreck !== null || s.stranded !== null;
    if (over) {
      this.stopRescue();
      this.cutEngine();
    } else {
      if (!this.rescue) this.crew.step(s.controls, s.boat, dt, s.storm?.tearsSpinnaker ? STORM_JIB_FURL : 0);
      this.stopEngineUnderSail();
      if (this.rescue?.step(s.controls, s.boat, s.telemetry, dt)) this.stopRescue();
      s.telemetry = m.physics.step(s.boat, {
        dt,
        simTime,
        specs: m.specs,
        controls: s.controls,
        wind: s.wind,
        world: this.playerWorld,
        advanceFactor: s.options.speedFactor,
      });
      if (m.physics.stranded) this.strand(simTime);
    }
    m.traffic?.step({
      dt,
      simTime,
      windAt: (p) => this.sampleWind(p, simTime),
      player: s.boat,
      advanceFactor: s.options.speedFactor,
      regatta: s.regatta !== null,
      course: s.regatta?.course,
      meanWindFrom: this.wind.settings.meanFrom,
    });
    if (!s.wreck && !s.stranded) this.collide(dt, simTime);
    // Sans moteur (interdit en régate, sauf le tour des ponts), on n'aurait aucun moyen de repartir d'une place.
    if (!s.wreck && !s.stranded && engineAllowed(s.regatta)) this.moor(simTime);
    this.detectInIrons(dt, simTime);
    s.simTime = simTime + dt;
    this.regatta?.step(s.prevBoat.position, s.boat.position, simTime, s.simTime, s.mooring?.berth.id ?? null);

    if (s.simTime >= this.nextPedagogyTime) {
      this.nextPedagogyTime = s.simTime + 1 / PEDAGOGY_RATE_HZ;
      s.advice = m.pedagogy.evaluate({
        simTime: s.simTime,
        boat: s.boat,
        telemetry: s.telemetry,
        controls: s.controls,
        wind: s.wind,
        options: s.options,
      });
    }
  }

  /** Course « tempête » : elle arrive et repart selon la distance à la bouée Nord, et déchire les voiles mal gérées. */
  private stepStorm(dt: Seconds): void {
    const s = this.state;
    const plan = this.stormPlan;
    const race = this.regatta;
    if (!plan || !race) return;
    const index = race.course.marks.findIndex((m) => m.id === STORM.mark);
    const mark = race.course.marks[index]!.position;
    const distance = Math.hypot(s.boat.position.x - mark.x, s.boat.position.y - mark.y);
    const { phase, nextMark } = race.state;
    // Le temps continue d'évoluer après l'arrivée, tant que le joueur reste sur l'eau.
    // En ×1 tout dure deux fois plus longtemps : le scénario tombe au même endroit du parcours qu'en ×2.
    const pace = race.state.speed / FAST_SPEED_FACTOR;
    if (plan.since === null) {
      if (phase !== 'course' || nextMark !== index || distance > STORM.enter) return;
      plan.since = 0;
    } else plan.since += dt * pace;
    if (plan.after !== null) plan.after += dt * pace;
    else if ((nextMark > index || phase !== 'course') && distance >= STORM.leave) plan.after = 0;
    const now = raceStorm(plan.since, plan.after, plan.base);
    s.storm = now;
    this.wind.setSettings({ meanSpeed: now.meanSpeed, meanFrom: now.meanFrom });
    s.windSettings = { ...this.wind.settings };
    const spi = s.boat.spinnaker;
    if (now.tearsSpinnaker && spi && !spi.torn && spi.hoist > 0.3) {
      spi.torn = true;
      s.spinnakerTorn = s.simTime;
    }
    if (s.wreck || s.stranded) return;
    for (const id of ['main', 'jib'] as const) {
      const t = s.telemetry.sails[id];
      const cause = s.boat.tornSails?.[id] ? null : plan.damage.step(id, now.full, { luffing: t.luffing, area: t.effectiveArea }, s.controls.sails.jibFurl, dt);
      if (!cause) continue;
      s.boat.tornSails = { ...s.boat.tornSails, [id]: true };
      // Les deux voiles à quelques secondes d'écart : un seul message pour les deux.
      const both = s.sailTorn?.cause === cause && s.simTime - s.sailTorn.at < 5;
      s.sailTorn = { sail: both ? 'both' : id, cause, at: s.simTime };
    }
  }

  /** Pas en régate : on y attend souvent face au vent, et fab n'y veut aucun conseil de réglage. */
  private detectInIrons(dt: Seconds, simTime: Seconds): void {
    const s = this.state;
    // Au moteur, on se dégage sans les voiles : pas de fenêtre non plus.
    if (s.regatta || s.wreck || s.stranded || s.mooring || s.controls.engine?.on) {
      this.inIrons.clear();
      s.inIrons = null;
      return;
    }
    const hasSails = (s.controls.sails.mainReef ?? 0) < MAIN_LOWERED || !jibFurled(s.controls);
    s.inIrons = this.inIrons.step(s.telemetry, s.boat.yawRate, hasSails, simTime, dt);
  }

  /**
   * Échouage (demande de fab) : la quille s'est plantée dans la vase d'un haut-fond.
   * Le voilier reste sur place, la partie est finie ; en régate, la course est perdue.
   */
  private strand(simTime: Seconds): void {
    const s = this.state;
    const v = s.prevBoat.velocity;
    const bow = bearingToUnit(s.boat.heading);
    const half = s.specs.lengthOverall * 0.5 + 1; // la sonde d'étrave, un peu devant
    const bowPos = { x: s.boat.position.x + bow.x * half, y: s.boat.position.y + bow.y * half };
    s.stranded = {
      simTime,
      speedKnots: msToKnots(Math.hypot(v.x, v.y)),
      depth: Math.max(0, Math.min(s.specs.draft, this.modules.world.depthAt(bowPos))),
      draft: s.specs.draft,
    };
    s.boat.velocity = { x: 0, y: 0 };
    s.boat.yawRate = 0;
    s.telemetry = { ...s.telemetry, speedThroughWater: 0, leeway: 0, vmg: 0 };
    this.regatta?.noteStranding();
    this.events.emit('stranded', s.stranded);
  }

  private moor(simTime: Seconds): void {
    const s = this.state;
    this.mooring.step(s.boat, s.controls, simTime);
    s.mooring = this.mooring.state;
    if (s.mooring) s.telemetry = { ...s.telemetry, speedThroughWater: 0, leeway: 0, vmg: 0 };
  }

  /** Collisions avec les voiliers du trafic, les barques de pêche et les pontons (protocole de fab). */
  private collide(dt: Seconds, simTime: Seconds): void {
    const s = this.state;
    const obstacles = hullObstacles(s.traffic, this.trafficHull, this.modules.fishing ?? []);
    let ev = this.collisions.step(s.boat, obstacles, dt, simTime);
    if (ev?.outcome !== 'naufrage' && !s.mooring) ev = this.docks.step(s.boat, dt, simTime) ?? ev;
    if (!ev) return;
    s.lastCollision = ev;
    if (ev.outcome === 'naufrage') {
      const other = [...obstacles, ...(this.modules.world.docks ?? [])].find((o) => o.kind === ev.kind && o.index === ev.index)!;
      const wreck: WreckState = {
        ...ev,
        outcome: 'naufrage',
        playerHeading: s.boat.heading,
        playerPosition: { ...s.boat.position },
        otherHeading: other.heading,
        otherPosition: { ...other.position },
      };
      s.wreck = wreck;
      s.boat.velocity = { x: 0, y: 0 };
      s.boat.yawRate = 0;
      s.telemetry = { ...s.telemetry, speedThroughWater: 0, leeway: 0, vmg: 0 };
      if (ev.kind === 'voilier') this.modules.traffic?.sink?.(ev.index);
      this.regatta?.noteWreck();
    }
    this.events.emit('collision', ev);
  }

  private applyCommands(): void {
    const s = this.state;
    for (const cmd of this.commands.splice(0)) {
      switch (cmd.type) {
        case 'wind':
          if (s.windLocked) break; // régate : vent verrouillé
          this.wind.setSettings(cmd.patch);
          s.windSettings = { ...this.wind.settings };
          this.events.emit('windChanged', s.windSettings);
          break;
        case 'randomizeWind':
          if (s.windLocked) break;
          this.wind.setSettings(randomInitialWind(this.rng.fork(`wind-${s.simTime}`)));
          s.windSettings = { ...this.wind.settings };
          this.events.emit('windChanged', s.windSettings);
          break;
        case 'toggleOption':
        case 'options': {
          const patch = cmd.type === 'options' ? { ...cmd.patch } : togglePatch(s.options, cmd.option);
          // Régate : déplacement choisi avant le départ, bloqué pour que les temps restent comparables.
          if (this.regatta) delete patch.speedFactor;
          Object.assign(s.options, patch);
          if (s.options.advancedControls) s.controls.sails.advanced ??= { ...DEFAULT_ADVANCED_CONTROLS };
          else delete s.controls.sails.advanced;
          this.events.emit('optionsChanged', s.options);
          break;
        }
        case 'reset':
          s.boat = launch(this.modules.physics.createInitialState(this.modules.specs, this.modules.world));
          s.prevBoat = cloneBoatState(s.boat);
          s.controls = defaultControls();
          this.crew.clear();
          if (s.options.advancedControls) s.controls.sails.advanced = { ...DEFAULT_ADVANCED_CONTROLS };
          s.telemetry = emptyTelemetry();
          s.advice = [];
          this.state.spinnakerTorn = null;
          this.mendSails();
          this.regatta?.noteBoatReset();
          // Nouvelle partie après un naufrage : les bateaux coulés reviennent.
          s.wreck = null;
          s.lastCollision = null;
          s.stranded = null;
          s.inIrons = null;
          s.engineNotice = null;
          this.inIrons.clear();
          this.stopRescue();
          this.collisions.clear();
          this.docks.clear();
          this.unmoor();
          this.modules.traffic?.refloat?.();
          // Avant le premier signal, R remet le bateau à sa place de départ, près de la ligne.
          if (this.regatta?.state.phase === 'approche' && hasStartProcedure(this.regatta.state.course)) this.placeAtStart(this.regatta.course);
          this.events.emit('reset', { seed: s.seed });
          break;
        default:
          break;
      }
    }
  }
}

function copyBoatState(from: BoatState, to: BoatState): void {
  to.position.x = from.position.x;
  to.position.y = from.position.y;
  to.velocity.x = from.velocity.x;
  to.velocity.y = from.velocity.y;
  to.heading = from.heading;
  to.yawRate = from.yawRate;
  to.heel = from.heel;
  to.heelRate = from.heelRate;
  to.sailAngles.main = from.sailAngles.main;
  to.sailAngles.jib = from.sailAngles.jib;
  to.rudderAngle = from.rudderAngle;
  copySpinnaker(from, to);
  copyTorn(from, to);
  copyEngine(from, to);
}

function copyTorn(from: Readonly<BoatState>, to: BoatState): void {
  if (from.tornSails) to.tornSails = from.tornSails;
  else delete to.tornSails;
}

function copySpinnaker(from: Readonly<BoatState>, to: BoatState): void {
  if (!from.spinnaker) delete to.spinnaker;
  else to.spinnaker = Object.assign(to.spinnaker ?? { ...from.spinnaker }, from.spinnaker);
}

function copyEngine(from: Readonly<BoatState>, to: BoatState): void {
  if (!from.engine) delete to.engine;
  else to.engine = Object.assign(to.engine ?? { ...from.engine }, from.engine);
}

function togglePatch(o: Readonly<SimOptions>, key: keyof SimOptions): Partial<SimOptions> {
  if (key === 'speedFactor') return { speedFactor: o.speedFactor === 1 ? FAST_SPEED_FACTOR : 1 };
  return { [key]: !o[key] };
}

/**
 * Met le voilier au vent de travers (demande de fab, au lancement d'une
 * régate) : cap à 90° du vent moyen, du côté qui rapproche de la ligne de départ.
 * La vitesse est gardée (au moins START_SPEED_KNOTS), réorientée sur le
 * nouveau cap ; voiles passées sous le vent, barre droite, sans gîte.
 */
export function beamReach(boat: BoatState, windFrom: Radians, toward: Vec2): void {
  const a = wrapAngle2Pi(windFrom + Math.PI / 2);
  const b = wrapAngle2Pi(windFrom - Math.PI / 2);
  const d = { x: toward.x - boat.position.x, y: toward.y - boat.position.y };
  const ua = bearingToUnit(a);
  const ub = bearingToUnit(b);
  const heading = ua.x * d.x + ua.y * d.y >= ub.x * d.x + ub.y * d.y ? a : b;
  const u = heading === a ? ua : ub;
  const v = Math.max(Math.hypot(boat.velocity.x, boat.velocity.y), knotsToMs(START_SPEED_KNOTS));
  boat.heading = heading;
  boat.velocity = { x: u.x * v, y: u.y * v };
  boat.yawRate = 0;
  boat.heel = 0;
  boat.heelRate = 0;
  boat.rudderAngle = 0;
  // Vent venant de tribord (cap = vent − 90°) : voiles à bâbord (angle < 0).
  const lee = heading === b ? -1 : 1;
  boat.sailAngles.main = lee * Math.abs(boat.sailAngles.main);
  boat.sailAngles.jib = lee * Math.abs(boat.sailAngles.jib);
}

/** Vitesse au lancement du jeu et après R (demande de fab : sinon le voilier lofe d'un coup au départ). */
export const START_SPEED_KNOTS = 2;

/** Tour des ponts lancé à moins de cette distance (m) d'une place : le bateau reste comme il est. */
const NEAR_BERTH = 200;

/** Bateau déjà en route, droit devant, à START_SPEED_KNOTS. */
function launch(boat: BoatState): BoatState {
  const u = bearingToUnit(boat.heading);
  const v = knotsToMs(START_SPEED_KNOTS);
  boat.velocity = { x: u.x * v, y: u.y * v };
  return boat;
}
