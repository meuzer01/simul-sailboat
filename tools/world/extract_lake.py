#!/usr/bin/env python3
"""
Extraction du contour du lac de la Forêt d'Orient et de l'occupation du sol
à partir d'une vue satellite (capture fournie par fab, non versionnée).

Usage :  python3 tools/world/extract_lake.py chemin/vers/capture.png
Sorties : src/world/data/lakeOutline.ts et src/world/data/landcover.ts

Calage :
  - Nord en haut (capture de carte en ligne).
  - Origine du repère monde = centre du bassin du port de Mesnil-Saint-Père,
    pixel (ORIGIN_PX) de la capture.
  - Échelle calée sur la surface officielle du lac (23 km²), vérifiée avec la
    barre d'échelle du plan des zones (≈ 7 km du Nord au Sud).
Dépendances : numpy, pillow, scipy, scikit-image.
"""
import sys, os, math
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage import measure

LAKE_AREA_M2 = 23e6
ORIGIN_PX = (762.5, 1367.5)
CELL = 10.0  # m, maille de l'occupation du sol
SEED_PX = (735, 1100)  # un point au milieu du lac
# ---------------------------------------------------------------------------
# Corrections d'après les captures détaillées envoyées par fab (2026-12-12).
# Chaque capture a été calée sur la vue satellite (recalage automatique des
# masques d'eau : échelle + translation, Nord en haut) ; on relève les tracés
# dans les pixels de la capture et on les convertit ici.
#   sat = (ox + k·fx, oy + k·fy)
CAPTURES = {
    # Port de Mesnil-Saint-Père, vue rapprochée (0,547 m/px).
    'port': (685.0, 1301.0, 0.114),
    # Presqu'île des Grands Sillons, Club Nautique Haute Seine (0,854 m/px).
    'sillons': (372.0, 564.0, 0.178),
    # Plage de Lusigny et ses deux pointes boisées (2,0 m/px).
    'lusigny': (20.0, 806.0, 0.416),
    # Embarcadère de Lusigny, anse des Terriers (0,272 m/px, 2026-12-27).
    'embarcadere': (118.59, 1118.83, 0.05658),
    # Base nautique départementale de la Picarde (0,19 m/px, 2026-12-27).
    'picarde': (437.0, 510.0, 0.04),
}


def cap(name, pts):
    ox, oy, k = CAPTURES[name]
    return [(ox + k * x, oy + k * y) for x, y in pts]


# Bassin du port du premier relevé (sert seulement au calage de l'échelle).
ORIGINAL_PORT_BASIN_PX = [(769, 1317), (792, 1335), (803, 1365), (786, 1410), (762, 1402), (733, 1360), (735, 1335), (750, 1318)]
# Bassin du port : forcé en eau (la digue et les pontons sont modélisés à part,
# src/world/port.ts). Digue (axe) puis quai, relevés sur la capture du port.
PORT_BASIN_PX = cap('port', [
    (785, 1010), (700, 925), (600, 825), (500, 720), (430, 630), (390, 540), (385, 450), (400, 370),
    (445, 290), (520, 210), (600, 140), (650, 100), (705, 95), (770, 110), (1080, 545), (1050, 610),
    (1040, 700), (1052, 760), (1075, 830), (915, 1000),
])
# Eau forcée : devant la plage au nord-est du port (pastille et étiquette de la
# carte satellite) et petite anse du ponton du club des Grands Sillons.
WATER_PX = [
    cap('port', [(770, 110), (800, 0), (1566, 0), (1566, 165), (1450, 280), (1300, 390), (1180, 480), (1095, 560)]),
    cap('sillons', [(340, 420), (330, 500), (300, 560), (268, 605), (300, 640), (350, 655), (410, 665), (455, 680),
                    (480, 660), (520, 600), (560, 500), (520, 400)]),
    # Rive ouest de la Picarde : les hauts-fonds clairs devant la plage de la base
    # nautique étaient pris pour de la terre (rive ≈ 40 m trop à l'ouest).
    [(440, 490), (456, 492), (457.5, 500)]
    + cap('picarde', [(525, 0), (510, 170), (595, 200), (605, 300), (625, 370), (625, 480), (622, 640), (640, 800),
                      (700, 880), (780, 960), (860, 995), (880, 1060), (960, 1095), (1080, 1090), (1160, 1040), (1344, 920)])
    + [(497, 550), (497, 575), (440, 575)],
]
# Terre-plein derrière le quai et la plage d'angle : forcé à terre.
PORT_LAND_PX = cap('port', [
    (930, 1015), (1090, 845), (1068, 790), (1062, 740), (1060, 690), (1062, 625), (1090, 585),
    (1200, 640), (1250, 1100), (900, 1100),
])

# Secteur de la plage de Lusigny : le contour satellite était faussé par une
# étiquette. Dans le rectangle LUSIGNY_RECT, l'eau est remplacée par le tracé
# fin de la rive (eau à l'est), relevé sur la capture de fab.
LUSIGNY_RECT = cap('lusigny', [(290, 0), (1080, 0), (1080, 1240), (290, 1240)])
LUSIGNY_SHORE = [
    (680, 0), (680, 50), (725, 85), (760, 62), (815, 52), (850, 70), (875, 130), (850, 165), (810, 185),
    (805, 210), (825, 255), (820, 300), (850, 340), (860, 400), (900, 425), (925, 465), (900, 478),
    (860, 475), (820, 450), (795, 415), (770, 370), (740, 340), (725, 295), (695, 265), (660, 230),
    (620, 225), (590, 220), (555, 225), (530, 260), (510, 290), (490, 325), (477, 350), (475, 400),
    (477, 450), (475, 500), (470, 550), (460, 580), (447, 600), (455, 625), (470, 630), (530, 620),
    (570, 610), (580, 630), (600, 665), (630, 680), (660, 705), (680, 725), (665, 742), (610, 748),
    (550, 758), (480, 772), (420, 790), (390, 800),
    # De la plage à l'embarcadère : relevé sur la capture 'embarcadere' (roselière à terre).
    (378, 807), (380, 816), (386, 821), (378, 836), (367, 842), (358, 851), (355, 866), (344, 877),
    (335, 886), (322, 897), (325, 904), (319, 910), (318, 922), (314, 955), (318, 985), (380, 985), (420, 995), (428, 1005), (400, 1020), (360, 1032), (338, 1050),
    (325, 1085), (320, 1150), (318, 1200), (320, 1240),
]
LUSIGNY_WATER_PX = cap('lusigny', LUSIGNY_SHORE + [(1080, 1240), (1080, 0)])
# Pointes boisées (forêt dans l'occupation du sol) : tout ce qui est à terre
# à l'est de la route D1G dans le rectangle, sauf la plage.
LUSIGNY_FOREST_PX = cap('lusigny', [(478, 0), (1000, 0), (1000, 1240), (330, 1240), (330, 1060), (440, 1000), (420, 830), (440, 760), (480, 640)])
# Petite île au bout de la pointe nord (visible sur la vue satellite).
ISLAND_CENTER_PX = (486.0, 1096.0)
ISLANDS_PX = [[(ISLAND_CENTER_PX[0] + 6.5 * math.cos(a) * (1 + 0.15 * math.sin(3 * a)), ISLAND_CENTER_PX[1] + 15.5 * math.sin(a))
               for a in [i * 2 * math.pi / 14 for i in range(14)]]]

# Zones forcées en terrain découvert (étiquettes de carte mal reconstituées) :
# front de port de Mesnil-Saint-Père (parkings, base nautique, plage).
CLEARINGS_PX = [[(785, 1300), (835, 1245), (905, 1290), (870, 1425), (795, 1425)],
                # Club Nautique Haute Seine (Grands Sillons) : parking à bateaux, cale, club-house
                # (même contour que `clear` dans src/world/bases.ts ; forêt dense autour).
                cap('sillons', [(257, 696), (274, 691), (278, 666), (263, 628), (333, 628), (386, 646), (417, 646), (450, 696), (459, 716), (464, 810), (483, 845), (480, 876), (462, 907), (467, 968), (403, 968), (397, 888), (397, 839), (356, 810), (324, 780), (274, 757)]),
                # Base nautique de la Picarde : plage aux dériveurs, puis cour et bâtiments.
                cap('picarde', [(560, 185), (700, 185), (700, 640), (740, 800), (900, 890), (900, 1010), (560, 1010)]),
                cap('picarde', [(690, 180), (1190, 150), (1190, 350), (1090, 560), (960, 560), (800, 420), (690, 420)])]

# Forêt dense autour du parking à bateaux du club (vue aérienne du 2026-12-27),
# prise pour du terrain découvert sur la vue d'ensemble.
CLUB_FOREST_PX = [
    cap('sillons', [(245, 759), (274, 763), (324, 787), (356, 818), (386, 845), (389, 888), (397, 938), (245, 938)]),
    cap('sillons', [(469, 722), (472, 810), (493, 845), (491, 886), (482, 938), (526, 938), (526, 722)]),
]

OUT_DIR = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'world', 'data')


def labels_mask(im):
    """Étiquettes de la carte (textes blancs, pastilles bleues, cartouches jaunes) à effacer."""
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    white = (r > 185) & (g > 185) & (b > 185)
    pins = (b > 150) & (b > r + 50)
    yellow = (r > 200) & (g > 170) & (b < 140)
    red = (r > 170) & (g < 90) & (b < 90)
    m = white | pins | yellow | red
    return ndi.binary_dilation(m, iterations=5)


def poly_mask(shape, polys):
    img = Image.new('L', (shape[1], shape[0]), 0)
    d = ImageDraw.Draw(img)
    for poly in polys:
        d.polygon(poly, fill=255)
    return np.asarray(img) > 0


def water_mask(im, lab, corrected=True):
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    w = ((b - r >= 9) & (b >= g - 18) & (r + g + b < 220) & (r < 45)) | ((r + g + b < 80) & (b >= g - 8) & (r < 22))
    w &= ~lab
    w = ndi.binary_opening(w, iterations=1)
    w = ndi.binary_closing(w, iterations=7)
    comp, _ = ndi.label(w)
    w = comp == comp[SEED_PX[1], SEED_PX[0]]
    # Les étiquettes posées sur l'eau laissent des trous : on les bouche.
    w = ndi.binary_fill_holes(w)
    if not corrected:
        # Version d'origine (calage de l'échelle sur 23 km²).
        w = w | poly_mask(w.shape, [ORIGINAL_PORT_BASIN_PX])
    else:
        w = w | poly_mask(w.shape, [PORT_BASIN_PX] + WATER_PX)
        w &= ~poly_mask(w.shape, [PORT_LAND_PX])
        rect = poly_mask(w.shape, [LUSIGNY_RECT])
        w = np.where(rect, poly_mask(w.shape, [LUSIGNY_WATER_PX]), w)
    # Retire les filaments (bords de textes collés à la rive).
    w = ndi.binary_opening(w, iterations=2)
    if corrected:
        # Îles (après l'ouverture, qui effacerait un îlot de quelques pixels).
        w &= ~poly_mask(w.shape, ISLANDS_PX)
    comp, _ = ndi.label(w)
    return comp == comp[SEED_PX[1], SEED_PX[0]]


def landcover(im, lab, water):
    """0 = eau, 1 = terrain découvert (champs, prés), 2 = forêt."""
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    bright = (r + g + b).astype(float)
    forest = (bright < 180) & (g > b - 2)
    forest = ndi.uniform_filter(forest.astype(float), 5) > 0.5
    cls = np.where(forest, 2, 1).astype(np.uint8)
    # Pixels d'étiquette : valeur du plus proche voisin connu.
    _, (iy, ix) = ndi.distance_transform_edt(lab, return_indices=True)
    cls = cls[iy, ix]
    img = Image.fromarray(np.zeros(cls.shape, np.uint8))
    for poly in CLEARINGS_PX:
        ImageDraw.Draw(img).polygon(poly, fill=1)
    cls[(np.asarray(img) > 0) & (cls == 2)] = 1
    cls[poly_mask(cls.shape, [LUSIGNY_FOREST_PX] + CLUB_FOREST_PX + ISLANDS_PX)] = 2
    cls[water] = 0
    return cls


def main(path):
    im = np.asarray(Image.open(path).convert('RGB')).astype(int)
    h, w = im.shape[:2]
    lab = labels_mask(im)
    # Échelle calée sur le contour satellite d'origine, puis corrections.
    area_px = water_mask(im, lab, corrected=False).sum()
    s = (LAKE_AREA_M2 / area_px) ** 0.5
    water = water_mask(im, lab)
    print(f'surface eau : {area_px} px  -> échelle {s:.3f} m/px')

    # ---- Contour lissé, sous-pixel ----
    f = ndi.gaussian_filter(water.astype(float), 1.2)
    contours = measure.find_contours(np.pad(f, 1), 0.5)
    rings = []
    for c in contours:
        c = c - 1
        poly = measure.approximate_polygon(c, tolerance=0.45)
        if len(poly) < 8:
            continue
        pts = [(round((px - ORIGIN_PX[0]) * s, 1), round((ORIGIN_PX[1] - py) * s, 1)) for py, px in poly[:-1]]
        a = 0.5 * sum(x0 * y1 - x1 * y0 for (x0, y0), (x1, y1) in zip(pts, pts[1:] + pts[:1]))
        if abs(a) < 2000:  # < 0,2 ha : bruit
            continue
        rings.append((abs(a), pts))
    rings.sort(key=lambda t: -t[0])
    print('anneaux :', [(round(a / 1e4, 1), len(p)) for a, p in rings])

    # ---- Occupation du sol à maille CELL ----
    cls = landcover(im, lab, water)
    x0 = -ORIGIN_PX[0] * s
    y1 = ORIGIN_PX[1] * s
    gw = int((w * s) // CELL)
    gh = int((h * s) // CELL)
    grid = np.zeros((gh, gw), np.uint8)
    # Échantillonnage par vote majoritaire dans chaque maille.
    ys = (np.arange(gh)[:, None] + 0.5) * CELL
    xs = (np.arange(gw)[None, :] + 0.5) * CELL
    fx = np.clip((xs / s).astype(int), 0, w - 1)
    fy = np.clip((ys / s).astype(int), 0, h - 1)
    forest_frac = ndi.uniform_filter((cls == 2).astype(float), max(1, int(CELL / s) + 1))
    water_frac = ndi.uniform_filter((cls == 0).astype(float), max(1, int(CELL / s) + 1))
    ff = forest_frac[fy, fx]
    wf = water_frac[fy, fx]
    grid[:] = np.where(wf > 0.5, 0, np.where(ff > 0.5, 2, 1))
    # Lignes du haut (Nord) en premier dans l'image ; on stocke Sud → Nord.
    grid = grid[::-1]
    origin_y = y1 - gh * CELL

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(os.path.join(OUT_DIR, 'lakeOutline.ts'), 'w') as fo:
        fo.write('// FICHIER GÉNÉRÉ par tools/world/extract_lake.py : ne pas modifier à la main.\n')
        fo.write("// Contour du lac de la Forêt d'Orient, repère monde (m) : x = Est, y = Nord,\n")
        fo.write('// origine = centre du bassin du port de Mesnil-Saint-Père.\n')
        fo.write(f'// Échelle de la capture : {s:.3f} m/px, surface calée sur 23 km².\n\n')
        fo.write('/** Anneaux [x0, y0, x1, y1, …] ; le premier est la rive extérieure, les suivants des îles. */\n')
        fo.write('export const LAKE_RINGS: readonly (readonly number[])[] = [\n')
        for _, pts in rings:
            flat = ','.join(f'{x:g},{y:g}' for x, y in pts)
            fo.write(f'  [{flat}],\n')
        fo.write('];\n')

    # RLE : lettre de classe (W eau, O découvert, F forêt) + longueur en base 36.
    letters = 'WOF'
    flat = grid.ravel()
    runs = []
    i = 0
    n = len(flat)
    while i < n:
        j = i
        while j < n and flat[j] == flat[i]:
            j += 1
        runs.append(letters[flat[i]] + np.base_repr(j - i, 36).lower())
        i = j
    rle = ''.join(runs)
    with open(os.path.join(OUT_DIR, 'landcover.ts'), 'w') as fo:
        fo.write('// FICHIER GÉNÉRÉ par tools/world/extract_lake.py : ne pas modifier à la main.\n')
        fo.write("// Occupation du sol autour du lac (W eau, O découvert, F forêt), lignes du Sud au Nord.\n\n")
        fo.write('export const LANDCOVER = {\n')
        fo.write(f'  originX: {x0:.1f},\n  originY: {origin_y:.1f},\n  cell: {CELL:g},\n  width: {gw},\n  height: {gh},\n')
        # Découpe en lignes de 120 caractères pour garder un fichier lisible par git.
        chunks = [rle[k:k + 120] for k in range(0, len(rle), 120)]
        fo.write('  rle:\n' + ' +\n'.join(f"    '{c}'" for c in chunks) + ',\n')
        fo.write('} as const;\n')
    print(f'grille {gw}x{gh}, RLE {len(rle)} car.')

    # Aperçu de contrôle
    prev = np.zeros((gh, gw, 3), np.uint8)
    prev[grid[::-1] == 0] = (40, 90, 160)
    prev[grid[::-1] == 1] = (190, 190, 120)
    prev[grid[::-1] == 2] = (30, 90, 40)
    Image.fromarray(prev).save('/tmp/landcover_preview.png')


if __name__ == '__main__':
    main(sys.argv[1])
