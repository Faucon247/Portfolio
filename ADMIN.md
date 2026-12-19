# Dashboard du portfolio

## Se connecter

Le portfolio contient une partie « Espace privé » : le bouton « Connexion » y mène, et vous arrivez directement au Dashboard. L’adresse `/admin` fonctionne aussi ; sans session, elle affiche la page de connexion. Tant que la session est valide, le portfolio affiche « Retour au Dashboard » et aucune reconnexion n’est demandée.

Sous Windows, double-cliquez sur `Dashboard.cmd` pour lancer le site et ouvrir la connexion, puis sur `Publier.cmd` pour envoyer le contenu public sur GitHub.

## Gérer le contenu

- **Profil & CV** : identité, textes de présentation, liens LinkedIn, GitHub, ResearchGate et site web, coordonnées, modèle de CV. L’e-mail et le téléphone restent privés tant que la case correspondante n’est pas cochée.
- **Contenu & dossiers** : contributions, compétences, dossiers, formations, expériences, certifications, langues, publications et réalisations. Le champ « Thème ou catégorie » crée les filtres du portfolio. Choisissez une rubrique pour réordonner ses éléments avec les flèches.
- **Documents** : PDF, DOC/DOCX, ODT, PPTX, XLSX, TXT et images, jusqu’à 22 Mo. Associez un document à un dossier pour l’y faire apparaître ; une « Image de dossier » en devient la couverture.
- **Importer un CV** : PDF, DOCX, ODT et TXT sont analysés ; un fichier DOC est conservé mais doit être saisi à la main. Vérifiez, corrigez et décochez les éléments avant de les intégrer. Le fichier d’origine reste toujours privé.

Un élément privé est un brouillon : « Prévisualiser » montre le portfolio avec les brouillons, « Voir mon portfolio » montre le site tel que le public le voit. « Publier les brouillons affichés » rend publics en une fois tous les brouillons de la rubrique choisie.

## Mot de passe

La rubrique « Sécurité » permet de le changer. S’il est oublié, arrêtez le serveur et lancez :

```powershell
npm run reset-password
```

La commande demande l’adresse du compte et un nouveau mot de passe, puis ferme les sessions ouvertes. Aucun service d’e-mail n’est configuré : il n’y a donc pas de réinitialisation par e-mail. Pour ajouter un autre compte : `node server.js create-admin`.

## Docker

```powershell
docker compose run --rm portfolio node server.js setup-admin
```

```powershell
docker compose up --build -d
```

La base et les fichiers sont conservés dans un volume nommé. Derrière un proxy HTTPS, définissez `COOKIE_SECURE=1`.

## Sauvegarder

Copiez le dossier `data/`, serveur arrêté : il contient la base (`portfolio.sqlite`) et les fichiers (`uploads/`). Git l’ignore ; ne l’ajoutez pas à un dépôt public.
