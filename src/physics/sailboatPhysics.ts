/**
 * PHYSIQUE du voilier (lot « Physique ») : modèle à 4 degrés de liberté
 * (avance, dérive latérale, lacet, gîte), intégré à pas fixe.
 *
 * Chaîne de calcul d'un pas, dans l'ordre :
 *  1. Vent apparent = vent réel − vitesse du bateau.
 *  2. Voiles : l'écoute fixe un angle MAXIMAL ; la voile s'ouvre jusqu'à cet angle
 *     ou jusqu'à se mettre dans le lit du vent (elle faseye alors). Le côté de la
 *     voile suit l'amure (virement, empannage avec un peu de « sur la panne »).
 *  3. Efforts des voiles (portance/traînée selon l'incidence, décrochage, faseyement),
 *     réduits par la gîte (cos²φ). Penons déduits de l'incidence.
 *  4. Efforts de l'eau : résistance de carène (frottement + vague, mur de la
 *     vitesse de carène), quille (anti-dérive → angle de dérive), safran.
 *  5. Équations du mouvement en repère bateau, gîte (moment de chavirement
 *     contre moment de redressement), lacet (barre, équilibre voilure/carène).
 *  6. Échouage : si la position n'est plus navigable, le bateau s'arrête.
 */
import type {
  BoatControls,
  BoatPhysics,
  BoatSpecs,
  BoatState,
  BoatTelemetry,
  PhysicsStepInput,
  SailId,
  SailTelemetry,
  TelltaleReading,
  WorldQuery,
} from '@/contracts';
import { MAIN_LOWERED, mainReefEffect, pointOfSailFromTwa } from '@/contracts';
import { bearingToUnit, boatToWorld, dot, relativeWindAngle, worldToBoat, windVectorToFrom } from '@/core/frame';
import type { Radians } from '@/core/units';
import { AIR_DENSITY, FRESH_WATER_DENSITY, GRAVITY, clamp, lerp, wrapAngle2Pi, wrapAnglePi } from '@/core/units';
import { TORN_POWER } from '@/regatta/stormDamage';
import { foilForce } from './foil';
import { stepEngine } from './engine';
import { stepSpinnaker } from './spinnaker';
import { FIRST_265_PHYSICS, type PhysicsParams, type SailAeroParams } from './params';


/** Réglages avancés effectifs (valeurs neutres quand l'option est désactivée). */
interface TrimEffects {
  /** Décalage du point d'écoute de GV (rad, + = vers le vent). */
  travellerShift: Radians;
  /** Multiplicateur de CLmax (vrillage, creux). */
  mainPower: number;
  /** Décalage de l'angle de décrochage de la GV (rad). */
  mainStallShift: Radians;
}

/** Détail des efforts du dernier pas, pour les tests et le débogage (lecture seule). */
export interface PhysicsDebug {
  driveForce: number;
  sideForce: number;
  heelingMoment: number;
  rightingMoment: number;
  hullResistance: number;
  rudderForce: number;
  yawMoment: number;
}

export class SailboatPhysics implements BoatPhysics {
  /** Vrai si le bateau a touché le fond ou la rive au dernier pas. */
  grounded = false;
  /** Vrai si l'arrêt du dernier pas est un échouage sur le fond (vase), pas un ouvrage. */
  stranded = false;
  readonly debug: PhysicsDebug = {
    driveForce: 0,
    sideForce: 0,
    heelingMoment: 0,
    rightingMoment: 0,
    hullResistance: 0,
    rudderForce: 0,
    yawMoment: 0,
  };

  constructor(readonly params: PhysicsParams = FIRST_265_PHYSICS) {}

  createInitialState(_specs: BoatSpecs, world: WorldQuery): BoatState {
    this.grounded = false;
    this.stranded = false;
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
    const P = this.params;
    const { dt, specs, controls, wind, world } = input;
    const mass = specs.displacement;
    const heading = state.heading;

    // --- 1. Vitesses en repère bateau, vent réel et apparent ---
    const vb = worldToBoat(state.velocity, heading);
    let u = vb.fwd;
    let v = vb.stbd;
    let r = state.yawRate;

    const airRel = { x: wind.velocity.x - state.velocity.x, y: wind.velocity.y - state.velocity.y };
    const aw = windVectorToFrom(airRel);
    const awa = aw.speed > 1e-6 ? relativeWindAngle(aw.from, heading) : 0;
    const twa = relativeWindAngle(wind.from, heading);
    // Écoulement de l'air par rapport au bateau, repère bateau (où l'air VA).
    const air = worldToBoat(airRel, heading);

    // --- 2. Barre (mèche à vitesse limitée) ---
    const rudderTarget = clamp(controls.rudder, -1, 1) * specs.maxRudderAngle;
    state.rudderAngle += clamp(rudderTarget - state.rudderAngle, -P.rudder.rate * dt, P.rudder.rate * dt);

    // --- 3. Voiles ---
    const trim = trimEffects(controls);
    // Ris de GV : moins de toile, centre vélique plus bas, bordure un peu plus courte.
    const reef = mainReefEffect(specs.geometry, clamp(Math.round(controls.sails.mainReef ?? 0), 0, MAIN_LOWERED));
    const heelFactor = Math.cos(state.heel) ** 2;
    let fx = 0;
    let fy = 0;
    let yawM = 0;
    let heelM = 0;
    const sails = {} as Record<SailId, SailTelemetry>;
    let jibLoad = 0;
    // Le génois d'abord : sa déviation du vent agit sur la GV.
    for (const id of ['jib', 'main'] as const) {
      const sp = P.sails[id];
      const spec = specs.sails[id];
      let area = spec.area * heelFactor;
      if (id === 'jib') {
        area *= clamp(1 - controls.sails.jibFurl, 0, 1);
        const blank = clamp((Math.abs(awa) - P.blanketStart) / (Math.PI - P.blanketStart), 0, 1);
        area *= lerp(1, P.blanketMin, blank);
        // Derrière le spi, le génois ne reçoit presque plus d'air.
        area *= 1 - 0.7 * (state.spinnaker?.hoist ?? 0);
      } else {
        area *= reef.areaRatio;
      }
      if (state.tornSails?.[id]) area *= TORN_POWER;
      const sheet = id === 'main' ? controls.sails.mainSheet : controls.sails.jibSheet;
      let limit = lerp(spec.minSheetAngle, spec.maxSheetAngle, clamp(sheet, 0, 1));
      if (id === 'main') limit = Math.max(0, limit - trim.travellerShift);
      state.sailAngles[id] = this.sailAngle(state.sailAngles[id], limit, awa, dt);

      const foil =
        id === 'main'
          ? { ...sp.foil, clMax: sp.foil.clMax * trim.mainPower, alphaStall: sp.foil.alphaStall + trim.mainStallShift }
          : sp.foil;
      const shift = id === 'main' ? P.jibDownwash * jibLoad : 0;
      const f = foilForce(air.fwd, air.stbd, state.sailAngles[id], AIR_DENSITY, area, foil, shift);
      if (id === 'jib') jibLoad = clamp(f.lift / (0.5 * AIR_DENSITY * aw.speed ** 2 * spec.area * sp.foil.clMax + 1e-9), 0, 1);

      // Centre d'effort : 40 % de la corde depuis le point d'amure, voile orientée ; décalé par la gîte.
      const spr = id === 'main' && reef.areaRatio < 1 ? { ...sp, chord: sp.chord * reef.chordRatio, ceHeight: sp.ceHeight - reef.ceDrop } : sp;
      const ce = ceOf(spr, state.sailAngles[id], state.heel);
      fx += f.fx;
      fy += f.fy;
      yawM += ce.x * f.fy - ce.y * f.fx;
      heelM += f.fy * spr.ceHeight * Math.cos(state.heel);

      const alphaAbs = Math.max(0, Math.abs(f.alpha) - shift);
      sails[id] = {
        angleOfAttack: alphaAbs,
        luffing: area > 0 ? clamp(1 - alphaAbs / sp.luffAlpha, 0, 1) : 0,
        telltales: area > 0 ? telltales(alphaAbs, sp, id === 'main' ? trim.mainStallShift : 0) : { windward: 0, leeward: 0 },
        lift: f.lift,
        drag: f.drag,
        effectiveArea: area,
      };
    }

    // Spi : effort propre, tiré des coefficients de l'ORC (voir spinnaker.ts).
    const spi = stepSpinnaker(state, controls, air, awa, P.sails.main.tackX, dt);
    fx += spi.fx;
    fy += spi.fy;
    yawM += spi.yawMoment;
    heelM += spi.heelMoment;

    // Fardage (coque, mât, haubans) : traînée dans le sens du vent apparent.
    const qa = 0.5 * AIR_DENSITY * aw.speed;
    fx += qa * P.hull.windageCdA * air.fwd;
    fy += qa * P.hull.windageCdA * air.stbd;
    heelM += qa * P.hull.windageCdA * air.stbd * P.hull.windageHeight;

    const aeroFx = fx;
    const aeroFy = fy;

    // Moteur : poussée de l'hélice dans l'axe, et eau soufflée sur le safran.
    const engine = stepEngine(state, controls, u, dt);
    fx += engine.thrust;

    // --- 4. Eau : carène, quille, safran ---
    const speed = Math.hypot(u, v);
    const lwl = specs.waterlineLength;
    // Simulateur « plus vivant » (demande de fab) : le mur de vague est repoussé de la vitesse
    // de carène réelle (~6,6 nds) à ~9 nds, comme si la flottaison était plus longue.
    const fn = Math.abs(u) / Math.sqrt(GRAVITY * lwl * P.hull.speedBoost ** 2);
    const friction = 0.5 * FRESH_WATER_DENSITY * P.hull.wettedArea * P.hull.frictionCoef * u * u;
    const waves = P.hull.waveCoef * mass * GRAVITY * fn ** P.hull.waveExponent;
    const hullRes = (friction + waves) * (1 + P.hull.heelDrag * Math.sin(state.heel) ** 2);
    fx -= Math.sign(u) * hullRes;

    // Quille + carène : profil fixe dans l'axe. L'eau arrive avec la vitesse opposée à celle du bateau.
    const k = foilForce(-u, -(v + r * P.keel.x), 0, FRESH_WATER_DENSITY, P.keel.area * Math.cos(state.heel), P.keel.foil);
    fx += k.fx;
    fy += k.fy;
    yawM += P.keel.x * k.fy;
    heelM -= k.fy * P.keel.depth;

    // Safran : barre +1 → bord de fuite à tribord → l'arrière part à bâbord → le bateau tourne vers tribord.
    const rd = foilForce(-(u + engine.wash), -(v + r * P.rudder.x), state.rudderAngle, FRESH_WATER_DENSITY, P.rudder.area, P.rudder.foil);
    fx += rd.fx;
    fy += rd.fy;
    yawM += P.rudder.x * rd.fy;

    // Amortissement du lacet par la carène.
    yawM -= (P.hull.yawDamp0 + P.hull.yawDampV * speed) * r + P.hull.yawDampQ * r * Math.abs(r);

    // --- 5. Équations du mouvement (Euler semi-implicite) ---
    const mx = mass * (1 + P.hull.addedMassSurge);
    const my = mass * (1 + P.hull.addedMassSway);
    const iz = mass * P.hull.yawRadius ** 2;
    u += dt * (fx / mx + v * r);
    v += dt * (fy / my - u * r);
    r += (dt * yawM) / iz;
    const heading2 = wrapAngle2Pi(heading + r * dt);

    // Gîte : I·φ'' = M_chavirement − Δ·g·GM·sin φ − c·φ'
    const ix = mass * P.hull.rollRadius ** 2;
    const kRoll = mass * GRAVITY * P.stability.gm;
    const righting = kRoll * Math.sin(state.heel);
    const cRoll = 2 * P.stability.rollDamping * Math.sqrt(kRoll * ix);
    state.heelRate += (dt * (heelM - righting - cRoll * state.heelRate)) / ix;
    state.heel += state.heelRate * dt;
    if (Math.abs(state.heel) > P.stability.maxHeel) {
      state.heel = Math.sign(state.heel) * P.stability.maxHeel;
      state.heelRate = 0;
    }

    state.heading = heading2;
    state.yawRate = r;
    const vel = boatToWorld(u, v, heading2);
    // Facteur de déplacement (option d'affichage « vitesse ×2 ») : seule la distance parcourue change.
    const adv = input.advanceFactor ?? 1;
    const next = { x: state.position.x + vel.x * dt * adv, y: state.position.y + vel.y * dt * adv };

    // --- 6. Échouage ---
    // On sonde le centre ET l'étrave : le bateau s'arrête quand l'avant touche. En marche arrière,
    // c'est le tableau arrière qui peut buter contre un ouvrage, et l'étrave a le droit de se dégager.
    const astern = u < 0;
    const bowDir = bearingToUnit(heading2);
    // Hystérésis : une fois échoué, il faut 1 m d'eau libre devant l'étrave pour repartir.
    const reach = specs.lengthOverall * 0.5 + (this.grounded ? 1 : 0);
    const bow = { x: next.x + bowDir.x * reach, y: next.y + bowDir.y * reach };
    const half = specs.lengthOverall * 0.5;
    const stern = { x: next.x - bowDir.x * half, y: next.y - bowDir.y * half };
    const clear = astern ? world.depthAt(stern) > 0 : world.isNavigable(bow, specs.draft);
    if (world.isNavigable(next, specs.draft) && clear) {
      state.position = next;
      state.velocity = vel;
      this.grounded = false;
      this.stranded = false;
    } else {
      // On reste sur place, l'élan est perdu ; le bateau peut encore pivoter (ou reculer) et repartir.
      state.velocity = { x: 0, y: 0 };
      this.grounded = true;
      // Haut-fond : de l'eau aux deux sondes, mais pas assez pour la quille.
      // Une sonde à sec (≤ 0) = ouvrage (digue, ponton) ou terre : simple arrêt.
      this.stranded = world.depthAt(next) > 0 && world.depthAt(astern ? stern : bow) > 0;
    }

    Object.assign(this.debug, {
      driveForce: aeroFx,
      sideForce: aeroFy,
      heelingMoment: heelM,
      rightingMoment: righting,
      hullResistance: hullRes,
      rudderForce: rd.fy,
      yawMoment: yawM,
    });

    // --- Télémétrie ---
    const after = worldToBoat(state.velocity, state.heading);
    const sp = Math.hypot(after.fwd, after.stbd);
    return {
      trueWindSpeed: wind.speed,
      trueWindAngle: twa,
      apparentWindSpeed: aw.speed,
      apparentWindAngle: awa,
      speedThroughWater: after.fwd,
      leeway: sp > 0.1 ? Math.atan2(after.stbd, Math.abs(after.fwd)) : 0,
      vmg: dot(state.velocity, bearingToUnit(wind.from)),
      pointOfSail: pointOfSailFromTwa(twa),
      tack: twa >= 0 ? 'tribord' : 'babord',
      sails,
      ...(spi.telemetry ? { spinnaker: spi.telemetry } : {}),
    };
  }

  /**
   * Nouvel angle de voile (signé, + = tribord). L'écoute ne fait que RETENIR la voile :
   * elle s'ouvre jusqu'à `limit` ou jusqu'à être dans le lit du vent apparent.
   */
  private sailAngle(current: Radians, limit: Radians, awa: Radians, dt: number): Radians {
    const P = this.params;
    const leeSide = awa >= 0 ? -1 : 1;
    let side = current !== 0 ? Math.sign(current) : leeSide;
    if (side !== leeSide) {
      // Vent du même côté que la voile : virement (|awa| < 90°) ou empannage franc.
      const byTheLee = Math.PI - Math.abs(awa);
      if (Math.abs(awa) < Math.PI / 2 || byTheLee > P.gybeByTheLee) side = leeSide;
    }
    const free = side === leeSide ? Math.abs(awa) : Math.PI; // sur la panne : plaquée contre l'écoute
    const target = side * Math.min(limit, free);
    const delta = target - current;
    const step = clamp(delta * (1 - Math.exp(-dt / P.sailTau)), -P.sailRate * dt, P.sailRate * dt);
    return wrapAnglePi(current + step);
  }
}

function trimEffects(controls: Readonly<BoatControls>): TrimEffects {
  const adv = controls.sails.advanced;
  if (!adv) return { travellerShift: 0, mainPower: 1, mainStallShift: 0 };
  // Chariot : jusqu'à 8° de décalage de la bôme. On ignore le côté : on suppose
  // que l'utilisateur monte le chariot au vent (convention simplifiée, + = au vent).
  const travellerShift = (adv.traveller * 8 * Math.PI) / 180;
  // Hale-bas choqué + écoute choquée → la bôme monte → vrillage : perte de puissance.
  const eased = clamp((controls.sails.mainSheet - 0.3) / 0.5, 0, 1);
  const twist = (1 - adv.vang) * eased;
  // Cunningham : creux avancé, voile plus plate : moins de puissance, décroche plus tard.
  const mainPower = (1 - 0.25 * twist) * (1 - 0.08 * adv.cunningham);
  const mainStallShift = ((3 * adv.cunningham + 4 * twist) * Math.PI) / 180;
  return { travellerShift, mainPower, mainStallShift };
}

function telltales(alpha: Radians, sp: SailAeroParams, stallShift: Radians): TelltaleReading {
  return {
    windward: clamp((sp.telltaleLow - alpha) / sp.telltaleRange, 0, 1),
    leeward: clamp((alpha - sp.telltaleHigh - stallShift) / sp.telltaleRange, 0, 1),
  };
}

/** Centre d'effort d'une voile orientée, repère bateau (x avant, y tribord), décalé par la gîte. */
function ceOf(sp: SailAeroParams, sailAngle: Radians, heel: Radians): { x: number; y: number } {
  const d = 0.4 * sp.chord;
  return {
    x: sp.tackX - d * Math.cos(sailAngle),
    y: d * Math.sin(sailAngle) + sp.ceHeight * Math.sin(heel),
  };
}
