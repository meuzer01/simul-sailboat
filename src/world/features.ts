/**
 * Éléments remarquables du lac de la Forêt d'Orient, placés à la main d'après
 * la vue satellite et le plan des zones fournis par fab (repère monde, m).
 *
 * Conversion depuis la capture satellite : x = (px − 762,5) × 4,8 ;
 * y = (1367,5 − py) × 4,8 (voir tools/world/extract_lake.py).
 *
 * Les tracés des zones réglementées sont approximatifs (relevés sur le plan) ;
 * fab a confirmé que la réserve interdite est le bras de l'anse des Oiseaux.
 */
import type { Vec2 } from '@/core/frame';

/** Point de la capture satellite → repère monde. */
export function satPx(px: number, py: number): Vec2 {
  return { x: (px - 762.5) * 4.8, y: (1367.5 - py) * 4.8 };
}

export interface BeachDef {
  id: string;
  label: string;
  /** Segment qui longe la plage (à terre ou à la rive). */
  from: Vec2;
  to: Vec2;
  /** Largeur du sable à terre (m). */
  width: number;
  /** Zone de baignade balisée devant la plage. */
  swimZone: { length: number; depth: number } | null;
}

export const BEACHES: readonly BeachDef[] = [
  // Grande plage de Mesnil, de l'angle du port jusqu'au parc aquatique
  // (relevée sur la capture de fab ; découpée en trois tronçons qui suivent la courbe).
  {
    id: 'plage-mesnil-port',
    label: 'Plage de Mesnil-Saint-Père',
    from: { x: 226, y: 16 },
    to: { x: 460, y: 219 },
    width: 55,
    swimZone: null,
  },
  {
    id: 'plage-mesnil-centre',
    label: 'Plage de Mesnil-Saint-Père',
    from: { x: 460, y: 219 },
    to: { x: 668, y: 418 },
    width: 65,
    swimZone: null,
  },
  {
    id: 'plage-mesnil',
    label: 'Plage de Mesnil-Saint-Père',
    from: { x: 668, y: 418 },
    to: { x: 821, y: 706 },
    width: 60,
    swimZone: { length: 220, depth: 70 },
  },
  {
    id: 'plage-geraudot',
    label: 'Plage de Géraudot',
    from: satPx(768, 212),
    to: satPx(806, 222),
    width: 40,
    swimZone: { length: 160, depth: 60 },
  },
  {
    id: 'plage-lusigny',
    label: 'Plage de Lusigny',
    // Petite plage au fond de l'anse, entre les deux pointes boisées (capture de fab).
    from: { x: -2865, y: 1078 },
    to: { x: -2745, y: 1128 },
    width: 30,
    swimZone: { length: 110, depth: 50 },
  },
];

/** Réserve naturelle (bras nord-est : anses des Oiseaux, Barbier Mathieu, Napoléon). */
export const RESERVE_POLYGON: readonly Vec2[] = [
  satPx(1020, 470),
  satPx(1215, 515),
  satPx(1300, 610),
  satPx(1470, 660),
  satPx(1540, 480),
  satPx(1420, 280),
  satPx(1250, 220),
  satPx(1090, 230),
  satPx(1000, 330),
];
/** Ligne de bouées jaunes qui ferme l'entrée de la réserve (premier côté du polygone). */
export const RESERVE_BUOY_LINE: readonly Vec2[] = [satPx(1020, 470), satPx(1215, 515)];

/**
 * Bouées de régate (pyramides gonflables rose vif marquées « Mesnil », 6 m de
 * haut), placées sur les trois croix du plan annoté par fab (2026-12-12), plus
 * la bouée Sud (départ et arrivée de la régate du lac, schéma de fab), au large
 * du port.
 */
export const REGATTA_MARKS: readonly { id: string; label: string; position: Vec2 }[] = [
  { id: 'regate-nord', label: 'Bouée de régate nord (Petite Italie)', position: { x: -370, y: 3256 } },
  { id: 'regate-est', label: 'Bouée de régate est', position: { x: 440, y: 1534 } },
  { id: 'regate-ouest', label: 'Bouée de régate ouest', position: { x: -1066, y: 1390 } },
  { id: 'regate-sud', label: 'Bouée de régate sud (départ et arrivée)', position: { x: -250, y: 720 } },
];
/** Hauteur et rayon de base (m) des bouées de régate ; rayon d'obstacle pour les collisions. */
export const REGATTA_MARK_SIZE = { height: 6, baseRadius: 2.3, obstacleRadius: 2.6 };

/** Corps-morts de l'école départementale de voile (anse de la Picarde). */
export const MOORING_FIELD = { center: satPx(415, 505), rows: 3, cols: 5, spacing: 28 };

export interface VillageDef {
  id: string;
  label: string;
  polygon: readonly Vec2[];
  /** Nombre de maisons à semer (sur la terre ferme). */
  houses: number;
}

export const VILLAGES: readonly VillageDef[] = [
  {
    id: 'mesnil-saint-pere',
    label: 'Mesnil-Saint-Père',
    polygon: [satPx(800, 1420), satPx(880, 1380), satPx(960, 1420), satPx(930, 1560), satPx(860, 1620), satPx(760, 1590), satPx(770, 1480)],
    houses: 260,
  },
  {
    id: 'front-de-lac-mesnil',
    label: 'Front de lac de Mesnil',
    // Bande bâtie derrière la grande plage (parkings, hôtels, résidences), le long de la route.
    polygon: [{ x: 298, y: -38 }, { x: 740, y: 364 }, { x: 844, y: 286 }, { x: 402, y: -116 }],
    houses: 45,
  },
  {
    id: 'aquapark',
    label: 'Camping et parc aquatique',
    polygon: [satPx(945, 1185), satPx(1050, 1205), satPx(1050, 1265), satPx(960, 1255)],
    houses: 70,
  },
  {
    id: 'geraudot',
    label: 'Géraudot',
    polygon: [satPx(490, 25), satPx(600, 10), satPx(650, 70), satPx(600, 130), satPx(520, 120)],
    houses: 150,
  },
  {
    id: 'fort-saint-georges',
    label: 'Fort Saint-Georges',
    polygon: [satPx(700, 120), satPx(800, 150), satPx(840, 200), satPx(780, 190), satPx(700, 160)],
    houses: 40,
  },
  {
    id: 'lusigny',
    label: 'Lusigny-sur-Barse',
    polygon: [satPx(-300, 1100), satPx(40, 1080), satPx(80, 1300), satPx(-250, 1350)],
    houses: 220,
  },
];

/** Repères de navigation nommés (pour la pédagogie : « cap sur la presqu'île de … »). */
export const LANDMARKS: readonly { id: string; label: string; position: Vec2 }[] = [
  { id: 'port', label: 'Port de Mesnil-Saint-Père', position: { x: 0, y: 0 } },
  { id: 'picarde', label: "Presqu'île de la Picarde (école de voile)", position: satPx(470, 530) },
  { id: 'petite-italie', label: "Presqu'île de la Petite Italie", position: satPx(850, 770) },
  { id: 'geraudot', label: 'Plage de Géraudot', position: satPx(785, 220) },
  { id: 'lusigny', label: 'Plage de Lusigny', position: { x: -2805, y: 1103 } },
  { id: 'club-haute-seine', label: "Club Nautique Haute Seine (presqu'île des Grands Sillons)", position: { x: -1556, y: 3228 } },
  { id: 'reserve', label: 'Réserve naturelle (accès interdit)', position: satPx(1300, 420) },
];
