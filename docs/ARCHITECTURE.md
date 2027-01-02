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
| Position | m | repère monde : x = Est, y = Nord, origine `GEO_ORIGIN` = centre du bassin du port de Mesnil-Saint-Père |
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
| `world.ts` | `WorldQuery`, `LakeZone`, `Buoy` | profondeur, zone navigable, point de départ ; en option : distance et normale de rive (collisions), abri du vent, zones réglementées, bouées | Univers |
| `views.ts` | `WorldView` | lac, port, rives, ciel en 3D | Univers |
| `boat.ts` | `BoatSpecs`, `BoatControls`, `BoatState`, `BoatTelemetry` | données du voilier | Voilier (specs) / Physique (état) |
| `boatGeometry.ts` | `BoatGeometry`, `FIRST_265_GEOMETRY`, `sailCentreOfEffort` | géométrie partagée rendu/physique (voiles, quille, safran, CG) | Voilier |
| `views.ts` | `BoatView` | coque, voiles, **penons** en 3D | Voilier |
| `wind.ts` | `WindModel`, `WindSettings`, `WindSample` | vent réel, rafales, bascules | Physique |
| `physics.ts` | `BoatPhysics` | intègre `BoatState`, publie `BoatTelemetry` | Physique |
| `controls.ts` | `ControlInput`, `UiLayer`, `SimCommand` | entrées, interface, commandes | Pédagogie/UI |
| `pedagogy.ts` | `Pedagogy`, `Advice` | conseils contextuels en français | Pédagogie/UI |
| `traffic.ts` | `TrafficModel`, `TrafficBoat` | autres voiliers du lac (état lisible par vues et UI) | Trafic |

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
- **Surimpressions** (`SceneOverlay`, `views.ts`, dossier `src/fx/`) : sillage
  et bras de vague d'étrave en bandes d'écume continues (`WakeFoam`), contact
  coque/eau (`WaterContact` : ombre portée sur l'eau, occlusion, ligne d'eau,
  moustache d'étrave, écume le long du bordé, reflet du bateau dans le shader du
  lac via ses uniformes `uBoat*`), trace du trajet et ligne de cap
  (`TrackLines`). Les blancs d'écume dépassent 1 (`FOAM_WHITE`) pour rester
  blancs après le tone mapping ACES (exposition 0,62). Elles lisent l'état interpolé et les options
  (`showWake`, `showTrack`, `showHeadingLine`), se vident au `reset`, et se
  figent en pause (elles avancent au temps simulé).
- **Facteur de déplacement** (`SimOptions.speedFactor`, défaut ×2, touche V) :
  passé à la physique en `PhysicsStepInput.advanceFactor`, il multiplie
  seulement la distance parcourue à chaque pas. Efforts, polaires, gîte,
  rotation et nœuds affichés restent ceux du vrai First 265 : c'est comme
  naviguer sur un lac deux fois plus petit.
- **Bateaux de pêche** (`src/world/fishingBoats.ts`) : tirés au hasard avec la
  graine (`fishingFleet(seed)` dans `modules.ts`, mêmes positions pour la
  physique et le rendu), hors zones, chenal du port et rives ; le monde passé à
  la physique est enveloppé par `withFishingBoats` pour qu'ils soient des
  obstacles.
- **Mouettes** (`src/fx/seagulls.ts` + `seagullsModel.ts`, surimpression) : 100
  mouettes posées tête au vent, qui s'envolent à moins de 50 m d'un bateau et se
  reposent ≈ 500 m plus loin sur l'eau libre ; 8 groupes de 5 à 10 oiseaux qui
  passent à 16-24 m au-dessus d'un bateau. Une seule InstancedMesh, battement
  d'ailes dans le shader. Activées ou non dans le back-office (/stats, « Réglages
  du jeu ») : le jeu lit `GET /api/reglages` au démarrage (server/settingsStore.mjs,
  data/reglages.json) ; sans réponse, elles sont affichées.
- **Son** (`src/audio/`, tout est fabriqué en Web Audio, aucun fichier) : `soundDirector.ts`
  décide quoi entendre à partir de l'état (pur, testé : vent apparent, vitesse, faseyement et
  claquement des voiles, envols et groupes de mouettes), `synth.ts` calcule les échantillons,
  `soundVoices.ts` les joue, `soundOverlay.ts` relie le tout et porte le bouton du son.
  Un seul `AudioContext` pour le jeu, `gameAudio()` (`audioEngine.ts`) : limiteur commun,
  coupure mémorisée, suspendu onglet caché, ouvert au premier geste du joueur. Un écran
  d'accueil appelle `gameAudio().hold()` à son affichage, puis `gameAudio().start()` dans le
  clic qui lance la partie. Un nouveau son se branche avec `gameAudio().onReady(…)`.
- **Voilier fantôme** (`src/traffic/ghostBoat.ts`, enveloppe du trafic) : suit la route
  moyenne du joueur en louvoyant en longs bords autour d'elle et la coupe toutes les
  5 minutes en moyenne, sans viser la collision (mais il est solide comme les autres
  voiliers). Désactivé par défaut ; un interrupteur pour le mode normal et un pour la
  régate dans le back-office. Pour essayer : `?fantome=1`.
- **Voiliers gêneurs** (`src/traffic/gateBoats.ts`, enveloppe du trafic) : pendant une régate
  « portes » seulement, quatre voiliers vont et viennent devant la porte B (Est), sur deux
  boucles en travers de la route du joueur, entre 60 et 270 m environ avant la porte, et un cinquième juste derrière elle, à la sortie. Ils ne
  l'évitent PAS (demande de fab). Essai en dev : `?depart=porte-b`, et `&vent=270` pour la
  direction du vent (régate déjà partie, voilier 300 m avant la porte, R recommence).
- **Vue cockpit** (`SimOptions.cockpitView`, touche O, défaut : vue orbitale) :
  `src/render/cockpitCamera.ts` place la caméra aux yeux du barreur, assis au
  vent (il change de bord au virement), regard par défaut vers les penons du
  génois. Glisser la souris tourne la tête (jusqu'en tête de mât), la molette
  zoome, le double-clic recentre ; les flèches restent à la barre. La position
  suit toute la gîte, l'horizon n'en suit qu'une partie (confort). L'orbite
  (`ChaseCamera`) est coupée pendant ce temps.
- **Spi** : `SimCommand` « spinnaker » (touche F) crée `controls.sails.spinnaker`
  (`up`, `sheet`, `guy`) ; la physique tient `BoatState.spinnaker` (envoi, tangon,
  gonflage) et `telemetry.spinnaker` (réglage idéal, écarts). Forme 3D :
  `boat/spinnakerShape.ts`, pure et testée. Spi envoyé, S / Z et D / E passent du génois
  au spi. Autorisé en régate (fab), départ toujours spi rangé. Panneau : `ui/spinnaker/`.
- **Moteur** (`src/physics/engine.ts`) : `SimCommand` « engine » (touche G) crée
  `controls.engine` (`on`, `throttle` de -1 à +1, flèches ↑ / ↓, cran au point mort) ; la physique
  tient `BoatState.engine` (démarreur, régime réel). La poussée s'annule à l'allure demandée,
  3 nœuds au plus ; en marche avant, l'hélice souffle sur le safran. Il ne marche que voiles rangées
  (fab, pour qu'on ne triche pas) : sinon G est refusé, et ressortir une voile le coupe ;
  `state.engineNotice` dit lesquelles (`ui/engine/engineNotice.ts`). Interdit en régate (coupé au
  départ), pas de fenêtre « face au vent » quand il tourne. En marche arrière, c'est l'arrière qui
  bute contre un ouvrage : on peut donc se dégager d'un ponton. Panneau : `ui/engine/`.
- **Autres voiliers** (`src/traffic/`, contrat `traffic.ts`, issue #6) : une
  dizaine de croiseurs placés avec la graine (`placeTraffic`), moitié en
  allers-retours au vent de travers (virement et empannage en alternance),
  moitié qui remontent au près (un virement), abattent au vent arrière puis
  empannent et relofent. Modèle cinématique (`SailingTraffic`) avancé au pas fixe
  par la simulation (`SimModules.traffic`, après la physique du joueur) : cap
  calé sur le vent courant, vitesse tirée des polaires du First 265, voiles et
  gîte selon le vent apparent. Ils anticipent rives, zones, port, bateaux de
  pêche, le joueur et les autres voiliers. `state.traffic` est en lecture seule ;
  le monde passé à la physique du joueur est enveloppé par `withTraffic`
  (capsule mobile autour de chaque coque = obstacle). Rendu : `TrafficView`
  (surimpression) réutilise `First265View` (couleur de coque variable, sans
  penons) et `WakeFoam`, avec masquage des détails, des ombres et de l'écume
  selon la distance. Affichés en bleu clair sur la mini-carte.
- **Régate du lac** (`src/regatta/`, bouton « Régate » à côté du « ? ») : parcours
  pur dans `course.ts` (schéma de fab : ligne de 50 m qui part de la bouée Sud,
  4e bouée rose au large du port, vers le sud jusqu'au bateau comité, une barque
  de pêche ajoutée à `fishingFleet` donc obstacle et visible ; départ et arrivée
  en la franchissant d'est en ouest ; bouées Ouest, Nord puis Est dans le sens
  horaire, chacune laissée à l'extérieur : on doit couper la demi-droite
  qui part de la bouée vers l'extérieur
du parcours, en tournant dans le sens horaire). `Regatta` (`regatta.ts`) suit les
  phases approche → compte (30 s dès 50 m de la ligne ; franchir d'est en ouest avant
  zéro = perdue) → départ → course (chrono en temps simulé) → arrivée/perdue. La
  simulation la fait avancer au pas fixe ; commande `{ type: 'regatta', action }`
  (effet immédiat). Pendant une régate : `state.windLocked` (vent `REGATTA_WIND`,
  30 km/h du Nord, rafales et bascules habituelles ; commandes de vent ignorées),
  déplacement choisi dans la fenêtre et bloqué (×2 par défaut, ×1 pour les puristes), R = régate
  perdue ; le vent et le déplacement d'avant sont rendus à la fin. En ×1 (`regatta/speed.ts`), le
  bandeau montre le temps réel et l'équivalent ×2 (moitié du temps + 3,5 %) ; le serveur enregistre
  l'équivalent, donc tous les tableaux sont en ×2, et la tempête est étirée du double.
  Affichage : `ui/regatta/` (fenêtre d'inscription, plan animé, scores, bandeau),
  `regatta/view/regattaLineView.ts` (pointillés rouges + « Départ »/« Arrivée » à
  plat sur l'eau), mini-carte (ligne et prochaine bouée). Comptes et scores :
  `server/regattaStore.mjs` dans le même service Node que /stats (`/api/regate/…`).
- **Procédure de départ** (classique, brume, tempête ; `regatta/startProcedure.ts`) : au lancement, le voilier
  est posé à 90 m de la ligne (`startPlacement.ts`), cap sur elle à 3 nœuds, au près si elle est face au vent.
  Premier signal 10 s après, puis 2 min, 1 min, 30 s et zéro (`START_SIGNALS` : pavillons L et P, corne).
  Ligne franchie avant zéro = `recalled` : revenir du côté départ puis la refranchir (`EARLY_START` à
  `'perdue'` pour l'autre règle). Commissaire et pavillons : `regatta/view/committeeView.ts`, accroché à la
  barque du comité ; bulles : `ui/regatta/startBubble.ts` ; corne : `state.regatta.horns`, jouée par
  `SoundOverlay`. Les « portes » gardent l'approche à 50 m et les 30 s, décrites ci-dessus.
- **Types de régate** (`src/regatta/gates.ts`) : `classique` (ci-dessus), `brume`, `tempete`, `ponts` ou `portes`,
  trois portes : la ligne de départ/arrivée et les deux de `GATES` (`makeGate` : centre,
  cap de passage, largeur), dans l'ordre voulu mais dans le sens imposé. Rendu :
  `regatta/view/gatesView.ts`. Pendant cette régate, les bouées Ouest, Nord et Est sont
  retirées de l'eau et remplacées par celles des portes (`WorldQuery.setRaceBuoys`). Le type de la prochaine course se choisit dans le
  back-office (`parcoursProchain`, POST `/api/admin/parcours`) et s'applique au reset du
  lundi ; `semaines[n].parcours` garde celui de chaque semaine, et un temps couru sur un
  autre parcours est refusé. Pour essayer : `?parcours=portes`,
  `?parcours=brume`, `?parcours=tempete` ou `?parcours=ponts` (temps non enregistrés).
- **Course « brume »** : le tour classique à l'envers (`courseFor('brume')`, construit par
  `reverseCourse` : Est, Nord, Ouest, bouées sur bâbord, ligne franchie d'ouest en est).
  Le temps de la régate, `WeatherOverlay` impose le brouillard (`ForetOrientView.setWeather`,
  orage du back-office suspendu) et `ui/raceInstruments/` remplace la mini-carte par un compas
  marin et un compteur de milles (`RegattaState.distance`, zéro au passage de la ligne). Aucune
  autre aide : la carte JPG n'a pas le tableau des bords. Les mots qui dépendent du sens du
  parcours viennent de `courseWords`.
- **Course « tempête »** : le même tour à l'envers, avec la mini-carte. Vent de départ par défaut : 170° à
  25 km/h (`STORM_START_WIND`, et `VENT_PARCOURS` côté serveur : en manuel, le vent du back-office passe devant).
  La tempête suit le bateau (`regatta/storm.ts`) : elle arrive à 1100 m avant la bouée Nord et repart à
  900 m après l'avoir passée. Vent à 70 km/h en 45 s, rotation de 85° (sens horaire) en 2 min, puis
  25 km/h en 45 s. `Simulation.stepStorm` l'écrit dans `state.storm`, règle le vent et déchire les
  voiles jusqu'à la fin de la course : le spi dès 60 km/h (`spinnakerTorn`) ; au vent maximum, toute
  voile qui faseye 15 s et le génois laissé 15 s à 100 % (`stormDamage.ts`, `boat.tornSails`, `sailTorn` ; bulle `tornBubbleHtml`).
  Une voile déchirée garde un quart de sa force.
  Avant le départ, rien ne doit annoncer la météo aux joueurs (surprise voulue par fab) : pour
  eux, c'est « la course à l'envers » ; seul le back-office la nomme « Tempête ».
  Essais : `?parcours=tempete` (course entière), `?depart=tempete` (déjà partie, 150 m avant la tempête ;
  `&vent=155` pour un autre vent).
- **Course « le tour des ponts »** (`ponts`, `regatta/piers.ts`) : s'amarrer aux quatre places de
  `RACE_PIERS` (E11, C31, F2, G1) dans l'ordre voulu. Ni ligne, ni compte à rebours, ni bouées :
  `approche` jusqu'au premier amarrage (le chrono part), `course`, puis `arrivee` au troisième
  ponton suivant (`PIERS_AFTER_START`). Une autre place ne compte pas (`wrongBerth`). Seule course où
  moteur et amarrage sont permis (`engineAllowed`). Lancée à moins de 200 m d'une place, elle laisse le
  bateau comme il est. `regatta/view/marshalsView.ts` dessine un commissaire au drapeau jaune (vert une
  fois la place faite) sur le ponton, au point `Berth.quay`.
- **Mer formée** (`src/sea/`, cette course seulement) : `StormSea` additionne quatre trains de
  vagues, avec la même formule dans le shader de l'eau (`SEA_GLSL`) et en TypeScript
  (`height`). L'eau n'a du relief que sur un carré de 300 m autour du bateau ; au-delà, il est
  dessiné par la lumière. Les phases avancent pas à pas (jamais vitesse × temps total).
  `BoatRide` fait tanguer le bateau et signale quand l'étrave enfourne (gerbe `Spray`, bruit
  `paquet`). Image et son seulement : les vagues ne freinent pas le bateau. Tout objet posé sur
  l'eau doit suivre `stormSea.height` (ou `rideOnSea` pour un shader).
- Modifier un contrat = mettre à jour ce document et prévenir les autres lots.
- Détail du modèle de vent et de la physique du bateau : `docs/PHYSIQUE.md`.

## 5. Arborescence

```
src/
  core/        unités, repères, boucle, Rng, bus d'événements (aucune dépendance)
  contracts/   interfaces entre modules + constantes partagées (First 265, vent du lac)
  sim/         état global et orchestrateur (Simulation)
  render/      contexte Three.js, caméra
  ui/          entrées clavier, HUD
  stubs/       bouchons provisoires, remplacés par les lots (voir stubs/README.md)
  audio/       son du jeu : vent, eau, voiles, mouettes, moteur audio commun
  world/       lot Univers : lac de la Forêt d'Orient (données, requêtes, rendu dans world/view/)
  modules.ts   point d'assemblage : quelle implémentation pour quel contrat
  main.ts      démarrage navigateur
```

Chaque lot crée son propre dossier (`src/world/`, `src/boat/`, `src/physics/`,
`src/pedagogy/`, `src/ui/`), branche son implémentation dans `src/modules.ts` et
supprime le bouchon correspondant.

## 5 bis. Univers : le lac de la Forêt d'Orient (`src/world/`)

- `ForetOrientLake` (`getForetOrientLake()`, instance partagée) implémente
  `WorldQuery` sans Three.js. Contour réel extrait d'une vue satellite par
  `tools/world/extract_lake.py` (23 km², ≈ 7 km du nord au sud), occupation du
  sol (eau, découvert, forêt) à maille de 10 m.
- **Collisions** : `shoreDistance(p)` (> 0 dans l'eau, ouvrages du port compris)
  et `shoreNormal(p)` (vers le large). Contact quand la distance passe sous la
  demi-largeur du bateau.
- **Profondeur** modélisée (pas de bathymétrie publique), validée par fab :
  0 m au bord, environ 18 m en plein centre, bassin du port à 3 m.
  `isNavigable(p, draft)` = `depthAt(p) > draft`.
- **Relief et forêt** (retour de fab) : berges presque plates (+2 m sur quelques
  centaines de mètres), forêt dense avec un rideau d'arbres continu au bord de
  l'eau, sauf côté port, plages et villages. Les mailles boisées (`wooded`,
  `woodedAt`) servent à la fois aux arbres affichés et à l'abri du vent.
- **Abri du vent** : `windShelter(p, windFrom)` ∈ [0 ; 0,65], part de vent retirée
  derrière les berges boisées (≈ 14 fois la hauteur des arbres). Le modèle de vent
  multiplie sa vitesse par `1 − abri`.
- **Zones** : réserve naturelle de l'anse des Oiseaux au nord-est (interdite, confirmé par fab), zones de baignade devant
  les plages de Mesnil, Géraudot et Lusigny (interdites aux voiliers), bassin du
  port. `zoneAt(p)` les renvoie avec un libellé français pour la pédagogie.
  Tracés approximatifs (relevés sur le plan des zones).
- Rendu : `ForetOrientView` (ciel, eau animée par le vent, terrain, forêts,
  villages, port, bouées). Le soleil projette des ombres (`renderer.shadowMap`
  activé dans `renderContext.ts`) et `scene.environment` est fourni pour les
  matériaux PBR du voilier. Caméra : near 0,5 m, far 12 km.
- **Jour ou coucher de soleil** : ambiance choisie dans le back-office (/stats,
  « Réglages du jeu ») et lue au démarrage (`src/settings/gameSettings.ts`) ; sans
  réponse du serveur, plein jour. Couleurs et lumières dans `SKY_MOODS`
  (`sky3d.ts`). Pour essayer sans changer le réglage : `?ciel=couchant` ou `?ciel=jour`.
- **Météo** (`src/weather/`, curseur du back-office à 3 positions : normal, brouillard,
  forte pluie ; cumulable avec le coucher de soleil) : image et son seulement, le vent et la
  physique ne changent pas. Ciel, lumière et brume dans `WEATHER_MOODS` (`sky3d.ts`), ronds de
  pluie dans l'eau (`water3d.ts`, `#ifdef RAIN`). `WeatherOverlay` applique le temps
  du moment et ajoute la pluie, les éclairs (rythme dans `storm.ts`, 3 flashs par seconde au plus,
  adoucis si le système demande moins d'animations) et le tonnerre fabriqué en Web Audio, qui
  suit l'éclair de 3 s par km. Un nouvel effet transparent à shader maison doit être placé
  avant `WeatherOverlay` dans `modules.ts` pour s'effacer dans la brume (`fadeInFog.ts`).
  Pour essayer : `?meteo=brouillard`, `?meteo=pluie` ou `?meteo=normal`.
- Aperçu de l'univers seul, caméra libre : `npm run dev` puis
  `/tools/world/preview.html?cam=x,y,alt&look=x,y,alt`.

## 6. Valeurs par défaut décidées

- Bateau : Bénéteau First 265 (7,93 m, bau 2,87 m, TE 1,50 m), GV lattée 17,5 m²
  + génois ~140 % de 21 m² sur enrouleur (`FIRST_265`, données constructeur).
- Vent de départ : du Nord ± 20° tiré au hasard, force moyenne 30 km/h
  (`LAKE_WIND_DEFAULTS.startSpeed`) ; « Vent au hasard » tire 5 à 15 km/h ;
  puis réglable par l'utilisateur.
- Penons affichés par défaut, commentaires activés (`DEFAULT_OPTIONS`).
- Écume, trace (2 min) et ligne de cap affichées ; déplacement ×2 (demande de fab).
- Clavier : G moteur · ↑ / ↓ manette. Pas de touche pour affaler toutes les voiles d'un coup (choix de
  fab) : P puis D suffisent.
- Clavier : T trace · C ligne de cap · V déplacement ×1/×2. Pas de touche pour l'écume :
  W (sous Q/S en AZERTY) la masquait par mégarde, l'écume reste donc toujours affichée.
- Tutoriel de démarrage (`src/ui/tutorial/`) : ouvert au lancement, simulation en pause
  derrière ; H ou bouton « ? » pour le rouvrir. **Toute nouvelle touche doit être ajoutée à
  `TUTORIAL_KEYS`** (et au test `tutorialKeys.test.ts`) en même temps qu'à `KeyboardInput`.
- Fenêtre « À propos » (`src/ui/about/`) : ouverte depuis l'aide (ordinateur et téléphone). Ses textes
  (`aboutText.ts`) décrivent le moteur graphique, la physique et le réalisme : les relire quand ceux-ci changent.

- **Téléphone** (`src/ui/mobile/`, portrait) : `main.ts` détecte le téléphone (`phone.ts`,
  `?mobile=1` pour forcer, `?mobile=0` pour ignorer) et charge à part `mobileUi.ts` et
  `mobile.css` ; l'ordinateur ne les télécharge pas. `TouchInput` remplace `KeyboardInput`
  (barre et écoutes au doigt), `MobileUi` remplace le HUD et le tutoriel. Carte, régate,
  collisions, échouage, confirmation, ris et vent sont les mêmes classes que sur ordinateur,
  restylées sous `html.phone`. Pas de vue cockpit sur téléphone (choix de fab). **Toute nouvelle commande au clavier doit aussi avoir un accès
  tactile**, et les conseils affichés ne doivent pas y parler de touches (`touchMath.ts`).
- **Accueil** (`src/ui/home/`) : à l'arrivée, vidéo en fond (`public/accueil/`, muette, version
  portrait pour téléphone) et scores : course de la semaine dès qu'un temps existe, sinon dernière course terminée. Le jeu se charge derrière,
  sa boucle démarre au clic ; une partie n'est donc comptée dans /stats qu'à ce moment.
  `?accueil=0` pour passer l'accueil (tests, captures).

## 7. Qualité et livraison

- TypeScript strict. `npm test` (Vitest) et `npm run build` doivent passer ; la CI
  GitHub Actions les lance sur chaque push et pull request.
- Tests obligatoires pour la physique et le vent (sans navigateur).
- Code et commentaires en français, identifiants en anglais.
- Build : site statique `dist/` aux chemins relatifs (`base: './'`), servi par
  Apache sur le sous-domaine simulboat (lot Déploiement).

## Application téléphone « Pilote » (`/pilote`)

Page à part du jeu (`pilote/index.html`, code dans `src/pilote/`), pour régler ses
voiles sur un vrai bateau. Aucun lien depuis le jeu, pas de Three.js.

- `compass.ts` : cap du téléphone (iPhone : autorisation demandée sur un appui ;
  Android : `deviceorientationabsolute`). HTTPS obligatoire, donc pas testable sur
  téléphone avec `npm run dev`. Le Nord magnétique suffit : on compare deux mesures.
- `advice.ts` : allure, angle des voiles, penons. Incidences idéales du jeu
  (`physics/params.ts`), mais polaires du VRAI First 265 (`FIRST_265_POLAR`), sans le
  facteur de vitesse du simulateur. La force du vent (faible, moyen, fort) sert à
  passer du vent réel au vent ressenti à bord.
- `flow.ts` : air autour des voiles (tourbillons portés par la toile, zone abritée
  au portant). `boatView.ts` : dessin, filets réguliers et pâles SOUS le bateau pour que les voiles se lisent d'abord (demande de fab). `sailCard.ts` : fiches des deux voiles.
  `trimKey.ts` : lecture des penons du génois en trois images (bordez, c'est bon, choquez).
- `alerts.ts` : avertissements. Risque d'empannage (vent à moins de 10° du plein
  arrière, cap stable : cap conseillé à 165° du vent), empannage à préparer (le cap dérive
  et atteint le plein arrière sous 7 s, ou l'a dépassé), gîte
  (25° et plus, lue sur l'inclinaison du téléphone), trop près du bout au vent (moins de
  38° pendant 5 s, ou moins de 50° et moins de 0,6 nœud pendant 2 s).
- `school.ts`, `sheetPad.ts` : mode école. L'élève tient trois écoutes (GV, génois bâbord,
  génois tribord) ; l'écoute au vent pas assez choquée met le génois à contre.
- `gps.ts` : vitesse du bateau (GPS du téléphone, calculée sur place, jamais envoyée).
- `sailShape.ts` : forme des voiles vues de dessus. Le génois change de bord en contournant
  le mât par devant (sa toile glisse dessus) ; il ne traverse ni le mât ni la grand-voile.
- `public/pilote/sw.js` : copie hors ligne, limitée à `/pilote/`.
- Essai sur ordinateur avec un curseur à la place du compas : `/pilote/?demo=1`.
