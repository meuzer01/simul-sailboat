/**
 * POINT D'ASSEMBLAGE : le seul fichier où l'on choisit quelle implémentation
 * de chaque contrat est utilisée. Chaque lot remplace ici son bouchon.
 */
import type { BoatView, ControlInput, SceneOverlay, UiLayer, WorldView } from '@/contracts';
import { bearingToUnit, type Vec2 } from '@/core/frame';
import { Rng } from '@/core/rng';
import { degToRad } from '@/core/units';
import { placeFishingBoats, withFishingBoats, type FishingBoat } from '@/world/fishingBoats';
import { COMMITTEE_VARIANT, FishingBoatsView } from '@/world/view/fishingBoats3d';
import { WakeFoam } from '@/fx/wakeFoam';
import { TrackLines } from '@/fx/trackLines';
import { WaterContact } from '@/fx/waterContact';
import type { Ambiance, Weather } from '@/settings/gameSettings';
import { Seagulls } from '@/fx/seagulls';
import { WeatherOverlay } from '@/weather/weatherOverlay';
import { SoundOverlay } from '@/audio/soundOverlay';
import { FIRST_265 } from '@/contracts';
import type { SimModules } from '@/sim/simulation';
import { GustyWind, SailboatPhysics } from '@/physics';
import { SilentPedagogy } from '@/stubs/silentPedagogy';
import { ReefAdvisor } from '@/pedagogy/reefAdvice';
import { EngineAdvisor } from '@/pedagogy/engineAdvice';
import { SpinnakerAdvisor } from '@/pedagogy/spinnakerAdvice';
import { First265View } from '@/boat/first265View';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { ForetOrientView } from '@/world/view/foretOrientView';
import { KeyboardInput } from '@/ui/keyboardInput';
import { DebugHud } from '@/ui/debugHud';
import { WindPanel } from '@/ui/wind/windPanel';
import { MiniMap } from '@/ui/miniMap';
import { RaceInstruments } from '@/ui/raceInstruments/raceInstruments';
import { ReefPanel } from '@/ui/reef/reefPanel';
import { EngineNotice } from '@/ui/engine/engineNotice';
import { EnginePanel } from '@/ui/engine/enginePanel';
import { SpinnakerPanel } from '@/ui/spinnaker/spinnakerPanel';
import { TutorialOverlay } from '@/ui/tutorial/tutorialOverlay';
import { ResetConfirm } from '@/ui/reset/resetConfirm';
import { RegattaUi } from '@/ui/regatta/regattaUi';
import { RegattaLineView } from '@/regatta/view/regattaLineView';
import { CommitteeView } from '@/regatta/view/committeeView';
import { MarshalsView } from '@/regatta/view/marshalsView';
import { GATES } from '@/regatta/gates';
import { REGATTA_COURSE, courseArea } from '@/regatta/course';
import { SailingTraffic, placeTraffic } from '@/traffic/sailingTraffic';
import { GateTraffic } from '@/traffic/gateBoats';
import { GhostTraffic, type GhostModes } from '@/traffic/ghostBoat';
import { TRAFFIC_HULL_COLORS, TrafficView } from '@/traffic/view/trafficView';
import { SeaOverlay } from '@/sea/seaOverlay';
import type { BoatRide } from '@/sea/boatRide';
import { browserIsPhone } from '@/ui/mobile/phone';
import { DockShockFx } from '@/fx/dockShockFx';
import { BerthMarkers } from '@/fx/berthMarkers';
import { BERTHS } from '@/world/harbour';
import { MooringUi } from '@/ui/mooring/mooringUi';
import { WreckFx } from '@/fx/wreckFx';
import { CollisionUi } from '@/ui/collision/collisionUi';
import { StrandingUi } from '@/ui/stranding/strandingUi';
import { InIronsUi } from '@/ui/inIrons/inIronsUi';

/** Ni au ras d'une porte, ni autour de la porte Est (320 m avant, 130 m après), où croisent les voiliers gêneurs (gateBoats.ts). */
function clearOfGates(p: Vec2): boolean {
  const east = GATES[1]!;
  const u = bearingToUnit(degToRad(east.headingDeg));
  return GATES.every((g) => Math.hypot(p.x - g.centre.x, p.y - g.centre.y) > 120)
    && [-100, 100, 200, 300].every((d) => Math.hypot(p.x - east.centre.x + u.x * d, p.y - east.centre.y + u.y * d) > 190);
}

/** Bateaux de pêche tirés au hasard à partir de la graine (mêmes positions pour la physique et le rendu). */
const fleets = new Map<number, FishingBoat[]>();
export function fishingFleet(seed: number): FishingBoat[] {
  let fleet = fleets.get(seed);
  if (!fleet) {
    // Aucune barque sur le passage des portes (régate « portes »).
    fleet = placeFishingBoats(getForetOrientLake(), new Rng(seed).fork('peche'))
      .filter((b) => clearOfGates(b.position));
    // Bateau comité de la régate : une barque de pêche au mouillage au bout de la ligne de départ.
    const c = REGATTA_COURSE.committee;
    fleet.push({ position: c.position, heading: c.heading, length: c.length, variant: COMMITTEE_VARIANT, radius: c.length / 2 + 1.45 });
    fleets.set(seed, fleet);
  }
  return fleet;
}

/** Modules de simulation (sans DOM ni Three.js) : utilisables dans les tests. */
export function createSimModules(seed = 0, ghost: GhostModes = { normal: false, regatta: false }): SimModules {
  // lot Univers : lac de la Forêt d'Orient, bateaux de pêche au mouillage comptés comme obstacles
  const fishing = fishingFleet(seed);
  const lake = withFishingBoats(getForetOrientLake(), fishing);
  // Autres voiliers (issue #6) : ils évitent le lac « avec pêcheurs » ; le joueur les voit en plus comme obstacles mobiles.
  const rng = new Rng(seed).fork('voiliers');
  // Demande de fab : les 10 voiliers restent sur le plan d'eau de la régate, pour couper souvent le parcours.
  const area = courseArea();
  const seeds = placeTraffic(lake, rng.fork('placement'), { avoid: fishing.map((f) => f.position), area });
  // Régate « portes » : cinq voiliers gêneurs croisent devant et derrière la porte Est (demande de fab).
  const others = new GateTraffic(new SailingTraffic(lake, seeds, rng.fork('circuits'), area));
  // Voilier fantôme (demande de fab) : seulement s'il est activé dans le back-office.
  const traffic = ghost.normal || ghost.regatta ? new GhostTraffic(others, lake, rng.fork('fantome'), ghost) : others;
  return {
    specs: FIRST_265, // lot Voilier
    // Le joueur ne bute plus sur les bateaux comme sur une rive : les chocs avec les voiliers et les
    // barques passent par les collisions (src/collisions/, protocole calage / naufrage de fab).
    world: getForetOrientLake(),
    traffic,
    fishing,
    createWind: (initial, rng) => new GustyWind(initial, rng), // lot Physique
    physics: new SailboatPhysics(), // lot Physique
    pedagogy: new EngineAdvisor(new SpinnakerAdvisor(new ReefAdvisor(new SilentPedagogy()))), // lot Pédagogie/UI (conseils de ris, de spi et de moteur)
  };
}

/** Modules de présentation (navigateur). */
export interface PresentationModules {
  worldView: WorldView;
  boatView: BoatView;
  /** Surimpressions liées au bateau : écume, trace, ligne de cap ; et les autres voiliers du lac. */
  overlays: SceneOverlay[];
  inputs: ControlInput[];
  ui: UiLayer[];
  /** Mouvement du voilier dans la mer formée, suivi par la vue cockpit. */
  ride: BoatRide;
  /** Depuis l'accueil : referme l'aide de démarrage et ouvre la fenêtre Régate. */
  openRegatta: () => void;
}

export function createPresentationModules(seed = 0, ambiance: Ambiance = 'jour', weather: Weather = 'normal'): PresentationModules {
  const fishingView = new FishingBoatsView(fishingFleet(seed), ambiance);
  const boatView = new First265View(); // lot Voilier
  const trafficView = new TrafficView();
  // Naufrage après une collision : fait couler les deux bateaux (après leurs vues), gerbes et débris.
  const wreck = new WreckFx({
    player: () => boatView.object,
    sailboat: (id) => trafficView.objectFor(id),
    fishing: (i) => fishingView.objectsFor(i),
    hullColor: (kind, i) =>
      kind === 'voilier' ? TRAFFIC_HULL_COLORS[(trafficView.variantOf(i) ?? 0) % TRAFFIC_HULL_COLORS.length]! : 0xf2f2ee,
  });
  // Mouettes (activées ou non dans le back-office /stats) : posées sur l'eau, et quelques vols en groupe.
  const gulls = new Seagulls(getForetOrientLake(), seed, { avoid: fishingFleet(seed).map((f) => f.position) });
  // Mer formée (course « tempête », météo « forte pluie ») : bateaux qui tanguent, gerbes d'étrave.
  const sea = new SeaOverlay({
    player: () => boatView.object,
    sailboat: (id) => trafficView.objectFor(id),
    fishing: fishingFleet(seed).map((f, i) => ({ position: f.position, heading: f.heading, objects: () => fishingView.objectsFor(i) })),
  }, browserIsPhone(), weather === 'pluie');
  const regatta = new RegattaUi(getForetOrientLake(), fishingFleet(seed));
  const tutorial = new TutorialOverlay();
  const worldView = new ForetOrientView(getForetOrientLake(), fishingView, ambiance, weather); // lot Univers
  return {
    worldView,
    boatView,
    overlays: [
      new WaterContact(), new WakeFoam(), new TrackLines(), trafficView, new RegattaLineView(), new MarshalsView(),
      // Le bateau comité est la dernière barque de la flotte : le commissaire y est accroché (il tangue et coule avec elle).
      new CommitteeView(() => fishingView.objectsFor(fishingFleet(seed).length - 1)[0] ?? null),
      gulls, sea, wreck, new DockShockFx(), new BerthMarkers(BERTHS),
      // Brouillard ou forte pluie avec orage (back-office), brouillard de la course « brume ». En dernier : il voile dans la brume les effets déjà en place.
      new WeatherOverlay(weather, seed, worldView),
      // Vent, eau, voiles, mouettes, et le bouton du son (rien à l'image, donc sans effet sur la brume).
      new SoundOverlay(seed, gulls, sea),
    ],
    inputs: [new KeyboardInput()], // lot Pédagogie/UI
    ui: [new DebugHud(), new WindPanel(), new ReefPanel(), new SpinnakerPanel(), new EnginePanel(), new MooringUi(BERTHS), new EngineNotice(), new MiniMap(getForetOrientLake(), fishingFleet(seed)), new RaceInstruments(), regatta, new CollisionUi(), new StrandingUi(), new InIronsUi(), tutorial, new ResetConfirm()], // lot Pédagogie/UI (tutoriel puis confirmation de R : l'aide ouverte garde la touche R)
    ride: sea.ride,
    openRegatta: () => {
      tutorial.hide();
      // La fenêtre Régate retient si la simulation était en pause : on lui laisse voir une image après la reprise.
      requestAnimationFrame(() => requestAnimationFrame(() => regatta.show()));
    },
  };
}
