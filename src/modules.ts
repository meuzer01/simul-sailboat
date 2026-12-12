/**
 * POINT D'ASSEMBLAGE : le seul fichier où l'on choisit quelle implémentation
 * de chaque contrat est utilisée. Chaque lot remplace ici son bouchon.
 */
import type { BoatView, ControlInput, UiLayer, WorldView } from '@/contracts';
import { FIRST_265 } from '@/contracts';
import type { SimModules } from '@/sim/simulation';
import { SteadyWind } from '@/stubs/steadyWind';
import { KinematicPhysics } from '@/stubs/kinematicPhysics';
import { SilentPedagogy } from '@/stubs/silentPedagogy';
import { First265View } from '@/boat/first265View';
import { getForetOrientLake } from '@/world/foretOrientLake';
import { ForetOrientView } from '@/world/view/foretOrientView';
import { KeyboardInput } from '@/ui/keyboardInput';
import { DebugHud } from '@/ui/debugHud';

/** Modules de simulation (sans DOM ni Three.js) : utilisables dans les tests. */
export function createSimModules(): SimModules {
  return {
    specs: FIRST_265, // lot Voilier
    world: getForetOrientLake(), // lot Univers : lac de la Forêt d'Orient
    createWind: (initial) => new SteadyWind(initial), // lot Physique
    physics: new KinematicPhysics(), // lot Physique
    pedagogy: new SilentPedagogy(), // lot Pédagogie/UI
  };
}

/** Modules de présentation (navigateur). */
export interface PresentationModules {
  worldView: WorldView;
  boatView: BoatView;
  inputs: ControlInput[];
  ui: UiLayer[];
}

export function createPresentationModules(): PresentationModules {
  return {
    worldView: new ForetOrientView(getForetOrientLake()), // lot Univers
    boatView: new First265View(), // lot Voilier
    inputs: [new KeyboardInput()], // lot Pédagogie/UI
    ui: [new DebugHud()], // lot Pédagogie/UI
  };
}
