# Service de statistiques (page /stats)

Petit serveur Node **sans dépendance** qui reçoit un résumé anonyme par partie
(`src/stats/`) et sert le tableau de bord `https://simulboat…/stats/`.

- Adresse IP complète enregistrée avec chaque partie (demande de fab : le
  simulateur n'est diffusé qu'à ses testeurs) et affichée sur /stats (colonne IP
  et regroupement par IP). `X-Forwarded-For` n'est cru que si la requête vient
  d'Apache en local (127.0.0.1 / ::1), et seulement sa dernière valeur.
  Pas de cookie ; identifiant de partie aléatoire.
- Pseudo : si le joueur est connecté à son compte régate, le jeu joint son jeton
  aux envois ; le serveur en déduit le pseudo (le jeton n'est pas stocké dans
  stats.json) et l'affiche sur /stats (colonne Joueur, joueurs par IP).
- Stockage : `data/stats.json` (~0,5 Ko par partie, 20 000 parties max).
- Limites : corps ≤ 4 Ko ; par IP 20 parties/h et 60 envois/10 min ; 3 000 parties/h au total.

## Régate du lac (`/api/regate/…`)

Le même service gère les comptes de la régate (pseudo + mot de passe haché avec
scrypt et un sel par compte ; le mot de passe n'est jamais stocké) et le tableau
des scores (meilleur temps par pseudo). Données : `data/regate.json` (variable
`REGATE_DATA`), sans adresse IP. Jeton de connexion aléatoire, gardé par le
navigateur (localStorage) ; le serveur n'en garde que l'empreinte SHA-256 (90 jours).
Limites par IP : 30 connexions/inscriptions par 10 min, 10 inscriptions/h, 30 résultats/h.
Temps accepté : 60 s à 4 h.

### Challenge « The Frenchy Sailor Cup 2026 » (`server/challenge.mjs`)

- Une course par semaine, du **lundi 4 h au lundi 4 h (heure de Paris)** ; course 1
  le lundi 14 décembre 2026, 8 courses. Avant : semaine d'essai (vent Nord 30 km/h,
  sans points) ; après la 8e : courses hebdomadaires hors challenge.
- Au reset, le vent de la nouvelle semaine est tiré (sauf en mode manuel du back-office, qui fixe direction et force ; direction à ≥ 30° de la
  précédente, jamais entre 45° et 145° ni entre 240° et 300° (Est et Ouest, trop faciles), pas de 5°, force 15/30/55/70 km/h) et gardé dans `regate.json`
  (`semaines`). Le service vérifie chaque minute : pas besoin de cron.
- Points d'une course (meilleur temps de la semaine) : 50/40/30/20/10, puis 5 ;
  course ratée −5, total jamais négatif. Calculés à partir des résultats gardés
  (chaque résultat porte son numéro de semaine).
- Un temps envoyé avec une semaine qui n'est plus la semaine en cours est refusé (409).
- **Robots** (`server/bots.mjs`, demande de fab) : marinDu77, Erwan29, morbihanpower.
  Pas de simulation ni de cron : le service écrit leurs temps lui-même (vérification
  toutes les 5 s). Chaque semaine, 2 à 4 temps par robot entre lundi et samedi 23 h,
  tirés entre le 1er et le 8e temps du tableau (13-17 min si personne n'a couru,
  ≤ 90 s derrière s'il n'y a qu'un temps) ; mercredi midi → jeudi 22 h, un robot bat
  le meilleur temps de 2 à 7 s. Comptes sans mot de passe (connexion impossible) ;
  programme gardé dans `semaines[n].robots`.

Rien à changer sur le VPS : le déploiement recopie
`server/` et redémarre le service, qui crée `data/regate.json` au premier compte.

## Back-office (page /stats)

La page /stats est un back-office : identifiant + mot de passe obligatoires pour
`GET /api/stats` et toutes les routes `/api/admin/…` (vérifiés côté serveur,
`adminAuth.mjs`). Le mot de passe n'est jamais dans le dépôt : seul un hachage
scrypt est gardé dans `data/admin.json` sur le VPS. Le déploiement l'écrit à partir
du secret GitHub `ADMIN_PASSWORD` (identifiant `admin`) ; à la main :
`printf '%s' 'mot-de-passe' | node admin-password.mjs admin`. Sans ce fichier, le
back-office répond 503 (fermé). 20 mots de passe faux par IP et par 10 min au plus.

Rubrique « Régate et challenge » : tableaux complets de chaque course et du
challenge (robots signalés 🤖), interrupteur **Auto / Manuel** des robots
(auto par défaut) et, en manuel, formulaire pour ajouter un temps à un robot
dans la course en cours. En repassant en auto, les régates programmées pendant
le mode manuel sont sautées.

## En local

```sh
npm run stats-server   # terminal 1 : http://127.0.0.1:8787/api/stats
npm run dev            # terminal 2 : Vite relaie /api vers le service
# jeu : http://localhost:5173/   tableau de bord : http://localhost:5173/stats/
```

`?stats=0` dans l'URL du jeu désactive l'envoi.

## Installation sur le VPS (une fois)

1. Copier `server/` dans `/home/fabrice/simulboat-stats/` et créer `data/`.
2. `sudo cp simulboat-stats.service /etc/systemd/system/ && sudo systemctl enable --now simulboat-stats`
3. Apache (vhost HTTPS `025-simulboat-le-ssl.conf`, et le vhost :80 s'il ne redirige pas) :
   ```apache
   ProxyPass        /api/ http://127.0.0.1:8787/api/
   ProxyPassReverse /api/ http://127.0.0.1:8787/api/
   ```
   avec `mod_proxy` et `mod_proxy_http` activés (`sudo a2enmod proxy proxy_http`),
   puis `sudo apachectl configtest && sudo systemctl reload apache2`.

Ensuite, le workflow « Déploiement » recopie `server/` et redémarre le service
à chaque déploiement (si le dossier existe sur le VPS).
