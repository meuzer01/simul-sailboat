/**
 * Données du TUTORIEL de démarrage : la liste des touches (la même que
 * `KeyboardInput`, à tenir à jour ensemble) et, pour chacune, une petite
 * animation du bateau-schéma qui montre ce qu'elle fait.
 *
 * Tout est pur (pas de DOM) : `demoPose(id, t)` donne l'état du schéma au
 * temps `t` (secondes) de la démonstration, ce qui le rend testable.
 */

export type TutorialKeyId =
  | 'barre' | 'gv' | 'genois' | 'enrouleur' | 'ris' | 'spi' | 'affaler' | 'moteur'
  | 'pause' | 'pas' | 'reset' | 'trace' | 'cap' | 'vitesse' | 'cockpit' | 'aide';

export interface TutorialKey {
  id: TutorialKeyId;
  /** Touches affichées, dans l'ordre (ex. ['A', 'Q']). */
  caps: string[];
  /** Ce que fait chaque touche, dans le même ordre que `caps` (court). */
  roles: string[];
  title: string;
  /** Explication pour débutant, affichée sous le schéma. */
  explain: string;
  /** Valeurs `KeyboardEvent.key` (minuscules) qui sélectionnent cette démo. */
  keys: string[];
  group: 'reglages' | 'simulation';
}

export const TUTORIAL_KEYS: readonly TutorialKey[] = [
  {
    id: 'barre', caps: ['←', '→'], roles: ['à gauche', 'à droite'], title: 'Barrer',
    explain: 'Les flèches tournent le bateau. La barre franche part du côté opposé au virage, le safran (sous la coque) du même côté. Relâchez : la barre revient au centre.',
    keys: ['arrowleft', 'arrowright'], group: 'reglages',
  },
  {
    id: 'gv', caps: ['Q', 'A'], roles: ['border', 'choquer'], title: 'Écoute de grand-voile',
    explain: 'Border (Q) rapproche la bôme de l’axe du bateau ; choquer (A) la laisse partir vers l’extérieur. Au près on borde, au portant on choque.',
    keys: ['q', 'a'], group: 'reglages',
  },
  {
    id: 'genois', caps: ['S', 'Z'], roles: ['border', 'choquer'], title: 'Écoute de génois',
    explain: 'Même principe pour la voile d’avant : S borde le génois, Z le choque. Les penons (petits fils sur la voile) disent si le réglage est bon.',
    keys: ['s', 'z'], group: 'reglages',
  },
  {
    id: 'enrouleur', caps: ['D', 'E'], roles: ['enrouler', 'dérouler'], title: 'Enrouleur de génois',
    explain: 'D enroule le génois autour de son étai pour réduire la voile d’avant quand le vent forcit ; E le déroule.',
    keys: ['d', 'e'], group: 'reglages',
  },
  {
    id: 'ris', caps: ['P', 'M'], roles: ['prendre (puis affaler)', 'larguer (rehisser)'], title: 'Ris de grand-voile',
    explain: 'Prendre un ris (P) abaisse la grand-voile et la rend plus petite : moins de gîte dans le vent fort. Trois ris possibles ; un appui de plus sur P après le 3e ris affale toute la grand-voile. M fait le chemin inverse (rehisse, puis largue les ris). (Aussi au clic, panneau en bas à gauche.)',
    keys: ['p', 'm'], group: 'reglages',
  },
  {
    id: 'spi', caps: ['F'], roles: ['envoyer / affaler'], title: 'Spi',
    explain: 'La grande voile ronde à envoyer quand le vent vient de l’arrière. F l’envoie : l’équipage enroule le génois, et ses touches passent au spi. S borde et Z choque l’écoute : choquez jusqu’à ce que le bord au vent se replie, puis rebordez un peu. D recule et E avance le tangon, à mettre perpendiculaire au vent apparent. Par vent fort, affalez (F) : le bateau peut partir au lof.',
    keys: ['f'], group: 'reglages',
  },
  {
    id: 'affaler', caps: ['B'], roles: ['tout affaler / rehisser'], title: 'Toutes les voiles',
    explain: 'Un appui affale tout d’un coup : la grand-voile descend sur la bôme, le génois s’enroule, le spi rentre dans son sac. Un second appui remet les voiles comme elles étaient.',
    keys: ['b'], group: 'reglages',
  },
  {
    id: 'moteur', caps: ['G', '↑', '↓'], roles: ['démarrer / arrêter', 'marche avant', 'marche arrière'], title: 'Moteur',
    explain: 'G démarre le vieux diesel (ou l’arrête). ↑ pousse la manette vers la marche avant, ↓ vers la marche arrière ; elle reste où on la laisse et s’arrête au point mort au passage. Le moteur ne pousse pas au-delà de 3 nœuds. Il est interdit en régate.',
    keys: ['g', 'arrowup', 'arrowdown'], group: 'reglages',
  },
  {
    id: 'pause', caps: ['Espace'], roles: ['pause'], title: 'Pause',
    explain: 'Fige la simulation pour observer tranquillement les voiles et les penons. Les écoutes restent réglables pendant la pause.',
    keys: [' '], group: 'simulation',
  },
  {
    id: 'pas', caps: ['N'], roles: ['pas à pas'], title: 'Pas à pas',
    explain: 'En pause, avance la simulation d’un tout petit pas à chaque appui.',
    keys: ['n'], group: 'simulation',
  },
  {
    id: 'reset', caps: ['R'], roles: ['recommencer'], title: 'Réinitialiser',
    explain: 'Replace le bateau au point de départ, voiles et barre au neutre. Une fenêtre demande d’abord de confirmer (Oui / Non), pour éviter les appuis par mégarde. En régate, réinitialiser revient à abandonner : la course est perdue. Attention aux rives : si la quille se plante dans la vase (échouage), la partie est finie, et en régate c’est aussi un abandon.',
    keys: ['r'], group: 'simulation',
  },
  {
    id: 'trace', caps: ['T'], roles: ['trace'], title: 'Trace',
    explain: 'Affiche ou masque la trace du chemin parcouru sur l’eau (elle s’efface avec le temps).',
    keys: ['t'], group: 'simulation',
  },
  {
    id: 'cap', caps: ['C'], roles: ['ligne de cap'], title: 'Ligne de cap',
    explain: 'Affiche ou masque la ligne qui prolonge l’axe du bateau : là où il irait tout droit.',
    keys: ['c'], group: 'simulation',
  },
  {
    id: 'vitesse', caps: ['V'], roles: ['×1 / ×2'], title: 'Vitesse de déplacement',
    explain: 'Le bateau parcourt deux fois plus de chemin (×2, au démarrage) ou sa vraie distance (×1). Les réglages et les nœuds affichés ne changent pas.',
    keys: ['v'], group: 'simulation',
  },
  {
    id: 'cockpit', caps: ['O'], roles: ['vue cockpit'], title: 'Vue cockpit',
    explain: 'Passe de la vue autour du bateau à la vue du barreur assis dans le cockpit, et inversement. En cockpit, glissez la souris pour tourner la tête.',
    keys: ['o'], group: 'simulation',
  },
  {
    id: 'aide', caps: ['H'], roles: ['aide'], title: 'Aide',
    explain: 'Rouvre cette fenêtre à tout moment (ou le bouton « ? » en haut de l’écran). La simulation se met en pause pendant l’aide.',
    keys: ['h'], group: 'simulation',
  },
];

/** Durée d'une démonstration (s) : en mode automatique, on passe à la touche suivante après. */
export const DEMO_PERIOD = 6;

/** Retrouve la démo associée à une touche du clavier (`KeyboardEvent.key`). */
export function keyToDemo(key: string): TutorialKeyId | null {
  const k = key.toLowerCase();
  return TUTORIAL_KEYS.find((d) => d.keys.includes(k))?.id ?? null;
}

/** État du bateau-schéma à un instant de la démonstration. */
export interface DemoPose {
  /** Rotation du bateau, degrés (+ = vers la droite). */
  heading: number;
  /** Barre : -1 (virage à gauche) … +1 (virage à droite). */
  rudder: number;
  /** Écoutes : 0 = bordée … 1 = choquée (comme `SailControls`). */
  mainSheet: number;
  jibSheet: number;
  /** 0 = génois déroulé … 1 = enroulé. */
  jibFurl: number;
  /** Spi sur le schéma : absent, ou réglages (0..1) de l'écoute et du tangon. */
  spi: { sheet: number; guy: number } | null;
  /** 0 = GV haute … 3, 4 = affalée. */
  reef: number;
  /** Vue de côté (pour les ris) plutôt que de dessus. */
  side: boolean;
  /** Vitesse de défilement de l'eau (1 = normale, 0 = figée). */
  flow: number;
  /** L'eau avance par à-coups (pas à pas). */
  stepping: boolean;
  track: boolean;
  headingLine: boolean;
  wake: boolean;
  cockpit: boolean;
  paused: boolean;
  /** Opacité du bateau (réinitialisation). */
  opacity: number;
  /** Petit texte en surimpression (« ×2 », « PAUSE »…). */
  badge: string;
  /** Index de la touche « en train d'être appuyée » dans `caps`, -1 si aucune. */
  pressed: number;
}

const BASE: DemoPose = {
  heading: 0, rudder: 0, mainSheet: 0.3, jibSheet: 0.3, jibFurl: 0, spi: null, reef: 0, side: false,
  flow: 1, stepping: false, track: false, headingLine: false, wake: true, cockpit: false,
  paused: false, opacity: 1, badge: '', pressed: -1,
};

/** Bascule affichée/masquée : première moitié sans, seconde moitié avec. */
const half = (t: number): boolean => t % DEMO_PERIOD >= DEMO_PERIOD / 2;

export function demoPose(id: TutorialKeyId, time: number): DemoPose {
  const t = ((time % DEMO_PERIOD) + DEMO_PERIOD) % DEMO_PERIOD;
  const w = (2 * Math.PI * t) / DEMO_PERIOD;
  const p: DemoPose = { ...BASE };
  switch (id) {
    case 'barre': {
      // Barre en avance d'un quart de période sur le cap : on la pousse, le bateau tourne.
      p.rudder = 0.8 * Math.sin(w);
      p.heading = -24 * Math.cos(w);
      p.track = true;
      p.pressed = p.rudder > 0.1 ? 1 : p.rudder < -0.1 ? 0 : -1;
      break;
    }
    case 'gv': {
      p.mainSheet = 0.45 - 0.42 * Math.cos(w);
      const d = Math.sin(w); // > 0 : on choque
      p.pressed = d > 0.15 ? 1 : d < -0.15 ? 0 : -1;
      break;
    }
    case 'genois': {
      p.jibSheet = 0.45 - 0.42 * Math.cos(w);
      const d = Math.sin(w);
      p.pressed = d > 0.15 ? 1 : d < -0.15 ? 0 : -1;
      break;
    }
    case 'enrouleur': {
      p.jibFurl = 0.4 - 0.4 * Math.cos(w);
      const d = Math.sin(w);
      p.pressed = d > 0.15 ? 0 : d < -0.15 ? 1 : -1;
      break;
    }
    case 'ris': {
      // 0 → 1 → 2 → 3 → affalée → 3 → 2 → 1, à intervalles réguliers.
      const seq = [0, 1, 2, 3, 4, 3, 2, 1];
      const i = Math.min(seq.length - 1, Math.floor((t / DEMO_PERIOD) * seq.length));
      p.reef = seq[i]!;
      p.side = true;
      const prev = seq[(i + seq.length - 1) % seq.length]!;
      p.pressed = p.reef > prev ? 0 : p.reef < prev ? 1 : -1;
      break;
    }
    case 'spi': {
      // Au grand largue : génois, envoi, écoute choquée puis rebordée, affalage.
      p.heading = 105;
      p.mainSheet = 0.85;
      const up = t > 1 && t < 5.4;
      p.jibFurl = up ? 1 : 0;
      p.jibSheet = 0.8;
      if (up) p.spi = { sheet: 0.7 + 0.12 * Math.sin(1.6 * (t - 1)), guy: 0.75 };
      p.badge = up ? 'spi envoyé' : 'spi affalé';
      p.pressed = (t > 0.8 && t < 1.2) || (t > 5.2 && t < 5.6) ? 0 : -1;
      break;
    }
    case 'affaler': {
      const down = half(t);
      p.jibFurl = down ? Math.min(1, (t - DEMO_PERIOD / 2) / 0.8) : Math.max(0, 1 - t / 0.8);
      p.reef = down ? 4 : 0;
      p.flow = down ? 0.25 : 1;
      p.badge = down ? 'voiles affalées' : 'voiles hautes';
      p.pressed = t % (DEMO_PERIOD / 2) < 0.4 ? 0 : -1;
      break;
    }
    case 'moteur': {
      // Démarrage au point mort, marche avant, retour au point mort, marche arrière.
      p.reef = 4;
      p.jibFurl = 1;
      p.flow = t < 1.2 ? 0 : t < 3.2 ? 0.7 : t < 4 ? 0 : -0.5;
      p.badge = t < 1.2 ? 'point mort' : t < 3.2 ? 'marche avant' : t < 4 ? 'point mort' : 'marche arrière';
      p.pressed = t < 0.4 ? 0 : t >= 1.2 && t < 2 ? 1 : (t >= 3.2 && t < 3.6) || (t >= 4 && t < 4.6) ? 2 : -1;
      break;
    }
    case 'pause':
      p.paused = half(t);
      p.flow = p.paused ? 0 : 1;
      p.badge = p.paused ? 'PAUSE' : '';
      p.pressed = t % (DEMO_PERIOD / 2) < 0.4 ? 0 : -1;
      break;
    case 'pas':
      p.paused = true;
      p.stepping = true;
      p.badge = 'PAUSE · pas à pas';
      p.pressed = t % 1 < 0.25 ? 0 : -1;
      break;
    case 'reset': {
      // Disparaît puis réapparaît « au départ ».
      p.opacity = t < 2.5 ? 1 : t < 3.2 ? 1 - (t - 2.5) / 0.7 : Math.min(1, (t - 3.2) / 0.7);
      p.badge = t >= 2.5 && t < 4.5 ? 'retour au départ' : '';
      p.pressed = t >= 2.3 && t < 2.8 ? 0 : -1;
      break;
    }
    case 'trace':
      p.track = half(t);
      p.badge = p.track ? 'trace affichée' : 'trace masquée';
      p.pressed = t % (DEMO_PERIOD / 2) < 0.4 ? 0 : -1;
      break;
    case 'cap':
      p.headingLine = half(t);
      p.badge = p.headingLine ? 'ligne de cap affichée' : 'ligne de cap masquée';
      p.pressed = t % (DEMO_PERIOD / 2) < 0.4 ? 0 : -1;
      break;
    case 'vitesse':
      p.flow = half(t) ? 1 : 2;
      p.badge = p.flow === 2 ? 'déplacement ×2' : 'déplacement réel ×1';
      p.pressed = t % (DEMO_PERIOD / 2) < 0.4 ? 0 : -1;
      break;
    case 'cockpit':
      p.cockpit = half(t);
      p.badge = p.cockpit ? 'vue cockpit' : 'vue autour du bateau';
      p.pressed = t % (DEMO_PERIOD / 2) < 0.4 ? 0 : -1;
      break;
    case 'aide':
      p.badge = '?';
      break;
  }
  return p;
}
