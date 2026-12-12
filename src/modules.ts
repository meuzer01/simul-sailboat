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
import { FIRST_265 } from '@/contracts';
import type { SimModules } from '@/sim/simulation';
import { GustyWind, SailboatPhysics } from '@/physics';
import { SilentPedagogy } from '@/stubs/silentPedagogy';
import { First265View } from '@/boat/first265View';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { ForetOrientView } from '@/world/view/foretOrientView';
import { KeyboardInput } from '@/ui/keyboardInput';
import { DebugHud } from '@/ui/debugHud';
import { WindPanel } from '@/ui/wind/windPanel';
import { MiniMap } from '@/ui/miniMap';

/** Bateaux de pêche tirés au hasard à partir de la graine (mêmes positions pour la physique et le rendu). */
const fleets = new Map<number, FishingBoat[]>();
export function fishingFleet(seed: number): FishingBoat[] {
  let fleet = fleets.get(seed);
  if (!fleet) {
    fleet = placeFishingBoats(getForetOrientLake(), new Rng(seed).fork('peche'));
    fleets.set(seed, fleet);
  }
  return fleet;
}

/** Modules de simulation (sans DOM ni Three.js) : utilisables dans les tests. */
export function createSimModules(seed = 0): SimModules {
  return {
    specs: FIRST_265, // lot Voilier
    // lot Univers : lac de la Forêt d'Orient, bateaux de pêche au mouillage comptés comme obstacles
    world: withFishingBoats(getForetOrientLake(), fishingFleet(seed)),
    createWind: (initial, rng) => new GustyWind(initial, rng), // lot Physique
    physics: new SailboatPhysics(), // lot Physique
    pedagogy: new SilentPedagogy(), // lot Pédagogie/UI
  };
}

/** Modules de présentation (navigateur). */
export interface PresentationModules {
  worldView: WorldView;
  boatView: BoatView;
  /** Surimpressions liées au bateau : écume, trace, ligne de cap. */
  overlays: SceneOverlay[];
  inputs: ControlInput[];
  ui: UiLayer[];
}

export function createPresentationModules(seed = 0): PresentationModules {
  return {
    worldView: new ForetOrientView(getForetOrientLake(), new FishingBoatsView(fishingFleet(seed))), // lot Univers
    boatView: new First265View(), // lot Voilier
    overlays: [new WaterContact(), new WakeFoam(), new TrackLines()],
    inputs: [new KeyboardInput()], // lot Pédagogie/UI
    ui: [new DebugHud(), new WindPanel(), new MiniMap(getForetOrientLake(), fishingFleet(seed))], // lot Pédagogie/UI
  };
}
