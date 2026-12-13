# Emails de BÈT a milpat

Le joueur connecté dispose de deux choix indépendants dans « Tes emails de jeu », sous le jeu. Le reçu de pari y renvoie. Les choix sont décochés par défaut pour tous les comptes. Une inscription au jeu ou la vérification d’une adresse ne déclenche aucun email.

- **Mes gains** regroupe les paris gagnants de la manche par joueur, mise et cagnotte comprises. Les remboursements et bonus sont exclus. Le règlement réveille la file après validation en base.
- **Rappels et nouveautés** programme un rappel 24 heures après l’ouverture de la manche suivante. Si le joueur a déjà parié ou si la manche est fermée, le rappel est abandonné. Les ajouts historiques ne créent aucun message.
- Dans **Admin → Emails aux joueurs**, préparer une annonce, relire son aperçu puis confirmer le nombre de destinataires. Le serveur redemande une confirmation si le texte ou la liste a changé. Le nombre affiché est un maximum avant la vérification finale chez Clerk.

Les annonces et les rappels partagent une limite de deux tentatives sur 30 jours glissants, espacées d’au moins sept jours. Une notification de gain suspend ces invitations pendant 24 heures. Le désabonnement est possible sans session depuis chaque email. Ouvrir le lien ne change rien avant confirmation. Les clients mail peuvent aussi faire un POST de désinscription en un clic. Un nouvel abonnement dispose d’un nouveau lien.

## Déploiement

En local et en DEV avec SQLite, le jeu applique la migration au démarrage du service. Laisser `SCOLO_EMAILS_ENABLED=false` et les identifiants Brevo absents. Les choix et l’aperçu restent testables. Aucun message n’est programmé.

En PROD, avant de déployer le code, vérifier la cible Turso de Scolo et le plan avec les variables serveur de cette application.

```sh
node --import tsx scripts/prepare-game-db.ts
```

Depuis la version v8, les seules nouvelles tables attendues sont `scolo_email_subscriptions` et `scolo_email_outbox`. Après validation du plan, appliquer avec `node --import tsx scripts/prepare-game-db.ts --apply`, puis contrôler la conservation des données et la version `2026-12-12-email-v9`. Le serveur public exige cette migration même si l’envoi reste désactivé.

Dans un environnement privé, fournir `BREVO_API_KEY` et `SCOLO_EMAIL_FROM` pour le compte personnel et l’expéditeur actif. Vérifier avec `node --import tsx scripts/check-brevo.ts`. Cette commande interroge le compte et les expéditeurs puis utilise une adresse fictive avec le [mode sandbox Brevo](https://developers.brevo.com/docs/using-sandbox-mode). Ce contrôle ne prouve pas la réception en boîte mail.

Dans Coolify, ces deux variables restent côté serveur à l’exécution. Activer `SCOLO_EMAILS_ENABLED=true` uniquement sur `https://scolo.marvinl.com` en environnement `prod` avec portefeuille `scolo`. Redéployer et vérifier le panneau admin. Aucun import de contacts, rattrapage des anciennes manches ou envoi de campagne automatique à l’activation.

## Exploitation

À la première requête au service de jeu après démarrage, le processus Next lance le traitement toutes les minutes, jusqu’à 20 messages par passage. La base conserve les événements et un identifiant d’adresse Clerk. Le serveur récupère l’adresse principale vérifiée juste avant de contacter Brevo, une personne par requête. Chaque envoi comprend une version HTML sans image distante et une version texte. Chaque abonnement est lié à l’identifiant d’adresse choisi.

- Une indisponibilité de Clerk décale la vérification de cinq minutes. Un message expire 48 heures après sa création.
- `accepted` indique une acceptation par Brevo. Consulter Brevo pour la distribution effective. Les tags sont `scolo-win`, `scolo-reminder` et `scolo-announcement`.
- Une tentative refusée, interrompue ou ambiguë reste à vérifier. Comparer les journaux Brevo avec l’heure et le reçu éventuel avant toute intervention. Aucune réémission automatique après tentative.
- Pour suspendre les envois, désactiver le drapeau et redémarrer les instances. Les messages en attente peuvent repartir à la réactivation avant leur expiration. Les préférences et la désinscription restent accessibles.
