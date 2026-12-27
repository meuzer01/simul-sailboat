# Univers : lac de la Forêt d'Orient

| Fichier | Rôle |
|---|---|
| `foretOrientLake.ts` | `WorldQuery` : profondeur, rive (collisions), abri du vent, zones, bouées. Sans Three.js. |
| `features.ts` | Plages, réserve, villages, corps-morts, repères nommés (placés à la main). |
| `port.ts` | Plan du port de Mesnil-Saint-Père (digue, pontons, cale, bâtiments, départ) et mini-port du Club Nautique Haute Seine (Grands Sillons). |
| `bases.ts` | Abords des bases nautiques (Picarde, Haute Seine) : bâtiments, bateaux à terre, chemins, plage. Relevés sur les vues aériennes de fab du 2026-12-27, redressées dans le repère monde. |
| `landcover.ts`, `geometry.ts` | Décodage de l'occupation du sol, outils géométriques et transformée de distance. |
| `data/*.ts` | **Généré** par `tools/world/extract_lake.py` (ne pas modifier à la main). |
| `view/` | Rendu Three.js : ciel et lumière, eau, terrain, arbres et maisons, port, bouées. |

## Régénérer le contour

La capture satellite d'origine n'est pas versionnée (image d'un service de
cartographie en ligne). Avec la capture fournie par fab :

```
pip install numpy pillow scipy scikit-image
python3 tools/world/extract_lake.py chemin/vers/capture.png
```

Le calage (origine au centre du bassin du port, 4,8 m/px, surface de 23 km²)
est décrit en tête du script. Si une nouvelle capture est utilisée, il faut
recaler `ORIGIN_PX`, `CAPTURES` et `satPx` dans `features.ts`.

Corrections locales (2026-12-12, d'après les captures détaillées de fab) :
chaque capture est calée sur la vue d'ensemble (`CAPTURES` : décalage +
échelle, trouvés par recalage automatique des masques d'eau), puis les tracés
relevés dans ses pixels corrigent le masque d'eau : bassin et abords du port,
anse du ponton des Grands Sillons, rive fine de Lusigny (deux pointes boisées,
anse, plage) et îlot au bout de la pointe nord. L'échelle reste calée sur le
contour d'origine.

## Ce qui est approximatif

- Profondeurs : modèle (0 m au bord, ≈ 18 m au centre, moyenne ≈ 9,8 m), sans bathymétrie ; ordres de grandeur validés par fab.
- Zones réglementées et bouées : tracées d'après le plan des zones ; la réserve (anse des Oiseaux) est confirmée par fab.
- Port : relevé sur la capture rapprochée de fab (≈ 1 m de précision) : digue de ≈ 500 m, pontons de 140, 151 et 163 m et brise-vague d'entrée de 154 m, leurs longueurs réelles (OpenStreetMap ; long ponton isolé au nord, on n'y accoste pas).
- Mini-port des Grands Sillons : ponton de ≈ 165 m, sa longueur réelle, 24 bateaux relevés un à un, cale au sud.
- Petits pontons (`SMALL_PIERS`) : embarcadère en L de Lusigny (≈ 40 m) et ponton droit de la base nautique de la Picarde (≈ 20 m), relevés sur les captures de fab du 2026-12-27. La rive a été corrigée à ces deux endroits (roselière, hauts-fonds).
