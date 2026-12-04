# Aurora — alertes de veille

Le site reste servi par le serveur Python intégré afin que la section publique et l'administration utilisent la même origine. Le serveur ne requiert que la bibliothèque standard de Python.

## Démarrage local

À la racine du projet, configurez le mot de passe administrateur (16 caractères minimum) sans l'inscrire dans le code ou dans le dépôt, puis démarrez le serveur :

```sh
printf 'Mot de passe administrateur : '
read -s AURORA_ADMIN_PASSWORD
printf '\n'
export AURORA_ADMIN_PASSWORD
python3 server.py
```

Ouvrez `http://127.0.0.1:8080/` pour le site et `http://127.0.0.1:8080/admin` pour l'administration. Sans mot de passe valide, le site public reste consultable mais les opérations d'administration sont désactivées. Le serveur écoute par défaut uniquement sur `127.0.0.1`.

## Données et confidentialité

- L'état initial est CONFIDENTIEL et affiche uniquement le message de veille approuvé. Les dates, références et autres informations non fournies restent « Non communiqué ».
- Les données persistantes sont écrites dans `~/.aurora-private/alert-state.json`, à l'extérieur des fichiers publics, avec des permissions privées. `AURORA_ALERT_DATA` peut définir un autre chemin, lui aussi obligatoirement hors du répertoire du site.
- L'API publique `/api/alert` ne renvoie que le message correspondant au niveau actif, les métadonnées autorisées et les mises à jour publiées dont le niveau est permis. Les brouillons et contenus confidentiels ne sont pas inclus.
- L'interface d'administration est protégée par mot de passe, limitation des tentatives, cookie de session `HttpOnly` / `SameSite=Strict`, contrôle d'origine et jeton CSRF. Les sessions expirent après 30 minutes.
- Les sauvegardes du fichier d'état contiennent potentiellement des informations confidentielles : conservez-les dans un emplacement privé et protégez-les comme le fichier original.

## Déploiement

Ne publiez pas directement le serveur HTTP sur Internet. Placez-le derrière un reverse proxy HTTPS, gardez l'application accessible uniquement depuis ce proxy et configurez le proxy pour préserver l'en-tête `Host`. En production, définissez `AURORA_SECURE_COOKIE=1`; le cookie d'administration utilisera alors l'attribut `Secure`. Configurez le mot de passe via un gestionnaire de secrets de l'environnement d'exécution. Le serveur peut rester sur `127.0.0.1`; n'utilisez `AURORA_HOST=0.0.0.0` que si l'isolation réseau et le proxy sont correctement configurés.

## Vérification

Lancer les tests avec :

```sh
python3 -m unittest discover -s tests -v
```
