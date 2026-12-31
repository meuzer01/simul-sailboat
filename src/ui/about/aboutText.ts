/**
 * Textes de la fenêtre « À propos » (demande de fab) : origine du projet, moteur
 * graphique, calculs du vent et de l'eau, niveau de réalisme.
 * Texte relu et corrigé par fab (2026-12-31) : ne pas le reformuler sans son accord. Tout ce qui est dit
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
      'Au départ, c’était un simple simulateur de voile, juste pour apprendre à régler ses voiles et connaître les différentes allures. Le premier programme était « fait à la main » (simple coque vue de dessus et ses voiles), puis il a été boosté allègrement à coups d’IA pour arriver à cette version bien plus complète : le lac, son port, les régates, la météo…',
    ],
  },
  {
    title: 'Moteur graphique',
    paragraphs: [
      'Le jeu tourne directement dans le navigateur, sans rien installer. La 3D est affichée grâce à <b>Three.js</b>, une bibliothèque libre qui s’appuie sur WebGL. Le programme est écrit en TypeScript.',
      'L’eau est dessinée par une petite routine : ses rides et ses risées sombres suivent la direction et la force du vent, comme sur un vrai plan d’eau.',
    ],
  },
  {
    title: 'Mécanique des fluides',
    paragraphs: [
      'Le jeu ne simule pas chaque filet d’air ou d’eau, ce serait beaucoup trop lourd. Il calcule les forces qui s’exercent sur le bateau :',
    ],
    points: [
      '<b>Vent apparent</b> : le vent réel, avec ses rafales et ses bascules, combiné à la vitesse du bateau.',
      '<b>Voiles</b> : chacune travaille comme une aile. Selon son angle avec le vent, elle faseye, porte ou décroche ; les penons montrent le résultat. Le génois dévie le vent sur la grand-voile, qui le prive d’air au vent arrière.',
      '<b>Coque</b> : le frottement de l’eau, puis la vague que le bateau crée et qui limite sa vitesse.',
      '<b>Quille et safran</b> : ce sont aussi des ailes, mais dans l’eau. La quille empêche de glisser de côté, le safran fait tourner, et tous deux perdent leur effet sans vitesse.',
      '<b>Gîte</b> : la poussée du vent couche le bateau, le lest de la quille le redresse.',
      '<b>La force d’une voile</b> est la formule classique d’une aile : ½ × densité de l’air × surface × vitesse du vent apparent² × un coefficient qui dépend de l’angle. Un vent deux fois plus fort pousse donc quatre fois plus. La quille et le safran suivent la même formule, dans l’eau.',
      '<b>Le spi</b> utilise les coefficients publiés par l’ORC, l’organisme de jauge de la course au large.',
    ],
  },
  {
    title: 'Niveau de réalisme',
    paragraphs: [
      'Il a fallu trouver un <b>compromis entre réalisme et temps de calcul</b>, pour que la simulation reste fluide sur à peu près tous les ordinateurs actuels.',
    ],
    points: [
      '<b>Le bateau</b> : ses réactions aux réglages sont calées sur les vitesses connues d’un vrai First 27. Il a ensuite été rendu un peu plus rapide que le vrai, et il parcourt par défaut deux fois plus de distance, pour que les traversées soient moins longues (car moins de fun sur un simulateur que sur un vrai plan d’eau).',
      '<b>Le lac</b> : les contours du lac de la Forêt d’Orient sont assez fidèles. Par contre, les décors autour (arbres, champs, bâtiments) sont très simplifiés et approximatifs.',
      '<b>Les vagues</b> : elles font bouger le bateau à l’image, mais ne le freinent pas.',
    ],
  },
];
