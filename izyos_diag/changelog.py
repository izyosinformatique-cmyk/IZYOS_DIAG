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

CHANGELOG = [
    {
        "version": "2.0.0",
        "date": "10/12/2026",
        "type": "Majeure",
        "notes": [
            "Nouvelle génération de l'application, réécrite en Python et compilée automatiquement : un exécutable "
            "portable par système, qui se lance depuis une clé USB ou le NAS sans rien installer.",
            "Mêmes tests, même notation, mêmes rapports PDF que la 1.7.3. Les diagnostics déjà enregistrés "
            "(dossier « donnees » et réglages) sont repris tels quels.",
            ["windows", "Un seul fichier .exe remplace le dossier app et LANCER-DIAGNOSTIC.bat ; "
                        "la demande des droits administrateur se fait au lancement."],
            ["windows", "Mesures plus réactives : les relevés de températures, batterie et chargeur ne sont plus "
                        "bloqués pendant la recherche des mises à jour ou le balayage Wi-Fi."],
            ["mac", "Application « IZYOS Diagnostic.app » (Apple Silicon ou Intel) : plus besoin d'installer Python ; "
                    "le mot de passe administrateur du Mac est demandé dans une fenêtre macOS (températures, MDM)."],
            ["linux", "Application AppImage autonome : plus besoin de Python ni du terminal ; les droits "
                      "administrateur sont demandés dans une fenêtre du bureau (SMART, n° de série, RAM)."],
            "Chaque application n'affiche que les réglages et les explications de son système.",
            "Notes de version : cliquer sur le numéro de version affiche cet historique.",
        ],
    },
]

CURRENT_VERSION = CHANGELOG[0]["version"]
_d = CHANGELOG[0]["date"].split("/")
CURRENT_DATE = f"{_d[2]}-{_d[1]}-{_d[0]}"


def for_platform(platform):
    """Historique de l'application d'un système : notes 2.x filtrées, puis versions 1.x de ce système."""
    out = []
    for v in CHANGELOG:
        items = [n if isinstance(n, str) else n[1] for n in v["notes"] if isinstance(n, str) or n[0] == platform]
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
