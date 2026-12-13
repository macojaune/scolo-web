# Email de nouvelle apparition

Le joueur connecté peut cocher « Me prévenir à chaque apparition » sous le jeu. Ce choix est facultatif et décoché par défaut. Les anciens abonnements v1 aux gains ou aux rappels occasionnels ne valent pas accord pour cette fréquence. La version 2 utilise une seule préférence et un lien de désinscription sans connexion.

## Règlement et contenu

La validation d’une rencontre réelle inscrit une notification par joueur abonné dans la même transaction que le règlement. L’envoi peut commencer immédiatement après validation. Chaque nouvelle manche a son propre envoi, sans rappel différé ni campagne séparée. Un ajout historique, une confirmation répétée ou un abonnement ultérieur ne déclenchent aucun envoi rétroactif.

- La notification indique la date et l’heure de Guadeloupe, la nouvelle cagnotte, reports inclus, et un lien vers les paris.
- Seul un gagnant reçoit le ticket jaune avec la somme de ses paris gagnants, mises comprises. Les remboursements et les bonus sont exclus.
- La première apparition avec des abonnés après activation inclut le Coutelas pour tous les destinataires. Le bloc disparaît ensuite. La capture du site du 12 décembre 2026 est un exemple cliquable. Le lien ouvre le jeu même si la dernière rencontre a changé. Le classement dispose de son propre lien. Le podium peut créditer jusqu’à 3 Zikak au total pour le Coutelas.
- Le panneau admin affiche le nombre d’abonnés et un aperçu fictif avec ou sans gain. Aucun bouton d’envoi manuel.

## Déploiement

En local et en DEV avec SQLite, le jeu applique la migration au démarrage du service. Laisser `SCOLO_EMAILS_ENABLED=false` et les identifiants Brevo absents. Les choix et l’aperçu restent testables, aucun message n’est programmé.

En PROD, le schéma Turso `2026-12-12-email-v9` doit être présent. Le plan se vérifie avec `node --import tsx scripts/prepare-game-db.ts` sur la cible Scolo. La version 2 du consentement utilise les tables v9 existantes. La catégorie `news` stocke la préférence et le type `reminder` désigne la notification unique. La colonne `body` contient les données figées de la manche au format JSON. Le couple joueur et manche ne peut produire qu’une notification de ce type.

Dans Coolify, `BREVO_API_KEY` et `SCOLO_EMAIL_FROM` sont réservés au serveur à l’exécution. Activer `SCOLO_EMAILS_ENABLED=true` seulement après validation, sur `https://scolo.marvinl.com` en environnement `prod` avec portefeuille `scolo`. Vérifier que la capture publique et les liens sont disponibles avant activation. La commande facultative `node --import tsx scripts/check-brevo.ts` contacte Brevo en [mode sandbox](https://developers.brevo.com/docs/using-sandbox-mode) avec une adresse fictive.

## Exploitation

À la première requête au service de jeu après démarrage, le serveur lance le traitement toutes les minutes, jusqu’à 20 messages par passage. Le règlement réveille aussi le traitement après validation. L’adresse principale vérifiée est récupérée chez Clerk avant envoi et doit correspondre à l’identifiant accepté. Brevo reçoit une requête individuelle avec HTML et texte. La capture est commune et ne contient aucun identifiant de destinataire.

- L’ouverture du lien de désinscription ne change rien avant confirmation. Les clients mail peuvent effectuer un POST en un clic.
- Une indisponibilité de Clerk décale la vérification de cinq minutes. Un message expire après 48 heures.
- `accepted` indique une acceptation par Brevo. Pour la distribution effective, consulter le tag `scolo-appearance`. Aucune réémission automatique après une tentative refusée ou ambiguë.
- Pour suspendre les envois, désactiver le drapeau et redémarrer les instances. Les messages en attente peuvent repartir à la réactivation avant leur expiration.
