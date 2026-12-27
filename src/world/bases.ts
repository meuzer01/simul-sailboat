/**
 * Abords des deux bases nautiques du lac, relevés sur les vues aériennes de
 * fab (2026-12-27) redressées dans le repère monde (m) : bâtiments, bateaux
 * stockés à terre, chemins, plage. Décor seulement (tout est à terre).
 *
 * Caps en degrés depuis le Nord, sens horaire.
 */
import type { Vec2 } from '@/core/frame';

export type StoredBoatKind = 'optimist' | 'deriveur' | 'catamaran' | 'voilier' | 'kayak';
export type HullPaint = 'blanc' | 'marine' | 'gris' | 'vert' | 'rouge' | 'jaune' | 'creme' | 'orange';

export interface StoredBoat {
  kind: StoredBoatKind;
  position: Vec2;
  /** Cap de l'étrave (°). */
  bearing: number;
  length: number;
  paint: HullPaint;
  mast: boolean;
}

export interface BaseBuilding {
  center: Vec2;
  /** Longueur (le long du faîtage), largeur, hauteur des murs (m). */
  size: readonly [number, number, number];
  /** Cap du faîtage (°). */
  bearing: number;
  /** Hauteur du faîtage au-dessus des murs (m). */
  ridge: number;
  roof: 'tuile' | 'sombre';
}

export interface BasePath {
  line: readonly Vec2[];
  width: number;
  surface: 'beton' | 'gravier' | 'bitume';
}

export interface NauticalBase {
  id: string;
  label: string;
  buildings: readonly BaseBuilding[];
  boats: readonly StoredBoat[];
  paths: readonly BasePath[];
  /** Plages de sable (polygones ; la partie sous l'eau est masquée). */
  sand: readonly (readonly Vec2[])[];
  /** Zones sans arbre (cour, parking à bateaux). */
  clear: readonly (readonly Vec2[])[];
  /** Arbres remarquables gardés dans les zones dégagées. */
  trees: readonly { position: Vec2; height: number }[];
}

type Pt = readonly [number, number];
const pts = (list: readonly Pt[]): Vec2[] => list.map(([x, y]) => ({ x, y }));

function boat(kind: StoredBoatKind, x: number, y: number, bearing: number, length: number, paint: HullPaint = 'blanc', mast = false): StoredBoat {
  return { kind, position: { x, y }, bearing, length, paint, mast };
}

/** `n` bateaux identiques régulièrement espacés de `a` à `b`. */
function row(n: number, a: Pt, b: Pt, make: (x: number, y: number) => StoredBoat): StoredBoat[] {
  return Array.from({ length: n }, (_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    return make(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
  });
}

/** Base nautique départementale de la Picarde : longue plage, bâtiment en trois ailes. */
export const PICARDE_BASE: NauticalBase = {
  id: 'base-picarde',
  label: 'Base nautique départementale de la Picarde',
  buildings: [
    { center: { x: -1375.5, y: 4058.5 }, size: [29, 14, 3.2], bearing: 120, ridge: 3.6, roof: 'tuile' },
    { center: { x: -1365, y: 4040 }, size: [30, 11, 3.2], bearing: 173, ridge: 3, roof: 'tuile' },
    { center: { x: -1368, y: 4019 }, size: [18, 12, 3.2], bearing: 222, ridge: 3.2, roof: 'tuile' },
  ],
  boats: [
    // Optimists et petits dériveurs alignés en haut de la plage.
    ...row(6, [-1430.3, 4057.5], [-1429.7, 4046], (x, y) => boat('optimist', x, y, 90, 3)),
    ...row(21, [-1426.8, 4038], [-1429.5, 4002], (x, y) => boat('optimist', x, y, 95, 3)),
    // Catamarans, mâts dressés.
    ...row(6, [-1431, 3995.5], [-1430.4, 3983.2], (x, y) => boat('catamaran', x, y, 270, 5, 'blanc', true)),
    ...row(6, [-1428.7, 3977], [-1425.2, 3961], (x, y) => boat('catamaran', x, y, 285, 5, 'blanc', true)),
    boat('deriveur', -1425.5, 3957.3, 285, 5),
    // Dériveurs au sud de la plage.
    ...row(4, [-1406.7, 3952.5], [-1399, 3949], (x, y) => boat('deriveur', x, y, 22, 5.6)),
    boat('deriveur', -1395.5, 3947.5, 22, 5.6),
    boat('catamaran', -1392.2, 3946.5, 20, 6),
    // Bateaux prêts à partir, au bord de l'eau.
    ...row(4, [-1425, 3952], [-1416, 3947], (x, y) => boat('deriveur', x, y, 205, 4.8, 'blanc', true)),
    boat('deriveur', -1436, 4036.8, 95, 6, 'blanc', true),
    // Kayaks sur la pelouse.
    boat('kayak', -1419.6, 4071.2, 85, 4, 'jaune'),
    boat('kayak', -1419.6, 4069.9, 85, 4, 'jaune'),
    boat('kayak', -1420, 4067, 85, 4, 'rouge'),
    boat('kayak', -1420, 4065.8, 85, 4, 'orange'),
  ],
  paths: [
    // Descente vers le ponton, puis allée du bâtiment.
    { line: pts([[-1441, 4042.5], [-1428, 4043], [-1412, 4046], [-1405, 4054], [-1393, 4056.5], [-1382, 4050], [-1375, 4043]]), width: 3.6, surface: 'beton' },
    { line: pts([[-1405, 4054], [-1401, 4066], [-1394, 4078], [-1375, 4080], [-1352, 4080]]), width: 4.5, surface: 'bitume' },
  ],
  sand: [
    pts([
      [-1453, 4074], [-1451, 4058], [-1448, 4044], [-1447, 4030], [-1448, 4010], [-1448, 3990], [-1446, 3972], [-1441, 3957],
      [-1436, 3949], [-1427, 3939], [-1414, 3929], [-1397, 3921], [-1389, 3930], [-1391, 3943], [-1408, 3949], [-1419, 3953],
      [-1423, 3965], [-1426.5, 3980], [-1427.5, 4000], [-1425.5, 4020], [-1424, 4040], [-1428, 4045], [-1428.5, 4060], [-1429.5, 4075],
    ]),
  ],
  clear: [
    // Plage et bateaux.
    pts([
      [-1470, 4076], [-1470, 3930], [-1400, 3910], [-1380, 3925], [-1381, 3955], [-1392, 3965], [-1413, 3965], [-1417, 3972],
      [-1419, 3985], [-1420, 4005], [-1417, 4030], [-1415, 4076],
    ]),
    // Cour et bâtiments.
    pts([[-1420, 4030], [-1385, 4022], [-1382, 4006], [-1362, 4001], [-1349, 4014], [-1345, 4040], [-1343, 4085], [-1420, 4085]]),
  ],
  trees: [
    { position: { x: -1397, y: 4041 }, height: 14 },
    { position: { x: -1408, y: 4049 }, height: 10 },
    { position: { x: -1413, y: 4032 }, height: 9 },
    { position: { x: -1399, y: 4062 }, height: 8 },
  ],
};

/** Club Nautique Haute Seine (Grands Sillons) : parking à bateaux de part et d'autre de la cale, club-house. */
export const HAUTE_SEINE_BASE: NauticalBase = {
  id: 'base-haute-seine',
  label: 'Club Nautique Haute Seine',
  buildings: [{ center: { x: -1509.5, y: 3117 }, size: [25, 18, 3.4], bearing: 73, ridge: 2.6, roof: 'sombre' }],
  boats: [
    // Voiliers sur ber, à l'ouest de la cale.
    boat('voilier', -1604, 3271, 210, 7.5, 'blanc', true),
    boat('voilier', -1595.5, 3264.5, 200, 6),
    boat('voilier', -1590.7, 3263, 205, 6),
    boat('catamaran', -1587.2, 3263.3, 30, 5.6),
    boat('voilier', -1583.7, 3260.2, 210, 7),
    boat('catamaran', -1580.3, 3258, 30, 5.6),
    boat('voilier', -1580, 3252.6, 198, 6.5),
    // Voiliers sur ber, à l'est de la cale.
    boat('voilier', -1549, 3253.8, 225, 6.8, 'marine', true),
    boat('voilier', -1565.5, 3238.5, 195, 8, 'marine'),
    boat('voilier', -1561, 3236.5, 200, 7, 'blanc', true),
    boat('voilier', -1557, 3233, 210, 8),
    boat('voilier', -1549, 3228.5, 202, 6.8, 'blanc', true),
    boat('voilier', -1529.5, 3219.5, 200, 7.4, 'blanc', true),
    boat('voilier', -1522.5, 3211.5, 200, 7.4, 'marine'),
    boat('voilier', -1516.5, 3208, 195, 7),
    boat('voilier', -1502, 3207, 198, 7.4),
    boat('voilier', -1493, 3213.5, 202, 8.2, 'blanc', true),
    boat('voilier', -1496.3, 3219.2, 205, 6.5, 'marine'),
    boat('voilier', -1498.6, 3225, 208, 7.5, 'blanc', true),
    boat('voilier', -1489, 3232, 200, 6.5, 'blanc', true),
    // Dériveurs et catamarans, au sud-ouest.
    boat('deriveur', -1617.5, 3240, 30, 4.6, 'gris'),
    boat('catamaran', -1614.7, 3238.6, 30, 5.2),
    boat('deriveur', -1612, 3237.6, 30, 4.8),
    boat('catamaran', -1609.2, 3236, 30, 5.2),
    boat('deriveur', -1606.4, 3234.3, 30, 4.8, 'marine'),
    boat('catamaran', -1603.7, 3232.2, 30, 5.2),
    boat('catamaran', -1600.8, 3231, 30, 5.2),
    boat('deriveur', -1597.8, 3229.8, 30, 4.8),
    boat('deriveur', -1593.5, 3226.8, 32, 5, 'blanc', true),
    boat('deriveur', -1625, 3233.5, 25, 5, 'marine'),
    boat('deriveur', -1619, 3230.5, 30, 4.6),
    boat('catamaran', -1615.6, 3229, 30, 5),
    boat('deriveur', -1611, 3226.5, 30, 4.8, 'gris'),
    boat('deriveur', -1606.7, 3222.5, 32, 5, 'vert'),
    boat('deriveur', -1602.8, 3223, 30, 4.8, 'gris'),
    boat('deriveur', -1599.5, 3221, 30, 5),
    boat('deriveur', -1596.8, 3218.6, 30, 4.8),
    boat('deriveur', -1593.6, 3221.9, 25, 4.4),
    boat('deriveur', -1593, 3216.6, 30, 4.8),
    boat('deriveur', -1621, 3216, 40, 4.6, 'marine'),
    boat('catamaran', -1647.5, 3257, 28, 5.5),
    boat('catamaran', -1644.3, 3254.5, 28, 5.5),
    boat('deriveur', -1644, 3243.5, 45, 4.6, 'marine'),
    // Rangées de catamarans, au sud de l'allée.
    boat('deriveur', -1578.3, 3218, 25, 4.8, 'marine'),
    boat('catamaran', -1571.8, 3214.5, 28, 5.5, 'blanc', true),
    boat('catamaran', -1567.7, 3212.3, 28, 5.5),
    boat('catamaran', -1563.8, 3209, 30, 5.2),
    boat('deriveur', -1580, 3207.5, 28, 4.6),
    boat('deriveur', -1576.2, 3205, 28, 5, 'gris'),
    boat('deriveur', -1571.5, 3203, 28, 4.8),
    boat('catamaran', -1567, 3199.8, 28, 5.5, 'vert'),
    boat('catamaran', -1562, 3195.3, 25, 5.8),
    boat('deriveur', -1555, 3191.5, 15, 4.8, 'rouge'),
    boat('catamaran', -1550, 3203, 28, 5.5, 'blanc', true),
    boat('catamaran', -1543.2, 3197.6, 30, 5.6, 'blanc', true),
    boat('catamaran', -1539.6, 3195.2, 30, 5.6),
    boat('catamaran', -1535.8, 3192.5, 30, 5.6, 'blanc', true),
    boat('deriveur', -1547, 3189, 30, 4.8),
    boat('deriveur', -1539.7, 3183, 25, 4.8, 'rouge'),
    boat('catamaran', -1534.6, 3180.5, 28, 5.5),
    boat('deriveur', -1528, 3188.5, 28, 5, 'vert'),
    boat('catamaran', -1523.9, 3185.5, 28, 5.5),
    boat('deriveur', -1529.5, 3176.8, 40, 4.8, 'gris'),
    boat('voilier', -1521.5, 3174, 35, 6, 'creme'),
    boat('catamaran', -1560, 3174, 125, 5.8, 'blanc', true),
    boat('catamaran', -1499.5, 3165, 38, 5.4, 'jaune'),
    // Lisière est.
    boat('deriveur', -1490, 3189, 55, 4.8),
    boat('deriveur', -1487, 3185.2, 60, 5.4),
    boat('deriveur', -1484.7, 3181.3, 65, 5.4),
    boat('deriveur', -1485.5, 3172, 5, 4.8),
    boat('voilier', -1472, 3130, 255, 6),
    boat('catamaran', -1476.5, 3118.5, 340, 5.4),
    boat('catamaran', -1472.5, 3120, 340, 5.4),
  ],
  paths: [
    // Cale : la route descend droit dans l'eau.
    { line: pts([[-1594, 3190], [-1582, 3225], [-1570, 3250], [-1556, 3277], [-1546, 3296], [-1536, 3316]]), width: 6, surface: 'beton' },
    { line: pts([[-1580, 3228], [-1565, 3225.5], [-1545, 3213], [-1530, 3203], [-1512, 3190], [-1501, 3180], [-1492, 3160], [-1489, 3142], [-1484, 3115], [-1484, 3085]]), width: 4, surface: 'gravier' },
    { line: pts([[-1489, 3142], [-1505, 3136], [-1529, 3136], [-1550, 3156]]), width: 4, surface: 'gravier' },
    { line: pts([[-1492, 3209], [-1509, 3172], [-1517.5, 3158], [-1519.5, 3144], [-1526, 3138]]), width: 1.6, surface: 'bitume' },
    { line: pts([[-1607.2, 3304.5], [-1609, 3292], [-1614, 3277], [-1625, 3252], [-1640, 3228]]), width: 2.2, surface: 'bitume' },
  ],
  sand: [],
  clear: [
    pts([[-1655, 3262], [-1640, 3266], [-1637, 3288], [-1650, 3320], [-1590, 3320], [-1545, 3305], [-1518, 3305], [-1490, 3262], [-1482, 3245], [-1478, 3165], [-1462, 3135], [-1464, 3108], [-1490, 3082], [-1535, 3098], [-1535, 3140], [-1570, 3165], [-1598, 3190], [-1640, 3210]]),
  ],
  trees: [
    { position: { x: -1502, y: 3097 }, height: 13 },
    { position: { x: -1624, y: 3295 }, height: 6 },
    { position: { x: -1636, y: 3252 }, height: 9 },
    { position: { x: -1627, y: 3243 }, height: 9 },
    { position: { x: -1531, y: 3154 }, height: 8 },
  ],
};

export const NAUTICAL_BASES: readonly NauticalBase[] = [PICARDE_BASE, HAUTE_SEINE_BASE];
