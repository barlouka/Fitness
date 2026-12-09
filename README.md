# Fitness – Suivi d’entraînement

Application web mobile (PWA) pour suivre mes séances en salle de fitness. Elle fonctionne hors ligne et toutes les données restent sur le téléphone (IndexedDB). Aucun compte, aucun serveur, aucune dépendance.

## Fonctionnalités

- **Machines** : liste des machines de ma salle (nom, musculation ou cardio, zone musculaire, notes) avec une ou plusieurs photos (appareil photo ou galerie).
- **Programmes** : programmes composés de mes machines ; pour chaque exercice de musculation, nombre de séries, poids et répétitions série par série ; pour le cardio, durée, distance et niveau. Programmes réordonnables et duplicables.
- **Séance** : démarrage depuis un programme (ou séance libre). Chaque exercice est pré-rempli avec les valeurs de ma **dernière séance** sur cette machine, et la valeur précédente reste affichée à côté.
  - Je valide chaque série d’un tap et je note la **difficulté ressentie** (1 à 10).
  - Après chaque série de musculation validée, un **minuteur de repos de 60 s** démarre (vibration + son à la fin, boutons « +15 s » et « Passer »). Pas de minuteur pour le cardio.
  - Badge 🏆 quand je bats mon record de poids.
  - La séance en cours est sauvegardée en continu (rien n’est perdu si l’app se ferme).
- **Historique** : toutes les séances, consultables, modifiables et supprimables.
- **Progrès** : par exercice, courbes du poids maximum, du volume (séries × reps × poids) et de la difficulté moyenne ; pour le cardio, durée, distance, niveau. Records personnels et 1RM estimé.
- **Réglages** : durée du repos, son, vibration, export / import des données en JSON.

## Lancer l’application sur l’ordinateur

Il suffit d’un petit serveur web statique (le service worker ne fonctionne pas en ouvrant `index.html` directement) :

```bash
python3 -m http.server 8000
# puis ouvrir http://localhost:8000
```

## Installer l’application sur mon téléphone

Le plus simple est de la publier gratuitement avec **GitHub Pages** :

1. Sur GitHub, ouvrir le dépôt → **Settings** → **Pages**.
2. Dans « Build and deployment », choisir **Deploy from a branch**, branche `main`, dossier `/ (root)`, puis **Save**.
3. Après une minute, l’app est disponible à l’adresse `https://<mon-compte>.github.io/Fitness/`. (GitHub Pages sur un dépôt privé nécessite un abonnement payant ; le dépôt est actuellement public.)
4. Sur le téléphone :
   - **iPhone (Safari)** : ouvrir l’adresse → bouton Partager → **Sur l’écran d’accueil**.
   - **Android (Chrome)** : ouvrir l’adresse → menu ⋮ → **Installer l’application**.

L’app s’ouvre alors en plein écran comme une application native et fonctionne sans réseau.

> Les données sont stockées dans le navigateur du téléphone. Pense à faire régulièrement **Réglages → Exporter** pour garder une sauvegarde (par exemple dans iCloud Drive ou Google Drive).

## Structure du code

```
index.html            Page unique, barre d’onglets, minuteur
css/style.css         Styles (thème sombre, gros boutons)
js/db.js              Accès IndexedDB, export / import
js/app.js             Écrans et logique (routeur par #hash)
js/chart.js           Graphiques SVG sans dépendance
sw.js                 Service worker (hors ligne)
manifest.webmanifest  Installation sur l’écran d’accueil
icons/                Icônes de l’application
```
