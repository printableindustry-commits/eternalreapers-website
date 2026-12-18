# Développement Eternal Reapers

## Environnements

| Env | URL | Dossier SFTP/FTP | Branche |
|-----|-----|------------------|---------|
| Staging (DEV) | https://dev.eternalreapers.fr/ | chefmem → `www-er-dev` | `develop` |
| Production | https://eternalreapers.fr/ | eternaw → `www2` | `main` |

Note : l’offre free *eternaw* n’accepte que `eternalreapers.fr` / `www`. Le staging est donc sur l’hébergement **chefmem** (dossier `www-er-dev`), **sans** toucher au WordPress `www` (chefmeunier).

## Flux de travail

1. Travailler sur la branche `develop`.
2. Lancer les tests : `python tests/run.py` (« TOUT EST BON » attendu).
3. Déployer vers staging : `python scripts/deploy_staging.py` (pack Cursor) ou demander à Cursor.
4. Tester sur https://dev.eternalreapers.fr/ (eyebrow « DEV · … » sur la connexion).
5. Ouvrir une PR `develop` → `main` (ou merge).
6. Déployer la prod **seulement sur demande explicite** : `python scripts/deploy_prod.py`.

## Règles

- Ne jamais committer `config.php`, `data/*.php` live, ni `SECRETS.env`.
- Ne jamais supprimer `data/` sur le serveur.
- Prod et staging ont des `data/` indépendants.
