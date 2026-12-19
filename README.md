# Portfolio de DAO Koboyanda Esaïe

Portfolio public et Dashboard d’administration dans une seule application : HTML, CSS et JavaScript sans framework, serveur Node.js sans dépendance, base SQLite.

## Démarrer

Node.js 24 ou plus récent est requis. Aucun paquet à installer.

```powershell
npm run setup-admin
npm start
```

La première commande crée votre compte. Le site s’ouvre ensuite sur `http://127.0.0.1:4173`, le Dashboard sur `/admin`.

Sous Windows, `Dashboard.cmd` fait tout cela d’un double-clic : création du compte au premier lancement, démarrage, puis ouverture de la connexion dans le navigateur.

## Organisation

| Chemin | Rôle |
| --- | --- |
| `index.html` | Portfolio public |
| `pages/` | Connexion, Dashboard, mot de passe oublié, CV en ligne |
| `assets/css`, `assets/js`, `assets/img` | Styles, scripts et images |
| `content/site.js` | Contenu de départ de la base, et contenu affiché sans serveur |
| `server.js` | Pages, API, sessions, base et fichiers |
| `lib/` | Lecture des CV importés et génération du CV en PDF |
| `scripts/` | Contrôles, tests et export |
| `data/` | Base et fichiers téléversés, créés au premier démarrage, jamais versionnés |

Le portfolio et le Dashboard lisent la même base : une modification publique apparaît aussitôt sur le site.

## Commandes

| Commande | Effet |
| --- | --- |
| `npm start` | Démarre le site |
| `npm run setup-admin` | Crée le compte administrateur |
| `npm run reset-password` | Réinitialise un mot de passe oublié |
| `npm test` | Contrôle statique puis test d’intégration sur une base temporaire |
| `npm run dev:test` | Site de démonstration sur une base jetable, port 4180 |
| `npm run export` | Copie le contenu public dans `content/` pour un hébergement statique |

## Mettre en ligne

**Site complet, avec Dashboard.** Il faut un hébergement qui exécute Node.js (ou Docker) et conserve le dossier `data/` entre deux redémarrages. Définissez :

- `HOST=0.0.0.0`, et `PORT` si l’hébergeur l’impose ;
- `COOKIE_SECURE=1`, le site devant être servi en HTTPS ;
- `DATA_DIR`, si le disque persistant est ailleurs que dans `data/` ;
- `ADMIN_EMAIL` et `ADMIN_PASSWORD` (12 caractères minimum) pour créer le premier compte, à retirer ensuite.

Pour que « Connexion » apparaisse aussi sur GitHub Pages, écrivez ensuite l’adresse de ce site dans la balise `portfolio-dashboard` de `index.html`.

**Portfolio seul, sur GitHub Pages.** Pages n’exécute pas de serveur : le site s’affiche avec `content/`, sans Dashboard. Pour le mettre à jour, modifiez le contenu dans le Dashboard en local, puis double-cliquez sur `Publier.cmd` (ou `npm run publier`). Seuls les éléments publics sont envoyés.

Le guide du Dashboard se trouve dans [ADMIN.md](ADMIN.md).

## Crédits

Sceau du Togo : Edem Fiadjoe, CC BY-SA 4.0, chargé depuis Wikimedia Commons.
