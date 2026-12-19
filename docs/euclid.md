# Carte des propositions des Éléments

La fiche des *Éléments* et ses pages de livre partagent le même graphe. Le volet est fermé à l’arrivée car une citation peut donner une piste de solution. Chaque ouverture demande les données à `/api/library/euclid`. Les déplacements se font ensuite dans le navigateur. Pour voir les dernières modifications, il suffit de refermer le volet et de le rouvrir.

L’adresse `/library/references/legacy-origin-51758a9b1e653ee7#carte-propositions` ouvre directement la carte pour les membres ayant accès à la bibliothèque.

## Ajouter une proposition

1. Sur le problème original de goldfinch, choisir les *Éléments* dans les références, avec le rôle « Source ». Indiquer le passage sous la forme « Livre II, proposition 10 ». Les anciennes sources libres « Euclide — Éléments » et les passages saisis dans la note restent reconnus.
2. Dans la solution de goldfinch, insérer un lien Math Woods vers chaque proposition utilisée. Plusieurs liens vers le même problème comptent une seule fois. Les anciennes adresses fonctionnent si leur redirection existe toujours.

Les numéros proviennent des citations bibliographiques. Sans source exploitable, le problème reste hors de l’arborescence. Les scolies et les traductions ne créent pas de seconde proposition. La référence de I.48 indique seulement « Livre - Proposition 48 ». Le code retrouve le livre dans le titre canonique de la fiche. Avant de renommer celle-ci, compléter le passage de I.48.

## Lire les liens

La carte montre toutes les citations dès son ouverture. Chaque livre présent occupe une zone colorée. Le numéro dans le disque identifie la proposition dans son livre. Les disques les plus grands ont davantage de liens. Sur un petit écran, les numéros apparaissent au zoom. Cliquer sur le nom d’un livre agrandit sa zone. La recherche accepte un titre ou un numéro comme `I.47`.

Le placement initial suit une spirale de tournesol. À l’intérieur d’une zone, des propositions échangent leur position pour raccourcir les liens. La disposition est calculée une fois par orientation, sans animation continue. L’onglet « Arborescence » reprend la sélection de la carte.

Si la solution de I.2 contient un lien vers I.1, I.1 apparaît en pointillés parmi les ascendants de I.2. En sélectionnant I.1, on retrouve I.2 parmi ses descendants, en trait plein. Un lien marque une citation explicite. À lui seul, il ne prouve pas qu’une proposition est indispensable à la démonstration.

Dans l’arborescence à plusieurs niveaux, chaque proposition apparaît à sa distance minimale de la sélection, une fois par sens. On conserve tous les chemins de longueur minimale. Sélectionner une proposition permet de vérifier tous ses liens directs, y compris ceux qui traversent plusieurs livres.

## Maintenance

L’accès suit celui de la bibliothèque. Seuls les problèmes publiés et répertoriés, les sources non masquées et les solutions originales sans vérification entrent dans le calcul. Le navigateur reçoit les numéros, titres, adresses et liens entre les propositions. Le texte des démonstrations reste sur le serveur.

La fiche est identifiée par `ELEMENTS_SLUG` dans `lib/euclid.ts` et le contributeur par son adresse de profil `goldfinch` dans la route. Vérifier ces identifiants en cas de fusion ou de changement d’adresse.

Lancer `node --experimental-strip-types --test tests/euclid.test.mjs` pour contrôler la numérotation, les anciennes adresses et les chemins.
