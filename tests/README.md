# Tests

    python tests/run.py

Il faut Python 3, PHP 8.1 ou plus (trouvé dans le PATH, avec winget, ou donné par la variable `PHP`) et Node.js (sans lui, les calculs ne sont pas vérifiés : le script le dit). Durée : moins d'une minute.

Le script copie le site dans un dossier temporaire, y met 98 membres fictifs, lance des serveurs locaux et vérifie les réponses.
Il ne lit et ne modifie jamais `data/` ni `config.php` du projet, et n'appelle aucun serveur en ligne.

| Fichier | Vérifie |
|---|---|
| `test_acces.py` | « mot de passe oublié » : demande, alertes, nouveau code, droits, limites |
| `test_calculs.py` | présence, fiabilité, comptes, victoires, bilan des officiers : recalculés à part puis comparés au site (avec `calculs.js`) |
| `test_connexion.py` | pseudo + mot de passe, codes, invitations, espace officiers, accès root, blocages, stockage des mots de passe |
| `test_gdo25.py` | GdO en 4 batailles de 25, ancien format, captures, présences, résultats |

À lancer avant chaque mise en ligne. « 0 ko » partout : tout est bon. Le dossier `tests/` n'a pas besoin d'être envoyé sur le serveur.
