/**
 * Paramètres physiques du Bénéteau First 265 qui ne figurent pas dans BoatSpecs
 * (centres d'effort, carène, stabilité, profils). Les grandeurs générales
 * (longueur, déplacement, surfaces de voile, tirant d'eau) viennent de BoatSpecs.
 *
 * Sources : fiche constructeur et Wikipédia (LOA 7,92 m, LWL 7,37 m, 2 177 kg,
 * lest 649 kg, GV 15,3 m², foc 14,7 m²), polaires keelindex.com (voir
 * physics.test.ts). Le reste est estimé puis CALÉ sur ces polaires.
 */
import type { SailId } from '@/contracts';
import type { Meters, Radians } from '@/core/units';
import { degToRad } from '@/core/units';
import type { FoilParams } from './foil';

export interface SailAeroParams {
  /** Position du point d'amure (mât pour la GV, étai pour le génois), m en avant du centre de dérive. */
  tackX: Meters;
  /** Longueur de corde (bôme / bordure) : le centre d'effort est à 40 % de la corde. */
  chord: Meters;
  /** Hauteur du centre d'effort au-dessus de l'eau. */
  ceHeight: Meters;
  foil: FoilParams;
  /** Penons : incidence en dessous de laquelle le penon AU VENT commence à se lever. */
  telltaleLow: Radians;
  /** Penons : incidence au-dessus de laquelle le penon SOUS LE VENT commence à décrocher. */
  telltaleHigh: Radians;
  /** Plage (rad) sur laquelle un penon passe de « file bien » à « complètement perturbé ». */
  telltaleRange: Radians;
  /** Incidence sous laquelle la voile faseye (bord d'attaque qui « bat »). */
  luffAlpha: Radians;
}

export interface PhysicsParams {
  sails: Record<SailId, SailAeroParams>;
  /** Déviation du vent par le génois sur la GV, à génois plein et chargé (rad). */
  jibDownwash: Radians;
  /** Au-delà de cet angle de vent apparent, la GV commence à déventer le génois. */
  blanketStart: Radians;
  /** Efficacité restante du génois vent arrière (déventé par la GV). */
  blanketMin: number;
  /** Vitesse max de rotation des voiles (rad/s) et constante de temps (s). */
  sailRate: number;
  sailTau: number;
  /** Au vent arrière, la bôme ne passe de l'autre côté qu'au-delà de cet angle « sur la panne ». */
  gybeByTheLee: Radians;

  hull: {
    /** Surface mouillée (m²) et coefficient de frottement (avec rugosité). */
    wettedArea: number;
    frictionCoef: number;
    /**
     * Facteur de vitesse du simulateur par rapport au vrai First 265 : repousse
     * le mur de la vitesse de carène (6,6 nds × facteur). 1 = réaliste.
     */
    speedBoost: number;
    /** Résistance de vague : R = coef · Δ·g · Fn^exp (Fn = nombre de Froude). */
    waveCoef: number;
    waveExponent: number;
    /** Supplément de résistance à la gîte : × (1 + k·sin²φ). */
    heelDrag: number;
    /** Masses ajoutées (fraction du déplacement) en cavalement et embardée. */
    addedMassSurge: number;
    addedMassSway: number;
    /** Rayons de giration (m) en lacet et en roulis, masse ajoutée incluse. */
    yawRadius: Meters;
    rollRadius: Meters;
    /** Amortissement du lacet : N = -(k0 + kv·V)·r - kq·r|r|. */
    yawDamp0: number;
    yawDampV: number;
    yawDampQ: number;
    /** Fardage (coque + gréement) : S·Cx (m²) et hauteur (m). */
    windageCdA: number;
    windageHeight: Meters;
  };

  stability: {
    /** Hauteur métacentrique effective (m) : moment de redressement = Δ·g·GM·sin φ. */
    gm: Meters;
    /** Taux d'amortissement du roulis (0..1). */
    rollDamping: number;
    /** Gîte maximale (couché). */
    maxHeel: Radians;
  };

  keel: {
    /** Surface latérale efficace quille + carène (m²). */
    area: number;
    /** Point d'application, m en avant du centre de dérive (portance de la carène incluse). */
    x: Meters;
    /** Profondeur du centre de poussée latérale sous l'eau. */
    depth: Meters;
    foil: FoilParams;
  };

  rudder: {
    area: number;
    /** Position (m, négatif = en arrière du centre de dérive). */
    x: Meters;
    /** Vitesse max de la mèche (rad/s). */
    rate: number;
    foil: FoilParams;
  };
}



export const FIRST_265_PHYSICS: PhysicsParams = {
  sails: {
    main: {
      tackX: 0.4,
      chord: 3.2,
      ceHeight: 5.3,
      foil: { clMax: 1.45, alphaStall: degToRad(22), stallBlend: degToRad(14), cd0: 0.03, inducedK: 0.12, cn90: 1.45 },
      telltaleLow: degToRad(9),
      telltaleHigh: degToRad(20),
      telltaleRange: degToRad(7),
      luffAlpha: degToRad(5),
    },
    jib: {
      tackX: 3.35,
      chord: 3.4,
      ceHeight: 4.0,
      foil: { clMax: 1.5, alphaStall: degToRad(21), stallBlend: degToRad(14), cd0: 0.03, inducedK: 0.11, cn90: 1.3 },
      telltaleLow: degToRad(9),
      telltaleHigh: degToRad(19),
      telltaleRange: degToRad(7),
      luffAlpha: degToRad(5),
    },
  },
  jibDownwash: degToRad(5),
  blanketStart: degToRad(120),
  blanketMin: 0.45,
  sailRate: 2.5,
  sailTau: 0.35,
  gybeByTheLee: degToRad(12),

  hull: {
    wettedArea: 15,
    frictionCoef: 0.003,
    speedBoost: 1.15,
    waveCoef: 30,
    waveExponent: 8,
    heelDrag: 0.6,
    addedMassSurge: 0.08,
    addedMassSway: 0.6,
    yawRadius: 2.2,
    rollRadius: 1.4,
    yawDamp0: 800,
    yawDampV: 2500,
    yawDampQ: 4000,
    windageCdA: 1.6,
    windageHeight: 2.5,
  },

  stability: {
    gm: 1.3,
    rollDamping: 0.35,
    maxHeel: degToRad(75),
  },

  keel: {
    area: 1.3,
    x: 1.1,
    depth: 0.7,
    foil: { clMax: 0.9, alphaStall: degToRad(16), stallBlend: degToRad(12), cd0: 0.01, inducedK: 0.08, cn90: 1.1 },
  },

  rudder: {
    area: 0.36,
    x: -3.3,
    rate: degToRad(80),
    foil: { clMax: 1.0, alphaStall: degToRad(18), stallBlend: degToRad(12), cd0: 0.01, inducedK: 0.08, cn90: 1.1 },
  },
};
