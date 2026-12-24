# Images dans le texte

Dans l’éditeur, cliquer sur l’image ou sur l’icône des réglages. La barre d’outils permet aussi de copier le Markdown complet et de déplacer l’image entre deux lignes, en faisant glisser la poignée à quatre flèches ou avec les touches ↑ et ↓ quand elle a le focus. Les coins servent à redimensionner. Le curseur des réglages offre le même choix au clavier.

- **Centre** place l’image sur une ligne séparée. C’est la présentation par défaut.
- **Gauche** et **Droite** font passer le texte à côté de la figure. La lecture et l’aperçu final tiennent compte de la largeur de la colonne. Sur une colonne étroite, l’image revient au centre. Les titres, tableaux et équations hors ligne reprennent toute la largeur.
- **En ligne** convient à un petit dessin au milieu d’une phrase.

La légende accepte les mathématiques entre dollars, par exemple `Le triangle $ABC$`. Décocher **Afficher la légende sous l’image** pour la réserver à la visionneuse. Le texte alternatif décrit ce que montre l’image pour les lecteurs d’écran.

**Source et crédits** regroupe le crédit, le lien, la licence et une indication de page ou de passage. Les personnes ayant accès à la bibliothèque peuvent également rechercher un ouvrage publié et choisir une page. Les liens internes sont résolus à l’ouverture pour la personne qui lit. Une référence retirée ou privée ne s’affiche pas.

Pour écrire « voir la figure 2 », cocher **Numéroter cette figure**, cliquer sur **Copier le renvoi**, appliquer puis coller le renvoi après « voir la ». La numérotation suit l’ordre des images numérotées dans le même texte Markdown. Chaque page d’une exploration, chaque étape d’une randonnée et chaque contribution ont leur propre numérotation.

En lecture, cliquer sur une image ou son renvoi pour l’ouvrir. Les flèches et le balayage horizontal parcourent les images du même texte. Utiliser les boutons, la molette, le double-clic ou le pincement pour zoomer, puis faire glisser la figure. Les touches +, − et 0 ajustent ou réinitialisent le zoom. Échap, la croix ou un clic sur le fond ferment la visionneuse.

## Vérification

- `node --experimental-strip-types --test tests/markdown-figures.test.mjs` vérifie le rendu, la compatibilité des fragments et les renvois.
- `node tests/editor-image-clipboard.browser.mjs` vérifie le copier-coller entre éditeurs après compilation.
- `node --experimental-strip-types tests/markdown-figures.browser.mjs` utilise le même site local et la même base PostgreSQL jetable que les tests d’explorations. Les images et les comptes créés pour le test restent locaux.
