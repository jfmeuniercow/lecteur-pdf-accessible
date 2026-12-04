# Lecteur PDF accessible

Lecteur PDF **gratuit, libre et sans installation**, pensé pour les élèves ayant des mesures d'adaptation (lecture, annotation, oral, déficience visuelle). Il fonctionne dans le navigateur : les documents restent sur l'ordinateur de l'élève et ne sont envoyés nulle part.

Projet né du besoin de remplacer PDF-XChange Editor 10 (fin de support) sans passer à une version avec outil d'IA.

## Fonctions de la version 0.1

- Ouverture d'un PDF local, navigation par page, zoom
- **Lecture à voix haute** de la sélection ou de la page (voix du navigateur, vitesse réglable)
- **Annotation** : crayon, surligneur, notes ; enregistrement dans un nouveau PDF annoté
- **OCR en français** (Tesseract.js) pour les PDF numérisés, avec lecture du texte reconnu
- **Enregistrement des réponses orales** (microphone), avec téléchargement du fichier audio
- Thèmes clair, sombre et jaune sur noir ; taille de l'interface ; inversion des couleurs du PDF
- **Raccourcis clavier personnalisables** (enregistrés dans le navigateur)

## Utilisation

Ouvrez `index.html` dans un navigateur récent (Chrome ou Edge recommandés), ou activez **GitHub Pages** sur ce dépôt (Settings → Pages → branche `main`, dossier `/`) pour obtenir une adresse web.

Une connexion Internet est nécessaire au premier lancement : les bibliothèques (PDF.js, pdf-lib, Tesseract.js) sont chargées depuis des CDN. Une version entièrement hors ligne est prévue.

## Limites connues

- Version de départ, **non encore testée avec des élèves** ni avec des lecteurs d'écran : à valider avec un spécialiste (orthopédagogue, conseiller en TIC) avant un usage en classe.
- Les notes sont écrites dans le PDF exporté comme du texte et des formes, pas comme des annotations PDF standard ; les PDF pivotés ou recadrés peuvent donner des positions décalées.
- L'enregistrement audio est livré en fichier séparé, non intégré au PDF.
- La qualité de l'OCR dépend de celle de la numérisation.

## Feuille de route

- Mode hors ligne (bibliothèques incluses dans le dépôt)
- Annotations PDF standards, texte surligné suivant la sélection
- Lecture avec mise en évidence de la phrase en cours
- Tests avec NVDA et au clavier seul
- Paquet installable (Tauri ou Electron) pour les postes sans navigateur à jour

## Licence

MIT — voir [LICENSE](LICENSE).
