# Architecture de Simul Sailboat

Document de référence pour tous les lots. Si une règle ici gêne, on la discute
et on met ce document à jour ; on ne la contourne pas en silence.

## 1. Principes

1. **Pédagogique avant tout** : physique simplifiée mais juste, toujours
   explicable à un débutant. Chaque grandeur utile à l'apprentissage (vent
   apparent, incidence, penons, gîte, dérive) est exposée dans la télémétrie.
2. **Une seule source de vérité** : `SimState` (`src/sim/state.ts`).
3. **Simulation et rendu séparés** : la physique tourne à pas fixe, sans DOM ni
   Three.js, et se teste sous Node. Le rendu ne fait que lire et interpoler.
4. **Contrats explicites** : les modules ne se parlent qu'à travers les
   interfaces de `src/contracts/`. L'assemblage se fait dans un seul fichier,
   `src/modules.ts`.
5. **Reproductible** : tout aléa passe par le `Rng` à graine (`src/core/rng.ts`),
   jamais par `Math.random()`. `?seed=1234` dans l'URL rejoue un départ.

## 2. Unités et repères (obligatoire)

Toutes les valeurs échangées entre modules sont **en SI et en radians**.
Les nœuds, km/h et degrés n'apparaissent qu'à l'affichage ou à la saisie, via
`src/core/units.ts` (`msToKnots`, `kmhToMs`, `radToDeg`…).

| Grandeur | Unité | Convention |
|---|---|---|
| Position | m | repère monde : x = Est, y = Nord, origine `GEO_ORIGIN` (port de Mesnil-Saint-Père, provisoire) |
| Cap, direction du vent | rad, [0, 2π[ | compas : 0 = Nord, π/2 = Est, sens horaire |
| Vent | rad | direction d'où il **vient** (vent du Nord = 0) |
| Angles relatifs au bateau | rad, ]-π, π] | **+ = tribord**, − = bâbord (vent apparent, angle de voile, barre…) |
| Gîte | rad | + = le bateau penche sur tribord |
| Commandes d'écoute | 0..1 | 0 = bordé à bloc, 1 = choqué à fond |
| Barre | -1..+1 | +1 = le bateau tourne vers tribord |

Rendu Three.js : `three.x = Est`, `three.y = altitude`, `three.z = −Nord`.
Les modèles 3D ont l'avant vers −Z. **Toujours** convertir avec
`worldToThree`, `threeToWorld` et `bearingToThreeYaw` (`src/core/frame.ts`).

## 3. Boucle de simulation

`src/core/loop.ts`, schéma à accumulateur :

- **Pas fixe** `fixedDt = 1/120 s` pour la physique, au plus 8 pas par image,
  durée d'image plafonnée à 0,25 s (onglet en arrière-plan).
- **Rendu** une fois par image, avec `alpha` ∈ [0, 1[ pour interpoler
  `prevBoat → boat`.
- `timeScale` : 0 = pause, 1 = temps réel, 2 = accéléré. `stepOnce()` en pause.

Ordre d'exécution, fixé par `src/sim/simulation.ts` :

```
Pas fixe (120 Hz)                       Image (≈60 Hz)
 1. commandes SimCommand en attente      1. entrées → state.controls
 2. wind.update, wind.sample(bateau)     2. interpolation prevBoat → boat
 3. prevBoat ← boat ; physics.step       3. WorldView, BoatView, caméra, rendu
 4. pedagogy.evaluate (4 Hz)             4. UiLayer.update(state)
```

## 4. Contrats (`src/contracts/`)

| Fichier | Interface(s) | Rôle | Lot |
|---|---|---|---|
| `world.ts` | `WorldQuery` | profondeur, zone navigable, point de départ | Univers |
| `views.ts` | `WorldView` | lac, port, rives, ciel en 3D | Univers |
| `boat.ts` | `BoatSpecs`, `BoatControls`, `BoatState`, `BoatTelemetry` | données du voilier | Voilier (specs) / Physique (état) |
| `boatGeometry.ts` | `BoatGeometry`, `FIRST_265_GEOMETRY`, `sailCentreOfEffort` | géométrie partagée rendu/physique (voiles, quille, safran, CG) | Voilier |
| `views.ts` | `BoatView` | coque, voiles, **penons** en 3D | Voilier |
| `wind.ts` | `WindModel`, `WindSettings`, `WindSample` | vent réel, rafales, bascules | Physique |
| `physics.ts` | `BoatPhysics` | intègre `BoatState`, publie `BoatTelemetry` | Physique |
| `controls.ts` | `ControlInput`, `UiLayer`, `SimCommand` | entrées, interface, commandes | Pédagogie/UI |
| `pedagogy.ts` | `Pedagogy`, `Advice` | conseils contextuels en français | Pédagogie/UI |

Règles :

- **La physique** modifie `BoatState` en place et renvoie la télémétrie. Elle ne
  lit que ses entrées (`PhysicsStepInput`), jamais l'UI.
- **Les vues** lisent, ne modifient jamais l'état.
- **Les entrées** modifient `state.controls` ; tout le reste (pause, vent,
  options, réinitialisation) passe par `sim.dispatch(SimCommand)`.
- **La pédagogie** reçoit un instantané en lecture seule et renvoie une liste de
  conseils à identifiant stable.
- **Penons** : la physique calcule `SailTelemetry.telltales` (0 = file bien,
  1 = perturbé, au vent et sous le vent) ; le Voilier les affiche ; la
  Pédagogie les commente.
- **Réglages avancés** (chariot, hale-bas, cunningham) : `SailControls.advanced`
  n'existe que si `options.advancedControls` est vrai. Tout module doit
  fonctionner sans. Ajouter un réglage = un champ dans `AdvancedSailControls`,
  rien d'autre à casser.
- **Géométrie du bateau** : `BoatSpecs.geometry` (repère bateau x avant, y tribord,
  z haut, origine = centre de la quille à la flottaison = `BoatState.position`).
  La physique y lit surfaces, centres de poussée et centre vélique orienté
  (`sailCentreOfEffort`) ; le modèle 3D est construit à partir des mêmes valeurs.
- **Options d'affichage** : `BoatView.setOptions?(options)` est appelé à chaque
  image avant `update` (penons visibles, réglages avancés).
- Modifier un contrat = mettre à jour ce document et prévenir les autres lots.

## 5. Arborescence

```
src/
  core/        unités, repères, boucle, Rng, bus d'événements (aucune dépendance)
  contracts/   interfaces entre modules + constantes partagées (First 265, vent du lac)
  sim/         état global et orchestrateur (Simulation)
  render/      contexte Three.js, caméra
  ui/          entrées clavier, HUD
  stubs/       bouchons provisoires, remplacés par les lots (voir stubs/README.md)
  modules.ts   point d'assemblage : quelle implémentation pour quel contrat
  main.ts      démarrage navigateur
```

Chaque lot crée son propre dossier (`src/world/`, `src/boat/`, `src/physics/`,
`src/pedagogy/`, `src/ui/`), branche son implémentation dans `src/modules.ts` et
supprime le bouchon correspondant.

## 6. Valeurs par défaut décidées

- Bateau : Bénéteau First 265 (7,93 m, bau 2,87 m, TE 1,50 m), GV lattée 17,5 m²
  + génois ~140 % de 21 m² sur enrouleur (`FIRST_265`, données constructeur).
- Vent de départ tiré au hasard : du Nord ± 20°, 5 à 15 km/h
  (`LAKE_WIND_DEFAULTS`), puis réglable par l'utilisateur.
- Penons affichés par défaut, commentaires activés (`DEFAULT_OPTIONS`).

## 7. Qualité et livraison

- TypeScript strict. `npm test` (Vitest) et `npm run build` doivent passer ; la CI
  GitHub Actions les lance sur chaque push et pull request.
- Tests obligatoires pour la physique et le vent (sans navigateur).
- Code et commentaires en français, identifiants en anglais.
- Build : site statique `dist/` aux chemins relatifs (`base: './'`), servi par
  Apache sur le sous-domaine simulboat (lot Déploiement).
