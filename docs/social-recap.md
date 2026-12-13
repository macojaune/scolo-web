# Vidéos des apparitions

## Générer les brouillons localement

Depuis la racine du dépôt, après installation des dépendances, lancer
`corepack pnpm social:recap`. Il faut FFmpeg avec libx264 et Chromium pour
Playwright (`corepack pnpm exec playwright install chromium`, ou indiquer
l’exécutable existant dans `CHROMIUM_PATH`).

La commande lit le dernier résultat de l’API publique de Scolo. Elle refuse
les simulations, les résultats manquants et les apparitions qui ne correspondent
pas au règlement de la dernière manche. Elle utilise l’heure de Guadeloupe.
Les pseudos et identifiants de joueurs restent hors des fichiers produits.

Dans `.local/social/apparition-<numéro>/`, elle crée un post PNG 1080 × 1350,
une story PNG 1080 × 1920, un Reel muet de 7,5 secondes en MP4, une légende
et un brouillon de rappel. Relancer la commande remplace ces fichiers pour
la même apparition. Pour refaire uniquement la vidéo, utiliser
`corepack pnpm social:recap --reel-only`. Les transitions sont centrées sur
2,5 s et 5 s, soit quatre temps par séquence sur un morceau à 96 BPM.
Aucun envoi, aucune publication ni modification de Buffer.
Le lien de désinscription est un emplacement à compléter, sans service associé.

Le visuel compte les tickets gagnants et additionne leurs versements, mises
comprises. La cagnotte de départ de la manche suivante est isolée des mises
déjà reçues. Aucun remboursement ni bonus de reprise ne figure dans les gains.
Le texte propose le mini-jeu du coutelas uniquement quand celui-ci est visible.
Avant publication, vérifier que la manche et le mini-jeu sont encore d’actualité.


## Publications automatiques

La requête publique `app.socialRecaps` lit les règlements validés après un
identifiant d’apparition. Chaque page contient au plus vingt résultats anonymes,
dans l’ordre, avec la cagnotte initiale de **leur** manche suivante. Les ajouts
historiques et les aperçus n’ont pas de règlement. Le service refuse les réponses
simulées, hors production ou avec un portefeuille local.

Le minuteur systemd utilisateur relève ce flux toutes les minutes. La machine
de rendu doit être en ligne, avec une session utilisateur persistante au
redémarrage. Après une coupure, le curseur permet de récupérer les règlements
manqués. Buffer et Brevo ne dépendent ni de ce processus ni de Zernio.

Le service crée un seul MP4 muet par apparition, le transfère à Zernio,
puis vérifie et crée deux publications indépendantes via l’API v2.

- Instagram reçoit un Reel partagé dans le fil avec le titre musical du catalogue
  configuré sur le compte connecté par Facebook Login.
- TikTok reçoit uniquement le média dans la boîte du créateur avec
  `platformOptions.draft` à `true`. Le statut `published` de Zernio peut
  signifier que le média a été remis à TikTok. Le choix du son, la légende
  et la publication finale restent dans l’application.

## Exploitation sur Linux

Utiliser Node 24, Corepack, FFmpeg avec libx264, flock et systemd utilisateur.
La clé du CLI reste dans `~/.zernio/config.json`. Vérifier le compte avant toute
activation. Placer dans `~/.config/scolo-social.json` (mode 600) les champs
`instagram` et `tiktok` (identifiants Zernio), `audioId` (chaîne) et `after`
(dernier numéro exclu, entier positif). Ne jamais intégrer ces fichiers au dépôt.

Depuis la racine du projet, installer une copie isolée avec
`scripts/social/install.sh`. Le script installe les unités sans les démarrer.
Pour tester les paramètres avec une URL HTTPS de vidéo déjà disponible, définir
`VALIDATION_VIDEO_URL`, puis lancer depuis `~/.local/share/scolo-social/current`
la commande `./node --import tsx scripts/social/worker.mjs --check`. Ce mode
ne transfère aucun fichier et ne crée aucun post.

- Activer avec `systemctl --user enable --now scolo-social.timer`.
- Consulter les passages avec `journalctl --user -u scolo-social.service`.
- Suspendre les prochains passages avec `systemctl --user disable --now scolo-social.timer`.
- Conserver `~/.local/state/scolo-social` lors des mises à jour. Chaque fichier
  JSON garde le résultat, le média et les reçus de chaque destination.
  Un verrou empêche deux exécutions concurrentes sur la machine.

Le service recherche d’abord l’identifiant externe `scolo-<numéro>-<canal>`.
Après une réponse perdue, il réutilise la même clé d’idempotence pendant 23 h
maximum. Un reçu déjà connu interdit toute recréation. Une erreur de validation
ou de transport entraîne une nouvelle vérification avec délai croissant.
En cas de refus définitif ou d’incertitude persistante, vérifier le post dans
Zernio et corriger le canal concerné avant une reprise manuelle. Ne pas effacer
les reçus pour relancer.

Références — [création de post](https://docs.zernio.com/v2/posts/create-post),
[transfert vidéo](https://docs.zernio.com/v2/media/create-media-upload),
[brouillon TikTok](https://docs.zernio.com/platforms/tiktok/posts#draft-delivery).
