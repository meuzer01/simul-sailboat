/**
 * Textes de la fenêtre « À propos » (demande de fab) : origine du projet, moteur
 * graphique, calculs du vent et de l'eau, niveau de réalisme. Tout ce qui est dit
 * ici doit rester vrai dans le code : voir docs/PHYSIQUE.md et src/physics/params.ts.
 */
export interface AboutSection {
  title: string;
  /** Paragraphes (HTML simple, écrit ici : jamais de texte venu de l'extérieur). */
  paragraphs: string[];
  /** Liste facultative, après les paragraphes. */
  points?: string[];
}

export const ABOUT_INTRO =
  'Ce projet est avant tout un <b>outil ludique d’apprentissage de la voile</b>, à destination des débutants.';

export const ABOUT_SECTIONS: readonly AboutSection[] = [
  {
    title: 'Origine du projet',
    paragraphs: [
      'Au départ, c’était un simple simulateur de voile, juste pour apprendre à régler ses voiles et connaître les différentes allures. Le premier programme était « fait à la main », puis il a été boosté à coups d’IA pour arriver à cette version bien plus complète : le lac, son port, les régates, la météo…',
    ],
  },
  {
    title: 'Moteur graphique',
    paragraphs: [
      'Le jeu tourne directement dans le navigateur, sans rien installer. La 3D est affichée par la carte graphique grâce à <b>Three.js</b>, une bibliothèque libre qui s’appuie sur WebGL. Le programme est écrit en TypeScript.',
      'Le voilier, les voiles, le port et les arbres sont construits par le programme. L’eau est dessinée par un petit programme exécuté sur la carte graphique : ses rides et ses risées sombres suivent la direction et la force du vent, comme sur un vrai plan d’eau.',
    ],
  },
  {
    title: 'Mécanique des fluides',
    paragraphs: [
      'Le jeu ne simule pas chaque filet d’air ou d’eau, ce serait beaucoup trop lourd. Il calcule les forces qui s’exercent sur le bateau, <b>120 fois par seconde</b> :',
    ],
    points: [
      '<b>Vent apparent</b> : le vent réel, avec ses rafales et ses bascules, combiné à la vitesse du bateau.',
      '<b>Voiles</b> : chacune travaille comme une aile. Selon son angle avec le vent, elle faseye, porte ou décroche ; les penons montrent le résultat. Le génois dévie le vent sur la grand-voile, qui le prive d’air au vent arrière.',
      '<b>Coque</b> : le frottement de l’eau, puis la vague que le bateau crée et qui limite sa vitesse.',
      '<b>Quille et safran</b> : ce sont aussi des ailes, mais dans l’eau. La quille empêche de glisser de côté, le safran fait tourner, et tous deux perdent leur effet sans vitesse.',
      '<b>Gîte</b> : la poussée du vent couche le bateau, le lest de la quille le redresse.',
    ],
  },
  {
    title: 'Niveau de réalisme',
    paragraphs: [
      'Il a fallu trouver un <b>compromis entre réalisme et temps de calcul</b>, pour que la simulation reste fluide sur à peu près tous les ordinateurs actuels.',
    ],
    points: [
      '<b>Le bateau</b> : ses réactions aux réglages sont calées sur les vitesses connues d’un vrai First 265. Il a ensuite été rendu un peu plus rapide que le vrai, et il parcourt par défaut deux fois plus de distance, pour que les traversées soient moins longues.',
      '<b>Le lac</b> : les contours du lac de la Forêt d’Orient sont assez fidèles. Les décors autour (arbres, champs, bâtiments) sont simplifiés.',
      '<b>Les vagues</b> : elles font bouger le bateau à l’image, mais ne le freinent pas.',
    ],
  },
];
