# Les références sur Math Woods

> **Ces choix restent provisoires.** Ce document décrit le fonctionnement retenu au 16 décembre 2026. La réflexion reste ouverte, notamment sur le moment où une vidéo ou une page mérite sa propre fiche, sur la façon de distinguer la source d’un problème de l’endroit où on l’a découvert et sur les précisions à demander aux contributeurs. Les usages et les retours des membres nous aideront à revoir ces choix.

Ce document s’adresse aux personnes qui tiennent la bibliothèque, contribuent au site ou font évoluer le code. Il complète le [guide de la bibliothèque](../library.md) et les [procédures de maintenance des citations](../problem-references.md).

## Ce qu’on cherche à préserver

Un lecteur doit pouvoir retrouver un énoncé ou une preuve, y compris si un lien disparaît. Un contributeur doit pouvoir publier ce qu’il sait, même s’il lui manque une date, un titre ou une édition. Une référence libre ou un simple crédit sont donc acceptés. On évite d’attribuer l’invention d’un problème à la personne chez qui on l’a découvert.

Exemple tiré de l’[audit de septembre](../reference-audit-2026-09-06.md) et de sa [correction](../../scripts/correct-reference-catalogue-20260906.mjs). Le même problème mentionnait une vidéo de Phil Caldero et l’exercice 2.32, page 31, du livre de Joseph J. Rotman. Deux citations permettent de décrire chacune avec ses propres précisions. On peut masquer celle qui révèle la méthode et laisser l’autre visible.

## Que faut-il créer ?

| Situation | Fiche du catalogue | Sur le problème ou le concept |
| --- | --- | --- |
| Euclide, *Éléments*, livre II, proposition 4 | L’œuvre commune, ou l’édition réellement consultée | Passage « Livre II, proposition 4 ». Un membre habilité peut aussi relier le résumé du livre II. |
| Traduction en plusieurs volumes | Une fiche par édition ou volume publié que l’on peut identifier séparément | Le volume physique et le numéro du livre interne peuvent différer. Préciser le passage. |
| Deux chapitres d’un même ouvrage | Conserver la fiche existante | « Citer un autre passage » crée une seconde citation indépendante. |
| Énoncé d’un concours | Le sujet identifié si disponible | Session, filière, épreuve, numéro. Pour un oral rapporté de mémoire, une mention libre suffit. |
| Vidéo déjà au catalogue | La fiche de la vidéo | Minutage ou description du passage. Une deuxième citation peut indiquer un autre moment. |
| Vidéo connue seulement par sa chaîne | La chaîne, si elle existe | Titre et lien de la vidéo, même si on ne connaît que l’un des deux. |
| Page d’un site ou entrée d’une base de données | La page si elle a sa propre fiche, sinon le site ou la base | Titre, lien direct, section ou identifiant de l’entrée. |
| Exercice transmis oralement | Aucune fiche nécessaire | Crédit en texte libre et précision sur les circonstances si utile. |

Une fiche se justifie quand la ressource a une identité bibliographique propre, quand on veut la retrouver sur plusieurs pages ou lui consacrer une présentation. On peut commencer par une citation et créer la fiche plus tard. Ni le collage d’une URL ni l’enregistrement d’un problème ne créent automatiquement de fiche.

### L’œuvre, le passage et le résumé

La fiche porte les informations communes, notamment l’auteur, le titre, la date, l’édition et les identifiants. Le passage est propre à chaque citation. Un résumé est une page éditoriale de Math Woods, avec son propre historique et ses traductions. Un lien vers un résumé reste facultatif et soumis aux permissions de la bibliothèque. Son absence n’empêche jamais le lecteur de lire « Livre II, proposition 4 ».

On garde les présentations existantes, y compris celles rédigées directement sur la fiche. Pour détacher un chapitre, utiliser la commande explicite de transfert de section. Aucun découpage automatique n’est effectué.

### L’usage d’une référence

Dans « Précisions supplémentaires », choisir le rôle selon l’usage sur la page en cours.

- **Source** désigne le document dont on a tiré l’énoncé ou le contenu.
- **Démonstration** indique où trouver une preuve.
- **Pour aller plus loin** propose un complément ou une autre approche.
- **Crédit** reconnaît une contribution ou une attribution.

Une même vidéo peut remplir des rôles différents selon les pages. Le commentaire permet d’indiquer une adaptation ou une incertitude sur l’origine. Si le titre, le lien ou le contenu donne une piste décisive, cocher « Masquer cette référence jusqu’à résolution ». Sur les problèmes, le rôle et le masquage se règlent indépendamment. Les concepts n’ont pas de masquage lié à la résolution.

## Les choix d’interface

La [proposition de Thomas](https://github.com/Kolinnor/math-woods/pull/36) répond à un problème fréquent. Quand on sélectionne une chaîne, on peut oublier le lien de la vidéo elle-même. La question apparaît directement sur la fiche de saisie, pour éviter une seconde fenêtre sur mobile. Les libellés français et anglais dépendent du type de ressource et restent communs à tous les auteurs.

- Une chaîne ou un site propose le titre et le lien de la ressource. L’adresse générale reste accessible séparément. « Découvrir la chaîne » décrit la destination sans promettre une biographie.
- Les autres fiches proposent un exemple de passage et placent le lien dans les précisions. Les références libres conservent une saisie courte.
- Les minutages comme `12:35`, `1:02:03` ou `12 min 35 s` permettent de démarrer la lecture d’une vidéo YouTube reconnue au moment indiqué. Le texte du passage et l’URL saisie restent en base. Les autres liens sont conservés sans supposer comment fonctionne leur lecteur.
- Si le lien correspond à une seule ressource publiée, le formulaire propose « Utiliser cette fiche ». Le contributeur choisit. La fiche de la vidéo ou de la page remplace alors la fiche générique pour cette citation, sans modifier la chaîne, le site ou les autres citations. On conserve le minutage, le commentaire, le rôle et la visibilité. On n’infère aucune affiliation à partir d’un nom d’auteur.
- Le rapprochement utilise l’identifiant exact, sensible à la casse, pour les liens YouTube pris en charge. Pour les autres ressources, il utilise l’URL. Un titre seul ou plusieurs résultats plausibles ne suffisent pas. Aucun appel n’est envoyé au site cité.

## Contrat technique

| Donnée | Où elle vit | Règle à maintenir |
| --- | --- | --- |
| Identité et adresse générale | `LibraryReference` | L’éditeur d’une citation ne modifie jamais la fiche. |
| Identité d’une citation | `citationKey` | Stable à travers les révisions, les réordonnancements et les corrections. `referenceId` peut être partagé ou absent. |
| Libellé et titre particulier | `text`, `resourceTitle` | Le libellé reste lisible même si la fiche disparaît. Le titre facultatif décrit une ressource précise, par exemple une vidéo de la chaîne. |
| Lien et passage | `url`, `locator` | Le lien facilite l’accès. Garder aussi un repère lisible, indépendant du lecteur ou de la pagination du fichier. |
| Contexte | `role`, `note`, `pageId`, `spoiler` | Ces propriétés appartiennent à chaque citation. Les droits d’accès au résumé et au contenu sont vérifiés séparément. |

La [migration](../../prisma/migrations/20261216163000_citation_resource_title/migration.sql) ajoute uniquement un champ nullable aux citations de problèmes et de concepts. Aucun remplacement de lien ou de texte existant. Les anciennes révisions restent lisibles. Un ancien lien identique à l’adresse de la chaîne n’est pas présenté comme une vidéo.

- [Validation et traductions](../../lib/problem-citations.ts) — au plus 20 citations par page, 500 caractères pour le titre spécifique. Les URL HTTP(S) sont validées sans identifiants. Les précisions locales divergentes sont préservées lors de la synchronisation.
- [Suggestions](../../lib/citation-resources-db.ts) — recherche bornée, limitée aux fiches publiées, proposées dans le catalogue et non fusionnées. L’[API](../../app/api/references/search/route.ts) vérifie que le contributeur est habilité. Les URL collées passent dans le corps de la requête.
- [Lecture](../../components/ProblemCitations.tsx) — le serveur filtre les citations masquées avant de fournir des titres, liens, images et résumés. La recherche, les révisions et les exports doivent appliquer les mêmes droits. Ne jamais compter sur un masquage CSS.
- [Exports](../../lib/page-bibliography.ts) — JSON conserve une ligne par citation visible. BibTeX rassemble les passages d’une même fiche. Pour une chaîne ou un site, il distingue les ressources par identifiant vidéo, puis URL, puis titre si le lien manque. Les titres ou auteurs inconnus ne sont pas inventés. Une fiche vidéo existante reste préférable pour partager sa bibliographie entre plusieurs pages.

## À vérifier avant de faire évoluer ce système

Exécuter `npm.cmd run test:citations` et `npm.cmd run test:bibliography`. Les [tests de base de données et de navigateur](../problem-references.md#verification) exigent un environnement local dédié. Ne jamais les lancer sur la production.

1. Citer deux passages d’un livre en reliant deux résumés. Modifier une traduction et vérifier l’autre.
2. Citer deux vidéos de la même chaîne et deux minutages de la même vidéo. Vérifier les exports et la restauration du brouillon.
3. Vérifier le refus des fiches privées et des rapprochements ambigus, puis le comportement sans catalogue.
4. Masquer une citation et contrôler la page, la recherche, l’historique, le JSON et le BibTeX depuis un compte qui n’a pas résolu le problème.
5. Contrôler les deux langues, le clavier et un écran étroit avec [le parcours de saisie des ressources](../../tests/citation-resources.browser.mjs).
