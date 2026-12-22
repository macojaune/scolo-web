# Mini-jeux et rencontres

L’accueil montre la dernière rencontre. Un clic sur son arme lance le jeu, si elle en a un. CAPES reste une image. Les liens « Rejouer » donnent accès aux jeux précédents. Les URL `/?jeu=sandale` et `/?jeu=coutelas` ouvrent directement le jeu et permettent de revenir à l’arme du moment. Le retour après connexion rouvre le résultat du jeu choisi.

Le serveur vérifie pour chaque accès une rencontre entre `SCOLO_CAMPAIGN_START` (par défaut `2026-10-28T00:00:00-04:00` inclus) et maintenant. Une rencontre antérieure seule ne débloque ni jeu, ni score, ni classement, ni image de partage. Les dates et les intervalles historiques restent visibles sans nommer les jeux verrouillés. Les anciens liens numériques ne redirigent que si le jeu est disponible.

## Maison Scolo sur Maco’misyon

`MACOMISYON_HOUSE_URL` est une URL HTTPS complète, optionnelle, lue à l’exécution côté serveur. Sans valeur, le lien du pied de page est absent. Sur DEV, utiliser `https://dev.macojaune.com/macomisyon?lieu=scolo`. Attendre la publication de la carte avant de configurer la cible PROD.

`GET /api/macomisyon/house` est public et mis en cache 10 secondes. Les autres méthodes renvoient 405. Les URL absolues viennent de `APP_URL`. Exemple fictif avec un seul jeu débloqué.

```json
{
  "lastEncounterAt": "2026-11-03T17:43:00.000Z",
  "session": { "startedAt": "2026-11-03T18:00:00.000Z", "status": "open", "participants": 2 },
  "pot": 12,
  "games": [{
    "id": "sandale",
    "playUrl": "https://dev-scolo.marvinl.com/?jeu=sandale",
    "rankingUrl": "https://dev-scolo.marvinl.com/?classement=sandale",
    "top": [{ "rank": 1, "name": "Lili · démo", "score": "00:08.4" }]
  }]
}
```

- `lastEncounterAt` couvre toutes les armes, même sans mini-jeu. Les dates futures et absentes sont ignorées.
- La manche ouverte fournit son début, le nombre de parieurs distincts et la somme des mises actives. La cagnotte de départ conditionnelle est séparée sur le site et exclue de `pot`. Sans manche ouverte ou en cas de panne des paris, `session` et `pot` valent `null`. Une manche ouverte sans mise donne deux zéros mesurés.
- Chaque classement contient jusqu’à trois records de la version courante avec le format du jeu. Si sa lecture échoue, `top` reste vide et les liens restent disponibles. Sans historique fiable, `games` est vide. Une date inconnue vaut `null`.
- `GET /api/macomisyon/encounters` reste le flux historique existant. Il peut inclure une date antérieure à la campagne. Seule la liste `games` de la maison indique les jeux accessibles.

## Jeux

- Digrain : vagues de scolos, déplacement horizontal et pulvérisation maintenue. La réserve baisse pendant le tir, remonte au repos et exige un relâchement après épuisement. Trois vies, difficulté croissante, trois minutes maximum. Le classement compte les scolos éliminés, puis départage par durée croissante.
- Au coutelas, la flèche balaie le terrain de gauche à droite puis revient. Un premier appui bloque la direction. La puissance monte puis redescend. Un deuxième appui la bloque et lance le coutelas. Après le premier appui, un décompte laisse 6 secondes à 0 point, 4,5 secondes à 1 500 et 3 secondes à partir de 3 000. À son expiration, le coutelas part à la puissance du moment. La pause suspend le décompte. Un viseur et des pointillés indiquent le point de chute pendant les deux premiers lancers de la partie. Dès le troisième, le joueur estime la distance avec la jauge de puissance. Le joueur peut cliquer ou toucher directement le terrain, ou utiliser le clavier. Seul un atterrissage dans le cercle du scolo compte. Chaque cible touchée accélère le balayage et la variation de puissance. Les impacts ratés restent visibles sur le terrain jusqu'au changement de cible. Une réussite rapporte 300, 200 ou 100 points au premier, deuxième ou troisième essai. Trois échecs sur la même cible ou trois minutes terminent la partie. Le terrain affiche « Perdu » et le score pendant deux secondes, puis le classement s’ouvre automatiquement. Le classement trie les points, puis la durée croissante.
- Les jeux se mettent en pause quand l'onglet devient invisible ou perd le focus. Échap met une partie en pause, puis ferme la modale au deuxième appui.

Chaque jeu utilise la même chaîne de sauvegarde, reprise après connexion, classement et partage que la sandale, avec des cookies et files d'attente distincts. Le paramètre public `classement` porte le nom du jeu, par exemple `?classement=sandale` et `?classement=coutelas`. Les onglets sont limités aux jeux débloqués. Depuis une partie de coutelas, l’onglet Sandale présente les temps enregistrés en lecture seule. Revenir sur Coutelas permet de retrouver le résultat de la partie et de rejouer. La consultation des records reste publique et ne crédite rien.

## Intégrité et gains

La seed est émise par le serveur. Digrain et coutelas utilisent une simulation déterministe en pas de 20 ms. Le serveur rejoue les commandes avant d'enregistrer le score : aucun score fourni par le navigateur n'est accepté. Les déplacements redondants sont regroupés par tick, mais les transitions de tir sont conservées. L'origine, la session, le propriétaire du reçu et la version du jeu restent vérifiés.

Chaque podium crédite 1, 2 ou 3 Zikak, uniquement par différence positive et avec un plafond de 3 par compte et par jeu sur sa durée de vie. Les crédits existants de la sandale ne sont pas réinitialisés. Les trois plafonds sont indépendants ; changer de version ne réinitialise pas les gains.

## Migration et livraison

La migration additive `2026-11-07-arcade-weapons-v7` ajoute `points INTEGER NOT NULL DEFAULT 0` aux parties et records existants, ainsi que `scolo_arcade_game_rewards` pour les deux nouveaux plafonds. Les lignes, identifiants et relations historiques restent inchangés. La table historique des récompenses sandale continue d'être utilisée.

Avant livraison DEV : sauvegarde SQLite cohérente avec comparaison de toutes les tables, répétition de la migration sur une copie, puis seconde application pour contrôler l'idempotence. La préparation compare toutes les colonnes historiques, même lorsqu'une nouvelle colonne est ajoutée. Le runtime hébergé Turso exige une préparation explicite ; cette livraison DEV n'autorise pas une migration ni une promotion PROD.

Vérifications locales : moteurs, rejouabilité, cibles atteignables, refus de résultats impossibles et d'association à un autre compte, isolation des jeux, plafonds de gains et retry, préservation des données historiques, types et lint. Parcours HTTP locaux à 1440 et 390 px : lancement, commandes, pause/reprise, lancer raté, fermeture et focus, accès aux classements sans débordement ni erreur JavaScript. Les données locales sont des fixtures jetables, isolées de DEV et PROD.
