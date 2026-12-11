"""Historique des versions (notes de mise à jour), commun aux trois exécutables.

Numérotation :
  - X.Y.Z+1 : correctif (« Correctif »)
  - X.Y+1.0 : évolution / nouvelle fonction (« Évolution »)
  - X+1.0.0 : grosse mise à jour (« Majeure »)

Une note propre à un système s'écrit ["windows" | "mac" | "linux", "texte"] : elle n'apparaît que dans
l'application de ce système. Les notes des versions 1.x sont dans changelog_1x.json.

Pour publier une version : python tools/bump_version.py <correctif|evolution|majeure> "note 1" "windows:note 2" …
La version la plus récente est TOUJOURS la première de la liste.
"""
import json
import os

CHANGELOG = [{'version': '2.7.0-beta.1',
  'date': '11/12/2026',
  'type': 'Bêta',
  'notes': ["Version d'essai (bêta) : diagnostic approfondi.",
            ['windows',
             'Historique des pannes sur 30 jours (nouveau test automatique) : écrans bleus, arrêts brutaux, '
             'erreurs matérielles (WHEA), erreurs disque, plantages du pilote graphique.'],
            ['linux',
             'Historique des pannes sur 30 jours (nouveau test automatique) : erreurs matérielles, erreurs '
             'disque et plantages graphiques relevés dans le journal du noyau.'],
            'Surface du disque (nouveau test automatique) : lecture de 200 zones réparties sur tout le '
            'disque, vitesse par zone, zones lentes et zones illisibles (secteurs défectueux). Aucune '
            'écriture.',
            'Stabilité processeur + mémoire (nouveau test manuel, 2 à 10 min) : calculs vérifiés sur tous '
            'les cœurs et motifs en mémoire ; un seul résultat faux signale une machine instable.',
            "Carte graphique (nouveau test manuel) : charge 3D d'une minute, images par seconde, calculs "
            'vérifiés, mémoire vidéo écrite puis relue, température.',
            "Haut-parleurs : l'analyse automatique joue le haut-parleur gauche puis le droit et détecte un "
            'côté muet ou faible ; elle vérifie aussi le micro.',
            ['windows',
             "Ports : mesure de la vitesse réelle d'un port USB avec une clé de test (USB 2 ou USB 3)."],
            ['mac',
             "Ports : mesure de la vitesse réelle d'un port USB avec une clé de test (USB 2 ou USB 3)."],
            ['windows',
             "Écran : fabricant, référence et date de fabrication de la dalle (EDID) ; lecteur d'empreintes, "
             'caméra Windows Hello, NFC, lecteur de cartes à puce et modem 4G/5G détectés.'],
            ['linux',
             "Écran : fabricant, référence et date de fabrication de la dalle (EDID) ; lecteur d'empreintes, "
             'lecteur de cartes à puce et modem 4G/5G détectés.'],
            'Mémoire vive : marque et référence de chaque barrette.']},
 {'version': '2.6.0',
  'date': '11/12/2026',
  'type': 'Évolution',
  'notes': ["SSD / disque dur : heures d'utilisation, nombre de démarrages, volume écrit (SSD NVMe) et "
            "coupures brutales ; secteurs réalloués ou instables et erreurs d'intégrité signalés.",
            'Pavé tactile : « Mode souris » écarte aussi le défilement vertical à deux doigts.']},
 {'version': '2.5.1',
  'date': '11/12/2026',
  'type': 'Correctif',
  'notes': [['windows',
             "Rapport PDF : quand Edge passe la main à un autre de ses processus, l'application attend le "
             'fichier au lieu de relancer une deuxième génération inutile.'],
            "Chargeur & charge : sur secteur sans charge en cours, l'application indique « ne charge pas "
            "(batterie à X %) » au lieu d'une mesure en attente."]},
 {'version': '2.5.0',
  'date': '11/12/2026',
  'type': 'Évolution',
  'notes': ["Résultats : bouton « Aperçu du rapport » pour voir le rapport tel qu'il sera imprimé avant de "
            'générer le PDF.',
            'Tests manuels : bouton « Tout OK » sur chaque liste de contrôle (les points déjà marqués Léger '
            'ou Défaut sont conservés) et « Tous les ports OK » dans le test des connectiques.',
            ['windows',
             'Compatibilité Windows 11 : version du TPM et nom du processeur indiqués (ex. « processeur '
             'Intel Core i7-11850H pris en charge, TPM 2.0 OK »).'],
            ['windows',
             'Module capteurs intégré : plus de LibreHardwareMonitor à télécharger ni de fenêtre à part. '
             'Quand Windows ne donne pas la température du processeur, « Activer le module capteurs » '
             "installe le pilote signé PawnIO (inclus dans l'application) et lit les températures ; le "
             'pilote est retiré automatiquement à la fermeture.']]},
 {'version': '2.4.1',
  'date': '11/12/2026',
  'type': 'Correctif',
  'notes': ["Nouveau logo IZYOS dans l'application (barre du haut, écran de connexion) et sur les rapports "
            "PDF ; nouvelle icône de l'application : le « O » du logo en bleu clair sur fond bleu foncé."]},
 {'version': '2.4.0',
  'date': '11/12/2026',
  'type': 'Évolution',
  'notes': [['mac',
             'Mises à jour : le test indique la version de macOS installée et la dernière version officielle '
             'compatible avec ce Mac (ex. « macOS 14 Sonoma · peut passer en macOS 15 Sequoia »). Si le '
             "système n'est plus mis à jour, l'application précise s'il faut installer la version compatible "
             'ou si le Mac ne peut pas aller au-delà.']]},
 {'version': '2.3.0',
  'date': '11/12/2026',
  'type': 'Évolution',
  'notes': [['windows',
             'Windows & mises à jour : la compatibilité Windows 11 est toujours indiquée, avec la raison '
             '(TPM absent, processeur non pris en charge, démarrage Legacy…) ou « processeur pris en charge, '
             'TPM 2.0 OK ».'],
            'Pavé tactile : un geste impossible à tester (pincement, défilement horizontal à la souris…) '
            'peut être marqué « non testable » (2e clic sur sa pastille) et ne compte plus ; bouton « Mode '
            "souris » pour les écarter d'un coup.",
            ['windows',
             "Chargeur & charge : sur les PC qui n'indiquent pas la puissance de charge (HP…), elle est "
             "estimée d'après la batterie qui se remplit (≈ X W, après une trentaine de secondes)."]]},
 {'version': '2.2.3',
  'date': '11/12/2026',
  'type': 'Correctif',
  'notes': [['windows',
             "Correction de la fuite de mémoire de la 2.2 : au démarrage, la fenêtre pouvait occuper jusqu'à "
             '24 Go de mémoire, faire chauffer le PC et fausser le benchmark (cause probable du plantage au '
             'premier lancement).']]},
 {'version': '2.2.2',
  'date': '11/12/2026',
  'type': 'Correctif',
  'notes': [['windows',
             'Une seule application ouverte à la fois : un second lancement affiche un message au lieu '
             "d'ouvrir un deuxième moteur sur le même port."],
            ['windows',
             'Journal enrichi pour le diagnostic : mémoire utilisée par la fenêtre, le moteur et les '
             'collecteurs, et trace en cas de plantage.']]},
 {'version': '2.2.1',
  'date': '11/12/2026',
  'type': 'Correctif',
  'notes': [['windows',
             'Le fichier téléchargé porte son numéro de version (ex. IZYOS-Diagnostic-2.2.1-Windows.exe) : '
             'plus de confusion entre deux versions posées au même endroit. Il peut être renommé sans '
             'conséquence.'],
            ['mac',
             'Le fichier téléchargé porte son numéro de version (ex. IZYOS-Diagnostic-2.2.1-macOS-Intel.dmg) '
             ': plus de confusion entre deux versions.'],
            ['linux',
             'Le fichier téléchargé porte son numéro de version (ex. IZYOS-Diagnostic-2.2.1-Linux.AppImage) '
             ': plus de confusion entre deux versions posées au même endroit.']]},
 {'version': '2.2.0',
  'date': '11/12/2026',
  'type': 'Évolution',
  'notes': [['windows',
             "L'application s'ouvre dans sa propre fenêtre « IZYOS Diagnostic » : plus de fenêtre Edge ni de "
             "fenêtre noire du moteur. Un seul programme, qui se ferme d'un coup avec la fenêtre ou le "
             'bouton Quitter.'],
            ['windows',
             "Plein écran de la fenêtre (bouton Plein écran, test d'écran), webcam et micro autorisés sans "
             "question, aucune proposition d'enregistrer le mot de passe."],
            ['windows',
             "Le PDF et la version imprimable s'ouvrent dans les logiciels habituels du PC. Si le composant "
             "d'affichage de Windows (WebView2) manque, l'application revient automatiquement à la fenêtre "
             'Edge.'],
            "Messages mis à jour : plus de référence à l'ancien lanceur LANCER-DIAGNOSTIC."]},
 {'version': '2.1.0',
  'date': '10/12/2026',
  'type': 'Évolution',
  'notes': ['Test de chauffe en 3 phases : repos (15 s), charge 100 % sur tous les cœurs, puis '
            'refroidissement (30 s). La vitesse de refroidissement est notée : un ventilateur encrassé ou '
            'une pâte thermique sèche ressortent en « À surveiller ».',
            'La charge du processeur est produite par le moteur (100 % garanti, même fenêtre réduite) et les '
            'mesures arrivent en direct deux fois par seconde : graphique animé et lissé, phases colorées, '
            'aucun point perdu.',
            "Batterie sous charge : sur batterie, la consommation et l'autonomie en usage intensif sont "
            'mesurées pendant le test de chauffe (informatif).',
            "Mémoire vive : test rapide sans redémarrer (écriture et relecture de 5 motifs sur jusqu'à 2 "
            'Go). Une erreur est bloquante ; sinon informatif, il ne remplace pas le test approfondi.',
            'Benchmark : nouveau score processeur mesuré par le moteur (1 cœur et tous les cœurs), '
            "comparable d'un PC à l'autre ; informatif, la note ne change pas.",
            ['windows',
             'Benchmark disque : mesure de secours par le moteur quand winsat échoue (machine virtuelle, '
             'édition de Windows sans winsat).'],
            'Tests automatiques en parallèle (4 à la fois) : phase automatique plus courte ; mémoire et '
            'benchmark passent ensuite seuls pour des mesures justes.',
            ['windows',
             'Les analyses Windows (sécurité, mises à jour, SMART, réseau…) tournent dans trois collecteurs '
             'en parallèle.'],
            'Test du chargeur : branchement et débranchement détectés instantanément (suivi en direct par le '
            'moteur).']},
 {'version': '2.0.0',
  'date': '10/12/2026',
  'type': 'Majeure',
  'notes': ["Nouvelle génération de l'application, réécrite en Python et compilée automatiquement : un "
            'exécutable portable par système, qui se lance depuis une clé USB ou le NAS sans rien installer.',
            'Mêmes tests, même notation, mêmes rapports PDF que la 1.7.3. Les diagnostics déjà enregistrés '
            '(dossier « donnees » et réglages) sont repris tels quels.',
            ['windows',
             'Un seul fichier .exe remplace le dossier app et LANCER-DIAGNOSTIC.bat ; la demande des droits '
             'administrateur se fait au lancement.'],
            ['windows',
             'Mesures plus réactives : les relevés de températures, batterie et chargeur ne sont plus '
             'bloqués pendant la recherche des mises à jour ou le balayage Wi-Fi.'],
            ['mac',
             "Application « IZYOS Diagnostic.app » (Apple Silicon ou Intel) : plus besoin d'installer Python "
             '; le mot de passe administrateur du Mac est demandé dans une fenêtre macOS (températures, '
             'MDM).'],
            ['linux',
             'Application AppImage autonome : plus besoin de Python ni du terminal ; les droits '
             'administrateur sont demandés dans une fenêtre du bureau (SMART, n° de série, RAM).'],
            "Chaque application n'affiche que les réglages et les explications de son système.",
            'Notes de version : cliquer sur le numéro de version affiche cet historique.']}]

CURRENT_VERSION = CHANGELOG[0]["version"]
_d = CHANGELOG[0]["date"].split("/")
CURRENT_DATE = f"{_d[2]}-{_d[1]}-{_d[0]}"


def for_platform(platform):
    """Historique de l'application d'un système : notes 2.x filtrées, puis versions 1.x de ce système."""
    out = []
    for v in CHANGELOG:
        items = [n if isinstance(n, str) else n[1] for n in v["notes"] if isinstance(n, str) or n[0] == platform]
        if not items:
            items = ["Pas de changement pour cette application dans cette version."]
        out.append({"version": v["version"], "date": v["date"], "items": items})
    try:
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "changelog_1x.json"), encoding="utf-8") as f:
            out += json.load(f).get(platform, [])
    except Exception:
        pass
    return out


def changelog_js(platform):
    """Module JavaScript servi à l'interface à la place de www/js/changelog.js."""
    return ("// Notes de version (générées par le moteur) — la plus récente en premier\n"
            "export const CHANGELOG = " + json.dumps(for_platform(platform), ensure_ascii=False, indent=1) + ";\n")
