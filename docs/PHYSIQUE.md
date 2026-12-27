# Physique du vent et du voilier

Lot « Physique » : `src/physics/`. Modèle simplifié mais juste, calé sur les
polaires réelles du Bénéteau First 265. Ce document sert aussi de base aux
explications pédagogiques : chaque effet ci-dessous est observable dans la
télémétrie.

## Vent (`gustyWind.ts`)

- **Départ** (`startupWind`) : direction tirée au hasard du Nord ± 20°, force
  moyenne fixée à 30 km/h. « Vent au hasard » (`randomInitialWind`) tire du Nord
  ± 20°, 5 à 15 km/h. Ensuite l'utilisateur règle force, direction, rafales et bascules
  (`SimCommand` `wind`) : **effet immédiat**.
- **Fluctuations** : la force varie lentement (~20 s) ; des **rafales** arrivent
  environ toutes les 40 s (montée 2 s, palier 4 à 10 s, retombée 3 s), avec une
  petite rotation du vent ; la direction **bascule** lentement (~60 s), sans
  jamais dépasser `shiftAmplitude`.
- `gustiness` = 0 et `shiftAmplitude` = 0 : vent parfaitement établi (utile pour
  un exercice). `gustiness` = 1 : pointes à environ +50 %.
- Vent uniforme sur le lac pour l'instant (pas de dévente sous les rives).
- Reproductible : même graine (`?seed=`) = mêmes rafales.

## Voilier (`sailboatPhysics.ts`)

4 degrés de liberté : avance, glissement latéral (dérive), lacet, gîte. Pas fixe 1/120 s.

1. **Vent apparent** = vent réel − vitesse du bateau. En avançant, il vient plus
   de l'avant et forcit (au près, au travers).
2. **Voiles** : l'écoute ne fait que *retenir* la voile. Elle s'ouvre jusqu'à
   l'angle permis par l'écoute, ou jusqu'à se mettre dans le lit du vent : elle
   **faseye** alors. Elle passe sous le vent à chaque virement ; au vent arrière
   la bôme reste en place jusqu'à 12° « sur la panne », puis **empanne**.
3. **Incidence** = angle entre le vent apparent et la voile. Petite incidence :
   faseyement, penon **au vent** qui se lève. Bonne incidence (≈ 10 à 20°) : les
   deux penons filent, la voile porte au maximum. Trop d'incidence : la voile
   **décroche**, le penon **sous le vent** tourbillonne, la traînée explose.
   Au portant, la voile pousse surtout par sa traînée (décrochage normal).
4. **Interactions** : le génois dévie le vent sur la GV (la GV se règle un peu
   plus ouverte qu'on ne croit) ; au grand largue et vent arrière, la GV
   **dévente** le génois.
5. **Gîte** : la force latérale des voiles, haute, contre la quille, basse, fait
   gîter ; le lest redresse (`GM` ≈ 1,3 m). La gîte réduit la surface utile des
   voiles (× cos²) et augmente la résistance. Elle crée aussi de la **barre
   ardente** (le bateau veut lofer).
6. **Carène** : frottement + résistance de vague, qui monte en flèche vers la
   vitesse de carène (≈ 6,6 nds) : le « mur » qui plafonne la vitesse.
7. **Quille** : s'oppose au glissement latéral à condition d'avoir de la vitesse.
   Elle travaille avec un petit **angle de dérive** (2 à 4° au près) ; à faible
   vitesse, elle décroche et le bateau glisse en crabe.
8. **Safran** : n'agit qu'avec de la vitesse dans l'eau. Barre au-delà de ≈ 20° :
   le safran décroche et freine. Face au vent, le bateau s'arrête et ne répond
   plus à la barre : il faut garder de l'élan pour virer.
   Il finit par reculer ; pour repartir : génois bordé, GV choquée à moitié et barre
   inversée tant qu'il recule (`src/sim/inIrons.ts` prévient dès 0,3 nœud, hors régate,
   et sait faire la manœuvre à la place du joueur).
9. **Équilibre** : la position des centres d'effort (voiles orientées, gîte)
   face au centre de dérive donne la tendance à lofer ou abattre ; GV seule le
   bateau lofe, génois seul il abat.
10. **Échouage** : si le centre ou l'étrave quitte l'eau navigable
    (`WorldQuery.isNavigable`), le bateau s'arrête net (`SailboatPhysics.grounded`).
    Si l'arrêt se fait sur un HAUT-FOND (de l'eau aux deux sondes, mais moins que
    le tirant d'eau), `SailboatPhysics.stranded` passe à vrai : la simulation en fait
    un échouage (`state.stranded`), la partie est finie (fenêtre « Relancer une
    partie », abandon en régate). Contre un ouvrage (profondeur ≤ 0), simple arrêt.
11. **Facteur de déplacement** (`PhysicsStepInput.advanceFactor`, option
    « vitesse ×2 ») : la position avance de `vitesse × dt × facteur`. Seule la
    distance parcourue change ; vitesses, efforts, polaires et télémétrie restent
    calés sur le vrai bateau (les tests de polaires tournent avec le facteur 1).

### Spi symétrique (`spinnaker.ts`, `spinnakerCrew.ts`)

Spi de 53,5 m² (constructeur) sur tangon de 3,07 m, à deux réglages :

- **Bras** : place le tangon, idéalement perpendiculaire au vent apparent (angle du
  tangon depuis l'étrave = vent apparent − 90°, entre 8° et 65°).
- **Écoute** : à choquer jusqu'à ce que le bord au vent commence à se replier. 4° trop
  choqué : repli ; 16° : le spi se dégonfle, et il faut reborder jusqu'à 2° pour le
  regonfler. Trop bordé : moins de poussée, davantage d'effort latéral.
- **Effort** : coefficients de l'ORC (VPP Documentation 2023, tableau 5.6) × rendement
  (tangon, écoute, gonflage). Sous 62° de vent apparent le spi se replie, sous 50° il ne
  porte plus du tout.
- **Équipage** (`SpinnakerCrew`) : à l'envoi, il prérègle bras et écoute, puis enroule le
  génois ; à l'affalage, il le rend comme il était. À l'empannage, il passe le tangon (3 s).
- **Départ au lof** : non programmé, il vient de l'équilibre des efforts. Au banc d'essai,
  pilote automatique et spi réglé : tient à 40 km/h ; part au lof vers 45 km/h au largue
  (110°), 60 km/h à 135°, et tient encore à 70 km/h à 165°.
- Gain mesuré : +0,4 à 0,6 nd du largue au vent arrière, rien au travers.

### Réglages avancés (option)

- **Chariot** : décale la bôme jusqu'à 8° vers le vent (+) ou sous le vent (−).
- **Hale-bas** : choqué alors que l'écoute est choquée, la bôme monte, la voile
  vrille et perd de la puissance.
- **Cunningham** : aplatit la GV, moins de puissance, décroche un peu plus tard.

Sans l'option, ces effets sont neutres.

### Penons et faseyement (`SailTelemetry`)

| Champ | 0 | 1 |
|---|---|---|
| `telltales.windward` | file bien | levé : voile trop choquée / bateau trop lofé |
| `telltales.leeward` | file bien | décroché : voile trop bordée / bateau trop abattu |
| `luffing` | voile pleine | faseye complètement (incidence < 5°) |

`angleOfAttack` (rad) donne l'incidence effective, `lift`/`drag` les efforts (N).

## Calage

Paramètres : `params.ts` (`FIRST_265_PHYSICS`) ; grandeurs générales lues dans
`BoatSpecs` (déplacement, surfaces, longueur de flottaison, tirant d'eau).
Polaires de référence : `polars.ts` (keelindex.com), `polarSpeedKnots()` donne
la vitesse cible (utile à la pédagogie). Écart du modèle, régleur parfait :

| Vent réel | 52° | 75° | 90° | 120° | 150° |
|---|---|---|---|---|---|
| 6 nds (réf.) | 4,3 (4,3) | 4,8 (4,6) | 4,9 (4,6) | 4,3 (4,5) | 3,1 (3,5) |
| 10 nds | 5,8 (5,6) | 6,2 (6,0) | 6,2 (6,2) | 5,9 (6,2) | 5,0 (5,3) |
| 14 nds | 6,4 (6,2) | 6,9 (6,5) | 7,0 (6,6) | 6,8 (6,9) | 6,1 (6,4) |

Les tests (`sailboatPhysics.test.ts`) vérifient ±15 %. Si le lot Voilier change
`FIRST_265` (déplacement, surfaces), relancer `npm test` et retoucher `params.ts`.

`harness.ts` fournit un banc d'essai sans navigateur (`sailAtTwa`,
`bestSpeedAtTwa`) avec pilote automatique et régleur à incidence visée.

## Guide de réglage (`trimGuide.ts`)

- **Réglage idéal** d'une voile : incidence 2° sous le seuil de décrochage du
  penon sous le vent (GV 18°, génois 17°). Les deux penons filent et le banc
  d'essai montre que le bateau y va à 1-2 % de sa vitesse maximale.
  `idealSailAngles()` corrige l'angle réel de la voile de l'écart entre son
  incidence et l'incidence visée (dérive et déviation du génois comprises).
- **Zone vent debout** : `NO_GO_HALF_ANGLE_TRUE` = 40° du vent réel (≈ 25-30°
  du vent apparent). Le meilleur VMG du modèle est vers 40-42° par vent faible
  et 35-38° par vent frais ; les polaires réelles du First 265 placent le près
  vers 40-45°.
- Affichés sur la rose des vents du panneau Vent (voiles actuelles en rouge,
  idéales en bleu, zone hachurée).
