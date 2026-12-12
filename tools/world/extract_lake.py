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
import sys, os
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
from skimage import measure

LAKE_AREA_M2 = 23e6
ORIGIN_PX = (762.5, 1367.5)
CELL = 10.0  # m, maille de l'occupation du sol
SEED_PX = (735, 1100)  # un point au milieu du lac
# Bassin du port (pixels), forcé en eau : la digue est modélisée à part (src/world/port.ts).
PORT_BASIN_PX = [(769, 1317), (792, 1335), (803, 1365), (786, 1410), (762, 1402), (733, 1360), (735, 1335), (750, 1318)]

# Zones forcées en terrain découvert (étiquettes de carte mal reconstituées) :
# front de port de Mesnil-Saint-Père (parkings, base nautique, plage).
CLEARINGS_PX = [[(785, 1300), (835, 1245), (905, 1290), (870, 1425), (795, 1425)]]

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


def water_mask(im, lab):
    r, g, b = im[..., 0], im[..., 1], im[..., 2]
    w = ((b - r >= 9) & (b >= g - 18) & (r + g + b < 220) & (r < 45)) | ((r + g + b < 80) & (b >= g - 8) & (r < 22))
    w &= ~lab
    w = ndi.binary_opening(w, iterations=1)
    w = ndi.binary_closing(w, iterations=7)
    comp, _ = ndi.label(w)
    w = comp == comp[SEED_PX[1], SEED_PX[0]]
    # Les étiquettes posées sur l'eau laissent des trous : on les bouche.
    w = ndi.binary_fill_holes(w)
    img = Image.fromarray(w.astype(np.uint8) * 255)
    ImageDraw.Draw(img).polygon(PORT_BASIN_PX, fill=255)
    w = np.asarray(img) > 0
    # Retire les filaments (bords de textes collés à la rive).
    w = ndi.binary_opening(w, iterations=2)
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
    cls[water] = 0
    return cls


def main(path):
    im = np.asarray(Image.open(path).convert('RGB')).astype(int)
    h, w = im.shape[:2]
    lab = labels_mask(im)
    water = water_mask(im, lab)
    area_px = water.sum()
    s = (LAKE_AREA_M2 / area_px) ** 0.5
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
