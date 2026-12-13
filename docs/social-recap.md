# Récapitulatif de manche

## Générer les brouillons

Depuis la racine du dépôt, après installation des dépendances, lancer
`corepack pnpm social:recap`. Il faut FFmpeg avec libx264 et Chromium pour
Playwright (`corepack pnpm exec playwright install chromium`, ou indiquer
l’exécutable existant dans `CHROMIUM_PATH`).

La commande lit le dernier résultat de l’API publique de Scolo. Elle refuse
les simulations, les résultats manquants et les apparitions qui ne correspondent
pas au règlement de la dernière manche. Elle utilise l’heure de Guadeloupe.
Les pseudos et identifiants de joueurs restent hors des fichiers produits.

Dans `.local/social/apparition-<numéro>/`, elle crée un post PNG 1080 × 1350,
une story PNG 1080 × 1920, un Reel muet de 7,5 secondes en MP4 et une légende
au format texte. Relancer la commande remplace ces fichiers pour
la même apparition. Pour refaire uniquement la vidéo, utiliser
`corepack pnpm social:recap --reel-only`. Les transitions sont centrées sur
2,5 s et 5 s, soit quatre temps par séquence sur un morceau à 96 BPM.
Aucun envoi, aucune publication ni modification de Buffer.
Le [mail unique de nouvelle apparition](emails.md) est géré par le jeu.

Le visuel compte les tickets gagnants et additionne leurs versements, mises
comprises. La cagnotte de départ de la manche suivante est isolée des mises
déjà reçues. Aucun remboursement ni bonus de reprise ne figure dans les gains.
Le texte propose le mini-jeu du coutelas uniquement quand celui-ci est visible.
Avant publication, vérifier que la manche et le mini-jeu sont encore d’actualité.

## Publication

Vérifier la légende avant de l’associer au Reel dans Zernio. Conserver toute
version retouchée sous un autre nom que `legende.txt` pour pouvoir régénérer
les médias sans la perdre. Pour l’apparition 71, le Reel Instagram utilise
« Color Moka » de MrMusik Man. Sur TikTok, envoyer le MP4 muet dans la boîte
de réception du créateur pour ajouter le son et publier depuis l’application.
Vérifier le statut par destination avant de réessayer un transfert.

Pour une story, ajouter le sticker de lien vers https://scolo.marvinl.com/#jeu
dans Instagram. La zone libre sous le ticket permet une mention manuelle
avec l’accord du joueur.
