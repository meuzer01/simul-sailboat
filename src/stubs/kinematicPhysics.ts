import type { BoatPhysics, BoatSpecs, BoatState, BoatTelemetry, PhysicsStepInput, WorldQuery } from '@/contracts';
import { emptyTelemetry, pointOfSailFromTwa } from '@/contracts';
import { relativeWindAngle } from '@/core/frame';
import { lerp, wrapAngle2Pi } from '@/core/units';

/**
 * BOUCHON : AUCUNE physique réelle. Le bateau reste sur place ; la barre le fait
 * pivoter et les écoutes orientent les voiles côté sous le vent. Sert uniquement
 * à vérifier la chaîne entrées → état → rendu.
 */
export class KinematicPhysics implements BoatPhysics {
  createInitialState(_specs: BoatSpecs, world: WorldQuery): BoatState {
    return {
      position: { ...world.spawn.position },
      velocity: { x: 0, y: 0 },
      heading: world.spawn.heading,
      yawRate: 0,
      heel: 0,
      heelRate: 0,
      sailAngles: { main: 0, jib: 0 },
      rudderAngle: 0,
    };
  }

  step(state: BoatState, input: PhysicsStepInput): BoatTelemetry {
    const { dt, specs, controls, wind } = input;
    state.rudderAngle = controls.rudder * specs.maxRudderAngle;
    state.yawRate = controls.rudder * 0.3;
    state.heading = wrapAngle2Pi(state.heading + state.yawRate * dt);

    const twa = relativeWindAngle(wind.from, state.heading);
    const leeSide = twa >= 0 ? -1 : 1; // les voiles partent du côté opposé au vent
    const main = specs.sails.main;
    const jib = specs.sails.jib;
    state.sailAngles.main = leeSide * lerp(main.minSheetAngle, main.maxSheetAngle, controls.sails.mainSheet);
    state.sailAngles.jib = leeSide * lerp(jib.minSheetAngle, jib.maxSheetAngle, controls.sails.jibSheet);

    const t = emptyTelemetry();
    t.trueWindSpeed = t.apparentWindSpeed = wind.speed;
    t.trueWindAngle = t.apparentWindAngle = twa;
    t.pointOfSail = pointOfSailFromTwa(twa);
    t.tack = twa >= 0 ? 'tribord' : 'babord';
    return t;
  }
}
