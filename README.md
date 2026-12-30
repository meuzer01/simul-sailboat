# Simul Sailboat

Simulateur **pédagogique** de voilier en 3D (Three.js) pour apprendre à régler
ses voiles : un Bénéteau First 265 sur le lac de la Forêt d'Orient (Aube), au
départ du port de Mesnil-Saint-Père. Public débutant, sur ordinateur (clavier) et sur téléphone (tactile, portrait).

## Démarrer

```bash
npm install
npm run dev        # http://localhost:5173  (ajouter ?seed=1234 pour rejouer un départ)
npm test           # tests unitaires (Vitest)
npm run build      # build statique dans dist/ (servi tel quel par Apache)
```

Node.js 22 ou plus récent.

## Commandes (clavier par défaut)

| Touche | Action |
|---|---|
| ← / → | Barre |
| Q / A | Écoute de GV : border / choquer |
| S / Z | Écoute de génois : border / choquer |
| D / E | Enrouleur de génois : enrouler / dérouler |
| F | Spi : envoyer / affaler. Spi envoyé, S / Z règlent son écoute et D / E son tangon |
| P / M | Ris de GV : prendre (puis affaler) / larguer |
| B | Affaler toutes les voiles / les remettre comme avant |
| G | Moteur : démarrer / arrêter (interdit en régate) |
| ↑ / ↓ | Manette du moteur : marche avant / arrière, 3 nœuds au maximum |
| Espace | Pause |
| N | Pas à pas (en pause) |
| R | Réinitialiser |

La souris tourne autour du bateau, la molette zoome.

## Architecture

Lire **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)** avant de contribuer :
unités, repères, contrats entre modules et répartition des lots.
