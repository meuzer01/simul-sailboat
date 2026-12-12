# Univers : lac de la Forêt d'Orient

| Fichier | Rôle |
|---|---|
| `foretOrientLake.ts` | `WorldQuery` : profondeur, rive (collisions), abri du vent, zones, bouées. Sans Three.js. |
| `features.ts` | Plages, réserve, villages, corps-morts, repères nommés (placés à la main). |
| `port.ts` | Plan du port de Mesnil-Saint-Père (digue, pontons, cale, bâtiments, départ). |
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
recaler `ORIGIN_PX`, `PORT_BASIN_PX` et `satPx` dans `features.ts`.

## Ce qui est approximatif

- Profondeurs : modèle (0 m au bord, ≈ 18 m au centre, moyenne ≈ 9,8 m), sans bathymétrie ; ordres de grandeur validés par fab.
- Zones réglementées et bouées : tracées d'après le plan des zones ; la réserve (anse des Oiseaux) est confirmée par fab.
- Port : relevé sur la vue satellite (≈ 5 m de précision), pontons de 105 m.
