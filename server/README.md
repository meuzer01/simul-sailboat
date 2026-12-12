# Service de statistiques (page /stats)

Petit serveur Node **sans dépendance** qui reçoit un résumé anonyme par partie
(`src/stats/`) et sert le tableau de bord `https://simulboat…/stats/`.

- Aucune donnée personnelle : pas d'IP stockée (elle ne sert qu'au limiteur de
  débit, en mémoire), pas de cookie, identifiant de partie aléatoire.
- Stockage : `data/stats.json` (~0,5 Ko par partie, 20 000 parties max).
- Limites : corps ≤ 4 Ko ; par IP 20 parties/h et 60 envois/10 min ; 3 000 parties/h au total.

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
