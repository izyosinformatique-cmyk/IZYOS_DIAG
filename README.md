# IZYOS Diagnostic 2 — diagnostic et benchmark des PC

Application de l'atelier IZYOS Informatique pour contrôler un ordinateur (portable ou unité centrale) avant
reconditionnement, en réparation client, ou en mode « Test diag ». Score sur 100, défaut critique bloquant,
rapport PDF unique aux couleurs IZYOS.

Un exécutable portable par système, sans rien installer sur le poste testé, lancé depuis une clé USB ou le NAS :

| Système | Fichier | Lancement |
|---|---|---|
| Windows 10 / 11 | `IZYOS-Diagnostic-x.y.z-Windows.exe` | double-clic, accepter la demande d'administrateur |
| Mac Apple Silicon (M1 à M4) | `IZYOS-Diagnostic-x.y.z-macOS-AppleSilicon.dmg` | ouvrir le .dmg, copier l'app ; 1re fois : clic droit › Ouvrir |
| Mac Intel | `IZYOS-Diagnostic-x.y.z-macOS-Intel.dmg` | idem |
| Linux (x86_64) | `IZYOS-Diagnostic-x.y.z-Linux.AppImage` | rendre exécutable, double-clic |

Chaque application ne contient et n'affiche que ce qui concerne son système. Le nom du fichier indique sa version
(x.y.z) ; il peut être renommé sans conséquence.

## Dossiers à côté de l'exécutable (repris des versions 1.x)

```
IZYOS-Diagnostic/
  IZYOS-Diagnostic-x.y.z-Windows.exe   (ou l'app Mac / l'AppImage)
  config.json      chemin des données par système (dataDir, dataDirMac, dataDirLinux)
  donnees/         diagnostics/, photos/, reports/, reparations-clients/, tests-diag/, settings.json, auth.json
  outils/          module capteurs LibreHardwareMonitor (Windows), téléchargé au besoin
```

Pour passer d'une 1.x à la 2.0 : poser l'exécutable dans le dossier de la 1.x (à côté de `donnees`).
Le `config.json` de l'ancien dossier `app` est relu automatiquement. Si le dossier de l'application n'est pas
modifiable (image .dmg), les données vont dans Documents/IZYOS Diagnostic.

## Organisation du code

```
izyos_diag/
  main.py                 lanceur : droits administrateur (UAC / fenêtre macOS / pkexec), fenêtre de l'application
  engine.py               serveur local, données, mot de passe, PDF ; mesures Linux et macOS
  windows.py              pilotage des collecteurs Windows, Edge, explorateur
  collecteur_windows.ps1  mesures Windows (WMI/CIM, capteurs constructeurs, LibreHardwareMonitor, Wi-Fi, winsat)
  changelog.py            historique des versions (notes communes ou propres à un système)
  www/                    interface (HTML / JS / CSS)
build/                    PyInstaller, AppImage
tests/                    test de fumée de l'API, test du collecteur sur un vrai Windows, collecteur simulé
```

Développement : `python -m izyos_diag` (fenêtre) ou `python -m izyos_diag --no-window` puis http://localhost:8765.

## Publier une version

```
python tools/bump_version.py <correctif|evolution|majeure> "note commune" "windows:note Windows" "mac:note Mac"
git commit -am "Version x.y.z" && git push
```

GitHub teste puis compile les 4 exécutables et les publie sur la page **Releases**
(lien permanent vers la dernière version : `…/releases/latest`).
