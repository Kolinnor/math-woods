# Forum — première version privée

Le forum est disponible à `/forum`, entre Bibliothèque et Utilisateurs dans les
deux navigations. Il est réservé aux rôles `MODERATOR` (utilisateur de confiance),
`ADMIN` et `OWNER`. Les visiteurs doivent se connecter ; un membre ordinaire
obtient une page introuvable. Chaque page et chaque action vérifie l'accès.
Les pages sont dynamiques, exclues de l'indexation et absentes du sitemap.

## Fonctionnement

- Trois catégories : Mathématiques, Construire Math Woods, Vie de la communauté.
- Liste paginée, recherche dans les titres/messages visibles (accents et ligatures
  neutralisés), filtres de langue/catégorie mémorisés, suivis/non lus/sans réponse.
- Un sujet conserve son URL numérique lorsque son titre change. Les messages ont
  des numéros stables et des liens vers la bonne page (25 messages par page).
- L'éditeur mathématique et le rendu Markdown du site sont réutilisés. Le texte,
  le titre et les choix du formulaire sont sauvegardés localement par utilisateur.
  Les brouillons de modification provenant d'une autre version demandent une
  restauration explicite. Un échec conserve la saisie ; un succès retire seulement
  le brouillon correspondant. L'envoi possède une clé d'idempotence.
- Les images peuvent être référencées par URL, mais l'envoi de nouveaux fichiers
  est désactivé dans cette version privée : le stockage existant fournit des URL
  publiques et ne doit pas servir à publier implicitement des pièces privées.
- Les messages peuvent recevoir des J'aime et des réponses ciblées. La discussion
  reste chronologique ; les réponses ne copient pas le texte du message parent.
- L'auteur peut modifier son message. Les administrateurs peuvent aussi le faire,
  fermer/rouvrir un sujet, masquer/restaurer un sujet ou une réponse et classer les
  signalements. Les utilisateurs de confiance n'obtiennent pas ces pouvoirs.
- Le retrait d'un message laisse un emplacement ; son contenu disparaît de la
  recherche et des vues des membres. Les changements sont enregistrés dans un
  historique accessible à l'auteur et aux administrateurs (aux seuls admins pour
  un contenu masqué). Une version empêche l'écrasement d'une modification concurrente.

## Suivi et notifications

Une lecture crée un repère, pas un abonnement. La création ou la première réponse
active le suivi, sauf si l'utilisateur a déjà choisi de ne plus suivre. Les likes
ne modifient pas le suivi. Les repères sont enregistrés lorsqu'on voit le bas des
messages, jamais à la simple requête/prélecture d'une page.

Les réponses non lues sont regroupées par sujet dans `FORUM_REPLIED`. La transaction
de publication crée/met à jour la notification ; les préférences globales sont
respectées. Les propres messages ne sont pas notifiés. La lecture ajuste le compte,
le désabonnement marque la notification lue et le masquage du sujet la retire.
Les mises à jour de lecture ne ressuscitent pas une notification effacée.

Les destinataires sont filtrés selon leur rôle courant. La cloche, la page des
notifications et la route d'ouverture filtrent aussi ce type pour les comptes qui
n'ont plus accès au forum. Les notifications ne contiennent aucun extrait de réponse.

## Installation et vérification

La migration additive `20261127100000_forum` crée les tables dédiées et ajoute le
type de notification. Régénérer Prisma puis appliquer les migrations avant de lancer
la version contenant le forum. Aucun sujet ou compte de démonstration n'est semé.

- `npm run test:forum` : permissions, suivi, URL, recherche, notifications et garde
  des pages. Inclus dans `test:core`.
- `MW_FORUM_INTEGRATION=1 npm run test:forum` : tests des vraies actions et transactions
  PostgreSQL. Refus de toute base non locale ; comptes/sujets temporaires supprimés.
- `npm run test:forum:browser` : site local démarré, comptes temporaires connectés via
  le formulaire réel, Chromium/WebKit, création/réponse/édition, brouillons, rôles et
  fermeture, mise en page mobile. Refus de toute URL ou base non locale.
  En HTTP local, utiliser le serveur de développement : WebKit refuse les cookies
  de session sécurisés émis par un serveur de production sans HTTPS.
  Un build de production se teste derrière HTTPS local en définissant
  `FORUM_TEST_BASE_URL` ; le test accepte un certificat local autosigné.
- TypeScript et build Next.js.

Les annonces/sondages existants, le tableau d'améliorations, les discussions des
problèmes/concepts et les messages privés ne sont ni migrés ni rendus visibles ici.
Le rapprochement avec les annonces, les tâches et les sondages reste une étape ultérieure.
