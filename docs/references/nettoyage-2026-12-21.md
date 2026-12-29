# Nettoyage des références des problèmes du 21 décembre 2026

Le [script de reprise](../../scripts/normalize-problem-references-20261221.mjs) cible la liste vérifiée ce jour-là. Il ne fait aucune correspondance automatique à partir de mots dans un titre. Les [choix éditoriaux](README.md) restent ouverts à la discussion.

## Les Éléments

La fiche commune prend le titre « Éléments », déjà utilisé par sa présentation française. Le script conserve son identifiant, son adresse, ses alias, ses traductions et l’intégralité de la présentation du livre I. Ajouter « Livre I » aux alias généraux ferait aussi ressortir les livres II et III lors d’une recherche sur le livre I.

Les 93 citations de goldfinch se répartissent entre le livre I (50), le livre II (13) et le livre III (30). Le champ Passage rattache chaque citation au bon livre, même quand aucun résumé indépendant n’existe. Le script ne crée pas de résumé vide. Il conserve les clés de citation et déplace seulement les notes constituées du passage seul. Les commentaires et les numéros de théorèmes restent en place.

La carte contient 91 propositions. La traduction anglaise de I.31 et le scolie de I.1 restent des pages distinctes. I.48 a été vérifiée individuellement. II.10 reste absente en attendant une référence explicite. Le test compare les sommets et les liens tirés des solutions de goldfinch avant et après la reprise.

## Autres cas

Les trois anciennes notes restent archivées dans leur champ d’origine. La source de l’énigme anglaise est masquée avant résolution, comme les autres sources qui donnent une piste. La remarque personnelle sur la cotriangularisabilité rejoint la section Histoire. Le crédit de l’énigme des œufs est rétabli comme attribution.

La mention explicite du problème 4 des IMO 1988 rejoint la fiche du concours. Le commentaire conserve la nuance de l’adaptation. Deux adresses déjà fournies rejoignent leur champ dédié et deux intitulés de chaîne en double sont simplifiés. Une mention isolée de personne, une épreuve sans ressource précise ou une citation différente dans une autre langue ne suffisent pas à attribuer un lien.

## Exécution ponctuelle

Après la migration ajoutant `resourceTitle`, depuis la racine du dépôt, sur la base choisie par `DATABASE_URL`, examiner le plan en lecture seule.

```sh
node --experimental-strip-types scripts/normalize-problem-references-20261221.mjs --check
```

Le plan attend 87 pages modifiées dont 79 d’Euclide, 47 nouveaux rattachements au catalogue et trois notes récupérées. Pour l’appliquer sur la base de travail, utiliser la commande suivante. En production, la sauvegarde et l’autorisation de déploiement habituelles s’appliquent. Le service Docker `migrate` contient les scripts et le client Prisma.

```sh
node --experimental-strip-types scripts/normalize-problem-references-20261221.mjs --apply
node --experimental-strip-types scripts/normalize-problem-references-20261221.mjs --check
```

Le second contrôle doit indiquer `changed: 0` et `alreadyApplied: true`. Cette opération n’est pas lancée par les déploiements ordinaires. L’empreinte porte sur les versions, les données bibliographiques et les citations concernées. Si elles ont évolué, refaire la comparaison des fiches et tester un nouveau plan. Une proposition de modification en attente sur une page à corriger suspend aussi l’opération.

Chaque modification incrémente la version de la page et crée une révision système. Un ancien formulaire passe ainsi par le mécanisme de résolution des conflits. Les révisions précédentes sont conservées. Les révisions de maintenance restent dans l’historique individuel sans remplir la liste des modifications récentes. Une transaction unique annule les écritures si le contrôle final échoue.

## Tests

```sh
node --experimental-strip-types --test tests/reference-cleanup.test.mjs tests/euclid.test.mjs
```

Le test d’intégration optionnel utilise `REFERENCE_CLEANUP_TEST_URL` sur la base jetable `127.0.0.1:55439/reference_cleanup_local` reproduisant le relevé initial. Il annule ses transactions. Les données de test réelles restent dans le dossier local ignoré par Git. Les comptes, les énoncés et le corps des solutions sont remplacés par des données témoins. Seules les destinations de liens utiles à la carte sont reprises des solutions accessibles.
