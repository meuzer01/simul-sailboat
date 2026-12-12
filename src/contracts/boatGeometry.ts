/**
 * Géométrie du voilier partagée par le RENDU (lot Voilier) et la PHYSIQUE.
 *
 * Repère bateau (voir core/frame.ts §5), en mètres :
 *   x = vers l'avant, y = vers tribord, z = vers le haut (0 = flottaison).
 *   Origine : centre de poussée latérale de la QUILLE (quart de corde, mi-envergure)
 *   ramené à la flottaison. C'est le « centre de dérive » de BoatState.position
 *   et l'origine du modèle 3D. Le centre de dérive global (quille + safran) est
 *   donné à part : `lateralResistanceCentre`.
 *
 * Les voiles sont décrites « dans l'axe » (angle de voile = 0) ; on les fait
 * tourner autour de leur guindant avec `sailCentreOfEffort`.
 *
 * Fichier SANS dépendance à Three.js : utilisable par la physique sous Node.
 */
import type { Kilograms, Meters, Radians, SquareMeters } from '@/core/units';
import type { SailId } from './boat';

/** Point du repère bateau (x avant, y tribord, z haut). */
export interface BoatVec3 {
  x: Meters;
  y: Meters;
  z: Meters;
}

/** Forme à plat d'une voile, dans l'axe du bateau (y = 0). */
export interface SailPlanform {
  /** Point d'amure (GV : vit-de-mulet ; génois : sur l'enrouleur). */
  tack: BoatVec3;
  /** Point de drisse. */
  head: BoatVec3;
  /** Point d'écoute, voile dans l'axe. */
  clew: BoatVec3;
  /** Rond de chute maximal (m), à mi-hauteur, vers l'arrière (GV lattée). 0 pour le génois. */
  roach: Meters;
  /** Position du creux maximal en fraction de corde (0 = guindant). */
  draftPosition: number;
}

/** Aileron (quille ou safran) trapézoïdal, dans l'axe. */
export interface FoilGeometry {
  /** Bord d'attaque à l'emplanture (contre la coque). */
  rootLeadingEdge: BoatVec3;
  rootChord: Meters;
  /** Bord d'attaque au saumon (extrémité basse). */
  tipLeadingEdge: BoatVec3;
  tipChord: Meters;
  /** Épaisseur relative (profil NACA 00xx). */
  thicknessRatio: number;
  /** Surface latérale (m²). */
  area: SquareMeters;
  /** Centre de poussée : quart de corde à mi-envergure. */
  centre: BoatVec3;
  /** Envergure (m), de l'emplanture au saumon. */
  span: Meters;
}

export interface BoatGeometry {
  /** Étrave (x de la pointe avant, au pont) et tableau arrière. */
  bowX: Meters;
  sternX: Meters;
  /** Franc-bord (hauteur du pont au-dessus de l'eau) à l'avant, au milieu, à l'arrière. */
  freeboard: { bow: Meters; mid: Meters; stern: Meters };
  /** Tirant d'eau de la coque seule (sans quille). */
  canoeBodyDraft: Meters;

  mast: {
    /** Pied de mât (posé sur le roof). */
    step: BoatVec3;
    /** Tête de mât. */
    top: BoatVec3;
    /** Capelage de l'étai (gréement fractionné 9/10). */
    hounds: BoatVec3;
    /** Hauteur des barres de flèche. */
    spreaderZ: Meters;
  };
  boom: {
    /** Vit-de-mulet (articulation bôme / mât). */
    gooseneck: BoatVec3;
    length: Meters;
    /** Distance du vit-de-mulet au point d'attache du hale-bas sur la bôme. */
    vangBoomPoint: Meters;
    /** Distance du vit-de-mulet au point d'attache de l'écoute de GV sur la bôme. */
    sheetBoomPoint: Meters;
  };
  sails: Record<SailId, SailPlanform>;
  /** Poulie de renvoi d'écoute de génois, côté TRIBORD (y > 0) ; bâbord = symétrique. */
  jibSheetLead: BoatVec3;
  /** Rail de chariot de GV : centre et demi-course. */
  traveller: { centre: BoatVec3; halfTrack: Meters };
  /** Œillet de cunningham au-dessus du vit-de-mulet (m). */
  cunninghamHeight: Meters;

  keel: FoilGeometry;
  rudder: FoilGeometry & { /** Axe de mèche (x) autour duquel tourne le safran. */ stockX: Meters };
  /** Centre de dérive global (quille + safran, pondéré par les surfaces). */
  lateralResistanceCentre: BoatVec3;

  ballastMass: Kilograms;
  /** Centre de gravité, bateau armé avec équipage (estimé). */
  centreOfGravity: BoatVec3;
  /** Hauteur métacentrique transversale GM (m, estimée) : moment de redressement ≈ Δ·g·GM·sin(gîte) aux petits angles. */
  metacentricHeight: Meters;
}

// ---------------------------------------------------------------------------
// Bénéteau First 265 (1989-1995, plan Groupe Finot).
// Sources : fiche constructeur via boat-specs.com et Wikipédia « Beneteau First 265 ».
//   coque 7,93 m · flottaison ~7,4-7,6 m · bau 2,87 m · TE 1,50 m (quille fonte)
//   I 9,55 · J 3,07 · P 9,30 · E 3,30 · GV 17,5 m² · génois 21 m² · lest 650 kg
// Les positions longitudinales (quille, safran, mât) sont relevées sur plans
// et photos : ordre de grandeur ±10 cm.
// ---------------------------------------------------------------------------

/** Abscisse de l'origine (centre de la quille) mesurée depuis le tableau arrière. */
const S0 = 4.33;
/** Conversion « station depuis le tableau » → x bateau. */
const sx = (s: Meters): Meters => s - S0;

const MAST_S = 4.68;
const ROOF_Z = 1.2; // dessus du roof au pied de mât
const GOOSENECK_Z = ROOF_Z + 0.78;
const P = 9.3;
const E = 3.3;
const TACK_S = 7.75;

const keel = trapezoidFoil({ x: sx(4.75), y: 0, z: -0.37 }, 1.15, { x: sx(4.4), y: 0, z: -1.5 }, 0.85, 0.12);
const rudder = trapezoidFoil({ x: sx(0.93), y: 0, z: -0.08 }, 0.5, { x: sx(0.85), y: 0, z: -1.12 }, 0.34, 0.12);

export const FIRST_265_GEOMETRY: BoatGeometry = {
  bowX: sx(7.93),
  sternX: sx(0),
  freeboard: { bow: 1.0, mid: 0.8, stern: 0.72 },
  canoeBodyDraft: 0.4,
  mast: {
    step: { x: sx(MAST_S), y: 0, z: ROOF_Z },
    top: { x: sx(MAST_S), y: 0, z: GOOSENECK_Z + P + 0.2 },
    hounds: { x: sx(MAST_S), y: 0, z: 1.0 + 9.55 },
    spreaderZ: 6.3,
  },
  boom: { gooseneck: { x: sx(MAST_S) - 0.08, y: 0, z: GOOSENECK_Z }, length: E + 0.15, vangBoomPoint: 0.85, sheetBoomPoint: E - 0.1 },
  sails: {
    main: {
      tack: { x: sx(MAST_S) - 0.08, y: 0, z: GOOSENECK_Z + 0.05 },
      head: { x: sx(MAST_S) - 0.08, y: 0, z: GOOSENECK_Z + 0.05 + P },
      clew: { x: sx(MAST_S) - 0.08 - E, y: 0, z: GOOSENECK_Z + 0.08 },
      roach: 0.4,
      draftPosition: 0.45,
    },
    jib: {
      // Génois ~140 % sur enrouleur : guindant le long de l'étai, point d'écoute bas, en arrière du mât.
      tack: { x: sx(TACK_S), y: 0, z: 1.25 },
      head: { x: sx(MAST_S + 0.08), y: 0, z: 10.3 },
      clew: { x: sx(3.0), y: 0, z: 1.55 },
      roach: 0,
      draftPosition: 0.38,
    },
  },
  jibSheetLead: { x: sx(2.55), y: 1.18, z: 0.8 },
  traveller: { centre: { x: sx(1.35), y: 0, z: 0.78 }, halfTrack: 0.75 },
  cunninghamHeight: 0.3,
  keel,
  rudder: { ...rudder, stockX: sx(0.78) },
  lateralResistanceCentre: weightedCentre([keel, rudder]),
  ballastMass: 650,
  centreOfGravity: { x: -0.15, y: 0, z: 0.05 },
  metacentricHeight: 1.0,
};

// ---------------------------------------------------------------------------
// Fonctions géométriques (pures, sans Three.js)
// ---------------------------------------------------------------------------

function trapezoidFoil(rootLE: BoatVec3, rootChord: Meters, tipLE: BoatVec3, tipChord: Meters, thicknessRatio: number): FoilGeometry {
  const span = Math.abs(rootLE.z - tipLE.z);
  const area = (span * (rootChord + tipChord)) / 2;
  const mid = (a: number, b: number): number => (a + b) / 2;
  return {
    rootLeadingEdge: rootLE,
    rootChord,
    tipLeadingEdge: tipLE,
    tipChord,
    thicknessRatio,
    area,
    span,
    centre: {
      x: mid(rootLE.x - rootChord / 4, tipLE.x - tipChord / 4),
      y: 0,
      z: mid(rootLE.z, tipLE.z),
    },
  };
}

function weightedCentre(foils: FoilGeometry[]): BoatVec3 {
  let a = 0;
  const c = { x: 0, y: 0, z: 0 };
  for (const f of foils) {
    a += f.area;
    c.x += f.centre.x * f.area;
    c.z += f.centre.z * f.area;
  }
  return { x: c.x / a, y: 0, z: c.z / a };
}

/**
 * Point de la voile à plat, dans l'axe : u = 0 au guindant → 1 à la chute,
 * v = 0 en bas → 1 en tête. Le rond de chute s'ajoute vers l'arrière.
 * Le guindant va de l'amure à la tête ; la chute du point d'écoute à la tête.
 */
export function sailPlanformPoint(p: SailPlanform, u: number, v: number): BoatVec3 {
  const lx = p.tack.x + (p.head.x - p.tack.x) * v;
  const lz = p.tack.z + (p.head.z - p.tack.z) * v;
  const roach = p.roach * Math.sin(Math.PI * v) * (1 - 0.35 * v);
  const ex = p.clew.x + (p.head.x - p.clew.x) * v - roach;
  const ez = p.clew.z + (p.head.z - p.clew.z) * v;
  return { x: lx + (ex - lx) * u, y: 0, z: lz + (ez - lz) * u };
}

/** Point du guindant à la hauteur relative v (0 = amure, 1 = tête). */
export function sailLuffPoint(p: SailPlanform, v: number): BoatVec3 {
  return sailPlanformPoint(p, 0, v);
}

/** Surface et centre géométrique (centre vélique à plat) d'une voile, par intégration numérique. */
export function sailAreaAndCentroid(p: SailPlanform, n = 48): { area: SquareMeters; centroid: BoatVec3 } {
  let area = 0;
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const a = sailPlanformPoint(p, i / n, j / n);
      const b = sailPlanformPoint(p, (i + 1) / n, j / n);
      const c = sailPlanformPoint(p, (i + 1) / n, (j + 1) / n);
      const d = sailPlanformPoint(p, i / n, (j + 1) / n);
      for (const [p1, p2, p3] of [
        [a, b, c],
        [a, c, d],
      ] as const) {
        const t = Math.abs((p2.x - p1.x) * (p3.z - p1.z) - (p3.x - p1.x) * (p2.z - p1.z)) / 2;
        area += t;
        cx += ((p1.x + p2.x + p3.x) / 3) * t;
        cz += ((p1.z + p2.z + p3.z) / 3) * t;
      }
    }
  }
  return { area, centroid: { x: cx / area, y: 0, z: cz / area } };
}

const centroidCache = new WeakMap<SailPlanform, { area: number; centroid: BoatVec3 }>();

/**
 * Centre vélique d'une voile orientée à `sailAngle` (rad, + = voile à tribord),
 * en repère bateau. La voile tourne autour d'un axe vertical passant par son
 * guindant à la hauteur du centre vélique. `furl` (0..1) réduit la corde
 * (génois partiellement enroulé : le centre se rapproche de l'étai).
 */
export function sailCentreOfEffort(p: SailPlanform, sailAngle: Radians, furl = 0): BoatVec3 {
  let cached = centroidCache.get(p);
  if (!cached) {
    cached = sailAreaAndCentroid(p);
    centroidCache.set(p, cached);
  }
  const c = cached.centroid;
  const v = (c.z - p.tack.z) / (p.head.z - p.tack.z);
  const luff = sailLuffPoint(p, v);
  const back = (c.x - luff.x) * (1 - furl); // < 0 : le centre est en arrière du guindant
  return {
    x: luff.x + back * Math.cos(sailAngle),
    y: -back * Math.sin(sailAngle),
    z: c.z,
  };
}
