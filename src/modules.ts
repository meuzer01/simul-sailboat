/**
 * POINT D'ASSEMBLAGE : le seul fichier où l'on choisit quelle implémentation
 * de chaque contrat est utilisée. Chaque lot remplace ici son bouchon.
 */
import type { BoatView, ControlInput, SceneOverlay, UiLayer, WorldView } from '@/contracts';
import { Rng } from '@/core/rng';
import { placeFishingBoats, withFishingBoats, type FishingBoat } from '@/world/fishingBoats';
import { FishingBoatsView } from '@/world/view/fishingBoats3d';
import { WakeFoam } from '@/fx/wakeFoam';
import { TrackLines } from '@/fx/trackLines';
import { WaterContact } from '@/fx/waterContact';
import { Seagulls } from '@/fx/seagulls';
import { FIRST_265 } from '@/contracts';
import type { SimModules } from '@/sim/simulation';
import { GustyWind, SailboatPhysics } from '@/physics';
import { SilentPedagogy } from '@/stubs/silentPedagogy';
import { ReefAdvisor } from '@/pedagogy/reefAdvice';
import { First265View } from '@/boat/first265View';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { ForetOrientView } from '@/world/view/foretOrientView';
import { KeyboardInput } from '@/ui/keyboardInput';
import { DebugHud } from '@/ui/debugHud';
import { WindPanel } from '@/ui/wind/windPanel';
import { MiniMap } from '@/ui/miniMap';
import { ReefPanel } from '@/ui/reef/reefPanel';
import { TutorialOverlay } from '@/ui/tutorial/tutorialOverlay';
import { ResetConfirm } from '@/ui/reset/resetConfirm';
import { RegattaUi } from '@/ui/regatta/regattaUi';
import { RegattaLineView } from '@/regatta/view/regattaLineView';
import { REGATTA_COURSE, courseArea } from '@/regatta/course';
import { SailingTraffic, placeTraffic, withTraffic } from '@/traffic/sailingTraffic';
import { TrafficView } from '@/traffic/view/trafficView';

/** Bateaux de pêche tirés au hasard à partir de la graine (mêmes positions pour la physique et le rendu). */
const fleets = new Map<number, FishingBoat[]>();
export function fishingFleet(seed: number): FishingBoat[] {
  let fleet = fleets.get(seed);
  if (!fleet) {
    fleet = placeFishingBoats(getForetOrientLake(), new Rng(seed).fork('peche'));
    // Bateau comité de la régate : une barque de pêche au mouillage au bout de la ligne de départ.
    const c = REGATTA_COURSE.committee;
    fleet.push({ position: c.position, heading: c.heading, length: c.length, variant: 0, radius: c.length / 2 + 1.45 });
    fleets.set(seed, fleet);
  }
  return fleet;
}

/** Modules de simulation (sans DOM ni Three.js) : utilisables dans les tests. */
export function createSimModules(seed = 0): SimModules {
  // lot Univers : lac de la Forêt d'Orient, bateaux de pêche au mouillage comptés comme obstacles
  const fishing = fishingFleet(seed);
  const lake = withFishingBoats(getForetOrientLake(), fishing);
  // Autres voiliers (issue #6) : ils évitent le lac « avec pêcheurs » ; le joueur les voit en plus comme obstacles mobiles.
  const rng = new Rng(seed).fork('voiliers');
  // Demande de fab : les 10 voiliers restent sur le plan d'eau de la régate, pour couper souvent le parcours.
  const area = courseArea();
  const seeds = placeTraffic(lake, rng.fork('placement'), { avoid: fishing.map((f) => f.position), area });
  const traffic = new SailingTraffic(lake, seeds, rng.fork('circuits'), area);
  return {
    specs: FIRST_265, // lot Voilier
    world: withTraffic(lake, traffic),
    traffic,
    createWind: (initial, rng) => new GustyWind(initial, rng), // lot Physique
    physics: new SailboatPhysics(), // lot Physique
    pedagogy: new ReefAdvisor(new SilentPedagogy()), // lot Pédagogie/UI (conseils de ris)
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
}

export function createPresentationModules(seed = 0): PresentationModules {
  return {
    worldView: new ForetOrientView(getForetOrientLake(), new FishingBoatsView(fishingFleet(seed))), // lot Univers
    boatView: new First265View(), // lot Voilier
    overlays: [
      new WaterContact(), new WakeFoam(), new TrackLines(), new TrafficView(), new RegattaLineView(),
      // Mouettes (activées ou non dans le back-office /stats) : posées sur l'eau, et quelques vols en groupe.
      new Seagulls(getForetOrientLake(), seed, { avoid: fishingFleet(seed).map((f) => f.position) }),
    ],
    inputs: [new KeyboardInput()], // lot Pédagogie/UI
    ui: [new DebugHud(), new WindPanel(), new ReefPanel(), new MiniMap(getForetOrientLake(), fishingFleet(seed)), new RegattaUi(getForetOrientLake(), fishingFleet(seed)), new TutorialOverlay(), new ResetConfirm()], // lot Pédagogie/UI (tutoriel puis confirmation de R : l'aide ouverte garde la touche R)
  };
}
