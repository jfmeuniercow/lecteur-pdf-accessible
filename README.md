# Lecteur PDF accessible

Lecteur PDF **gratuit, libre et sans installation**, pensé pour les élèves ayant des mesures d'adaptation (lecture, annotation, oral, déficience visuelle). Il fonctionne dans le navigateur : les documents restent sur l'ordinateur de l'élève et ne sont envoyés nulle part. Aucune intelligence artificielle générative n'est utilisée.

Projet né du besoin de remplacer PDF-XChange Editor 10 (fin de support) sans passer à une version avec outil d'IA.

## Fonctions de la version 0.3

**Lecture**
- Ouverture d'un PDF local, navigation par page, saut à un numéro de page, zoom, ajustement à la largeur
- Table des matières (signets) du document, quand elle existe
- Recherche de texte dans tout le document, avec mots trouvés mis en évidence
- **Lecture à voix haute** avec des **voix naturelles libres (Piper)** ou, au choix, les voix du navigateur ; vitesse réglable
- **Vue lecture** : le texte lu s'affiche phrase par phrase, la phrase en cours est mise en évidence ; police, taille, interligne et espacement des lettres réglables ; toucher une phrase relance la lecture à cet endroit

**Annotation**
- Surligner, souligner et barrer du **texte réel** (sélectionnez des mots, puis un bouton ou un raccourci)
- Crayon libre, notes, **texte libre** (pour remplir un document non interactif) et **signature** dessinée
- Enregistrement dans un nouveau PDF avec des **annotations PDF standards** (surlignage, soulignement, texte barré, encre, note), modifiables dans les autres lecteurs comme Acrobat
- Option « Intégrer les annotations dans la page » pour qu'elles soient visibles partout

**Formulaires**
- Les champs d'un formulaire PDF (texte, cases à cocher, listes) sont présentés dans un panneau accessible, avec une étiquette par champ ; les valeurs sont écrites dans le PDF enregistré

**Pages**
- Déplacer, pivoter, supprimer une page ; ajouter un autre PDF à la fin ; extraire des pages (ex. `1-3,5`) dans un nouveau PDF

**Oral**
- Enregistrement des réponses orales (microphone), avec téléchargement du fichier audio
- Les enregistrements peuvent être **joints au PDF** comme pièces jointes (visibles dans le panneau des pièces jointes d'Acrobat et de la plupart des lecteurs)

**OCR**
- OCR en français (Tesseract.js) d'une page, avec lecture du texte reconnu ; lancé automatiquement par la lecture à voix haute si la page ne contient pas de texte
- **PDF cherchable** : l'OCR de tout le document crée un PDF dont le texte est sélectionnable et cherchable (expérimental)

**Adaptations**
- Thèmes de l'interface : clair, sombre, jaune sur noir ; taille de l'interface réglable
- Couleurs du document : normales, inversées, sépia, niveaux de gris, contraste élevé
- **Raccourcis clavier personnalisables**
- Les réglages (thème, voix, vitesse, couleurs, raccourcis) sont mémorisés dans le navigateur

## Utilisation

Ouvrez le site publié avec GitHub Pages, ou le fichier `index.html` dans un navigateur récent (Chrome ou Edge recommandés).

**Hors ligne** : après un premier usage avec Internet (sur le site publié en https), l'application et ses bibliothèques sont conservées par le navigateur. Pour les voix naturelles, utilisez le bouton « Télécharger la voix à l'avance » : le modèle (environ 60 Mo) reste ensuite sur l'appareil. Le premier OCR télécharge aussi les données de langue française.

## Voix naturelles

Les voix naturelles utilisent [Piper](https://github.com/rhasspy/piper) (moteur libre, licence MIT) exécuté dans le navigateur grâce à [`@mintplex-labs/piper-tts-web`](https://github.com/Mintplex-Labs/piper-tts-web) (MIT). Les modèles de voix viennent de [rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) ; **chaque voix a sa propre licence** (par exemple Siwis : CC BY 4.0, avec mention de l'auteur). Les voix françaises disponibles sont celles de France ; il n'y a pas de voix québécoise.

## Ce que le lecteur ne fait pas (par rapport à PDF-XChange Editor)

- Pas de modification du texte ou des images existants du PDF
- Les champs de formulaire remplis ne s'affichent à l'écran qu'après l'enregistrement du PDF
- Le texte libre et la signature ne sont pas écrits dans les pages pivotées
- Les annotations d'une page sont effacées quand on la pivote
- Pas de caviardage, de comparaison de documents ni de signature numérique certifiée

## Avertissement

Version de travail, **non encore testée avec des élèves** ni avec des lecteurs d'écran comme NVDA. À valider avec un spécialiste (orthopédagogue, conseiller en TIC) avant un usage en classe.

## Feuille de route

- Tests avec NVDA et au clavier seul
- Bibliothèques incluses dans le dépôt (plutôt que chargées depuis des CDN)
- Aperçu en direct des champs de formulaire dans la page
- Paquet installable (Tauri ou Electron) pour les postes sans navigateur à jour

## Licence

MIT — voir [LICENSE](LICENSE).
