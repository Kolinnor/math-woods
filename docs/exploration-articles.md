# Explorations

Une exploration est un article mathématique signé. Une initiation à la théorie des nœuds, une promenade autour d’un problème et une étude approfondie d’un théorème ont le même format. L’auteur choisit son plan.

## Rédiger

Depuis `/explorations`, choisir **Écrire une exploration**. Le brouillon peut rester incomplet. Pour publier, renseigner le titre, le résumé, le texte et un à trois domaines. La langue du texte est fixée au premier enregistrement. L’aperçu enregistre le brouillon partagé sur le serveur.

- Les titres Markdown de niveaux 1 à 3 alimentent le sommaire à partir de deux titres. Les liens du sommaire permettent de partager une section. Renommer un titre peut changer son ancre.
- Un lien Markdown seul dans un paragraphe, par exemple `[Essayer ce problème](/problems/mon-probleme)`, devient un encart si la cible est publiée et répertoriée. Les liens dans les phrases restent en ligne. L’état résolu tient compte des traductions du problème.
- Choisir jusqu’à cinq concepts principaux pour faire apparaître l’article sur leurs fiches. Les liens ordinaires dans le texte restent libres. Les problèmes cités renvoient à l’article après résolution ou pour leur auteur, afin de préserver la recherche.
- Les prérequis, les références et les collaborateurs sont facultatifs. Les identifiants des collaborateurs sont les derniers segments des adresses de profil. Les personnes invitées retrouvent le brouillon dans **Mes explorations**.

## Droits et versions

Pendant la phase d’essai, seules les personnes ayant le rôle `ADMIN` ou `OWNER` peuvent accéder aux Explorations. Publier rend le texte visible à ce groupe uniquement. Les modérateurs n’y ont pas accès. La navigation, la recherche, les profils et les liens inverses suivent cette même règle. Le plan du site exclut toutes les explorations.

L’auteur choisit les collaborateurs parmi les administrateurs et garde la main sur la publication. Les collaborateurs peuvent enregistrer des modifications. Une contribution est créditée après un enregistrement par son auteur puis une publication. Le retrait d’un accès conserve les crédits déjà acquis.

Seuls l’auteur et les collaborateurs actuels ont accès au brouillon, y compris pendant une réécriture. La modération ne donne pas accès aux brouillons. Une écriture concurrente est refusée si la version a changé. Supprimer un brouillon conserve toutes les publications. Le premier enregistrement privé reçoit une adresse aléatoire pour ne jamais révéler un ancien titre.

Chaque publication crée une version consultable et annule la relecture précédente. Un administrateur extérieur aux auteurs et collaborateurs peut marquer la version courante comme relue. Les commentaires indiquent la version discutée. Les administrateurs peuvent masquer ou rétablir une publication et son historique. Les favoris sont privés.

## Stockage et limites

- `ExplorationArticle` contient les champs publiés, le brouillon privé et les droits. `version` protège les écritures concurrentes. `revision` numérote uniquement les publications dans `ExplorationArticleRevision`. Toujours utiliser `publicArticle` et une sélection explicite de champs pour une liste publique.
- Les liens inverses utilisent les identifiants des groupes de traduction. Ils sont recalculés à la publication. Le texte et les références sont versionnés, tandis que les titres des problèmes, les liens traduits et les états de résolution sont actualisés à la lecture.
- La traduction reprend le texte public comme point de départ. Le traducteur est responsable de sa version. La migration `20261220170000_exploration_articles` ajoute un index unique partiel PostgreSQL par groupe et langue pour les publications. Plusieurs brouillons peuvent coexister, une seule traduction peut être publiée. Un masquage réserve sa place pour permettre le rétablissement.
- Les anciens parcours et quiz restent désactivés. Leurs pages sont conservées dans le répertoire privé Next.js `app/_legacy-explorations`. Le drapeau `EXPLORATIONS_ENABLED` concerne ce moteur historique. Les tables `Playlist` restent intactes.

## Vérification locale

`node --experimental-strip-types --test tests/exploration-articles.test.mjs` couvre les liens, le découpage du texte, les ancres et les droits.

`node tests/exploration-articles.browser.mjs` nécessite Chromium, une base PostgreSQL **jetable** migrée sur `127.0.0.1:55436` et le site de test sur `http://127.0.0.1:3210`. Fournir les mêmes `DATABASE_URL`, `AUTH_SECRET` de test et `APP_URL` aux deux processus. Ce scénario crée ses propres utilisateurs et contenus puis les supprime. Il vérifie notamment la confidentialité, l’édition concurrente, la publication, la relecture, le retrait du brouillon, les traductions, le masquage et le rendu mobile.
